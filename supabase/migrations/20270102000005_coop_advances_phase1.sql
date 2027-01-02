-- Cooperative member advances and repayments (Phase 1: ledger + RPCs)
CREATE TABLE IF NOT EXISTS public.coop_member_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  amount numeric NOT NULL CHECK (amount > 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash' CHECK (payment_method <> 'credit'),
  reference_no text,
  advance_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_member_advances_biz_member ON public.coop_member_advances (business_id, member_id, advance_date DESC);
CREATE INDEX IF NOT EXISTS coop_member_advances_entry ON public.coop_member_advances (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_advance_repayments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  amount numeric NOT NULL CHECK (amount > 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash' CHECK (payment_method <> 'credit'),
  reference_no text,
  repayment_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_advance_repayments_biz_member ON public.coop_advance_repayments (business_id, member_id, repayment_date DESC);
CREATE INDEX IF NOT EXISTS coop_advance_repayments_entry ON public.coop_advance_repayments (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_advance_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  repayment_id uuid NOT NULL REFERENCES public.coop_advance_repayments(id),
  advance_id uuid NOT NULL REFERENCES public.coop_member_advances(id),
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coop_advance_allocations_repayment ON public.coop_advance_allocations (repayment_id);
CREATE INDEX IF NOT EXISTS coop_advance_allocations_advance ON public.coop_advance_allocations (advance_id);

GRANT SELECT ON public.coop_member_advances, public.coop_advance_repayments,
  public.coop_advance_allocations TO authenticated;
GRANT ALL ON public.coop_member_advances, public.coop_advance_repayments,
  public.coop_advance_allocations TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_member_advances, public.coop_advance_repayments,
  public.coop_advance_allocations FROM PUBLIC, anon, authenticated;

ALTER TABLE public.coop_member_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_advance_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_advance_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_member_advances_select ON public.coop_member_advances;
CREATE POLICY coop_member_advances_select ON public.coop_member_advances FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_advance_repayments_select ON public.coop_advance_repayments;
CREATE POLICY coop_advance_repayments_select ON public.coop_advance_repayments FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_advance_allocations_select ON public.coop_advance_allocations;
CREATE POLICY coop_advance_allocations_select ON public.coop_advance_allocations FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coop_member_advances','coop_advance_repayments','coop_advance_allocations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS org_type_gate ON public.%I', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''cooperative'')', t);
    EXECUTE format('DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.%I', t);
    EXECUTE format('CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()', t);
    IF t <> 'coop_advance_allocations' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_financial_row ON public.%I', t);
      EXECUTE format('CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row()', t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.gl_ensure_coop_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.gl_account(p_business_id, '2400', 'Member share capital', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2410', 'Member contributions', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2500', 'Money owed to members for produce', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2600', 'Member advances receivable', 'asset', false);
END $$;
REVOKE ALL ON FUNCTION public.gl_ensure_coop_accounts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_advance(
  p_member_id uuid,
  p_amount numeric,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_reference_no text DEFAULT NULL,
  p_advance_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_name text;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_cash_code text; v_cash_id uuid; v_advance_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record advances' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero' USING ERRCODE = '23514';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit payments are not allowed' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_cash_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  SELECT id INTO v_advance_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '2600';

  v_entry := public.gl_post(
    v_biz, COALESCE(p_advance_date, current_date), 'Advance to member — ' || v_name,
    'coop_member_advances', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_advance_id, 'debit', round(p_amount, 2), 'credit', 0),
      jsonb_build_object('account_id', v_cash_id, 'debit', 0, 'credit', round(p_amount, 2))
    ),
    'post:coop_advance',
    jsonb_build_object('member_id', p_member_id, 'payment_method', p_payment_method)
  );

  INSERT INTO public.coop_member_advances
    (id, business_id, member_id, amount, payment_method, reference_no, advance_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, round(p_amount, 2), p_payment_method,
     NULLIF(btrim(COALESCE(p_reference_no, '')), ''), COALESCE(p_advance_date, current_date), p_note, v_entry, auth.uid());

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_advance(uuid, numeric, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_advance(uuid, numeric, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_member_advance_balance(p_member_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(SUM(a.amount - COALESCE(r.allocated, 0)), 0)
    FROM public.coop_member_advances a
    LEFT JOIN LATERAL (
      SELECT SUM(al.amount) AS allocated
        FROM public.coop_advance_allocations al
        JOIN public.coop_advance_repayments p ON p.id = al.repayment_id AND p.voided_at IS NULL
       WHERE al.advance_id = a.id
    ) r ON true
   WHERE a.business_id = public.gl_owner_business_id()
     AND a.member_id = p_member_id
     AND a.voided_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.coop_member_advance_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_member_advance_balance(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_repayment(
  p_member_id uuid,
  p_amount numeric,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_reference_no text DEFAULT NULL,
  p_repayment_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_name text; v_owed numeric; v_remaining numeric; v_alloc numeric; v_a record;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_cash_code text; v_cash_id uuid; v_advance_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record repayments' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero' USING ERRCODE = '23514';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit payments are not allowed' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_member_id::text, 0));
  v_owed := public.coop_member_advance_balance(p_member_id);
  IF round(p_amount, 2) > round(v_owed, 2) THEN
    RAISE EXCEPTION 'Repayment exceeds advance balance (%)', v_owed USING ERRCODE = '23514';
  END IF;

  v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_cash_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  SELECT id INTO v_advance_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '2600';

  v_entry := public.gl_post(
    v_biz, COALESCE(p_repayment_date, current_date), 'Advance repayment — ' || v_name,
    'coop_advance_repayments', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash_id, 'debit', round(p_amount, 2), 'credit', 0),
      jsonb_build_object('account_id', v_advance_id, 'debit', 0, 'credit', round(p_amount, 2))
    ),
    'post:coop_advance_repayment',
    jsonb_build_object('member_id', p_member_id, 'payment_method', p_payment_method)
  );

  INSERT INTO public.coop_advance_repayments
    (id, business_id, member_id, amount, payment_method, reference_no, repayment_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, round(p_amount, 2), p_payment_method,
     NULLIF(btrim(COALESCE(p_reference_no, '')), ''), COALESCE(p_repayment_date, current_date), p_note, v_entry, auth.uid());

  v_remaining := round(p_amount, 2);
  FOR v_a IN
    SELECT a.id, a.amount - COALESCE((
      SELECT SUM(al.amount) FROM public.coop_advance_allocations al
       WHERE al.advance_id = a.id
    ), 0) AS outstanding
      FROM public.coop_member_advances a
     WHERE a.business_id = v_biz AND a.member_id = p_member_id AND a.voided_at IS NULL
     ORDER BY a.advance_date, a.created_at
  LOOP
    EXIT WHEN v_remaining <= 0;
    IF v_a.outstanding <= 0 THEN CONTINUE; END IF;
    v_alloc := LEAST(v_remaining, v_a.outstanding);
    INSERT INTO public.coop_advance_allocations (business_id, repayment_id, advance_id, amount)
    VALUES (v_biz, v_id, v_a.id, v_alloc);
    v_remaining := round(v_remaining - v_alloc, 2);
  END LOOP;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_repayment(uuid, numeric, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_repayment(uuid, numeric, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_advance(p_advance_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_member_advances;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse advances' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_member_advances
   WHERE id = p_advance_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Advance not found or already reversed' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.coop_advance_allocations WHERE advance_id = p_advance_id) THEN
    RAISE EXCEPTION 'Reverse the repayments on this advance first' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_advance_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_member_advances', p_advance_id,
    'Reversed: advance to member', btrim(p_reason));
  UPDATE public.coop_member_advances
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_advance_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_advance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_advance(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_repayment(p_repayment_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_advance_repayments;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse repayments' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_advance_repayments
   WHERE id = p_repayment_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Repayment not found or already reversed' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_repayment_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_advance_repayments', p_repayment_id,
    'Reversed: advance repayment', btrim(p_reason));
  DELETE FROM public.coop_advance_allocations WHERE repayment_id = p_repayment_id;
  UPDATE public.coop_advance_repayments
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_repayment_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_repayment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_repayment(uuid, text) TO authenticated;

INSERT INTO public.accounting_rule_registry (rule_id, version, org_type, description)
VALUES
  ('post:coop_advance', 'rules-2026-12-01', 'cooperative', 'Advance to member: Dr 2600 member advances receivable, Cr cash/bank'),
  ('post:coop_advance_repayment', 'rules-2026-12-01', 'cooperative', 'Advance repayment: Dr cash/bank, Cr 2600 member advances receivable')
ON CONFLICT (rule_id) DO NOTHING;
