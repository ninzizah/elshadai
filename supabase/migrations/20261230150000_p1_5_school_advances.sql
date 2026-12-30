-- Roadmap 5: school student-fee receivable (1110) + advance liability (2300), payment splitting,
-- deterministic allocation, idempotent transactional journal correction.

CREATE OR REPLACE FUNCTION public.gl_ensure_school_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.gl_account(p_business_id, '1110', 'Student fees receivable', 'asset', false);
  PERFORM public.gl_account(p_business_id, '2300', 'Student fees paid in advance', 'liability', false);
END $$;
REVOKE ALL ON FUNCTION public.gl_ensure_school_accounts(uuid) FROM PUBLIC, anon, authenticated;

ALTER TABLE public.student_payments
  ADD COLUMN IF NOT EXISTS advance_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS applied_amount numeric NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.student_payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.student_payments(id) ON DELETE CASCADE,
  fee_id uuid NOT NULL REFERENCES public.student_fees(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.student_payment_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "school managers read allocations" ON public.student_payment_allocations;
CREATE POLICY "school managers read allocations" ON public.student_payment_allocations
  FOR SELECT TO authenticated USING (business_id = public.current_business_id() AND public.is_manager());
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.student_payment_allocations FROM authenticated, anon;
GRANT SELECT ON public.student_payment_allocations TO authenticated;

CREATE OR REPLACE FUNCTION public.student_fee_outstanding(p_student_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT GREATEST(0, COALESCE((
    SELECT SUM(CASE WHEN f.kind='charge' THEN f.amount ELSE -f.amount END)
      FROM public.student_fees f
     WHERE f.student_id = p_student_id AND f.business_id = public.current_business_id()
  ), 0) - COALESCE((
    SELECT SUM(a.amount) FROM public.student_payment_allocations a
     WHERE a.business_id = public.current_business_id()
       AND a.fee_id IN (SELECT id FROM public.student_fees WHERE student_id = p_student_id AND kind = 'charge')
  ), 0));
$$;
REVOKE ALL ON FUNCTION public.student_fee_outstanding(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_fee_outstanding(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.student_advance_available(p_student_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT GREATEST(0, COALESCE((
    SELECT SUM(p.advance_amount - p.applied_amount) FROM public.student_payments p
     WHERE p.student_id = p_student_id AND p.business_id = public.current_business_id()
  ), 0));
$$;
REVOKE ALL ON FUNCTION public.student_advance_available(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.student_advance_available(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_student_fee(
  p_student_id uuid, p_description text, p_amount numeric,
  p_kind text DEFAULT 'charge', p_term text DEFAULT NULL,
  p_due_date date DEFAULT NULL, p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; v_id uuid; v_recv uuid; v_rev uuid; v_amt numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  PERFORM public.gl_ensure_school_accounts(v_biz);

  INSERT INTO public.student_fees(business_id, student_id, kind, term, description, amount, due_date, note, created_by)
  VALUES (v_biz, p_student_id, CASE WHEN p_kind = 'discount' THEN 'discount' ELSE 'charge' END,
          p_term, p_description, v_amt, p_due_date, p_note, auth.uid())
  RETURNING id INTO v_id;

  v_recv := public.gl_account(v_biz, '1110', 'Student fees receivable', 'asset');
  v_rev  := public.gl_account(v_biz, '4100', 'School fees income', 'revenue');

  IF p_kind = 'discount' THEN
    PERFORM public.gl_post(v_biz, COALESCE(p_due_date, now()::date),
      'School fee discount: ' || p_description, 'student_fee', v_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_rev, 'debit', v_amt, 'credit', 0),
        jsonb_build_object('account_id', v_recv, 'debit', 0, 'credit', v_amt)),
      'post:student_fee', jsonb_build_object('student_id', p_student_id, 'kind', 'discount', 'amount', v_amt));
  ELSE
    PERFORM public.gl_post(v_biz, COALESCE(p_due_date, now()::date),
      'School fees: ' || p_description, 'student_fee', v_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_recv, 'debit', v_amt, 'credit', 0),
        jsonb_build_object('account_id', v_rev, 'debit', 0, 'credit', v_amt)),
      'post:student_fee', jsonb_build_object('student_id', p_student_id, 'kind', 'charge', 'amount', v_amt));
  END IF;

  PERFORM public.write_audit(v_biz, 'student_fee', v_id, 'create', NULL,
    jsonb_build_object('student_id', p_student_id, 'amount', v_amt, 'kind', p_kind), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_student_fee(uuid, text, numeric, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_student_fee(uuid, text, numeric, text, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_student_payment(
  p_student_id uuid, p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_receipt_no text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; v_id uuid; v_cash uuid; v_recv uuid; v_adv uuid;
        v_amt numeric; v_date date; v_to_fees numeric; v_to_adv numeric;
        v_fee record; v_rem numeric; v_alloc numeric; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  v_date := COALESCE(p_paid_on, now()::date);
  PERFORM public.gl_ensure_school_accounts(v_biz);

  v_to_fees := least(v_amt, public.student_fee_outstanding(p_student_id));
  v_to_adv := v_amt - v_to_fees;

  INSERT INTO public.student_payments(
    business_id, student_id, amount, method, payment_account_id, receipt_no, note, paid_on, created_by, advance_amount)
  VALUES (v_biz, p_student_id, v_amt, COALESCE(p_method, 'cash'), p_payment_account_id,
          p_receipt_no, p_note, v_date, auth.uid(), v_to_adv)
  RETURNING id INTO v_id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_recv := public.gl_account(v_biz, '1110', 'Student fees receivable', 'asset');
  v_adv  := public.gl_account(v_biz, '2300', 'Student fees paid in advance', 'liability');

  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0));
  IF v_to_fees > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_recv, 'debit', 0, 'credit', v_to_fees));
  END IF;
  IF v_to_adv > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_adv, 'debit', 0, 'credit', v_to_adv));
  END IF;

  PERFORM public.gl_post(v_biz, v_date, 'School fees received', 'student_payment', v_id, v_lines,
    'post:student_payment', jsonb_build_object('student_id', p_student_id, 'to_fees', v_to_fees, 'to_advance', v_to_adv));

  v_rem := v_to_fees;
  FOR v_fee IN
    SELECT f.id, GREATEST(0, f.amount - COALESCE((
      SELECT SUM(a.amount) FROM public.student_payment_allocations a WHERE a.fee_id = f.id), 0)) AS open_amount
      FROM public.student_fees f
     WHERE f.student_id = p_student_id AND f.business_id = v_biz AND f.kind = 'charge'
     ORDER BY f.created_at, f.id
  LOOP
    EXIT WHEN v_rem <= 0 OR v_fee.open_amount <= 0;
    v_alloc := least(v_rem, v_fee.open_amount);
    INSERT INTO public.student_payment_allocations(business_id, payment_id, fee_id, amount)
    VALUES (v_biz, v_id, v_fee.id, v_alloc);
    v_rem := v_rem - v_alloc;
  END LOOP;

  PERFORM public.write_audit(v_biz, 'student_payment', v_id, 'create', NULL,
    jsonb_build_object('student_id', p_student_id, 'amount', v_amt, 'to_fees', v_to_fees,
                       'to_advance', v_to_adv, 'method', p_method, 'receipt_no', p_receipt_no), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_student_payment(uuid, numeric, public.payment_method, uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_student_payment(uuid, numeric, public.payment_method, uuid, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_student_advance(
  p_student_id uuid, p_amount numeric, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; v_id uuid; v_recv uuid; v_adv uuid; v_amt numeric;
        v_avail numeric; v_open numeric; v_apply numeric; v_rem numeric;
        v_fee record; v_pay record; v_alloc numeric; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  PERFORM public.gl_ensure_school_accounts(v_biz);

  v_avail := public.student_advance_available(p_student_id);
  v_open := public.student_fee_outstanding(p_student_id);
  v_apply := least(v_amt, v_avail, v_open);
  IF v_apply <= 0 THEN RAISE EXCEPTION 'No advance balance or outstanding fee to apply'; END IF;

  v_id := gen_random_uuid();
  v_recv := public.gl_account(v_biz, '1110', 'Student fees receivable', 'asset');
  v_adv  := public.gl_account(v_biz, '2300', 'Student fees paid in advance', 'liability');
  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_adv, 'debit', v_apply, 'credit', 0),
    jsonb_build_object('account_id', v_recv, 'debit', 0, 'credit', v_apply));

  PERFORM public.gl_post(v_biz, current_date, 'Applied student fee advance',
    'student_advance_application', v_id, v_lines, 'post:student_advance_application',
    jsonb_build_object('student_id', p_student_id, 'amount', v_apply));

  v_rem := v_apply;
  FOR v_fee IN
    SELECT f.id, GREATEST(0, f.amount - COALESCE((
      SELECT SUM(a.amount) FROM public.student_payment_allocations a WHERE a.fee_id = f.id), 0)) AS open_amount
      FROM public.student_fees f
     WHERE f.student_id = p_student_id AND f.business_id = v_biz AND f.kind = 'charge'
     ORDER BY f.created_at, f.id
  LOOP
    EXIT WHEN v_rem <= 0 OR v_fee.open_amount <= 0;
    v_alloc := least(v_rem, v_fee.open_amount);
    INSERT INTO public.student_payment_allocations(business_id, payment_id, fee_id, amount)
    SELECT v_biz, p.id, v_fee.id, v_alloc
      FROM public.student_payments p
     WHERE p.student_id = p_student_id AND p.business_id = v_biz
       AND p.advance_amount - p.applied_amount > 0
     ORDER BY p.paid_on, p.created_at LIMIT 1;
    UPDATE public.student_payments p
       SET applied_amount = p.applied_amount + v_alloc
     WHERE p.id = (SELECT p2.id FROM public.student_payments p2
                    WHERE p2.student_id = p_student_id AND p2.business_id = v_biz
                      AND p2.advance_amount - p2.applied_amount > 0
                    ORDER BY p2.paid_on, p2.created_at LIMIT 1);
    v_rem := v_rem - v_alloc;
  END LOOP;

  PERFORM public.write_audit(v_biz, 'student_advance_application', v_id, 'applied', NULL,
    jsonb_build_object('student_id', p_student_id, 'amount', v_apply), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.apply_student_advance(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_student_advance(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_correct_journal(
  p_entry_id uuid, p_lines jsonb, p_memo text, p_reason text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; v_orig record; v_existing uuid; v_new uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO v_orig FROM public.journal_entries WHERE id = p_entry_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal entry not found'; END IF;
  IF v_orig.reverses_entry_id IS NOT NULL THEN RAISE EXCEPTION 'Cannot correct a reversal entry directly'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_entry_id::text, 0));

  SELECT id INTO v_existing FROM public.journal_entries
   WHERE business_id = v_biz AND source_type = 'correction' AND source_id = p_entry_id
     AND reversed_at IS NULL AND reverses_entry_id IS NULL LIMIT 1;
  IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;

  PERFORM private.gl_reverse_internal(v_biz, v_orig.source_type, v_orig.source_id,
    'Corrected: ' || v_orig.memo, p_reason);
  PERFORM public.write_audit(v_biz, 'journal_entry', v_orig.source_id, 'corrected',
    jsonb_build_object('replaced_entry_id', p_entry_id, 'memo', v_orig.memo),
    jsonb_build_object('lines', p_lines, 'memo', p_memo), p_reason);

  v_new := public.gl_post(v_biz, current_date, COALESCE(NULLIF(btrim(p_memo), ''), 'Correction: ' || v_orig.memo),
    'correction', p_entry_id, p_lines, 'post:correction',
    jsonb_build_object('replaces_entry_id', p_entry_id, 'reason', p_reason));
  RETURN v_new;
END $$;
REVOKE ALL ON FUNCTION public.finance_correct_journal(uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_correct_journal(uuid, jsonb, text, text) TO authenticated;
