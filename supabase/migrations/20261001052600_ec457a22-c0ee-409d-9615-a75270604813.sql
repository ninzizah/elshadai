CREATE TABLE public.school_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  staff_code text,
  full_name text NOT NULL,
  position text,
  department text,
  employment_type text NOT NULL DEFAULT 'full_time',
  start_date date,
  basic_salary numeric NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
  allowances numeric NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  deductions numeric NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  payment_method payment_method NOT NULL DEFAULT 'bank',
  bank_name text,
  account_number text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  period_month date NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  total_gross numeric NOT NULL DEFAULT 0,
  total_deductions numeric NOT NULL DEFAULT 0,
  total_advances numeric NOT NULL DEFAULT 0,
  total_net numeric NOT NULL DEFAULT 0,
  approved_at timestamptz, approved_by uuid,
  paid_on date, payment_method payment_method, payment_account_id uuid REFERENCES public.payment_accounts(id),
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, period_month)
);
CREATE TABLE public.payroll_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.school_staff(id),
  basic_salary numeric NOT NULL DEFAULT 0,
  allowances numeric NOT NULL DEFAULT 0,
  adjustments numeric NOT NULL DEFAULT 0,
  gross numeric NOT NULL DEFAULT 0,
  deductions numeric NOT NULL DEFAULT 0,
  advance_repayment numeric NOT NULL DEFAULT 0,
  net numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, staff_id)
);
CREATE TABLE public.staff_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL REFERENCES public.school_staff(id),
  amount numeric NOT NULL CHECK (amount > 0),
  advance_date date NOT NULL DEFAULT CURRENT_DATE,
  reason text,
  repayment_method text NOT NULL DEFAULT 'payroll',
  installments integer NOT NULL DEFAULT 1 CHECK (installments >= 1),
  monthly_repayment numeric NOT NULL DEFAULT 0,
  repaid_amount numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft',
  requested_by uuid DEFAULT auth.uid(),
  approved_by uuid, approved_at timestamptz,
  paid_on date, payment_method payment_method, payment_account_id uuid REFERENCES public.payment_accounts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_staff, public.payroll_runs, public.payroll_lines, public.staff_advances TO authenticated;
GRANT ALL ON public.school_staff, public.payroll_runs, public.payroll_lines, public.staff_advances TO service_role;

ALTER TABLE public.school_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_advances ENABLE ROW LEVEL SECURITY;

