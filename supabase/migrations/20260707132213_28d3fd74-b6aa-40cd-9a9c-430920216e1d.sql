
-- Enums
CREATE TYPE public.country_code AS ENUM ('RW', 'BI');
CREATE TYPE public.currency_code AS ENUM ('RWF', 'BIF');
CREATE TYPE public.language_code AS ENUM ('en', 'fr', 'rw', 'sw');
CREATE TYPE public.expense_category AS ENUM ('rent','electricity','water','salaries','transport','other');
CREATE TYPE public.adjustment_reason AS ENUM ('damaged','expired','stolen','recount','other');
CREATE TYPE public.activity_kind AS ENUM ('sale','product_added','product_updated','stock_adjustment','expense','price_change');

-- Updated_at helper
CREATE OR REPLACE FUNCTION public.tg_set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

-- businesses
CREATE TABLE public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  email TEXT,
  country public.country_code NOT NULL,
  currency public.currency_code NOT NULL,
  language public.language_code NOT NULL DEFAULT 'en',
  onboarded BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.businesses TO authenticated;
GRANT ALL ON public.businesses TO service_role;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages own business" ON public.businesses FOR ALL
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE TRIGGER trg_businesses_updated BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- Helper: get current business_id
CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.businesses WHERE owner_id = auth.uid() LIMIT 1;
$$;

-- categories
CREATE TABLE public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT ALL ON public.categories TO service_role;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner manages categories" ON public.categories FOR ALL
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

-- products
CREATE TABLE public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  photo_url TEXT,
  unit TEXT NOT NULL DEFAULT 'piece',
  buying_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  selling_price NUMERIC(14,2) NOT NULL DEFAULT 0,
  quantity NUMERIC(14,3) NOT NULL DEFAULT 0,
  min_stock_level NUMERIC(14,3) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_business ON public.products(business_id);
CREATE INDEX idx_products_name ON public.products(business_id, lower(name));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner manages products" ON public.products FOR ALL
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER trg_products_updated BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- sales
CREATE TABLE public.sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  profit NUMERIC(14,2) NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sales_business_created ON public.sales(business_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sales TO authenticated;
GRANT ALL ON public.sales TO service_role;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner manages sales" ON public.sales FOR ALL
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

-- sale_items
CREATE TABLE public.sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity NUMERIC(14,3) NOT NULL,
  unit_price NUMERIC(14,2) NOT NULL,
  buying_price_snapshot NUMERIC(14,2) NOT NULL,
  line_total NUMERIC(14,2) NOT NULL,
  line_profit NUMERIC(14,2) NOT NULL
);
CREATE INDEX idx_sale_items_sale ON public.sale_items(sale_id);
CREATE INDEX idx_sale_items_product ON public.sale_items(product_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_items TO authenticated;
GRANT ALL ON public.sale_items TO service_role;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner manages sale items via sale" ON public.sale_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.sales s WHERE s.id = sale_id AND s.business_id = public.current_business_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.sales s WHERE s.id = sale_id AND s.business_id = public.current_business_id()));

-- expenses
CREATE TABLE public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category public.expense_category NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_expenses_business_created ON public.expenses(business_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expenses TO authenticated;
GRANT ALL ON public.expenses TO service_role;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner manages expenses" ON public.expenses FOR ALL
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

-- stock_adjustments
CREATE TABLE public.stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  delta NUMERIC(14,3) NOT NULL,
  reason public.adjustment_reason NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_adjustments_business ON public.stock_adjustments(business_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_adjustments TO authenticated;
GRANT ALL ON public.stock_adjustments TO service_role;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner manages adjustments" ON public.stock_adjustments FOR ALL
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

-- activity_log
CREATE TABLE public.activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind public.activity_kind NOT NULL,
  description TEXT NOT NULL,
  meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_activity_business_created ON public.activity_log(business_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.activity_log TO authenticated;
GRANT ALL ON public.activity_log TO service_role;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business owner reads activity" ON public.activity_log FOR SELECT
  USING (business_id = public.current_business_id());
CREATE POLICY "Business owner writes activity" ON public.activity_log FOR INSERT
  WITH CHECK (business_id = public.current_business_id());

-- Sale processing RPC: atomic sale + stock decrement + activity log
CREATE OR REPLACE FUNCTION public.record_sale(
  p_items JSONB,  -- [{product_id, quantity, unit_price}]
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  INSERT INTO public.sales (business_id, total, profit, note)
    VALUES (v_business_id, 0, 0, p_note) RETURNING id INTO v_sale_id;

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

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Sale recorded',
      jsonb_build_object('sale_id', v_sale_id, 'total', v_total, 'items', jsonb_array_length(p_items)));

  RETURN v_sale_id;
END $$;
GRANT EXECUTE ON FUNCTION public.record_sale(JSONB, TEXT) TO authenticated;

-- Stock adjustment RPC
CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_product_id UUID,
  p_delta NUMERIC,
  p_reason public.adjustment_reason,
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_business_id UUID;
  v_adj_id UUID;
  v_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT name INTO v_name FROM public.products WHERE id = p_product_id AND business_id = v_business_id;
  IF v_name IS NULL THEN RAISE EXCEPTION 'Product not found'; END IF;

  INSERT INTO public.stock_adjustments (business_id, product_id, delta, reason, note)
    VALUES (v_business_id, p_product_id, p_delta, p_reason, p_note) RETURNING id INTO v_adj_id;

  UPDATE public.products SET quantity = GREATEST(0, quantity + p_delta) WHERE id = p_product_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'stock_adjustment',
      'Stock adjusted: ' || v_name || ' (' || p_delta::TEXT || ')',
      jsonb_build_object('product_id', p_product_id, 'delta', p_delta, 'reason', p_reason));

  RETURN v_adj_id;
END $$;
GRANT EXECUTE ON FUNCTION public.adjust_stock(UUID, NUMERIC, public.adjustment_reason, TEXT) TO authenticated;
