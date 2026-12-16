-- Enums
DO $$ BEGIN
  CREATE TYPE public.batch_adjustment_reason AS ENUM ('spillage','spoilage','staff_consumption','incorrect_preparation','other_waste','manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Production batches: unit + remaining/sold tracking
ALTER TABLE public.production_batches
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'liter',
  ADD COLUMN IF NOT EXISTS remaining_quantity numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sold_quantity numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS label text;

-- Serving sizes: explicit volume
ALTER TABLE public.serving_sizes
  ADD COLUMN IF NOT EXISTS volume numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'ml';

-- Restaurant sales: batch, volume, cost, profit
ALTER TABLE public.restaurant_sales
  ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES public.production_batches(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS volume numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS volume_unit text,
  ADD COLUMN IF NOT EXISTS cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS profit numeric NOT NULL DEFAULT 0;

-- Waste / manual adjustments on a batch
CREATE TABLE IF NOT EXISTS public.batch_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.production_batches(id) ON DELETE CASCADE,
  quantity numeric NOT NULL,
  unit text NOT NULL DEFAULT 'liter',
  reason public.batch_adjustment_reason NOT NULL,
  note text,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.batch_adjustments TO authenticated;
GRANT ALL ON public.batch_adjustments TO service_role;

ALTER TABLE public.batch_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "batch_adjustments_business" ON public.batch_adjustments;
CREATE POLICY "batch_adjustments_business" ON public.batch_adjustments
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());

-- Volume helper: convert a quantity to millilitres
CREATE OR REPLACE FUNCTION public.to_ml(p_qty numeric, p_unit text)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT p_qty * CASE lower(btrim(coalesce(p_unit,'ml')))
    WHEN 'l' THEN 1000 WHEN 'liter' THEN 1000 WHEN 'litre' THEN 1000 WHEN 'liters' THEN 1000 WHEN 'litres' THEN 1000
    WHEN 'cl' THEN 10 WHEN 'dl' THEN 100
    ELSE 1 END;
$$;

-- Create a beverage production batch (cost frozen at production time)
CREATE OR REPLACE FUNCTION public.record_beverage_batch(
  p_recipe_id uuid,
  p_produced numeric,
  p_unit text,
  p_ingredient_cost numeric,
  p_deductions jsonb DEFAULT '[]'::jsonb,
  p_department_id uuid DEFAULT NULL,
  p_label text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id uuid; v_recipe RECORD; v_id uuid; v_d jsonb; v_prod RECORD; v_qty numeric;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_produced IS NULL OR p_produced <= 0 THEN RAISE EXCEPTION 'Produced quantity must be positive'; END IF;
  IF p_ingredient_cost IS NULL OR p_ingredient_cost < 0 THEN RAISE EXCEPTION 'Invalid batch cost'; END IF;

  SELECT * INTO v_recipe FROM public.recipes WHERE id = p_recipe_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;

  INSERT INTO public.production_batches (business_id, department_id, recipe_id, batch_date, planned_quantity,
    produced_quantity, wasted_quantity, ingredient_cost, status, note, staff_id, unit, remaining_quantity, sold_quantity, label)
  VALUES (v_business_id, p_department_id, p_recipe_id, CURRENT_DATE, p_produced,
    p_produced, 0, p_ingredient_cost, 'completed', p_note, auth.uid(), COALESCE(p_unit,'liter'), p_produced, 0, p_label)
  RETURNING id INTO v_id;

  FOR v_d IN SELECT * FROM jsonb_array_elements(COALESCE(p_deductions,'[]'::jsonb)) LOOP
    v_qty := (v_d->>'quantity')::numeric;
    IF v_qty IS NULL OR v_qty <= 0 THEN CONTINUE; END IF;
    SELECT * INTO v_prod FROM public.products WHERE id = (v_d->>'product_id')::uuid AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF;
    UPDATE public.products SET quantity = GREATEST(0, quantity - v_qty) WHERE id = v_prod.id;
  END LOOP;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Beverage batch: ' || v_recipe.name,
    jsonb_build_object('batch_id', v_id, 'produced', p_produced, 'unit', COALESCE(p_unit,'liter'), 'cost', p_ingredient_cost));

  PERFORM public.write_audit(v_business_id, 'beverage_batch', v_id, 'created', NULL,
    jsonb_build_object('recipe', v_recipe.name, 'produced', p_produced, 'unit', COALESCE(p_unit,'liter'),
      'cost', p_ingredient_cost, 'deductions', p_deductions), p_note);

  RETURN v_id;
END $$;

-- Sell servings of a beverage, consuming batches FIFO
CREATE OR REPLACE FUNCTION public.record_beverage_sale(
  p_serving_size_id uuid,
  p_count numeric,
  p_payment_method payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_batch_id uuid DEFAULT NULL,
  p_override boolean DEFAULT false,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id uuid; v_ss RECORD; v_recipe RECORD; v_needed_ml numeric; v_left_ml numeric;
  v_batch RECORD; v_take_ml numeric; v_batch_ml numeric; v_cost numeric := 0; v_first_batch uuid;
  v_total numeric; v_sale_id uuid; v_available_ml numeric := 0;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_count IS NULL OR p_count <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_ss FROM public.serving_sizes WHERE id = p_serving_size_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Serving size not found'; END IF;
  IF NOT v_ss.is_active THEN RAISE EXCEPTION 'Serving size is not active'; END IF;
  IF v_ss.recipe_id IS NULL THEN RAISE EXCEPTION 'Serving size has no beverage'; END IF;

  SELECT * INTO v_recipe FROM public.recipes WHERE id = v_ss.recipe_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;

  v_needed_ml := public.to_ml(v_ss.volume, v_ss.unit) * p_count;
  IF v_needed_ml <= 0 THEN RAISE EXCEPTION 'Serving size has no volume'; END IF;
  v_left_ml := v_needed_ml;

  SELECT COALESCE(SUM(public.to_ml(remaining_quantity, unit)), 0) INTO v_available_ml
    FROM public.production_batches
   WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0
     AND (p_batch_id IS NULL OR id = p_batch_id);

  IF v_available_ml < v_needed_ml AND NOT p_override THEN
    RAISE EXCEPTION 'Not enough % remaining', v_recipe.name;
  END IF;

  FOR v_batch IN
    SELECT * FROM public.production_batches
     WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0
       AND (p_batch_id IS NULL OR id = p_batch_id)
     ORDER BY batch_date ASC, created_at ASC
     FOR UPDATE
  LOOP
    EXIT WHEN v_left_ml <= 0;
    v_batch_ml := public.to_ml(v_batch.remaining_quantity, v_batch.unit);
    v_take_ml := LEAST(v_left_ml, v_batch_ml);
    IF v_first_batch IS NULL THEN v_first_batch := v_batch.id; END IF;

    IF public.to_ml(v_batch.produced_quantity, v_batch.unit) > 0 THEN
      v_cost := v_cost + v_take_ml * (v_batch.ingredient_cost / public.to_ml(v_batch.produced_quantity, v_batch.unit));
    END IF;

    UPDATE public.production_batches
       SET remaining_quantity = GREATEST(0, remaining_quantity - (v_take_ml / NULLIF(public.to_ml(1, v_batch.unit),0))),
           sold_quantity = sold_quantity + (v_take_ml / NULLIF(public.to_ml(1, v_batch.unit),0))
     WHERE id = v_batch.id;

    v_left_ml := v_left_ml - v_take_ml;
  END LOOP;

  v_total := v_ss.price * p_count;

  INSERT INTO public.restaurant_sales (business_id, department_id, recipe_id, serving_size_id, customer_id,
    kind, item_name, quantity, unit_price, total, payment_method, payment_account_id, note, staff_id,
    batch_id, volume, volume_unit, cost, profit)
  VALUES (v_business_id, p_department_id, v_ss.recipe_id, v_ss.id, p_customer_id,
    'a_la_carte', v_recipe.name || ' — ' || v_ss.name, p_count, v_ss.price, v_total,
    COALESCE(p_payment_method,'cash'), p_payment_account_id, p_note, auth.uid(),
    v_first_batch, v_needed_ml, 'ml', v_cost, v_total - v_cost)
  RETURNING id INTO v_sale_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'sale', 'Beverage sale: ' || v_recipe.name || ' — ' || v_ss.name,
    jsonb_build_object('restaurant_sale_id', v_sale_id, 'total', v_total, 'volume_ml', v_needed_ml,
      'cost', v_cost, 'profit', v_total - v_cost, 'override', p_override));

  PERFORM public.write_audit(v_business_id, 'beverage_sale', v_sale_id, 'created', NULL,
    jsonb_build_object('item', v_recipe.name || ' — ' || v_ss.name, 'count', p_count, 'unit_price', v_ss.price,
      'total', v_total, 'cost', v_cost, 'profit', v_total - v_cost, 'volume_ml', v_needed_ml,
      'payment_method', COALESCE(p_payment_method,'cash'), 'payment_account_id', p_payment_account_id,
      'override', p_override), p_note);

  RETURN v_sale_id;
END $$;

-- Waste / manual adjustment on a batch
CREATE OR REPLACE FUNCTION public.record_batch_adjustment(
  p_batch_id uuid,
  p_quantity numeric,
  p_reason public.batch_adjustment_reason,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id uuid; v_batch RECORD; v_id uuid; v_recipe_name text;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_batch FROM public.production_batches
    WHERE id = p_batch_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;
  IF p_quantity > v_batch.remaining_quantity THEN RAISE EXCEPTION 'Adjustment exceeds remaining quantity'; END IF;

  SELECT name INTO v_recipe_name FROM public.recipes WHERE id = v_batch.recipe_id;

  INSERT INTO public.batch_adjustments (business_id, batch_id, quantity, unit, reason, note, staff_id)
  VALUES (v_business_id, p_batch_id, p_quantity, v_batch.unit, p_reason, p_note, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.production_batches
     SET remaining_quantity = GREATEST(0, remaining_quantity - p_quantity),
         wasted_quantity = wasted_quantity + p_quantity
   WHERE id = p_batch_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Beverage adjustment: ' || COALESCE(v_recipe_name,'batch'),
    jsonb_build_object('batch_id', p_batch_id, 'quantity', p_quantity, 'reason', p_reason));

  PERFORM public.write_audit(v_business_id, 'beverage_batch', p_batch_id, 'adjusted',
    jsonb_build_object('remaining', v_batch.remaining_quantity),
    jsonb_build_object('quantity', p_quantity, 'reason', p_reason, 'unit', v_batch.unit), p_note);

  RETURN v_id;
END $$;