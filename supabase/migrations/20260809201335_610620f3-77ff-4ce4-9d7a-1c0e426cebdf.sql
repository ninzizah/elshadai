-- ============ strict unit helpers ============
CREATE OR REPLACE FUNCTION public.volume_factor_ml(p_unit text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE lower(btrim(coalesce(p_unit,'')))
    WHEN 'ml' THEN 1 WHEN 'cl' THEN 10 WHEN 'dl' THEN 100
    WHEN 'l' THEN 1000 WHEN 'liter' THEN 1000 WHEN 'litre' THEN 1000
    WHEN 'liters' THEN 1000 WHEN 'litres' THEN 1000
    ELSE NULL END::numeric;
$$;

CREATE OR REPLACE FUNCTION public.to_ml_strict(p_qty numeric, p_unit text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE f numeric;
BEGIN
  f := public.volume_factor_ml(p_unit);
  IF f IS NULL THEN
    RAISE EXCEPTION 'Unsupported volume unit "%". Use ml, cl, dl or liter.', coalesce(p_unit,'');
  END IF;
  RETURN coalesce(p_qty,0) * f;
END $$;

CREATE OR REPLACE FUNCTION public.unit_family(p_unit text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE lower(btrim(coalesce(p_unit,'')))
    WHEN 'kg' THEN 'mass' WHEN 'g' THEN 'mass'
    WHEN 'liter' THEN 'volume' WHEN 'l' THEN 'volume' WHEN 'litre' THEN 'volume'
    WHEN 'liters' THEN 'volume' WHEN 'litres' THEN 'volume'
    WHEN 'ml' THEN 'volume' WHEN 'cl' THEN 'volume' WHEN 'dl' THEN 'volume'
    WHEN 'piece' THEN 'count' WHEN 'pcs' THEN 'count' WHEN 'bottle' THEN 'count'
    WHEN 'carton' THEN 'count' WHEN 'pack' THEN 'count' WHEN 'bag' THEN 'count'
    ELSE NULL END;
$$;

CREATE OR REPLACE FUNCTION public.unit_size(p_unit text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE lower(btrim(coalesce(p_unit,'')))
    WHEN 'kg' THEN 1000 WHEN 'g' THEN 1
    WHEN 'liter' THEN 1000 WHEN 'l' THEN 1000 WHEN 'litre' THEN 1000
    WHEN 'liters' THEN 1000 WHEN 'litres' THEN 1000
    WHEN 'ml' THEN 1 WHEN 'cl' THEN 10 WHEN 'dl' THEN 100
    WHEN 'piece' THEN 1 WHEN 'pcs' THEN 1 WHEN 'bottle' THEN 1
    WHEN 'carton' THEN 1 WHEN 'pack' THEN 1 WHEN 'bag' THEN 1
    ELSE NULL END::numeric;
$$;

-- How many `to` units one `from` unit is worth; NULL when not convertible.
CREATE OR REPLACE FUNCTION public.unit_conversion_factor(p_from text, p_to text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE a text := lower(btrim(coalesce(p_from,''))); b text := lower(btrim(coalesce(p_to,'')));
        fa text; fb text;
BEGIN
  IF a = '' OR b = '' THEN RETURN NULL; END IF;
  IF a = b THEN RETURN 1; END IF;
  fa := public.unit_family(a); fb := public.unit_family(b);
  IF fa IS NULL OR fb IS NULL OR fa <> fb THEN RETURN NULL; END IF;
  IF fa = 'count' THEN RETURN NULL; END IF;
  RETURN public.unit_size(a) / public.unit_size(b);
END $$;

-- ============ schema additions ============
ALTER TABLE public.restaurant_sales
  ADD COLUMN IF NOT EXISTS override boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS override_by uuid,
  ADD COLUMN IF NOT EXISTS override_at timestamptz,
  ADD COLUMN IF NOT EXISTS override_reason text,
  ADD COLUMN IF NOT EXISTS is_credit boolean NOT NULL DEFAULT false;

ALTER TABLE public.batch_adjustments
  ADD COLUMN IF NOT EXISTS reverses_adjustment_id uuid REFERENCES public.batch_adjustments(id),
  ADD COLUMN IF NOT EXISTS corrected boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS corrected_at timestamptz,
  ADD COLUMN IF NOT EXISTS corrected_by uuid;

CREATE TABLE IF NOT EXISTS public.sale_batch_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  restaurant_sale_id uuid NOT NULL REFERENCES public.restaurant_sales(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.production_batches(id),
  volume_ml numeric NOT NULL,
  cost numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.sale_batch_allocations TO authenticated;
GRANT ALL ON public.sale_batch_allocations TO service_role;
ALTER TABLE public.sale_batch_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Business members read allocations" ON public.sale_batch_allocations;
CREATE POLICY "Business members read allocations" ON public.sale_batch_allocations
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE INDEX IF NOT EXISTS sale_batch_allocations_sale_idx ON public.sale_batch_allocations(restaurant_sale_id);
CREATE INDEX IF NOT EXISTS sale_batch_allocations_batch_idx ON public.sale_batch_allocations(batch_id);

-- ============ production: server-authoritative cost ============
DROP FUNCTION IF EXISTS public.record_beverage_batch(uuid, numeric, text, numeric, jsonb, uuid, text, text);

CREATE OR REPLACE FUNCTION public.record_beverage_batch(
  p_recipe_id uuid,
  p_produced numeric,
  p_unit text,
  p_department_id uuid DEFAULT NULL,
  p_label text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id uuid; v_recipe RECORD; v_id uuid; v_scale numeric; v_factor numeric;
  v_ing RECORD; v_prod RECORD; v_need numeric; v_cost numeric := 0; v_count int := 0;
  v_deductions jsonb := '[]'::jsonb;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_produced IS NULL OR p_produced <= 0 THEN RAISE EXCEPTION 'Produced quantity must be positive'; END IF;
  PERFORM public.to_ml_strict(p_produced, p_unit); -- rejects unsupported units

  SELECT * INTO v_recipe FROM public.recipes WHERE id = p_recipe_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF coalesce(v_recipe.yield_quantity,0) <= 0 THEN RAISE EXCEPTION 'Recipe % has no yield quantity', v_recipe.name; END IF;

  v_factor := public.unit_conversion_factor(p_unit, v_recipe.unit);
  IF v_factor IS NULL THEN
    RAISE EXCEPTION 'Cannot convert % to the recipe unit % for %', p_unit, v_recipe.unit, v_recipe.name;
  END IF;
  v_scale := (p_produced * v_factor) / v_recipe.yield_quantity;

  -- validate + cost every ingredient before touching stock
  FOR v_ing IN SELECT * FROM public.recipe_ingredients WHERE recipe_id = p_recipe_id AND business_id = v_business_id LOOP
    v_count := v_count + 1;
    SELECT * INTO v_prod FROM public.products
      WHERE id = v_ing.product_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'An ingredient of % is missing from inventory', v_recipe.name; END IF;

    v_factor := public.unit_conversion_factor(coalesce(v_ing.unit, v_prod.unit), v_prod.unit);
    IF v_factor IS NULL THEN
      RAISE EXCEPTION 'Cannot convert % to % for ingredient %',
        coalesce(v_ing.unit, v_prod.unit), v_prod.unit, v_prod.name;
    END IF;

    v_need := v_ing.quantity * v_scale * v_factor;
    IF v_prod.quantity < v_need THEN
      RAISE EXCEPTION 'Not enough %: need % %, only % % in stock',
        v_prod.name, round(v_need,3), v_prod.unit, round(v_prod.quantity,3), v_prod.unit;
    END IF;

    v_cost := v_cost + v_need * v_prod.buying_price;
    v_deductions := v_deductions || jsonb_build_object(
      'product_id', v_prod.id, 'product_name', v_prod.name,
      'quantity', v_need, 'unit', v_prod.unit);
  END LOOP;

  IF v_count = 0 THEN RAISE EXCEPTION 'Recipe % has no ingredients', v_recipe.name; END IF;

  INSERT INTO public.production_batches (business_id, department_id, recipe_id, batch_date, planned_quantity,
    produced_quantity, wasted_quantity, ingredient_cost, status, note, staff_id, unit, remaining_quantity, sold_quantity, label)
  VALUES (v_business_id, p_department_id, p_recipe_id, CURRENT_DATE, p_produced,
    p_produced, 0, v_cost, 'completed', p_note, auth.uid(), p_unit, p_produced, 0, p_label)
  RETURNING id INTO v_id;

  -- deduct exactly what was validated
  FOR v_ing IN SELECT * FROM jsonb_array_elements(v_deductions) AS e(d) LOOP
    UPDATE public.products
       SET quantity = quantity - (v_ing.d->>'quantity')::numeric
     WHERE id = (v_ing.d->>'product_id')::uuid;
  END LOOP;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Beverage batch: ' || v_recipe.name,
    jsonb_build_object('batch_id', v_id, 'produced', p_produced, 'unit', p_unit, 'cost', v_cost));

  PERFORM public.write_audit(v_business_id, 'beverage_batch', v_id, 'created', NULL,
    jsonb_build_object('recipe', v_recipe.name, 'produced', p_produced, 'unit', p_unit,
      'cost', v_cost, 'deductions', v_deductions), p_note);

  RETURN v_id;
END $$;

-- ============ atomic beverage cart sale ============
DROP FUNCTION IF EXISTS public.record_beverage_sale(uuid, numeric, payment_method, uuid, uuid, uuid, uuid, boolean, text);

CREATE OR REPLACE FUNCTION public.record_beverage_cart(
  p_lines jsonb,
  p_payment_method payment_method DEFAULT 'cash',
  p_payment_account_id uuid DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_override boolean DEFAULT false,
  p_override_reason text DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id uuid; v_line jsonb; v_ss RECORD; v_recipe RECORD; v_count numeric;
  v_needed_ml numeric; v_left_ml numeric; v_available_ml numeric; v_batch RECORD;
  v_batch_ml numeric; v_take_ml numeric; v_cost numeric; v_total numeric;
  v_sale_id uuid; v_ids uuid[] := '{}'; v_cart_total numeric := 0;
  v_customer_name text; v_batch_unit_ml numeric;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'Cart is empty'; END IF;

  -- authorisation for oversell is decided by the server, never the client
  IF p_override THEN
    IF NOT public.is_manager() THEN
      RAISE EXCEPTION 'You are not allowed to sell beyond the remaining volume';
    END IF;
  END IF;

  IF p_payment_method = 'credit' THEN
    IF p_customer_id IS NULL THEN RAISE EXCEPTION 'A customer is required for a credit sale'; END IF;
    SELECT name INTO v_customer_name FROM public.customers
      WHERE id = p_customer_id AND business_id = v_business_id;
    IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_count := (v_line->>'count')::numeric;
    IF v_count IS NULL OR v_count <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

    SELECT * INTO v_ss FROM public.serving_sizes
      WHERE id = (v_line->>'serving_size_id')::uuid AND business_id = v_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Serving size not found'; END IF;
    IF NOT v_ss.is_active THEN RAISE EXCEPTION 'Serving size % is not active', v_ss.name; END IF;
    IF v_ss.recipe_id IS NULL THEN RAISE EXCEPTION 'Serving size % has no beverage', v_ss.name; END IF;

    SELECT * INTO v_recipe FROM public.recipes WHERE id = v_ss.recipe_id AND business_id = v_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;

    v_needed_ml := public.to_ml_strict(v_ss.volume, v_ss.unit) * v_count;
    IF v_needed_ml <= 0 THEN RAISE EXCEPTION 'Serving size % has no volume', v_ss.name; END IF;
    v_left_ml := v_needed_ml;
    v_cost := 0;

    SELECT COALESCE(SUM(public.to_ml_strict(remaining_quantity, unit)), 0) INTO v_available_ml
      FROM public.production_batches
     WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0;

    IF v_available_ml < v_needed_ml AND NOT p_override THEN
      RAISE EXCEPTION 'Not enough % remaining', v_recipe.name;
    END IF;

    v_total := v_ss.price * v_count;

    INSERT INTO public.restaurant_sales (business_id, department_id, recipe_id, serving_size_id, customer_id,
      kind, item_name, quantity, unit_price, total, payment_method, payment_account_id, note, staff_id,
      volume, volume_unit, cost, profit, override, override_by, override_at, override_reason, is_credit)
    VALUES (v_business_id, p_department_id, v_ss.recipe_id, v_ss.id, p_customer_id,
      'a_la_carte', v_recipe.name || ' — ' || v_ss.name, v_count, v_ss.price, v_total,
      COALESCE(p_payment_method,'cash'),
      CASE WHEN p_payment_method = 'credit' THEN NULL ELSE p_payment_account_id END,
      p_note, auth.uid(), v_needed_ml, 'ml', 0, 0,
      p_override, CASE WHEN p_override THEN auth.uid() END,
      CASE WHEN p_override THEN now() END,
      CASE WHEN p_override THEN p_override_reason END,
      p_payment_method = 'credit')
    RETURNING id INTO v_sale_id;

    FOR v_batch IN
      SELECT * FROM public.production_batches
       WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0
       ORDER BY batch_date ASC, created_at ASC
       FOR UPDATE
    LOOP
      EXIT WHEN v_left_ml <= 0;
      v_batch_unit_ml := public.to_ml_strict(1, v_batch.unit);
      v_batch_ml := public.to_ml_strict(v_batch.remaining_quantity, v_batch.unit);
      v_take_ml := LEAST(v_left_ml, v_batch_ml);

      DECLARE v_line_cost numeric := 0;
      BEGIN
        IF public.to_ml_strict(v_batch.produced_quantity, v_batch.unit) > 0 THEN
          v_line_cost := v_take_ml * (v_batch.ingredient_cost / public.to_ml_strict(v_batch.produced_quantity, v_batch.unit));
        END IF;
        v_cost := v_cost + v_line_cost;

        INSERT INTO public.sale_batch_allocations (business_id, restaurant_sale_id, batch_id, volume_ml, cost)
        VALUES (v_business_id, v_sale_id, v_batch.id, v_take_ml, v_line_cost);
      END;

      UPDATE public.production_batches
         SET remaining_quantity = GREATEST(0, remaining_quantity - (v_take_ml / v_batch_unit_ml)),
             sold_quantity = sold_quantity + (v_take_ml / v_batch_unit_ml)
       WHERE id = v_batch.id;

      v_left_ml := v_left_ml - v_take_ml;
    END LOOP;

    UPDATE public.restaurant_sales SET cost = v_cost, profit = v_total - v_cost WHERE id = v_sale_id;

    v_cart_total := v_cart_total + v_total;
    v_ids := array_append(v_ids, v_sale_id);

    INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Beverage sale: ' || v_recipe.name || ' — ' || v_ss.name,
      jsonb_build_object('restaurant_sale_id', v_sale_id, 'total', v_total, 'volume_ml', v_needed_ml,
        'cost', v_cost, 'profit', v_total - v_cost, 'override', p_override,
        'payment_method', COALESCE(p_payment_method,'cash')));

    PERFORM public.write_audit(v_business_id, 'beverage_sale', v_sale_id, 'created', NULL,
      jsonb_build_object('item', v_recipe.name || ' — ' || v_ss.name, 'count', v_count,
        'unit_price', v_ss.price, 'total', v_total, 'cost', v_cost, 'profit', v_total - v_cost,
        'volume_ml', v_needed_ml, 'payment_method', COALESCE(p_payment_method,'cash'),
        'payment_account_id', p_payment_account_id, 'override', p_override,
        'allocations', (SELECT jsonb_agg(jsonb_build_object('batch_id', batch_id, 'volume_ml', volume_ml, 'cost', cost))
                          FROM public.sale_batch_allocations WHERE restaurant_sale_id = v_sale_id)),
      CASE WHEN p_override THEN p_override_reason ELSE p_note END);
  END LOOP;

  IF p_payment_method = 'credit' THEN
    INSERT INTO public.customer_debts (business_id, customer_id, sale_id, amount, remaining, status)
    VALUES (v_business_id, p_customer_id, NULL, v_cart_total, v_cart_total, 'open');

    INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Beverage credit sale: ' || v_customer_name,
      jsonb_build_object('total', v_cart_total, 'customer_id', p_customer_id, 'credit', true));
  END IF;

  RETURN v_ids;
END $$;

-- ============ waste: strict units + correction workflow ============
CREATE OR REPLACE FUNCTION public.record_batch_adjustment(
  p_batch_id uuid, p_quantity numeric, p_reason batch_adjustment_reason, p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_business_id uuid; v_batch RECORD; v_id uuid; v_recipe_name text;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_batch FROM public.production_batches
    WHERE id = p_batch_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Batch not found'; END IF;
  PERFORM public.to_ml_strict(p_quantity, v_batch.unit);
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

  PERFORM public.write_audit(v_business_id, 'beverage_waste', v_id, 'created',
    jsonb_build_object('remaining', v_batch.remaining_quantity),
    jsonb_build_object('batch_id', p_batch_id, 'quantity', p_quantity, 'reason', p_reason, 'unit', v_batch.unit), p_note);

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.correct_batch_adjustment(
  p_adjustment_id uuid, p_actual_quantity numeric, p_reason text, p_note text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id uuid; v_adj RECORD; v_batch RECORD; v_delta numeric; v_id uuid; v_recipe_name text;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can correct a waste record'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required to correct a waste record'; END IF;
  IF p_actual_quantity IS NULL OR p_actual_quantity < 0 THEN RAISE EXCEPTION 'The corrected quantity cannot be negative'; END IF;

  SELECT * INTO v_adj FROM public.batch_adjustments
    WHERE id = p_adjustment_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment not found'; END IF;
  IF v_adj.corrected THEN RAISE EXCEPTION 'This adjustment has already been corrected'; END IF;
  IF v_adj.reverses_adjustment_id IS NOT NULL THEN RAISE EXCEPTION 'A correction cannot itself be corrected'; END IF;
  IF v_adj.quantity <= 0 THEN RAISE EXCEPTION 'Only a waste entry can be corrected'; END IF;
  IF p_actual_quantity > v_adj.quantity THEN
    RAISE EXCEPTION 'The corrected quantity cannot be more than the original entry';
  END IF;

  v_delta := v_adj.quantity - p_actual_quantity;  -- volume to give back

  SELECT * INTO v_batch FROM public.production_batches WHERE id = v_adj.batch_id FOR UPDATE;
  SELECT name INTO v_recipe_name FROM public.recipes WHERE id = v_batch.recipe_id;

  INSERT INTO public.batch_adjustments (business_id, batch_id, quantity, unit, reason, note, staff_id, reverses_adjustment_id)
  VALUES (v_business_id, v_adj.batch_id, -v_delta, v_adj.unit, 'manual', p_note, auth.uid(), v_adj.id)
  RETURNING id INTO v_id;

  UPDATE public.batch_adjustments
     SET corrected = true, corrected_at = now(), corrected_by = auth.uid()
   WHERE id = v_adj.id;

  UPDATE public.production_batches
     SET remaining_quantity = remaining_quantity + v_delta,
         wasted_quantity = GREATEST(0, wasted_quantity - v_delta)
   WHERE id = v_adj.batch_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Waste correction: ' || COALESCE(v_recipe_name,'batch'),
    jsonb_build_object('batch_id', v_adj.batch_id, 'adjustment_id', v_adj.id,
      'original', v_adj.quantity, 'corrected_to', p_actual_quantity, 'returned', v_delta));

  PERFORM public.write_audit(v_business_id, 'beverage_waste', v_id, 'corrected',
    jsonb_build_object('adjustment_id', v_adj.id, 'quantity', v_adj.quantity, 'unit', v_adj.unit, 'reason', v_adj.reason),
    jsonb_build_object('corrected_to', p_actual_quantity, 'returned', v_delta, 'unit', v_adj.unit), p_reason);

  RETURN v_id;
END $$;

-- ============ grants ============
REVOKE ALL ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_beverage_cart(jsonb, payment_method, uuid, uuid, uuid, boolean, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.correct_batch_adjustment(uuid, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_beverage_cart(jsonb, payment_method, uuid, uuid, uuid, boolean, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.correct_batch_adjustment(uuid, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.to_ml_strict(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unit_conversion_factor(text, text) TO authenticated;