CREATE POLICY "school managers manage staff" ON public.school_staff FOR ALL TO authenticated
  USING (business_id = current_business_id() AND is_manager()) WITH CHECK (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers read payroll" ON public.payroll_runs FOR SELECT TO authenticated
  USING (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers read payroll lines" ON public.payroll_lines FOR SELECT TO authenticated
  USING (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers edit draft lines" ON public.payroll_lines FOR UPDATE TO authenticated
  USING (business_id = current_business_id() AND is_manager()
         AND EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.id = run_id AND r.status = 'draft'))
  WITH CHECK (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers read advances" ON public.staff_advances FOR SELECT TO authenticated
  USING (business_id = current_business_id() AND is_manager());
CREATE POLICY "school managers create advances" ON public.staff_advances FOR INSERT TO authenticated
  WITH CHECK (business_id = current_business_id() AND is_manager() AND status IN ('draft','submitted') AND repaid_amount = 0);
CREATE POLICY "school managers edit draft advances" ON public.staff_advances FOR UPDATE TO authenticated
  USING (business_id = current_business_id() AND is_manager() AND status = 'draft')
  WITH CHECK (business_id = current_business_id() AND is_manager() AND status IN ('draft','submitted') AND repaid_amount = 0);
CREATE POLICY "school managers delete draft advances" ON public.staff_advances FOR DELETE TO authenticated
  USING (business_id = current_business_id() AND is_manager() AND status = 'draft');

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['school_staff','payroll_runs','payroll_lines','staff_advances'] LOOP
    EXECUTE format('CREATE POLICY "Org type gate" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.org_type_of(business_id) = ''school''::org_type) WITH CHECK (private.org_type_of(business_id) = ''school''::org_type)', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''school'')', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at()', t || '_updated_at', t);
  END LOOP;
END $$;
CREATE INDEX ON public.payroll_lines(run_id);
CREATE INDEX ON public.staff_advances(staff_id);

-- Recalculate line totals on every change
CREATE OR REPLACE FUNCTION public.tg_payroll_line_calc() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.allowances := greatest(COALESCE(NEW.allowances,0),0);
  NEW.deductions := greatest(COALESCE(NEW.deductions,0),0);
  NEW.advance_repayment := greatest(COALESCE(NEW.advance_repayment,0),0);
  NEW.gross := round(NEW.basic_salary + NEW.allowances + COALESCE(NEW.adjustments,0), 2);
  IF NEW.gross < 0 THEN RAISE EXCEPTION 'Gross salary cannot be negative'; END IF;
  NEW.net := round(NEW.gross - NEW.deductions - NEW.advance_repayment, 2);
  IF NEW.net < 0 THEN RAISE EXCEPTION 'Net salary cannot be negative'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payroll_line_calc BEFORE INSERT OR UPDATE ON public.payroll_lines FOR EACH ROW EXECUTE FUNCTION public.tg_payroll_line_calc();

CREATE OR REPLACE FUNCTION public.payroll_refresh_totals(p_run uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.payroll_runs r SET
    total_gross = COALESCE(s.g,0), total_deductions = COALESCE(s.d,0), total_advances = COALESCE(s.a,0), total_net = COALESCE(s.n,0)
  FROM (SELECT sum(gross) g, sum(deductions) d, sum(advance_repayment) a, sum(net) n FROM public.payroll_lines WHERE run_id = p_run) s
  WHERE r.id = p_run;
$$;
CREATE OR REPLACE FUNCTION public.tg_payroll_line_totals() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.payroll_refresh_totals(COALESCE(NEW.run_id, OLD.run_id)); RETURN NULL; END $$;
CREATE TRIGGER payroll_line_totals AFTER INSERT OR UPDATE OR DELETE ON public.payroll_lines FOR EACH ROW EXECUTE FUNCTION public.tg_payroll_line_totals();

CREATE OR REPLACE FUNCTION public.staff_advance_outstanding(p_staff uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(amount - repaid_amount),0) FROM public.staff_advances
   WHERE staff_id = p_staff AND status = 'paid' AND business_id = public.current_business_id();
$$;

CREATE OR REPLACE FUNCTION public.create_payroll(p_month date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; v_id uuid; v_month date; s record; v_rep numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() OR private.org_type_of(v_biz) <> 'school' THEN RAISE EXCEPTION 'Not allowed'; END IF;
  v_month := date_trunc('month', p_month)::date;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE business_id = v_biz AND period_month = v_month) THEN
    RAISE EXCEPTION 'A payroll already exists for this month';
  END IF;
  INSERT INTO public.payroll_runs (business_id, period_month) VALUES (v_biz, v_month) RETURNING id INTO v_id;
  FOR s IN SELECT * FROM public.school_staff WHERE business_id = v_biz AND status = 'active' ORDER BY full_name LOOP
    SELECT least(COALESCE(sum(CASE WHEN monthly_repayment > 0 THEN least(monthly_repayment, amount - repaid_amount) ELSE amount - repaid_amount END),0),
                 s.basic_salary + s.allowances - s.deductions)
      INTO v_rep FROM public.staff_advances
     WHERE staff_id = s.id AND status = 'paid' AND repayment_method = 'payroll';
    INSERT INTO public.payroll_lines (business_id, run_id, staff_id, basic_salary, allowances, deductions, advance_repayment)
    VALUES (v_biz, v_id, s.id, s.basic_salary, s.allowances, s.deductions, greatest(COALESCE(v_rep,0),0));
  END LOOP;
  PERFORM public.write_audit(v_biz, 'payroll', v_id, 'created', NULL, jsonb_build_object('month', v_month), NULL);
  RETURN v_id;
END $$;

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
    -- apply advance repayments, oldest first
    FOR l IN SELECT * FROM public.payroll_lines WHERE run_id = p_run AND advance_repayment > 0 LOOP
      v_left := l.advance_repayment;
      FOR a IN SELECT * FROM public.staff_advances WHERE staff_id = l.staff_id AND status = 'paid' ORDER BY advance_date, created_at FOR UPDATE LOOP
        EXIT WHEN v_left <= 0;
        v_take := least(v_left, a.amount - a.repaid_amount);
        UPDATE public.staff_advances SET repaid_amount = repaid_amount + v_take,
          status = CASE WHEN repaid_amount + v_take >= amount THEN 'repaid' ELSE status END WHERE id = a.id;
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
        'Payroll ' || to_char(r.period_month, 'YYYY-MM'), 'payroll', p_run, v_lines);
    END IF;
    UPDATE public.payroll_runs SET status = 'approved', approved_at = now(), approved_by = auth.uid() WHERE id = p_run;
  ELSE
    RAISE EXCEPTION 'This step is not allowed from the current status';
  END IF;
  PERFORM public.write_audit(v_biz, 'payroll', p_run, p_status, jsonb_build_object('status', r.status), jsonb_build_object('status', p_status), NULL);
END $$;

CREATE OR REPLACE FUNCTION public.pay_payroll(p_run uuid, p_method payment_method DEFAULT 'bank', p_payment_account_id uuid DEFAULT NULL, p_paid_on date DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; r record; v_cash uuid; v_pay uuid; v_date date;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND OR r.status <> 'approved' THEN RAISE EXCEPTION 'Approve the payroll before paying it'; END IF;
  v_date := COALESCE(p_paid_on, CURRENT_DATE);
  IF r.total_net > 0 THEN
    v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text,'bank'), false);
    v_pay := public.gl_account(v_biz, '2100', 'Salaries owed to staff', 'liability');
    PERFORM public.gl_post(v_biz, v_date, 'Salaries paid ' || to_char(r.period_month, 'YYYY-MM'), 'payroll_payment', p_run,
      jsonb_build_array(jsonb_build_object('account_id', v_pay, 'debit', r.total_net, 'credit', 0),
                        jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', r.total_net)));
  END IF;
  UPDATE public.payroll_runs SET status = 'paid', paid_on = v_date, payment_method = p_method, payment_account_id = p_payment_account_id WHERE id = p_run;
  PERFORM public.write_audit(v_biz, 'payroll', p_run, 'paid', NULL, jsonb_build_object('amount', r.total_net, 'method', p_method), NULL);
END $$;

CREATE OR REPLACE FUNCTION public.set_advance_status(p_id uuid, p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; a record;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO a FROM public.staff_advances WHERE id = p_id AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Advance not found'; END IF;
  IF p_status = 'submitted' AND a.status = 'draft' THEN
    UPDATE public.staff_advances SET status = 'submitted' WHERE id = p_id;
  ELSIF p_status = 'approved' AND a.status = 'submitted' THEN
    IF a.requested_by = auth.uid() AND public.current_staff_role() <> 'owner' THEN
      RAISE EXCEPTION 'You cannot approve an advance you requested yourself';
    END IF;
    UPDATE public.staff_advances SET status = 'approved', approved_by = auth.uid(), approved_at = now() WHERE id = p_id;
  ELSIF p_status = 'draft' AND a.status = 'submitted' THEN
    UPDATE public.staff_advances SET status = 'draft' WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'This step is not allowed from the current status';
  END IF;
  PERFORM public.write_audit(v_biz, 'staff_advance', p_id, p_status, jsonb_build_object('status', a.status), jsonb_build_object('status', p_status), NULL);
END $$;

CREATE OR REPLACE FUNCTION public.pay_staff_advance(p_id uuid, p_method payment_method DEFAULT 'cash', p_payment_account_id uuid DEFAULT NULL, p_paid_on date DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; a record; v_cash uuid; v_adv uuid; v_date date; v_name text;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO a FROM public.staff_advances WHERE id = p_id AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND OR a.status <> 'approved' THEN RAISE EXCEPTION 'Approve the advance before paying it'; END IF;
  SELECT full_name INTO v_name FROM public.school_staff WHERE id = a.staff_id;
  v_date := COALESCE(p_paid_on, CURRENT_DATE);
  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text,'cash'), false);
  v_adv := public.gl_account(v_biz, '1150', 'Staff advances', 'asset');
  PERFORM public.gl_post(v_biz, v_date, 'Staff advance: ' || v_name, 'staff_advance', p_id,
    jsonb_build_array(jsonb_build_object('account_id', v_adv, 'debit', a.amount, 'credit', 0),
                      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', a.amount)));
  UPDATE public.staff_advances SET status = 'paid', paid_on = v_date, payment_method = p_method, payment_account_id = p_payment_account_id WHERE id = p_id;
  PERFORM public.write_audit(v_biz, 'staff_advance', p_id, 'paid', NULL, jsonb_build_object('amount', a.amount), NULL);
END $$;

CREATE OR REPLACE FUNCTION public.repay_staff_advance_cash(p_id uuid, p_amount numeric, p_method payment_method DEFAULT 'cash', p_payment_account_id uuid DEFAULT NULL, p_paid_on date DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; a record; v_amt numeric; v_cash uuid; v_adv uuid; v_date date; v_rid uuid := gen_random_uuid();
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO a FROM public.staff_advances WHERE id = p_id AND business_id = v_biz FOR UPDATE;
  IF NOT FOUND OR a.status <> 'paid' THEN RAISE EXCEPTION 'Nothing to repay on this advance'; END IF;
  v_amt := least(round(abs(COALESCE(p_amount,0)),2), a.amount - a.repaid_amount);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nothing to repay on this advance'; END IF;
  v_date := COALESCE(p_paid_on, CURRENT_DATE);
  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text,'cash'), false);
  v_adv := public.gl_account(v_biz, '1150', 'Staff advances', 'asset');
  PERFORM public.gl_post(v_biz, v_date, 'Staff advance repaid', 'staff_advance_repayment', v_rid,
    jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', v_amt, 'credit', 0),
                      jsonb_build_object('account_id', v_adv, 'debit', 0, 'credit', v_amt)));
  UPDATE public.staff_advances SET repaid_amount = repaid_amount + v_amt,
    status = CASE WHEN repaid_amount + v_amt >= amount THEN 'repaid' ELSE status END WHERE id = p_id;
  PERFORM public.write_audit(v_biz, 'staff_advance', p_id, 'repaid', NULL, jsonb_build_object('amount', v_amt), NULL);
END $$;

REVOKE EXECUTE ON FUNCTION public.create_payroll(date), public.set_payroll_status(uuid,text), public.pay_payroll(uuid,payment_method,uuid,date),
  public.set_advance_status(uuid,text), public.pay_staff_advance(uuid,payment_method,uuid,date),
  public.repay_staff_advance_cash(uuid,numeric,payment_method,uuid,date), public.staff_advance_outstanding(uuid), public.payroll_refresh_totals(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.create_payroll(date), public.set_payroll_status(uuid,text), public.pay_payroll(uuid,payment_method,uuid,date),
  public.set_advance_status(uuid,text), public.pay_staff_advance(uuid,payment_method,uuid,date),
  public.repay_staff_advance_cash(uuid,numeric,payment_method,uuid,date), public.staff_advance_outstanding(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.gl_cash_flow(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(bucket text, inflow numeric, outflow numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE e.source_type
           WHEN 'sale' THEN 'sales'
           WHEN 'restaurant_sale' THEN 'sales'
           WHEN 'customer_payment' THEN 'debts_collected'
           WHEN 'student_payment' THEN 'fees_collected'
           WHEN 'purchase' THEN 'stock_bought'
           WHEN 'school_purchase' THEN 'school_costs'
           WHEN 'school_purchase_payment' THEN 'suppliers_paid'
           WHEN 'asset_payment' THEN 'suppliers_paid'
           WHEN 'expense' THEN 'running_costs'
           WHEN 'asset' THEN 'assets_bought'
           WHEN 'asset_disposal' THEN 'assets_sold'
           WHEN 'payroll_payment' THEN 'salaries_paid'
           WHEN 'staff_advance' THEN 'staff_advances'
           WHEN 'staff_advance_repayment' THEN 'staff_advances'
           ELSE 'other' END AS bucket,
         round(COALESCE(SUM(l.debit), 0), 2),
         round(COALESCE(SUM(l.credit), 0), 2)
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.gl_accounts a ON a.id = l.account_id AND a.is_cash
   WHERE e.business_id = public.gl_owner_business_id()
     AND e.source_type <> 'opening_balance'
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY 1
  HAVING round(COALESCE(SUM(l.debit), 0), 2) <> 0 OR round(COALESCE(SUM(l.credit), 0), 2) <> 0
   ORDER BY 1;
$function$;