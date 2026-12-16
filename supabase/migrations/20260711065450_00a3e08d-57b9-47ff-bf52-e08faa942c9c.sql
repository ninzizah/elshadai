
-- CUSTOMERS
CREATE TABLE public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customers TO authenticated;
GRANT ALL ON public.customers TO service_role;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "customers_owner_all" ON public.customers FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "customers_admin_read" ON public.customers FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER customers_set_updated_at BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX customers_business_idx ON public.customers(business_id);
CREATE INDEX customers_name_idx ON public.customers(business_id, lower(name));

-- SALES: add customer link + credit flag
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_credit BOOLEAN NOT NULL DEFAULT false;

-- DEBTS
CREATE TABLE public.customer_debts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  sale_id UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  remaining NUMERIC(14,2) NOT NULL CHECK (remaining >= 0),
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_debts TO authenticated;
GRANT ALL ON public.customer_debts TO service_role;
ALTER TABLE public.customer_debts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "debts_owner_all" ON public.customer_debts FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "debts_admin_read" ON public.customer_debts FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER debts_set_updated_at BEFORE UPDATE ON public.customer_debts
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX debts_customer_idx ON public.customer_debts(customer_id) WHERE remaining > 0;
CREATE INDEX debts_business_idx ON public.customer_debts(business_id);

-- PAYMENTS
CREATE TABLE public.customer_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  note TEXT,
  applied_to JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_payments TO authenticated;
GRANT ALL ON public.customer_payments TO service_role;
ALTER TABLE public.customer_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payments_owner_all" ON public.customer_payments FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "payments_admin_read" ON public.customer_payments FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX payments_business_created_idx ON public.customer_payments(business_id, created_at DESC);
CREATE INDEX payments_customer_idx ON public.customer_payments(customer_id);

-- SUBSCRIPTIONS
CREATE TABLE public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  daily_quantity NUMERIC(14,3) NOT NULL CHECK (daily_quantity > 0),
  prepaid_amount NUMERIC(14,2) NOT NULL CHECK (prepaid_amount >= 0),
  remaining_amount NUMERIC(14,2) NOT NULL CHECK (remaining_amount >= 0),
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  period_days INT NOT NULL DEFAULT 30 CHECK (period_days > 0),
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "subs_owner_all" ON public.subscriptions FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "subs_admin_read" ON public.subscriptions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE TRIGGER subs_set_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX subs_customer_idx ON public.subscriptions(customer_id);
CREATE INDEX subs_business_idx ON public.subscriptions(business_id);

-- COLLECTIONS
CREATE TABLE public.subscription_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0),
  overridden BOOLEAN NOT NULL DEFAULT false,
  note TEXT,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.subscription_collections TO authenticated;
GRANT ALL ON public.subscription_collections TO service_role;
ALTER TABLE public.subscription_collections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "coll_owner_all" ON public.subscription_collections FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "coll_admin_read" ON public.subscription_collections FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX coll_sub_idx ON public.subscription_collections(subscription_id, collected_at DESC);
CREATE INDEX coll_business_idx ON public.subscription_collections(business_id, collected_at DESC);

-- RPC: record a credit sale
CREATE OR REPLACE FUNCTION public.record_credit_sale(
  p_items JSONB,
  p_customer_id UUID,
  p_due_date DATE DEFAULT NULL,
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_sale_id UUID;
  v_item JSONB;
  v_product RECORD;
  v_qty NUMERIC;
  v_price NUMERIC;
  v_line_total NUMERIC;
  v_line_profit NUMERIC;
  v_total NUMERIC := 0;
  v_profit NUMERIC := 0;
  v_customer_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT name INTO v_customer_name FROM public.customers
    WHERE id = p_customer_id AND business_id = v_business_id;
  IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;

  INSERT INTO public.sales (business_id, total, profit, note, customer_id, is_credit)
    VALUES (v_business_id, 0, 0, p_note, p_customer_id, true) RETURNING id INTO v_sale_id;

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

    v_total := v_total + v_line_total;
    v_profit := v_profit + v_line_profit;
  END LOOP;

  UPDATE public.sales SET total = v_total, profit = v_profit WHERE id = v_sale_id;

  INSERT INTO public.customer_debts (business_id, customer_id, sale_id, amount, remaining, due_date, status)
    VALUES (v_business_id, p_customer_id, v_sale_id, v_total, v_total, p_due_date, 'open');

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Credit sale: ' || v_customer_name,
      jsonb_build_object('sale_id', v_sale_id, 'total', v_total, 'customer_id', p_customer_id, 'credit', true));

  RETURN v_sale_id;
