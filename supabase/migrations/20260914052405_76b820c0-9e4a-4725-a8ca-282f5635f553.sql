-- 1. Credit purchase fields on assets
ALTER TABLE public.assets
  ADD COLUMN IF NOT EXISTS supplier_name text,
  ADD COLUMN IF NOT EXISTS paid_at_purchase numeric,
  ADD COLUMN IF NOT EXISTS amount_paid numeric NOT NULL DEFAULT 0;

UPDATE public.assets
   SET paid_at_purchase = CASE WHEN already_owned THEN 0 ELSE COALESCE(acquisition_cost, 0) END,
       amount_paid      = CASE WHEN already_owned THEN 0 ELSE COALESCE(acquisition_cost, 0) END
 WHERE paid_at_purchase IS NULL;

-- Keep the purchase-time split immutable and consistent
CREATE OR REPLACE FUNCTION public.tg_asset_defaults()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.already_owned THEN
    NEW.paid_at_purchase := 0;
  ELSE
    NEW.paid_at_purchase := least(greatest(COALESCE(NEW.paid_at_purchase, NEW.acquisition_cost, 0), 0), COALESCE(NEW.acquisition_cost, 0));
  END IF;
  NEW.amount_paid := NEW.paid_at_purchase;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS assets_defaults ON public.assets;
CREATE TRIGGER assets_defaults BEFORE INSERT ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.tg_asset_defaults();

-- 2. Individual payments against an asset bought on credit
CREATE TABLE IF NOT EXISTS public.asset_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id),
  paid_on date NOT NULL DEFAULT now()::date,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.asset_payments TO authenticated;
GRANT ALL ON public.asset_payments TO service_role;
ALTER TABLE public.asset_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "asset payments read" ON public.asset_payments;
CREATE POLICY "asset payments read" ON public.asset_payments FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());
DROP POLICY IF EXISTS "asset payments write" ON public.asset_payments;
CREATE POLICY "asset payments write" ON public.asset_payments FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

DROP TRIGGER IF EXISTS asset_payments_set_updated_at ON public.asset_payments;
CREATE TRIGGER asset_payments_set_updated_at BEFORE UPDATE ON public.asset_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE OR REPLACE FUNCTION public.tg_asset_payment_deleted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.journal_entries
   WHERE business_id = OLD.business_id AND source_type = 'asset_payment' AND source_id = OLD.id;
  UPDATE public.assets SET amount_paid = greatest(COALESCE(amount_paid,0) - OLD.amount, 0) WHERE id = OLD.asset_id;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS asset_payments_gl ON public.asset_payments;
CREATE TRIGGER asset_payments_gl AFTER DELETE ON public.asset_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_asset_payment_deleted();

-- 3. Asset posting: split paid part and unpaid (supplier) part
CREATE OR REPLACE FUNCTION public.gl_post_asset(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; v_asset uuid; v_paid numeric; v_owed numeric; v_lines jsonb;
BEGIN
  SELECT * INTO a FROM public.assets WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(a.business_id);
  v_asset := public.gl_account(a.business_id, '1500', 'Equipment & other assets', 'asset');
  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_asset, 'debit', COALESCE(a.acquisition_cost, 0), 'credit', 0, 'memo', a.name));

  IF a.already_owned THEN
    v_lines := v_lines || jsonb_build_object(
      'account_id', public.gl_account(a.business_id, '3000', 'Owner funds', 'equity'),
      'debit', 0, 'credit', COALESCE(a.acquisition_cost, 0), 'memo', 'Owned before');
  ELSE
    v_paid := least(greatest(COALESCE(a.paid_at_purchase, a.acquisition_cost, 0), 0), COALESCE(a.acquisition_cost, 0));
    v_owed := COALESCE(a.acquisition_cost, 0) - v_paid;
    IF v_paid > 0 THEN
      v_lines := v_lines || jsonb_build_object(
        'account_id', public.gl_cash_account(a.business_id, a.payment_account_id, NULL, false),
        'debit', 0, 'credit', v_paid, 'memo', 'Paid');
    END IF;
    IF v_owed > 0 THEN
      v_lines := v_lines || jsonb_build_object(
        'account_id', public.gl_account(a.business_id, '2000', 'Money we owe suppliers', 'liability'),
        'debit', 0, 'credit', v_owed, 'memo', COALESCE(a.supplier_name, 'On credit'));
    END IF;
  END IF;

  PERFORM public.gl_post(a.business_id, a.acquisition_date, 'Asset: ' || a.name, 'asset', a.id, v_lines);
END $$;

