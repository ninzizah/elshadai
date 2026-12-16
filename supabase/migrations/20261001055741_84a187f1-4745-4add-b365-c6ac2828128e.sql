ALTER TABLE public.payroll_runs DROP CONSTRAINT payroll_runs_business_id_period_month_key;
ALTER TABLE public.payroll_runs
  ADD COLUMN corrects_run_id uuid REFERENCES public.payroll_runs(id),
  ADD COLUMN already_paid numeric NOT NULL DEFAULT 0,
  ADD COLUMN corrected_at timestamptz, ADD COLUMN corrected_by uuid, ADD COLUMN corrected_reason text;
CREATE UNIQUE INDEX payroll_runs_one_live_per_month ON public.payroll_runs(business_id, period_month) WHERE status <> 'corrected';

CREATE TABLE public.payroll_advance_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  advance_id uuid NOT NULL REFERENCES public.staff_advances(id),
  amount numeric NOT NULL,
  reversed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.payroll_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  original_run_id uuid NOT NULL REFERENCES public.payroll_runs(id),
  new_run_id uuid NOT NULL REFERENCES public.payroll_runs(id),
  reason text NOT NULL,
  changes jsonb NOT NULL DEFAULT '[]',
  original_amount numeric NOT NULL,
  corrected_amount numeric,
  difference numeric,
  original_was_paid boolean NOT NULL DEFAULT false,
  corrected_by uuid DEFAULT auth.uid(),
  corrected_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid, approved_at timestamptz
);
GRANT SELECT ON public.payroll_advance_applications, public.payroll_corrections TO authenticated;
GRANT ALL ON public.payroll_advance_applications, public.payroll_corrections TO service_role;
ALTER TABLE public.payroll_advance_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_corrections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "school managers read advance applications" ON public.payroll_advance_applications FOR SELECT TO authenticated
  USING (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers read payroll corrections" ON public.payroll_corrections FOR SELECT TO authenticated
  USING (business_id = current_business_id() AND is_manager());
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['payroll_advance_applications','payroll_corrections'] LOOP
    EXECUTE format('CREATE POLICY "Org type gate" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.org_type_of(business_id) = ''school''::org_type) WITH CHECK (private.org_type_of(business_id) = ''school''::org_type)', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''school'')', t);
  END LOOP;
END $$;

-- Approval now records which advances were repaid, and fills in correction approval.
CREATE OR REPLACE FUNCTION public.set_payroll_status(p_run uuid, p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; r record; l record; v_left numeric; a record; v_take numeric;
  v_sal uuid; v_pay uuid; v_adv uuid; v_ded uuid; v_lines jsonb;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll not found'; END IF;

  IF p_status = 'review' AND r.status = 'draft' THEN
    UPDATE public.payroll_runs SET status = 'review' WHERE id = p_run;
  ELSIF p_status = 'draft' AND r.status = 'review' THEN
    UPDATE public.payroll_runs SET status = 'draft' WHERE id = p_run;
  ELSIF p_status = 'approved' AND r.status = 'review' THEN
    FOR l IN SELECT * FROM public.payroll_lines WHERE run_id = p_run AND advance_repayment > 0 LOOP
      v_left := l.advance_repayment;
      FOR a IN SELECT * FROM public.staff_advances WHERE staff_id = l.staff_id AND status = 'paid' ORDER BY advance_date, created_at FOR UPDATE LOOP
        EXIT WHEN v_left <= 0;
        v_take := least(v_left, a.amount - a.repaid_amount);
        UPDATE public.staff_advances SET repaid_amount = repaid_amount + v_take,
          status = CASE WHEN repaid_amount + v_take >= amount THEN 'repaid' ELSE status END WHERE id = a.id;
        INSERT INTO public.payroll_advance_applications(business_id, run_id, advance_id, amount) VALUES (v_biz, p_run, a.id, v_take);
        v_left := v_left - v_take;
      END LOOP;
      IF v_left > 0.009 THEN RAISE EXCEPTION 'Advance repayment is more than the amount owed by a staff member'; END IF;
    END LOOP;
    v_sal := public.gl_account(v_biz, '6200', 'Salaries', 'expense');
    v_pay := public.gl_account(v_biz, '2100', 'Salaries owed to staff', 'liability');
    v_adv := public.gl_account(v_biz, '1150', 'Staff advances', 'asset');
    v_ded := public.gl_account(v_biz, '2110', 'Salary deductions to remit', 'liability');
    v_lines := jsonb_build_array(jsonb_build_object('account_id', v_sal, 'debit', r.total_gross, 'credit', 0));
    IF r.total_net > 0 THEN v_lines := v_lines || jsonb_build_object('account_id', v_pay, 'debit', 0, 'credit', r.total_net); END IF;
    IF r.total_advances > 0 THEN v_lines := v_lines || jsonb_build_object('account_id', v_adv, 'debit', 0, 'credit', r.total_advances); END IF;
    IF r.total_deductions > 0 THEN v_lines := v_lines || jsonb_build_object('account_id', v_ded, 'debit', 0, 'credit', r.total_deductions); END IF;
    IF r.total_gross > 0 THEN
      PERFORM public.gl_post(v_biz, (r.period_month + interval '1 month' - interval '1 day')::date,
        'Payroll ' || to_char(r.period_month, 'YYYY-MM') || CASE WHEN r.corrects_run_id IS NOT NULL THEN ' (corrected)' ELSE '' END,
        'payroll', p_run, v_lines);
    END IF;
    UPDATE public.payroll_runs SET status = 'approved', approved_at = now(), approved_by = auth.uid() WHERE id = p_run;
    UPDATE public.payroll_corrections SET approved_by = auth.uid(), approved_at = now(),
      corrected_amount = r.total_gross, difference = r.total_gross - original_amount
     WHERE new_run_id = p_run;
  ELSE
    RAISE EXCEPTION 'This step is not allowed from the current status';
  END IF;
  PERFORM public.write_audit(v_biz, 'payroll', p_run, p_status, jsonb_build_object('status', r.status), jsonb_build_object('status', p_status), NULL);
END $$;

-- Pays only what is still owed after any amount already paid on a corrected payroll.
CREATE OR REPLACE FUNCTION public.pay_payroll(p_run uuid, p_method payment_method DEFAULT 'bank', p_payment_account_id uuid DEFAULT NULL, p_paid_on date DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; r record; v_cash uuid; v_pay uuid; v_date date; v_due numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND OR r.status <> 'approved' THEN RAISE EXCEPTION 'Approve the payroll before paying it'; END IF;
  v_date := COALESCE(p_paid_on, CURRENT_DATE);
  v_due := round(r.total_net - r.already_paid, 2);
  IF v_due > 0 THEN
    v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text,'bank'), false);
    v_pay := public.gl_account(v_biz, '2100', 'Salaries owed to staff', 'liability');
    PERFORM public.gl_post(v_biz, v_date, 'Salaries paid ' || to_char(r.period_month, 'YYYY-MM'), 'payroll_payment', p_run,
      jsonb_build_array(jsonb_build_object('account_id', v_pay, 'debit', v_due, 'credit', 0),
                        jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_due)));
  END IF;
  UPDATE public.payroll_runs SET status = 'paid', paid_on = v_date, payment_method = p_method, payment_account_id = p_payment_account_id WHERE id = p_run;
  PERFORM public.write_audit(v_biz, 'payroll', p_run, 'paid', NULL, jsonb_build_object('amount', greatest(v_due,0), 'method', p_method), NULL);