END $$;

-- RPC: record a payment (FIFO across open debts)
CREATE OR REPLACE FUNCTION public.record_payment(
  p_customer_id UUID,
  p_amount NUMERIC,
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_pay_id UUID;
  v_remaining NUMERIC := p_amount;
  v_debt RECORD;
  v_apply NUMERIC;
  v_applied JSONB := '[]'::jsonb;
  v_customer_name TEXT;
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

  INSERT INTO public.customer_payments (business_id, customer_id, amount, note, applied_to)
    VALUES (v_business_id, p_customer_id, p_amount, p_note, v_applied)
    RETURNING id INTO v_pay_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'payment', 'Payment from ' || v_customer_name,
      jsonb_build_object('payment_id', v_pay_id, 'amount', p_amount, 'customer_id', p_customer_id, 'overpay', v_remaining));

  RETURN v_pay_id;
END $$;

-- RPC: record subscription collection
CREATE OR REPLACE FUNCTION public.record_collection(
  p_subscription_id UUID,
  p_quantity NUMERIC DEFAULT NULL,
  p_override BOOLEAN DEFAULT false,
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
  v_sub RECORD;
  v_product RECORD;
  v_qty NUMERIC;
  v_cost NUMERIC;
  v_coll_id UUID;
  v_customer_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT s.*, c.name AS customer_name INTO v_sub
    FROM public.subscriptions s JOIN public.customers c ON c.id = s.customer_id
    WHERE s.id = p_subscription_id AND s.business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription not found'; END IF;
  IF v_sub.status <> 'active' THEN RAISE EXCEPTION 'Subscription is not active'; END IF;

  v_qty := COALESCE(p_quantity, v_sub.daily_quantity);
  IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_product FROM public.products WHERE id = v_sub.product_id FOR UPDATE;
  IF v_product.quantity < v_qty THEN RAISE EXCEPTION 'Insufficient stock for %', v_product.name; END IF;

  v_cost := v_qty * v_product.selling_price;
  IF v_cost > v_sub.remaining_amount AND NOT p_override THEN
    RAISE EXCEPTION 'Exceeds remaining balance';
  END IF;

  UPDATE public.products SET quantity = quantity - v_qty WHERE id = v_product.id;

  UPDATE public.subscriptions
     SET remaining_amount = GREATEST(0, remaining_amount - v_cost),
         status = CASE WHEN GREATEST(0, remaining_amount - v_cost) <= 0 THEN 'expired' ELSE 'active' END
   WHERE id = p_subscription_id;

  INSERT INTO public.subscription_collections (business_id, subscription_id, product_id, quantity, overridden, note)
    VALUES (v_business_id, p_subscription_id, v_product.id, v_qty, p_override, p_note)
    RETURNING id INTO v_coll_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'collection', 'Collection: ' || v_sub.customer_name || ' — ' || v_product.name,
      jsonb_build_object('subscription_id', p_subscription_id, 'quantity', v_qty, 'cost', v_cost));

  RETURN v_coll_id;
END $$;

-- RPC: renew subscription
CREATE OR REPLACE FUNCTION public.renew_subscription(
  p_subscription_id UUID,
  p_prepaid_amount NUMERIC,
  p_period_days INT DEFAULT 30
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  UPDATE public.subscriptions
     SET prepaid_amount = p_prepaid_amount,
         remaining_amount = p_prepaid_amount,
         period_days = p_period_days,
         start_date = CURRENT_DATE,
         status = 'active'
   WHERE id = p_subscription_id AND business_id = v_business_id;
END $$;
