-- ============ ENUMS ============
DO $$ BEGIN CREATE TYPE public.production_batch_status AS ENUM ('planned','in_progress','completed','cancelled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.buffet_session_status AS ENUM ('open','closed','reconciled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.restaurant_sale_kind AS ENUM ('buffet','a_la_carte'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============ RECIPES ============
CREATE TABLE public.recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  output_product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  name text NOT NULL,
  yield_quantity numeric NOT NULL DEFAULT 1,
  unit text NOT NULL DEFAULT 'plate',
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipes TO authenticated;
GRANT ALL ON public.recipes TO service_role;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "recipes_member_read" ON public.recipes FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "recipes_manager_write" ON public.recipes FOR ALL TO authenticated USING (business_id = public.current_business_id() AND public.is_manager()) WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER recipes_set_updated_at BEFORE UPDATE ON public.recipes FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_recipes_business ON public.recipes(business_id);

-- ============ RECIPE INGREDIENTS ============
CREATE TABLE public.recipe_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity numeric NOT NULL DEFAULT 0,
  unit text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, product_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recipe_ingredients TO authenticated;
GRANT ALL ON public.recipe_ingredients TO service_role;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
CREATE POLICY "recipe_ingredients_member_read" ON public.recipe_ingredients FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "recipe_ingredients_manager_write" ON public.recipe_ingredients FOR ALL TO authenticated USING (business_id = public.current_business_id() AND public.is_manager()) WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE INDEX idx_recipe_ingredients_recipe ON public.recipe_ingredients(recipe_id);

-- ============ SERVING SIZES ============
CREATE TABLE public.serving_sizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE CASCADE,
  name text NOT NULL,
  portion_factor numeric NOT NULL DEFAULT 1,
  price numeric NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.serving_sizes TO authenticated;
GRANT ALL ON public.serving_sizes TO service_role;
ALTER TABLE public.serving_sizes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "serving_sizes_member_read" ON public.serving_sizes FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "serving_sizes_manager_write" ON public.serving_sizes FOR ALL TO authenticated USING (business_id = public.current_business_id() AND public.is_manager()) WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
CREATE TRIGGER serving_sizes_set_updated_at BEFORE UPDATE ON public.serving_sizes FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_serving_sizes_recipe ON public.serving_sizes(recipe_id);

-- ============ PRODUCTION BATCHES ============
CREATE TABLE public.production_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE SET NULL,
  batch_date date NOT NULL DEFAULT CURRENT_DATE,
  planned_quantity numeric NOT NULL DEFAULT 0,
  produced_quantity numeric NOT NULL DEFAULT 0,
  wasted_quantity numeric NOT NULL DEFAULT 0,
  ingredient_cost numeric NOT NULL DEFAULT 0,
  status public.production_batch_status NOT NULL DEFAULT 'planned',
  note text,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_batches TO authenticated;
GRANT ALL ON public.production_batches TO service_role;
ALTER TABLE public.production_batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "production_batches_member_all" ON public.production_batches FOR ALL TO authenticated USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER production_batches_set_updated_at BEFORE UPDATE ON public.production_batches FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_production_batches_business_date ON public.production_batches(business_id, batch_date);

-- ============ BUFFET SESSIONS ============
CREATE TABLE public.buffet_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT 'Buffet',
  session_date date NOT NULL DEFAULT CURRENT_DATE,
  price_per_plate numeric NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  status public.buffet_session_status NOT NULL DEFAULT 'open',
  note text,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buffet_sessions TO authenticated;
GRANT ALL ON public.buffet_sessions TO service_role;
ALTER TABLE public.buffet_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buffet_sessions_member_all" ON public.buffet_sessions FOR ALL TO authenticated USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER buffet_sessions_set_updated_at BEFORE UPDATE ON public.buffet_sessions FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_buffet_sessions_business_date ON public.buffet_sessions(business_id, session_date);

-- ============ BUFFET SESSION ITEMS ============
CREATE TABLE public.buffet_session_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES public.buffet_sessions(id) ON DELETE CASCADE,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE SET NULL,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES public.production_batches(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  opening_quantity numeric NOT NULL DEFAULT 0,
  added_quantity numeric NOT NULL DEFAULT 0,
  leftover_quantity numeric NOT NULL DEFAULT 0,
  wasted_quantity numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buffet_session_items TO authenticated;
GRANT ALL ON public.buffet_session_items TO service_role;
ALTER TABLE public.buffet_session_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buffet_session_items_member_all" ON public.buffet_session_items FOR ALL TO authenticated USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER buffet_session_items_set_updated_at BEFORE UPDATE ON public.buffet_session_items FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_buffet_session_items_session ON public.buffet_session_items(session_id);

-- ============ BUFFET RECONCILIATIONS ============
CREATE TABLE public.buffet_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  session_id uuid NOT NULL UNIQUE REFERENCES public.buffet_sessions(id) ON DELETE CASCADE,
  plates_sold numeric NOT NULL DEFAULT 0,
  expected_amount numeric NOT NULL DEFAULT 0,
  actual_amount numeric NOT NULL DEFAULT 0,
  variance numeric NOT NULL DEFAULT 0,
  waste_value numeric NOT NULL DEFAULT 0,
  note text,
  reconciled_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buffet_reconciliations TO authenticated;
GRANT ALL ON public.buffet_reconciliations TO service_role;
ALTER TABLE public.buffet_reconciliations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buffet_reconciliations_member_all" ON public.buffet_reconciliations FOR ALL TO authenticated USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER buffet_reconciliations_set_updated_at BEFORE UPDATE ON public.buffet_reconciliations FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ============ RESTAURANT SALES (isolated from existing sales) ============
CREATE TABLE public.restaurant_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  session_id uuid REFERENCES public.buffet_sessions(id) ON DELETE SET NULL,
  recipe_id uuid REFERENCES public.recipes(id) ON DELETE SET NULL,
  serving_size_id uuid REFERENCES public.serving_sizes(id) ON DELETE SET NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  kind public.restaurant_sale_kind NOT NULL DEFAULT 'a_la_carte',
  item_name text NOT NULL,
  quantity numeric NOT NULL DEFAULT 1,
  unit_price numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  payment_method public.payment_method NOT NULL DEFAULT 'cash',
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  note text,
  staff_id uuid,
  sold_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restaurant_sales TO authenticated;
GRANT ALL ON public.restaurant_sales TO service_role;
ALTER TABLE public.restaurant_sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "restaurant_sales_member_all" ON public.restaurant_sales FOR ALL TO authenticated USING (business_id = public.current_business_id()) WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER restaurant_sales_set_updated_at BEFORE UPDATE ON public.restaurant_sales FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX idx_restaurant_sales_business_date ON public.restaurant_sales(business_id, sold_at);
CREATE INDEX idx_restaurant_sales_session ON public.restaurant_sales(session_id);