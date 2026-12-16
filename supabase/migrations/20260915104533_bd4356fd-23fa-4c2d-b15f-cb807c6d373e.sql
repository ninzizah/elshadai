-- Cost account used by construction projects
CREATE OR REPLACE FUNCTION public.construction_cost_account(p_business_id uuid)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.gl_account(p_business_id, '6100', 'Construction project costs', 'expense');
$$;
REVOKE ALL ON FUNCTION public.construction_cost_account(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.construction_cost_account(uuid) TO authenticated;

-- 1. Supplier purchase ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_construction_purchase(
  p_project_id uuid,
  p_description text,
  p_quantity numeric DEFAULT 1,
  p_unit_price numeric DEFAULT 0,
  p_unit text DEFAULT NULL,
  p_material_id uuid DEFAULT NULL,
  p_supplier_id uuid DEFAULT NULL,
  p_amount_paid numeric DEFAULT 0,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_purchase_date date DEFAULT NULL,
  p_receipt_url text DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; v_id uuid; v_qty numeric; v_price numeric; v_amt numeric; v_paid numeric;
        v_date date; v_cost uuid; v_cash uuid; v_pay uuid; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.construction_projects WHERE id = p_project_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Project not found';
  END IF;
  v_qty := round(abs(COALESCE(p_quantity, 1)), 3);
  v_price := round(abs(COALESCE(p_unit_price, 0)), 2);
  v_amt := round(v_qty * v_price, 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  v_paid := least(round(abs(COALESCE(p_amount_paid, 0)), 2), v_amt);
  v_date := COALESCE(p_purchase_date, current_date);

  INSERT INTO public.construction_purchases(
    business_id, project_id, supplier_id, supplier_name, material_id, description,
    quantity, unit, unit_price, amount, amount_paid, method, payment_account_id,
    purchase_date, receipt_url, note, created_by)
  VALUES (v_biz, p_project_id, p_supplier_id,
    (SELECT name FROM public.construction_suppliers WHERE id = p_supplier_id),
    p_material_id, p_description, v_qty,
    COALESCE(p_unit, (SELECT unit FROM public.construction_materials WHERE id = p_material_id)),
    v_price, v_amt, v_paid, COALESCE(p_method, 'cash'), p_payment_account_id,
    v_date, p_receipt_url, p_note, auth.uid())
  RETURNING id INTO v_id;

  v_cost := public.construction_cost_account(v_biz);
  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_cost, 'debit', v_amt, 'credit', 0));
  IF v_paid > 0 THEN
    v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_paid));
  END IF;
  IF v_amt - v_paid > 0 THEN
    v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_pay, 'debit', 0, 'credit', v_amt - v_paid));
  END IF;
  PERFORM public.gl_post(v_biz, v_date, 'Project purchase: ' || p_description, 'construction_purchase', v_id, v_lines);
  PERFORM public.write_audit(v_biz, 'construction_purchase', v_id, 'create', NULL,
    jsonb_build_object('amount', v_amt, 'paid', v_paid, 'project', p_project_id), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_construction_purchase(uuid,text,numeric,numeric,text,uuid,uuid,numeric,public.payment_method,uuid,date,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_construction_purchase(uuid,text,numeric,numeric,text,uuid,uuid,numeric,public.payment_method,uuid,date,text,text) TO authenticated;

-- 2. Supplier payment -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_construction_supplier_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; r record; v_amt numeric; v_date date; v_cash uuid; v_pay uuid; v_id uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.construction_purchases WHERE id = p_purchase_id AND business_id = v_biz AND voided_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  v_amt := least(round(abs(COALESCE(p_amount, 0)), 2), round(r.amount - r.amount_paid, 2));
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nothing left to pay'; END IF;
  v_date := COALESCE(p_paid_on, current_date);

  INSERT INTO public.construction_supplier_payments(business_id, purchase_id, amount, method, payment_account_id, paid_on, note, created_by)
  VALUES (v_biz, r.id, v_amt, COALESCE(p_method, 'cash'), p_payment_account_id, v_date, p_note, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.construction_purchases SET amount_paid = amount_paid + v_amt WHERE id = r.id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
  PERFORM public.gl_post(v_biz, v_date, 'Supplier paid: ' || r.description, 'construction_supplier_payment', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pay, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt)));
  PERFORM public.write_audit(v_biz, 'construction_purchase', r.id, 'payment', NULL,
    jsonb_build_object('amount', v_amt, 'method', p_method), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_construction_supplier_payment(uuid,numeric,public.payment_method,uuid,date,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_construction_supplier_payment(uuid,numeric,public.payment_method,uuid,date,text) TO authenticated;

-- 3. Project expense --------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_construction_expense(
  p_project_id uuid,
  p_description text,
  p_amount numeric,
  p_category text DEFAULT 'other',
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_spent_on date DEFAULT NULL,
  p_payee text DEFAULT NULL,
  p_receipt_url text DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; v_id uuid; v_amt numeric; v_date date; v_cost uuid; v_cash uuid; v_pay uuid; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.construction_projects WHERE id = p_project_id AND business_id = v_biz) THEN
    RAISE EXCEPTION 'Project not found';
  END IF;
  v_amt := round(abs(COALESCE(p_amount, 0)), 2);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Amount must be greater than zero'; END IF;
  v_date := COALESCE(p_spent_on, current_date);

  INSERT INTO public.construction_expenses(business_id, project_id, category, description, amount,
    spent_on, method, payment_account_id, payee, receipt_url, note, created_by)
  VALUES (v_biz, p_project_id, COALESCE(p_category, 'other'), p_description, v_amt,
    v_date, COALESCE(p_method, 'cash'), p_payment_account_id, p_payee, p_receipt_url, p_note, auth.uid())
  RETURNING id INTO v_id;

  v_cost := public.construction_cost_account(v_biz);
  v_lines := jsonb_build_array(jsonb_build_object('account_id', v_cost, 'debit', v_amt, 'credit', 0));
  IF COALESCE(p_method, 'cash') = 'credit' THEN
    v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_pay, 'debit', 0, 'credit', v_amt));
  ELSE
    v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt));
  END IF;
  PERFORM public.gl_post(v_biz, v_date, 'Project expense: ' || p_description, 'construction_expense', v_id, v_lines);
  PERFORM public.write_audit(v_biz, 'construction_expense', v_id, 'create', NULL,
    jsonb_build_object('amount', v_amt, 'project', p_project_id), p_note);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_construction_expense(uuid,text,numeric,text,public.payment_method,uuid,date,text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_construction_expense(uuid,text,numeric,text,public.payment_method,uuid,date,text,text,text) TO authenticated;

-- 4. Attendance: hours and labour cost are worked out by the system ---------
CREATE OR REPLACE FUNCTION public.record_construction_attendance(
  p_worker_id uuid,
  p_work_date date DEFAULT NULL,
  p_arrival time DEFAULT NULL,
  p_departure time DEFAULT NULL,
  p_status public.attendance_status DEFAULT 'present',
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; w record; v_date date; v_hours numeric := 0; v_cost numeric := 0; v_id uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO w FROM public.construction_workers WHERE id = p_worker_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Worker not found'; END IF;
  v_date := COALESCE(p_work_date, current_date);

  IF p_arrival IS NOT NULL AND p_departure IS NOT NULL THEN
    v_hours := round(GREATEST(EXTRACT(EPOCH FROM (p_departure - p_arrival)) / 3600.0, 0)::numeric, 2);
  END IF;
  IF p_status IN ('present','late') THEN
    IF v_hours > 0 THEN
      v_cost := round(COALESCE(w.daily_rate, 0) * LEAST(v_hours / 8.0, 1.0), 2);
    ELSE
      v_cost := round(COALESCE(w.daily_rate, 0), 2);
    END IF;
  END IF;

  INSERT INTO public.construction_attendance(business_id, project_id, worker_id, work_date,
    arrival_time, departure_time, status, hours_worked, labor_cost, note, created_by)
  VALUES (v_biz, w.project_id, w.id, v_date, p_arrival, p_departure,
    COALESCE(p_status, 'present'), v_hours, v_cost, p_note, auth.uid())
  ON CONFLICT (worker_id, work_date) DO UPDATE
    SET arrival_time = EXCLUDED.arrival_time, departure_time = EXCLUDED.departure_time,
        status = EXCLUDED.status, hours_worked = EXCLUDED.hours_worked,
        labor_cost = EXCLUDED.labor_cost, note = EXCLUDED.note, updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.record_construction_attendance(uuid,date,time,time,public.attendance_status,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_construction_attendance(uuid,date,time,time,public.attendance_status,text) TO authenticated;

-- 5. Overall progress -------------------------------------------------------
CREATE OR REPLACE FUNCTION public.construction_progress(p_project_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(round(SUM(progress_pct * GREATEST(weight, 0)) / NULLIF(SUM(GREATEST(weight, 0)), 0), 1), 0)
  FROM public.construction_stages
  WHERE project_id = p_project_id
    AND business_id = public.current_business_id();
$$;
REVOKE ALL ON FUNCTION public.construction_progress(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.construction_progress(uuid) TO authenticated;

-- 6. Complete project report ------------------------------------------------
CREATE OR REPLACE FUNCTION public.construction_project_report(p_project_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; p record; v jsonb;
        v_spent numeric; v_purch numeric; v_exp numeric; v_labor numeric; v_owed numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO p FROM public.construction_projects WHERE id = p_project_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found'; END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_purch FROM public.construction_purchases
   WHERE project_id = p.id AND voided_at IS NULL;
  SELECT COALESCE(SUM(amount), 0) INTO v_exp FROM public.construction_expenses
   WHERE project_id = p.id AND voided_at IS NULL;
  SELECT COALESCE(SUM(labor_cost), 0) INTO v_labor FROM public.construction_attendance
   WHERE project_id = p.id;
  SELECT COALESCE(SUM(amount - amount_paid), 0) INTO v_owed FROM public.construction_purchases
   WHERE project_id = p.id AND voided_at IS NULL;
  v_spent := v_purch + v_exp;

  v := jsonb_build_object(
    'project', to_jsonb(p),
    'progress', public.construction_progress(p.id),
    'finance', jsonb_build_object(
      'budget', p.budget,
      'purchases', v_purch,
      'expenses', v_exp,
      'labor_cost', v_labor,
      'spent', v_spent,
      'remaining', p.budget - v_spent,
      'utilisation', CASE WHEN p.budget > 0 THEN round(v_spent / p.budget * 100, 1) ELSE NULL END,
      'owed_to_suppliers', v_owed),
    'stages', COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sort_order)
        FROM public.construction_stages s WHERE s.project_id = p.id), '[]'::jsonb),
    'materials', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', m.id, 'name', m.name, 'unit', m.unit, 'min_qty', m.min_qty,
          'purchased', COALESCE((SELECT SUM(quantity) FROM public.construction_purchases cp
                                  WHERE cp.material_id = m.id AND cp.voided_at IS NULL), 0),
          'used', COALESCE((SELECT SUM(quantity) FROM public.construction_material_usage u
                             WHERE u.material_id = m.id AND u.voided_at IS NULL), 0),
          'cost', COALESCE((SELECT SUM(amount) FROM public.construction_purchases cp
                             WHERE cp.material_id = m.id AND cp.voided_at IS NULL), 0))
        ORDER BY m.name) FROM public.construction_materials m WHERE m.project_id = p.id), '[]'::jsonb),
    'workers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', w.id, 'full_name', w.full_name, 'job_role', w.job_role, 'daily_rate', w.daily_rate,
          'days', COALESCE((SELECT COUNT(*) FROM public.construction_attendance a
                             WHERE a.worker_id = w.id AND a.status IN ('present','late')), 0),
          'hours', COALESCE((SELECT SUM(hours_worked) FROM public.construction_attendance a WHERE a.worker_id = w.id), 0),
          'cost', COALESCE((SELECT SUM(labor_cost) FROM public.construction_attendance a WHERE a.worker_id = w.id), 0))
        ORDER BY w.full_name) FROM public.construction_workers w WHERE w.project_id = p.id), '[]'::jsonb),
    'expenses_by_category', COALESCE((SELECT jsonb_object_agg(category, total) FROM (
          SELECT category, SUM(amount) AS total FROM public.construction_expenses
           WHERE project_id = p.id AND voided_at IS NULL GROUP BY category) x), '{}'::jsonb),
    'suppliers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'supplier_id', cp.supplier_id, 'name', COALESCE(cp.supplier_name, 'Unknown'),
          'purchases', SUM(cp.amount), 'paid', SUM(cp.amount_paid),
          'outstanding', SUM(cp.amount - cp.amount_paid), 'count', COUNT(*)))
        FROM public.construction_purchases cp
        WHERE cp.project_id = p.id AND cp.voided_at IS NULL
        GROUP BY cp.supplier_id, cp.supplier_name), '[]'::jsonb),
    'evidence_count', (SELECT COUNT(*) FROM public.construction_evidence e WHERE e.project_id = p.id),
    'activity', COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.activity_date DESC)
        FROM public.construction_activity a WHERE a.project_id = p.id), '[]'::jsonb),
    'generated_at', now());
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.construction_project_report(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.construction_project_report(uuid) TO authenticated;

-- 7. Corrections for construction money records -----------------------------
CREATE OR REPLACE FUNCTION public.void_transaction(p_kind text, p_id uuid, p_reason text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_biz uuid; v_entry uuid; v_amount numeric; v_parent uuid; v_memo text; v_ok boolean;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF COALESCE(btrim(p_reason),'') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  IF p_kind = 'expense' THEN
    UPDATE public.expenses SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'student_fee' THEN
    UPDATE public.student_fees SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'student_payment' THEN
    UPDATE public.student_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'school_purchase' THEN
    SELECT EXISTS (SELECT 1 FROM public.school_purchase_payments sp WHERE sp.purchase_id = p_id AND sp.voided_at IS NULL) INTO v_ok;
    IF v_ok THEN RAISE EXCEPTION 'Correct the payments on this purchase first'; END IF;
    UPDATE public.school_purchases SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason, amount_paid = 0
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'school_purchase_payment' THEN
    UPDATE public.school_purchase_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount, purchase_id INTO v_amount, v_parent;
    IF v_amount IS NOT NULL THEN
      UPDATE public.school_purchases SET amount_paid = greatest(COALESCE(amount_paid,0) - v_amount, 0) WHERE id = v_parent;
    END IF;
  ELSIF p_kind = 'asset_payment' THEN
    UPDATE public.asset_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount, asset_id INTO v_amount, v_parent;
    IF v_amount IS NOT NULL THEN
      UPDATE public.assets SET amount_paid = greatest(COALESCE(amount_paid,0) - v_amount, 0) WHERE id = v_parent;
    END IF;
  ELSIF p_kind = 'construction_purchase' THEN
    SELECT EXISTS (SELECT 1 FROM public.construction_supplier_payments sp
                    WHERE sp.purchase_id = p_id AND sp.voided_at IS NULL) INTO v_ok;
    IF v_ok THEN RAISE EXCEPTION 'Correct the payments on this purchase first'; END IF;
    UPDATE public.construction_purchases SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason, amount_paid = 0
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'construction_supplier_payment' THEN
    UPDATE public.construction_supplier_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount, purchase_id INTO v_amount, v_parent;
    IF v_amount IS NOT NULL THEN
      UPDATE public.construction_purchases SET amount_paid = greatest(COALESCE(amount_paid,0) - v_amount, 0) WHERE id = v_parent;
    END IF;
  ELSIF p_kind = 'construction_expense' THEN
    UPDATE public.construction_expenses SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSE
    RAISE EXCEPTION 'This kind of record cannot be corrected';
  END IF;

  IF v_amount IS NULL THEN RAISE EXCEPTION 'Record not found, or already corrected'; END IF;

  v_memo := 'Correction: ' || p_kind;
  v_entry := public.gl_reverse(v_biz, p_kind, p_id, v_memo, p_reason);
  PERFORM public.write_audit(v_biz, p_kind, p_id, 'corrected', jsonb_build_object('amount', v_amount), NULL, p_reason);
  RETURN v_entry;
END $function$;