-- 4. Paying the supplier for an asset bought on credit
CREATE OR REPLACE FUNCTION public.record_asset_payment(
  p_asset_id uuid,
  p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; a record; v_amt numeric; v_date date; v_left numeric; v_id uuid; v_cash uuid; v_pay uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO a FROM public.assets WHERE id = p_asset_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Asset not found'; END IF;
  IF a.already_owned THEN RAISE EXCEPTION 'Nothing left to pay'; END IF;

  v_left := round(COALESCE(a.acquisition_cost, 0) - COALESCE(a.amount_paid, 0), 2);
  v_amt := least(round(abs(COALESCE(p_amount, 0)), 2), v_left);
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nothing left to pay'; END IF;
  v_date := COALESCE(p_paid_on, now()::date);

  INSERT INTO public.asset_payments (business_id, asset_id, amount, method, payment_account_id, paid_on, note)
  VALUES (v_biz, a.id, v_amt, COALESCE(p_method, 'cash'), p_payment_account_id, v_date, p_note)
  RETURNING id INTO v_id;

  UPDATE public.assets SET amount_paid = COALESCE(amount_paid, 0) + v_amt WHERE id = a.id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
  PERFORM public.gl_post(v_biz, v_date, 'Supplier paid: ' || a.name, 'asset_payment', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pay, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt)));

  PERFORM public.write_audit(v_biz, 'asset', a.id, 'payment', NULL,
    jsonb_build_object('amount', v_amt, 'method', p_method), p_note);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.record_asset_payment(uuid, numeric, public.payment_method, uuid, date, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_asset_payment(uuid, numeric, public.payment_method, uuid, date, text) TO authenticated;

-- 5. School supplier part-payments: one record per payment
CREATE TABLE IF NOT EXISTS public.school_purchase_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id uuid NOT NULL REFERENCES public.school_purchases(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id),
  paid_on date NOT NULL DEFAULT now()::date,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_purchase_payments TO authenticated;
GRANT ALL ON public.school_purchase_payments TO service_role;
ALTER TABLE public.school_purchase_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "school purchase payments read" ON public.school_purchase_payments;
CREATE POLICY "school purchase payments read" ON public.school_purchase_payments FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());
DROP POLICY IF EXISTS "school purchase payments write" ON public.school_purchase_payments;
CREATE POLICY "school purchase payments write" ON public.school_purchase_payments FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

DROP TRIGGER IF EXISTS school_purchase_payments_set_updated_at ON public.school_purchase_payments;
CREATE TRIGGER school_purchase_payments_set_updated_at BEFORE UPDATE ON public.school_purchase_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE OR REPLACE FUNCTION public.tg_school_purchase_payment_deleted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.journal_entries
   WHERE business_id = OLD.business_id AND source_type = 'school_purchase_payment' AND source_id = OLD.id;
  UPDATE public.school_purchases SET amount_paid = greatest(COALESCE(amount_paid,0) - OLD.amount, 0) WHERE id = OLD.purchase_id;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS school_purchase_payments_gl ON public.school_purchase_payments;
CREATE TRIGGER school_purchase_payments_gl AFTER DELETE ON public.school_purchase_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_school_purchase_payment_deleted();

DROP FUNCTION IF EXISTS public.record_school_supplier_payment(uuid, numeric, public.payment_method, uuid, date, text);

CREATE FUNCTION public.record_school_supplier_payment(
  p_purchase_id uuid,
  p_amount numeric,
  p_method public.payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_paid_on date DEFAULT NULL,
  p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid; r record; v_amt numeric; v_date date; v_cash uuid; v_pay uuid; v_id uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO r FROM public.school_purchases WHERE id = p_purchase_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  v_amt := least(round(abs(COALESCE(p_amount, 0)), 2), round(r.amount - r.amount_paid, 2));
  IF v_amt <= 0 THEN RAISE EXCEPTION 'Nothing left to pay'; END IF;
  v_date := COALESCE(p_paid_on, now()::date);

  INSERT INTO public.school_purchase_payments (business_id, purchase_id, amount, method, payment_account_id, paid_on, note)
  VALUES (v_biz, r.id, v_amt, COALESCE(p_method, 'cash'), p_payment_account_id, v_date, p_note)
  RETURNING id INTO v_id;

  UPDATE public.school_purchases SET amount_paid = amount_paid + v_amt WHERE id = p_purchase_id;

  v_cash := public.gl_cash_account(v_biz, p_payment_account_id, COALESCE(p_method::text, 'cash'), false);
  v_pay := public.gl_account(v_biz, '2000', 'Money we owe suppliers', 'liability');
  PERFORM public.gl_post(v_biz, v_date, 'Supplier paid: ' || r.description, 'school_purchase_payment', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_pay, 'debit', v_amt, 'credit', 0),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', v_amt)));

  PERFORM public.write_audit(v_biz, 'school_purchase', p_purchase_id, 'payment', NULL,
    jsonb_build_object('amount', v_amt, 'method', p_method), p_note);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION public.record_school_supplier_payment(uuid, numeric, public.payment_method, uuid, date, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_school_supplier_payment(uuid, numeric, public.payment_method, uuid, date, text) TO authenticated;

-- 6. Cash report: asset supplier payments belong with suppliers paid
CREATE OR REPLACE FUNCTION public.gl_cash_flow(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(bucket text, inflow numeric, outflow numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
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
$$;

REVOKE ALL ON FUNCTION public.gl_cash_flow(date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.gl_cash_flow(date, date) TO authenticated;