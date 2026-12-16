-- 1. Unified sale support -------------------------------------------------
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'retail',
  ADD COLUMN IF NOT EXISTS basket_total numeric NOT NULL DEFAULT 0;

ALTER TABLE public.restaurant_sales
  ADD COLUMN IF NOT EXISTS parent_sale_id uuid REFERENCES public.sales(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_restaurant_sales_parent ON public.restaurant_sales(parent_sale_id);

CREATE TABLE public.sale_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sale_id uuid REFERENCES public.sales(id) ON DELETE CASCADE,
  restaurant_sale_id uuid REFERENCES public.restaurant_sales(id) ON DELETE CASCADE,
  line_kind text NOT NULL CHECK (line_kind IN ('product','serving_size','buffet_dish')),
  product_id uuid REFERENCES public.products(id),
  serving_size_id uuid REFERENCES public.serving_sizes(id),
  session_item_id uuid REFERENCES public.buffet_session_items(id),
  recipe_id uuid REFERENCES public.recipes(id),
  department_id uuid REFERENCES public.departments(id),
  item_name text NOT NULL,
  quantity numeric NOT NULL DEFAULT 1,
  unit text,
  unit_price numeric NOT NULL DEFAULT 0,
  line_total numeric NOT NULL DEFAULT 0,
  cost numeric NOT NULL DEFAULT 0,
  profit numeric NOT NULL DEFAULT 0,
  sold_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sale_lines_parent_present CHECK (sale_id IS NOT NULL OR restaurant_sale_id IS NOT NULL)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sale_lines TO authenticated;
GRANT ALL ON public.sale_lines TO service_role;
ALTER TABLE public.sale_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business members manage sale lines" ON public.sale_lines
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

CREATE INDEX IF NOT EXISTS idx_sale_lines_business_sold ON public.sale_lines(business_id, sold_at DESC);
CREATE INDEX IF NOT EXISTS idx_sale_lines_sale ON public.sale_lines(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_lines_rsale ON public.sale_lines(restaurant_sale_id);

CREATE TRIGGER trg_sale_lines_updated_at BEFORE UPDATE ON public.sale_lines
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2. Backfill existing history into the unified line shape -----------------
INSERT INTO public.sale_lines
  (business_id, sale_id, line_kind, product_id, department_id, item_name, quantity, unit_price, line_total, cost, profit, sold_at, created_at)
SELECT s.business_id, s.id, 'product', si.product_id, s.department_id, si.product_name,
       si.quantity, si.unit_price, si.line_total,
       si.quantity * si.buying_price_snapshot, si.line_profit, s.created_at, s.created_at
FROM public.sale_items si
JOIN public.sales s ON s.id = si.sale_id;

-- beverage / a-la-carte restaurant sales -> one line each
INSERT INTO public.sale_lines
  (business_id, restaurant_sale_id, line_kind, serving_size_id, recipe_id, department_id, item_name, quantity, unit, unit_price, line_total, cost, profit, sold_at, created_at)
SELECT rs.business_id, rs.id, 'serving_size', rs.serving_size_id, rs.recipe_id, rs.department_id, rs.item_name,
       rs.quantity, rs.volume_unit, rs.unit_price, rs.total, rs.cost, rs.profit, rs.sold_at, rs.created_at
FROM public.restaurant_sales rs
WHERE rs.kind <> 'buffet';

-- buffet plates -> one line per dish selected on the plate
INSERT INTO public.sale_lines
  (business_id, restaurant_sale_id, line_kind, session_item_id, department_id, item_name, quantity, unit_price, line_total, cost, profit, sold_at, created_at)
SELECT bpi.business_id, bpi.restaurant_sale_id, 'buffet_dish', bpi.session_item_id, rs.department_id, bpi.item_name,
       bpi.quantity, 0, 0, 0, 0, rs.sold_at, bpi.created_at
FROM public.buffet_plate_items bpi
JOIN public.restaurant_sales rs ON rs.id = bpi.restaurant_sale_id;

-- buffet plates that carry no dish selections still need a revenue line
INSERT INTO public.sale_lines
  (business_id, restaurant_sale_id, line_kind, department_id, item_name, quantity, unit_price, line_total, cost, profit, sold_at, created_at)
SELECT rs.business_id, rs.id, 'buffet_dish', rs.department_id, rs.item_name, rs.quantity, rs.unit_price, rs.total, rs.cost, rs.profit, rs.sold_at, rs.created_at
FROM public.restaurant_sales rs
WHERE rs.kind = 'buffet'
  AND NOT EXISTS (SELECT 1 FROM public.buffet_plate_items b WHERE b.restaurant_sale_id = rs.id);

UPDATE public.sales SET basket_total = total WHERE basket_total = 0;

-- 3. Ingredient usage ledger (foundation for traceability) -----------------
CREATE TABLE public.ingredient_consumption (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id),
  ingredient_name text NOT NULL,
  quantity numeric NOT NULL,
  unit text,
  cost numeric NOT NULL DEFAULT 0,
  source text NOT NULL CHECK (source IN ('production','buffet','beverage','waste','manual')),
  source_id uuid,
  recipe_id uuid REFERENCES public.recipes(id),
  output_name text,
  shortfall numeric NOT NULL DEFAULT 0,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.ingredient_consumption TO authenticated;
GRANT ALL ON public.ingredient_consumption TO service_role;
ALTER TABLE public.ingredient_consumption ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Business members read ingredient usage" ON public.ingredient_consumption
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Business members log ingredient usage" ON public.ingredient_consumption
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id());

CREATE INDEX IF NOT EXISTS idx_ingredient_consumption_lookup
  ON public.ingredient_consumption(business_id, product_id, created_at DESC);

-- 4. Remove the unused duplicate recipe table ------------------------------
DROP TABLE IF EXISTS public.product_recipe_items;
