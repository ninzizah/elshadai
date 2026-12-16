-- 1. PAYMENT ACCOUNTS -------------------------------------------------
CREATE TABLE public.payment_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  method public.payment_method NOT NULL,
  reference TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_accounts TO authenticated;
GRANT ALL ON public.payment_accounts TO service_role;
ALTER TABLE public.payment_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read payment accounts" ON public.payment_accounts FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY "managers write payment accounts" ON public.payment_accounts FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER payment_accounts_updated_at BEFORE UPDATE ON public.payment_accounts
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_payment_accounts_business ON public.payment_accounts(business_id);

ALTER TABLE public.sales ADD COLUMN payment_account_id UUID REFERENCES public.payment_accounts(id);
ALTER TABLE public.expenses ADD COLUMN payment_account_id UUID REFERENCES public.payment_accounts(id);
ALTER TABLE public.inventory_purchases ADD COLUMN payment_account_id UUID REFERENCES public.payment_accounts(id);
ALTER TABLE public.customer_payments ADD COLUMN payment_account_id UUID REFERENCES public.payment_accounts(id);

-- 2. STAFF ATTENDANCE --------------------------------------------------
CREATE TYPE public.attendance_status AS ENUM ('present','late','absent','leave');

CREATE TABLE public.staff_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  work_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status public.attendance_status NOT NULL DEFAULT 'present',
  note TEXT,
  recorded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, work_date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_attendance TO authenticated;
GRANT ALL ON public.staff_attendance TO service_role;
ALTER TABLE public.staff_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read attendance" ON public.staff_attendance FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY "managers write attendance" ON public.staff_attendance FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER staff_attendance_updated_at BEFORE UPDATE ON public.staff_attendance
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_attendance_business_date ON public.staff_attendance(business_id, work_date);

-- 3. SAVED DAILY REPORTS ----------------------------------------------
CREATE TABLE public.daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  report_date DATE NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, report_date)
);
GRANT SELECT, INSERT, UPDATE ON public.daily_reports TO authenticated;
GRANT ALL ON public.daily_reports TO service_role;
ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read daily reports" ON public.daily_reports FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY "members save daily reports" ON public.daily_reports FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "managers update daily reports" ON public.daily_reports FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE INDEX idx_daily_reports_business_date ON public.daily_reports(business_id, report_date DESC);

-- 4. RECURRING EXPENSES ------------------------------------------------
CREATE TYPE public.recurrence_period AS ENUM ('daily','weekly','monthly');

CREATE TABLE public.recurring_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category_name TEXT,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  period public.recurrence_period NOT NULL DEFAULT 'monthly',
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_expenses TO authenticated;
GRANT ALL ON public.recurring_expenses TO service_role;
ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read recurring expenses" ON public.recurring_expenses FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY "managers write recurring expenses" ON public.recurring_expenses FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER recurring_expenses_updated_at BEFORE UPDATE ON public.recurring_expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 5. RECIPES / INGREDIENTS --------------------------------------------
CREATE TABLE public.product_recipe_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  ingredient_product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity NUMERIC NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, ingredient_product_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_recipe_items TO authenticated;
GRANT ALL ON public.product_recipe_items TO service_role;
ALTER TABLE public.product_recipe_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read recipes" ON public.product_recipe_items FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY "managers write recipes" ON public.product_recipe_items FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

-- 6. RPCs: accept an optional payment account ---------------------------
CREATE OR REPLACE FUNCTION public.record_sale(
  p_items jsonb, p_note text DEFAULT NULL::text, p_department_id uuid DEFAULT NULL::uuid,
  p_payment_method payment_method DEFAULT 'cash'::payment_method,
  p_payment_account_id uuid DEFAULT NULL::uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID; v_sale_id UUID; v_item JSONB; v_product RECORD;
  v_qty NUMERIC; v_price NUMERIC; v_line_total NUMERIC; v_line_profit NUMERIC;
  v_total NUMERIC := 0; v_profit NUMERIC := 0;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  INSERT INTO public.sales (business_id, total, profit, note, department_id, staff_id, payment_method, payment_account_id)
    VALUES (v_business_id, 0, 0, p_note, p_department_id, auth.uid(), COALESCE(p_payment_method,'cash'), p_payment_account_id)
    RETURNING id INTO v_sale_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::NUMERIC;
    v_price := (v_item->>'unit_price')::NUMERIC;
    SELECT * INTO v_product FROM public.products
      WHERE id = (v_item->>'product_id')::UUID AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    IF v_product.quantity < v_qty THEN RAISE EXCEPTION 'Insufficient stock for %', v_product.name; END IF;

    v_line_total := v_qty * v_price;
    v_line_profit := v_qty * (v_price - v_product.buying_price);

    INSERT INTO public.sale_items (sale_id, product_id, product_name, quantity, unit_price, buying_price_snapshot, line_total, line_profit)
      VALUES (v_sale_id, v_product.id, v_product.name, v_qty, v_price, v_product.buying_price, v_line_total, v_line_profit);

    UPDATE public.products SET quantity = quantity - v_qty WHERE id = v_product.id;
    v_total := v_total + v_line_total; v_profit := v_profit + v_line_profit;
  END LOOP;

  UPDATE public.sales SET total = v_total, profit = v_profit WHERE id = v_sale_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Sale recorded',
      jsonb_build_object('sale_id', v_sale_id, 'total', v_total, 'items', jsonb_array_length(p_items)));

  PERFORM public.write_audit(v_business_id, 'sale', v_sale_id, 'created', NULL,
    jsonb_build_object('total', v_total, 'items', p_items, 'payment_method', COALESCE(p_payment_method,'cash'),
      'payment_account_id', p_payment_account_id), NULL);

  RETURN v_sale_id;
