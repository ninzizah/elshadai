-- 1. Activity kind for purchases
ALTER TYPE public.activity_kind ADD VALUE IF NOT EXISTS 'purchase';

-- 2. Inventory purchases
CREATE TABLE public.inventory_purchases (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  supplier TEXT,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  total_cost NUMERIC NOT NULL DEFAULT 0,
  note TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_purchases TO authenticated;
GRANT ALL ON public.inventory_purchases TO service_role;
ALTER TABLE public.inventory_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "purchases_owner_all" ON public.inventory_purchases FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE POLICY "purchases_admin_read" ON public.inventory_purchases FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE TRIGGER inventory_purchases_updated_at BEFORE UPDATE ON public.inventory_purchases
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_inventory_purchases_business_date ON public.inventory_purchases (business_id, purchase_date DESC);

CREATE TABLE public.inventory_purchase_items (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  purchase_id UUID NOT NULL REFERENCES public.inventory_purchases(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity NUMERIC NOT NULL,
  unit_cost NUMERIC NOT NULL,
  line_total NUMERIC NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_purchase_items TO authenticated;
GRANT ALL ON public.inventory_purchase_items TO service_role;
ALTER TABLE public.inventory_purchase_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "purchase_items_owner_all" ON public.inventory_purchase_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.inventory_purchases p WHERE p.id = purchase_id AND p.business_id = public.current_business_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.inventory_purchases p WHERE p.id = purchase_id AND p.business_id = public.current_business_id()));
CREATE POLICY "purchase_items_admin_read" ON public.inventory_purchase_items FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE INDEX idx_purchase_items_purchase ON public.inventory_purchase_items (purchase_id);

-- 3. Expense categories (defaults + custom)
CREATE TABLE public.expense_categories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  is_custom BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expense_categories TO authenticated;
GRANT ALL ON public.expense_categories TO service_role;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "expense_categories_owner_all" ON public.expense_categories FOR ALL TO authenticated
  USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());

-- 4. Expenses: store category by name so custom categories work; keep old enum column intact
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS category_name TEXT;
ALTER TABLE public.expenses ALTER COLUMN category DROP NOT NULL;
UPDATE public.expenses SET category_name = category::text WHERE category_name IS NULL;

-- 5. Purchase RPC: increases stock and inventory value, never profit
CREATE OR REPLACE FUNCTION public.record_inventory_purchase(
  p_items JSONB,
  p_supplier TEXT DEFAULT NULL,
  p_purchase_date DATE DEFAULT CURRENT_DATE,
  p_payment_method TEXT DEFAULT 'cash',
  p_note TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_business_id UUID;
  v_purchase_id UUID;
  v_item JSONB;
  v_product RECORD;
  v_qty NUMERIC;
  v_cost NUMERIC;
  v_line NUMERIC;
  v_total NUMERIC := 0;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'No items'; END IF;

  INSERT INTO public.inventory_purchases (business_id, purchase_date, supplier, payment_method, note, total_cost)
    VALUES (v_business_id, COALESCE(p_purchase_date, CURRENT_DATE), NULLIF(btrim(COALESCE(p_supplier,'')),''), COALESCE(p_payment_method,'cash'), p_note, 0)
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
END $$;

REVOKE ALL ON FUNCTION public.record_inventory_purchase(JSONB, TEXT, DATE, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_inventory_purchase(JSONB, TEXT, DATE, TEXT, TEXT) TO authenticated, service_role;