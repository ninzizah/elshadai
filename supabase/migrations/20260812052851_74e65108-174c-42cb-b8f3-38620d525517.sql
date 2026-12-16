CREATE OR REPLACE FUNCTION public.add_buffet_production(p_session_id uuid, p_quantity numeric, p_unit text, p_recipe_id uuid DEFAULT NULL::uuid, p_product_id uuid DEFAULT NULL::uuid, p_item_name text DEFAULT NULL::text, p_manual_unit_cost numeric DEFAULT NULL::numeric, p_countable boolean DEFAULT false, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID; v_session RECORD; v_recipe RECORD; v_prod RECORD; v_ing RECORD;
  v_scale NUMERIC; v_factor NUMERIC; v_need NUMERIC; v_take NUMERIC; v_cost NUMERIC := 0; v_count INT := 0;
  v_name TEXT; v_id UUID; v_deductions JSONB := '[]'::jsonb; v_d JSONB; v_short JSONB := '[]'::jsonb;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF public.current_staff_role() = 'cashier' THEN RAISE EXCEPTION 'You are not allowed to record buffet production'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
  IF p_unit IS NULL OR btrim(p_unit) = '' THEN RAISE EXCEPTION 'A unit is required'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions
    WHERE id = p_session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;
  IF v_session.status NOT IN ('draft'::public.buffet_session_status, 'open'::public.buffet_session_status) THEN
    RAISE EXCEPTION 'This buffet is no longer accepting production';
  END IF;

  IF p_recipe_id IS NOT NULL THEN
    SELECT * INTO v_recipe FROM public.recipes WHERE id = p_recipe_id AND business_id = v_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;
    IF COALESCE(v_recipe.yield_quantity,0) <= 0 THEN RAISE EXCEPTION 'Recipe % has no yield quantity', v_recipe.name; END IF;
    v_name := COALESCE(NULLIF(btrim(COALESCE(p_item_name,'')),''), v_recipe.name);

    BEGIN
      v_scale := public.recipe_production_scale(p_quantity, p_unit, v_recipe.yield_quantity, v_recipe.unit);
    EXCEPTION WHEN OTHERS THEN
      v_scale := NULL;
    END;
    IF v_scale IS NULL OR v_scale <= 0 THEN
      v_scale := p_quantity / v_recipe.yield_quantity;
    END IF;

    FOR v_ing IN SELECT * FROM public.recipe_ingredients WHERE recipe_id = p_recipe_id AND business_id = v_business_id LOOP
      v_count := v_count + 1;
      SELECT * INTO v_prod FROM public.products
        WHERE id = v_ing.product_id AND business_id = v_business_id FOR UPDATE;
      IF NOT FOUND THEN CONTINUE; END IF;
      v_factor := COALESCE(public.unit_conversion_factor(COALESCE(v_ing.unit, v_prod.unit), v_prod.unit), 1);
      v_need := v_ing.quantity * v_scale * v_factor;
      v_take := LEAST(v_need, GREATEST(v_prod.quantity, 0));
      IF v_need > v_take THEN
        v_short := v_short || jsonb_build_object('product_name', v_prod.name,
          'needed', v_need, 'available', GREATEST(v_prod.quantity,0), 'unit', v_prod.unit);
      END IF;
      v_cost := v_cost + v_need * v_prod.buying_price;
      v_deductions := v_deductions || jsonb_build_object('product_id', v_prod.id, 'product_name', v_prod.name,
        'quantity', v_take, 'unit', v_prod.unit);
    END LOOP;

  ELSIF p_product_id IS NOT NULL THEN
    SELECT * INTO v_prod FROM public.products
      WHERE id = p_product_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    v_name := COALESCE(NULLIF(btrim(COALESCE(p_item_name,'')),''), v_prod.name);
    v_factor := COALESCE(public.unit_conversion_factor(p_unit, v_prod.unit), 1);
    v_need := p_quantity * v_factor;
    v_take := LEAST(v_need, GREATEST(v_prod.quantity, 0));
    IF v_need > v_take THEN
      v_short := jsonb_build_array(jsonb_build_object('product_name', v_prod.name,
        'needed', v_need, 'available', GREATEST(v_prod.quantity,0), 'unit', v_prod.unit));
    END IF;
    v_cost := v_need * v_prod.buying_price;
    v_deductions := jsonb_build_array(jsonb_build_object('product_id', v_prod.id, 'product_name', v_prod.name,
      'quantity', v_take, 'unit', v_prod.unit));

  ELSE
    IF p_manual_unit_cost IS NULL OR p_manual_unit_cost < 0 THEN
      RAISE EXCEPTION 'Choose a recipe or a product, or enter the cost per unit';
    END IF;
    v_name := NULLIF(btrim(COALESCE(p_item_name,'')),'');
    IF v_name IS NULL THEN RAISE EXCEPTION 'A dish name is required'; END IF;
    v_cost := p_manual_unit_cost * p_quantity;
  END IF;

  FOR v_d IN SELECT * FROM jsonb_array_elements(v_deductions) LOOP
    UPDATE public.products SET quantity = GREATEST(quantity - (v_d->>'quantity')::NUMERIC, 0)
     WHERE id = (v_d->>'product_id')::UUID;
  END LOOP;

  INSERT INTO public.buffet_session_items (business_id, session_id, recipe_id, product_id, item_name,
    unit, produced_quantity, opening_quantity, unit_cost, production_cost, countable, note)
  VALUES (v_business_id, p_session_id, p_recipe_id, p_product_id, v_name, lower(btrim(p_unit)),
    p_quantity, p_quantity, CASE WHEN p_quantity > 0 THEN v_cost / p_quantity ELSE 0 END, v_cost,
    COALESCE(p_countable,false), p_note)
  RETURNING id INTO v_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Buffet production: ' || v_name,
    jsonb_build_object('session_id', p_session_id, 'item_id', v_id, 'quantity', p_quantity,
      'unit', p_unit, 'cost', v_cost));

  PERFORM public.write_audit(v_business_id, 'buffet_production', v_id, 'created', NULL,
    jsonb_build_object('session_id', p_session_id, 'dish', v_name,
      'recipe_yield', CASE WHEN p_recipe_id IS NOT NULL THEN v_recipe.yield_quantity ELSE NULL END,
      'recipe_yield_unit', CASE WHEN p_recipe_id IS NOT NULL THEN v_recipe.unit ELSE NULL END,
      'scale', CASE WHEN p_recipe_id IS NOT NULL THEN v_scale ELSE NULL END,
      'quantity', p_quantity, 'unit', p_unit, 'cost', v_cost, 'deductions', v_deductions,
      'ingredient_shortfalls', v_short), p_note);

  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.record_beverage_batch(p_recipe_id uuid, p_produced numeric, p_unit text, p_department_id uuid DEFAULT NULL::uuid, p_label text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id uuid; v_recipe RECORD; v_id uuid; v_scale numeric; v_factor numeric;
  v_ing RECORD; v_prod RECORD; v_need numeric; v_take numeric; v_cost numeric := 0;
  v_deductions jsonb := '[]'::jsonb; v_short jsonb := '[]'::jsonb;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_produced IS NULL OR p_produced <= 0 THEN RAISE EXCEPTION 'Produced quantity must be positive'; END IF;
  PERFORM public.to_ml_strict(p_produced, p_unit);

  SELECT * INTO v_recipe FROM public.recipes WHERE id = p_recipe_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF coalesce(v_recipe.yield_quantity,0) <= 0 THEN RAISE EXCEPTION 'Recipe % has no yield quantity', v_recipe.name; END IF;

  BEGIN
    v_scale := public.recipe_production_scale(p_produced, p_unit, v_recipe.yield_quantity, v_recipe.unit);
  EXCEPTION WHEN OTHERS THEN
    v_scale := NULL;
  END;
  IF v_scale IS NULL OR v_scale <= 0 THEN
    v_scale := p_produced / v_recipe.yield_quantity;
  END IF;

  FOR v_ing IN SELECT * FROM public.recipe_ingredients WHERE recipe_id = p_recipe_id AND business_id = v_business_id LOOP
    SELECT * INTO v_prod FROM public.products
      WHERE id = v_ing.product_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF;

    v_factor := coalesce(public.unit_conversion_factor(coalesce(v_ing.unit, v_prod.unit), v_prod.unit), 1);
    v_need := v_ing.quantity * v_scale * v_factor;
    v_take := LEAST(v_need, GREATEST(v_prod.quantity, 0));
    IF v_need > v_take THEN
      v_short := v_short || jsonb_build_object('product_name', v_prod.name,
        'needed', v_need, 'available', GREATEST(v_prod.quantity,0), 'unit', v_prod.unit);
    END IF;

    v_cost := v_cost + v_need * v_prod.buying_price;
    v_deductions := v_deductions || jsonb_build_object(
      'product_id', v_prod.id, 'product_name', v_prod.name,
      'quantity', v_take, 'unit', v_prod.unit);
  END LOOP;

  INSERT INTO public.production_batches (business_id, department_id, recipe_id, batch_date, planned_quantity,
    produced_quantity, wasted_quantity, ingredient_cost, status, note, staff_id, unit, remaining_quantity, sold_quantity, label)
  VALUES (v_business_id, p_department_id, p_recipe_id, CURRENT_DATE, p_produced,
    p_produced, 0, v_cost, 'completed', p_note, auth.uid(), lower(btrim(p_unit)), p_produced, 0, p_label)
  RETURNING id INTO v_id;

  FOR v_ing IN SELECT * FROM jsonb_array_elements(v_deductions) AS e(d) LOOP
    UPDATE public.products
       SET quantity = GREATEST(quantity - (v_ing.d->>'quantity')::numeric, 0)
     WHERE id = (v_ing.d->>'product_id')::uuid;
  END LOOP;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Beverage batch: ' || v_recipe.name,
    jsonb_build_object('batch_id', v_id, 'produced', p_produced, 'unit', p_unit, 'cost', v_cost));

  PERFORM public.write_audit(v_business_id, 'beverage_batch', v_id, 'created', NULL,
    jsonb_build_object('recipe', v_recipe.name, 'recipe_yield', v_recipe.yield_quantity,
      'recipe_yield_unit', v_recipe.unit, 'scale', v_scale,
      'produced', p_produced, 'unit', p_unit, 'cost', v_cost,
      'deductions', v_deductions, 'ingredient_shortfalls', v_short), p_note);

  RETURN v_id;
END $function$;

REVOKE ALL ON FUNCTION public.add_buffet_production(uuid, numeric, text, uuid, uuid, text, numeric, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_buffet_production(uuid, numeric, text, uuid, uuid, text, numeric, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) TO authenticated;