END $function$;

CREATE OR REPLACE FUNCTION public.record_payment(
  p_customer_id uuid, p_amount numeric, p_note text DEFAULT NULL::text,
  p_payment_account_id uuid DEFAULT NULL::uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID; v_pay_id UUID; v_remaining NUMERIC := p_amount;
  v_debt RECORD; v_apply NUMERIC; v_applied JSONB := '[]'::jsonb; v_customer_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_amount <= 0 THEN RAISE EXCEPTION 'Amount must be positive'; END IF;

  SELECT name INTO v_customer_name FROM public.customers
    WHERE id = p_customer_id AND business_id = v_business_id;
  IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;

  FOR v_debt IN
    SELECT * FROM public.customer_debts
     WHERE customer_id = p_customer_id AND business_id = v_business_id AND remaining > 0
     ORDER BY created_at ASC FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_apply := LEAST(v_remaining, v_debt.remaining);
    UPDATE public.customer_debts
       SET remaining = remaining - v_apply,
           status = CASE WHEN remaining - v_apply <= 0 THEN 'paid' ELSE 'open' END
     WHERE id = v_debt.id;
    v_applied := v_applied || jsonb_build_object('debt_id', v_debt.id, 'amount', v_apply);
    v_remaining := v_remaining - v_apply;
  END LOOP;

  INSERT INTO public.customer_payments (business_id, customer_id, amount, note, applied_to, payment_account_id)
    VALUES (v_business_id, p_customer_id, p_amount, p_note, v_applied, p_payment_account_id)
    RETURNING id INTO v_pay_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'payment', 'Payment from ' || v_customer_name,
      jsonb_build_object('payment_id', v_pay_id, 'amount', p_amount, 'customer_id', p_customer_id, 'overpay', v_remaining));

  RETURN v_pay_id;
END $function$;

CREATE OR REPLACE FUNCTION public.record_inventory_purchase(
  p_items jsonb, p_supplier text DEFAULT NULL::text, p_purchase_date date DEFAULT CURRENT_DATE,
  p_payment_method text DEFAULT 'cash'::text, p_note text DEFAULT NULL::text,
  p_payment_account_id uuid DEFAULT NULL::uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID; v_purchase_id UUID; v_item JSONB; v_product RECORD;
  v_qty NUMERIC; v_cost NUMERIC; v_line NUMERIC; v_total NUMERIC := 0;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'No items'; END IF;

  INSERT INTO public.inventory_purchases (business_id, purchase_date, supplier, payment_method, note, total_cost, payment_account_id)
    VALUES (v_business_id, COALESCE(p_purchase_date, CURRENT_DATE), NULLIF(btrim(COALESCE(p_supplier,'')),''), COALESCE(p_payment_method,'cash'), p_note, 0, p_payment_account_id)
    RETURNING id INTO v_purchase_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::NUMERIC;
    v_cost := (v_item->>'unit_cost')::NUMERIC;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
    IF v_cost IS NULL OR v_cost < 0 THEN RAISE EXCEPTION 'Unit cost must be zero or more'; END IF;

    SELECT * INTO v_product FROM public.products
      WHERE id = (v_item->>'product_id')::UUID AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

    v_line := v_qty * v_cost;

    INSERT INTO public.inventory_purchase_items (purchase_id, product_id, product_name, quantity, unit_cost, line_total)
      VALUES (v_purchase_id, v_product.id, v_product.name, v_qty, v_cost, v_line);

    UPDATE public.products
       SET quantity = quantity + v_qty,
           buying_price = CASE WHEN quantity + v_qty > 0
             THEN ((GREATEST(quantity,0) * buying_price) + v_line) / (GREATEST(quantity,0) + v_qty)
             ELSE v_cost END
     WHERE id = v_product.id;

    v_total := v_total + v_line;
  END LOOP;

  UPDATE public.inventory_purchases SET total_cost = v_total WHERE id = v_purchase_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'stock_adjustment',
      'Inventory purchase' || COALESCE(' — ' || NULLIF(btrim(COALESCE(p_supplier,'')),''), ''),
      jsonb_build_object('purchase_id', v_purchase_id, 'total_cost', v_total, 'items', jsonb_array_length(p_items)));

  RETURN v_purchase_id;
END $function$;