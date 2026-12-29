-- P0: protect the financial audit trail on mzriqrkrrjvuvlymrazp.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Internal append-only reversal used by gl_reverse and gl_post.
CREATE OR REPLACE FUNCTION private.gl_reverse_internal(
  p_business_id uuid, p_source_type text, p_source_id uuid, p_memo text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE e record; v_new uuid;
BEGIN
  SELECT * INTO e FROM public.journal_entries je
   WHERE je.business_id = p_business_id AND je.source_type = p_source_type AND je.source_id = p_source_id
     AND je.reversed_at IS NULL AND je.reverses_entry_id IS NULL
   ORDER BY je.created_at DESC LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id, reverses_entry_id)
  VALUES (p_business_id, current_date, p_memo, p_source_type, gen_random_uuid(), e.id)
  RETURNING id INTO v_new;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_new, p_business_id, l.account_id, l.credit, l.debit, l.memo
    FROM public.journal_lines l WHERE l.entry_id = e.id;

  UPDATE public.journal_entries SET reversed_at = now(), reversed_reason = p_reason WHERE id = e.id;
  RETURN v_new;
END $fn$;
REVOKE ALL ON FUNCTION private.gl_reverse_internal(uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;

-- Public reversal: manager/owner of the same org, reason required, locked, audited.
CREATE OR REPLACE FUNCTION public.gl_reverse(p_business_id uuid, p_source_type text, p_source_id uuid, p_memo text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_biz uuid := public.current_business_id(); v_new uuid; v_old jsonb;
BEGIN
  IF v_biz IS NULL OR v_biz <> p_business_id OR NOT public.is_manager() THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reason is required';
  END IF;

  SELECT jsonb_build_object('id', id, 'memo', memo, 'entry_date', entry_date, 'source_type', source_type, 'source_id', source_id)
    INTO v_old FROM public.journal_entries
   WHERE business_id = p_business_id AND source_type = p_source_type AND source_id = p_source_id
     AND reversed_at IS NULL AND reverses_entry_id IS NULL
   ORDER BY created_at DESC LIMIT 1;

  v_new := private.gl_reverse_internal(p_business_id, p_source_type, p_source_id, p_memo, p_reason);
  IF v_new IS NOT NULL THEN
    PERFORM public.write_audit(p_business_id, 'journal_entry', p_source_id, 'reversed',
      v_old, jsonb_build_object('reversal_entry_id', v_new, 'memo', p_memo), p_reason);
  END IF;
  RETURN v_new;
END $fn$;
REVOKE ALL ON FUNCTION public.gl_reverse(uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;

-- One active entry per source key, but full history of reversed/reversal rows is kept.
ALTER TABLE public.journal_entries DROP CONSTRAINT IF EXISTS journal_entries_business_id_source_type_source_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_active_source_key
  ON public.journal_entries (business_id, source_type, source_id)
  WHERE reversed_at IS NULL AND reverses_entry_id IS NULL;

-- gl_post: reverse the previous active entry instead of deleting it.
CREATE OR REPLACE FUNCTION public.gl_post(
  p_business_id uuid, p_date date, p_memo text, p_source_type text, p_source_id uuid, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entry uuid; v_debit numeric := 0; v_credit numeric := 0; v_line jsonb; v_rev uuid;
BEGIN
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := v_debit + round(COALESCE((v_line->>'debit')::numeric, 0), 2);
    v_credit := v_credit + round(COALESCE((v_line->>'credit')::numeric, 0), 2);
  END LOOP;
  IF round(v_debit, 2) <> round(v_credit, 2) THEN
    RAISE EXCEPTION 'Journal entry not balanced: debit % credit %', v_debit, v_credit;
  END IF;
  IF v_debit = 0 THEN RETURN NULL; END IF;

  v_rev := private.gl_reverse_internal(p_business_id, p_source_type, p_source_id,
             'Replaced: ' || p_memo, 'Automatic reversal before repost');
  IF v_rev IS NOT NULL THEN
    PERFORM public.write_audit(p_business_id, 'journal_entry', p_source_id, 'reposted',
      jsonb_build_object('reversal_entry_id', v_rev),
      jsonb_build_object('memo', p_memo, 'lines', p_lines), 'Automatic reversal before repost');
  END IF;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
  VALUES (p_business_id, p_date, p_memo, p_source_type, p_source_id)
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_entry, p_business_id, (x.val->>'account_id')::uuid,
         round(COALESCE((x.val->>'debit')::numeric, 0), 2),
         round(COALESCE((x.val->>'credit')::numeric, 0), 2),
         x.val->>'memo'
  FROM (SELECT jsonb_array_elements(p_lines) AS val) x
  WHERE round(COALESCE((x.val->>'debit')::numeric,0),2) <> 0
     OR round(COALESCE((x.val->>'credit')::numeric,0),2) <> 0;

  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.gl_post(uuid, date, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- Audit and activity rows are written only by database code.
DROP POLICY IF EXISTS audit_member_insert ON public.audit_log;
DROP POLICY IF EXISTS "Business owner writes activity" ON public.activity_log;
REVOKE INSERT, UPDATE, DELETE ON public.audit_log FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.activity_log FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.write_audit(uuid, text, uuid, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;

-- P0-relevant grants from 0006_security_hardening_phase1 (not applied to this project).
DO $$
DECLARE f record;
BEGIN
  CREATE TEMP TABLE p0_allowed_exec ON COMMIT DROP AS
  SELECT p.oid::regprocedure AS sig, has_function_privilege('authenticated', p.oid, 'execute') AS auth_ok
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f';
  REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;
  FOR f IN SELECT sig, auth_ok FROM p0_allowed_exec LOOP
    IF f.auth_ok AND f.sig::text NOT LIKE 'write_audit(%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE ON TABLES FROM authenticated;

-- Retention: block organisation deletion so audit and journal history cannot cascade away.
CREATE OR REPLACE FUNCTION private.tg_block_business_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  RAISE EXCEPTION 'Organisation deletion is disabled to protect financial and audit history';
END $fn$;
REVOKE ALL ON FUNCTION private.tg_block_business_delete() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS block_business_delete ON public.businesses;
CREATE TRIGGER block_business_delete BEFORE DELETE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION private.tg_block_business_delete();
