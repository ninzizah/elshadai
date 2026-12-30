-- P1.6: universal, same-transaction audit coverage for financial records and journals.
-- Adds journal/source links to audit_log and database-enforced audit triggers so every
-- financially relevant INSERT/UPDATE and every journal post produces one consistent event.

ALTER TABLE public.audit_log
  ADD COLUMN IF NOT EXISTS journal_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_type text,
  ADD COLUMN IF NOT EXISTS source_id uuid;

CREATE OR REPLACE FUNCTION private.audit_financial_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_after jsonb := to_jsonb(NEW);
  v_before jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
  v_action text;
  v_reason text;
  v_biz uuid;
  v_eid uuid;
  v_jid uuid;
BEGIN
  v_biz := NULLIF(v_after->>'business_id', '')::uuid;
  v_eid := NULLIF(v_after->>'id', '')::uuid;
  IF v_biz IS NULL OR v_eid IS NULL THEN RETURN NULL; END IF;

  v_action := CASE
    WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN NULLIF(v_after->>'voided_at','') IS NOT NULL AND NULLIF(v_before->>'voided_at','') IS NULL THEN 'voided'
    ELSE 'updated'
  END;
  v_reason := COALESCE(NULLIF(v_after->>'voided_reason',''), NULLIF(v_after->>'reason',''), NULLIF(v_after->>'correction_reason',''));

  IF EXISTS (
    SELECT 1 FROM public.audit_log
     WHERE business_id = v_biz AND entity_type = TG_TABLE_NAME
       AND entity_id = v_eid AND action = v_action
       AND created_at >= transaction_timestamp()
  ) THEN RETURN NULL; END IF;

  SELECT id INTO v_jid FROM public.journal_entries
   WHERE business_id = v_biz AND source_type = TG_TABLE_NAME AND source_id = v_eid
     AND reversed_at IS NULL
   ORDER BY created_at DESC LIMIT 1;

  INSERT INTO public.audit_log
    (business_id, actor_id, actor_name, entity_type, entity_id, action,
     before_data, after_data, reason, journal_id, source_type, source_id)
  VALUES
    (v_biz, auth.uid(), public.current_actor_name(), TG_TABLE_NAME, v_eid, v_action,
     v_before, v_after, v_reason, v_jid, TG_TABLE_NAME, v_eid);
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.audit_financial_row() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.audit_journal_entry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_lines jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]'::jsonb) INTO v_lines
    FROM public.journal_lines l WHERE l.entry_id = NEW.id;

  INSERT INTO public.audit_log
    (business_id, actor_id, actor_name, entity_type, entity_id, action,
     before_data, after_data, reason, journal_id, source_type, source_id)
  VALUES
    (NEW.business_id, auth.uid(), public.current_actor_name(), 'journal_entry', NEW.id,
     CASE WHEN NEW.reverses_entry_id IS NULL THEN 'posted' ELSE 'reversal_posted' END,
     NULL,
     jsonb_build_object(
       'entry_date', NEW.entry_date, 'memo', NEW.memo,
       'source_type', NEW.source_type, 'source_id', NEW.source_id,
       'reverses_entry_id', NEW.reverses_entry_id, 'lines', v_lines
     ),
     NEW.reversed_reason, NEW.id, NEW.source_type, NEW.source_id);
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.audit_journal_entry() FROM PUBLIC, anon, authenticated;

-- Deferred so all journal lines exist when the audit row is written.
DROP TRIGGER IF EXISTS audit_journal_post ON public.journal_entries;
CREATE CONSTRAINT TRIGGER audit_journal_post AFTER INSERT ON public.journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.audit_journal_entry();

DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN pg_class cl ON cl.relname = c.table_name
      JOIN pg_namespace n ON n.oid = cl.relnamespace AND n.nspname = 'public'
     WHERE c.table_schema = 'public'
       AND c.column_name IN ('id', 'business_id')
       AND cl.relkind = 'r'
       AND c.table_name <> ALL (ARRAY[
         'audit_log','activity_log','admin_actions','accounting_periods',
         'journal_entries','journal_lines','gl_accounts','businesses'
       ])
     GROUP BY c.table_name
     HAVING COUNT(DISTINCT c.column_name) = 2
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_financial_row ON public.%I', t.table_name);
    EXECUTE format(
      'CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row()',
      t.table_name
    );
  END LOOP;
END $$;

-- Atomic admin status change + admin_action record (no best-effort separate insert).
CREATE OR REPLACE FUNCTION public.admin_set_business_status(
  p_business_id uuid, p_status text, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_owner uuid; v_kind text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_status NOT IN ('active', 'suspended') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  SELECT owner_id INTO v_owner FROM public.businesses WHERE id = p_business_id FOR UPDATE;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Business not found'; END IF;
  UPDATE public.businesses SET status = p_status WHERE id = p_business_id;
  v_kind := CASE WHEN p_status = 'suspended' THEN 'business_suspended' ELSE 'business_reactivated' END;
  INSERT INTO public.admin_actions (admin_id, target_user_id, target_business_id, kind, note)
  VALUES (auth.uid(), v_owner, p_business_id, v_kind, p_note);
END $fn$;
REVOKE ALL ON FUNCTION public.admin_set_business_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_business_status(uuid, text, text) TO authenticated;
