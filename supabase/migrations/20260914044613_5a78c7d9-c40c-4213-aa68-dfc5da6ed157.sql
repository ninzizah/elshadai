-- Charge a student (or record an authorized discount) and post the accounting entry.
CREATE OR REPLACE FUNCTION public.record_student_fee(
  p_student_id uuid,
  p_description text,
  p_amount numeric,
  p_kind text DEFAULT 'charge',
  p_term text DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_biz uuid; v_id uuid; v_recv uuid; v_rev uuid; v_amt numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;

  INSERT INTO public.student_fees(business_id, student_id, kind, term, description, amount, due_date, note, created_by)
  VALUES (v_biz, p_student_id, CASE WHEN p_kind = 'discount' THEN 'discount' ELSE 'charge' END,
          p_term, p_description, v_amt, p_due_date, p_note, auth.uid())
  RETURNING id INTO v_id;

  v_recv := public.gl_account(v_biz, '1100', 'Money customers owe us', 'asset');
  v_rev  := public.gl_account(v_biz, '4100', 'School fees income', 'revenue');

  IF p_kind = 'discount' THEN
    PERFORM public.gl_post(v_biz, COALESCE(p_due_date, now()::date), 'School fee discount: ' || p_description,
      'student_fee', v_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_rev, 'debit', v_amt, 'credit', 0),
        jsonb_build_object('account_id', v_recv, 'debit', 0, 'credit', v_amt)));
  ELSE
    PERFORM public.gl_post(v_biz, COALESCE(p_due_date, now()::date), 'School fees: ' || p_description,
      'student_fee', v_id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_recv, 'debit', v_amt, 'credit', 0),
        jsonb_build_object('account_id', v_rev, 'debit', 0, 'credit', v_amt)));
  END IF;

  PERFORM public.write_audit(v_biz, 'student_fee', v_id, 'create', NULL,
    jsonb_build_object('student_id', p_student_id, 'amount', v_amt, 'kind', p_kind), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_student_fee(uuid, text, numeric, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_student_fee(uuid, text, numeric, text, text, date, text) TO authenticated;

-- Receive money from a student / guardian.
CREATE OR REPLACE FUNCTION public.record_student_payment(
  p_student_id uuid,
  p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_receipt_no text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_biz uuid; v_id uuid; v_cash uuid; v_recv uuid; v_amt numeric; v_date date;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE id = p_student_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  v_date := COALESCE(p_paid_on, now()::date);

  INSERT INTO public.student_payments(business_id, student_id, amount, method, payment_account_id, receipt_no, note, paid_on, created_by)
  VALUES (v_biz, p_student_id, v_amt, COALESCE(p_method, 'cash'), p_payment_account_id, p_receipt_no, p_note, v_date, auth.uid())
  RETURNING id INTO v_id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_recv := public.gl_account(v_biz, '1100', 'Money customers owe us', 'asset');

  PERFORM public.gl_post(v_biz, v_date, 'School fees received', 'student_payment', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_recv, 'debit', 0, 'credit', v_amt)));

  PERFORM public.write_audit(v_biz, 'student_payment', v_id, 'create', NULL,
    jsonb_build_object('student_id', p_student_id, 'amount', v_amt, 'method', p_method), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_student_payment(uuid, numeric, public.payment_method, uuid, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_student_payment(uuid, numeric, public.payment_method, uuid, date, text, text) TO authenticated;

-- Record something the school bought, paid fully, partly, or not at all.
CREATE OR REPLACE FUNCTION public.record_school_purchase(
  p_description text,
  p_amount numeric,
  p_amount_paid numeric DEFAULT 0,
  p_supplier_id uuid DEFAULT NULL,
  p_supplier_name text DEFAULT NULL,
  p_category_name text DEFAULT NULL,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_purchase_date date DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_biz uuid; v_id uuid; v_exp uuid; v_cash uuid; v_pay uuid;
        v_amt numeric; v_paid numeric; v_date date; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  v_paid := least(round(abs(COALESCE(p_amount_paid, 0)), 2), v_amt);
  v_date := COALESCE(p_purchase_date, now()::date);

  INSERT INTO public.school_purchases(business_id, supplier_id, supplier_name, description, category_name,
                                      amount, amount_paid, purchase_date, note, created_by)
  VALUES (v_biz, p_supplier_id,
          COALESCE(p_supplier_name, (SELECT name FROM public.school_suppliers WHERE id = p_supplier_id)),
          p_description, p_category_name, v_amt, v_paid, v_date, p_note, auth.uid())
  RETURNING id INTO v_id;

  v_exp := public.gl_account(v_biz, '6000', 'Running costs', 'expense');
  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_exp, 'debit', v_amt, 'credit', 0));
  IF v_paid > 0 THEN
    v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_paid));
  END IF;
  IF v_amt - v_paid > 0 THEN
    v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_pay, 'debit', 0, 'credit', v_amt - v_paid));
  END IF;

  PERFORM public.gl_post(v_biz, v_date, 'School purchase: ' || p_description, 'school_purchase', v_id, v_lines);
  PERFORM public.write_audit(v_biz, 'school_purchase', v_id, 'create', NULL,
    jsonb_build_object('amount', v_amt, 'paid', v_paid), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_school_purchase(text, numeric, numeric, uuid, text, text, public.payment_method, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_school_purchase(text, numeric, numeric, uuid, text, text, public.payment_method, uuid, date, text) TO authenticated;

-- Pay a supplier for an earlier purchase.
CREATE OR REPLACE FUNCTION public.record_school_supplier_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_biz uuid; r record; v_amt numeric; v_date date; v_cash uuid; v_pay uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.school_purchases WHERE id = p_purchase_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  v_amt := least(round(abs(COALESCE(p_amount, 0)), 2), r.amount - r.amount_paid);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nothing left to pay'; END IF;
  v_date := COALESCE(p_paid_on, now()::date);

  UPDATE public.school_purchases SET amount_paid = amount_paid + v_amt WHERE id = p_purchase_id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
  PERFORM public.gl_post(v_biz, v_date, 'Supplier paid: ' || r.description, 'school_purchase_payment', p_purchase_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pay, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt)));

  PERFORM public.write_audit(v_biz, 'school_purchase', p_purchase_id, 'payment', NULL,
    jsonb_build_object('amount', v_amt, 'method', p_method), p_note);
END $$;
REVOKE ALL ON FUNCTION public.record_school_supplier_payment(uuid, numeric, public.payment_method, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_school_supplier_payment(uuid, numeric, public.payment_method, uuid, date, text) TO authenticated;