END $$;

CREATE OR REPLACE FUNCTION public.correct_payroll(p_run uuid, p_reason text, p_lines jsonb DEFAULT '[]') RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; r record; v_new uuid; l record; c jsonb; x record; v_changes jsonb := '[]'; v_paid numeric := 0;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF COALESCE(btrim(p_reason),'') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND OR r.status NOT IN ('approved','paid') THEN RAISE EXCEPTION 'Only approved or paid payrolls are corrected this way'; END IF;

  -- 1. Reverse the salary cost / amounts owed. Cash already paid stays paid and is carried to the new payroll.
  PERFORM public.gl_reverse(v_biz, 'payroll', p_run, 'Reversal: payroll ' || to_char(r.period_month,'YYYY-MM'), p_reason);
  IF r.status = 'paid' THEN v_paid := round(r.total_net - r.already_paid, 2) + r.already_paid; ELSE v_paid := r.already_paid; END IF;
  IF r.status = 'paid' THEN v_paid := greatest(r.total_net, r.already_paid); END IF;

  -- 2. Give back advance repayments this payroll took.
  FOR x IN SELECT * FROM public.payroll_advance_applications WHERE run_id = p_run AND reversed_at IS NULL LOOP
    UPDATE public.staff_advances SET repaid_amount = greatest(repaid_amount - x.amount, 0), status = 'paid' WHERE id = x.advance_id;
    UPDATE public.payroll_advance_applications SET reversed_at = now() WHERE id = x.id;
  END LOOP;

  -- 3. Preserve the original, marked as corrected.
  UPDATE public.payroll_runs SET status = 'corrected', corrected_at = now(), corrected_by = auth.uid(), corrected_reason = p_reason WHERE id = p_run;

  -- 4. New corrected payroll, waiting for review and approval.
  INSERT INTO public.payroll_runs (business_id, period_month, status, corrects_run_id, already_paid, note)
  VALUES (v_biz, r.period_month, 'review', p_run, v_paid, p_reason) RETURNING id INTO v_new;
  FOR l IN SELECT * FROM public.payroll_lines WHERE run_id = p_run LOOP
    SELECT e INTO c FROM jsonb_array_elements(COALESCE(p_lines,'[]')) e WHERE e->>'staff_id' = l.staff_id::text LIMIT 1;
    INSERT INTO public.payroll_lines (business_id, run_id, staff_id, basic_salary, allowances, adjustments, deductions, advance_repayment)
    VALUES (v_biz, v_new, l.staff_id,
      COALESCE((c->>'basic_salary')::numeric, l.basic_salary),
      COALESCE((c->>'allowances')::numeric, l.allowances),
      COALESCE((c->>'adjustments')::numeric, l.adjustments),
      COALESCE((c->>'deductions')::numeric, l.deductions),
      COALESCE((c->>'advance_repayment')::numeric, l.advance_repayment));
    IF c IS NOT NULL THEN
      v_changes := v_changes || jsonb_build_object('staff_id', l.staff_id,
        'before', jsonb_build_object('basic_salary', l.basic_salary, 'allowances', l.allowances, 'adjustments', l.adjustments, 'deductions', l.deductions, 'advance_repayment', l.advance_repayment, 'net', l.net),
        'after', c);
    END IF;
  END LOOP;
  INSERT INTO public.payroll_corrections (business_id, original_run_id, new_run_id, reason, changes, original_amount, original_was_paid)
  VALUES (v_biz, p_run, v_new, p_reason, v_changes, r.total_gross, r.status = 'paid');
  PERFORM public.write_audit(v_biz, 'payroll', p_run, 'corrected', jsonb_build_object('status', r.status, 'gross', r.total_gross, 'net', r.total_net),
    jsonb_build_object('new_payroll', v_new, 'changes', v_changes), p_reason);
  RETURN v_new;
END $$;
REVOKE EXECUTE ON FUNCTION public.correct_payroll(uuid,text,jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.correct_payroll(uuid,text,jsonb) TO authenticated;