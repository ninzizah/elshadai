CREATE OR REPLACE FUNCTION public.recipe_production_scale(
  p_produced_quantity numeric,
  p_produced_unit text,
  p_yield_quantity numeric,
  p_yield_unit text
) RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_factor numeric;
BEGIN
  IF p_produced_quantity IS NULL OR p_produced_quantity <= 0 THEN
    RAISE EXCEPTION 'Produced quantity must be positive';
  END IF;
  IF p_yield_quantity IS NULL OR p_yield_quantity <= 0 THEN
    RAISE EXCEPTION 'Recipe yield quantity must be positive';
  END IF;
  v_factor := public.unit_conversion_factor(p_produced_unit, p_yield_unit);
  IF v_factor IS NULL THEN
    RAISE EXCEPTION 'Finished unit % cannot be converted to recipe yield unit %', p_produced_unit, p_yield_unit;
  END IF;
  RETURN (p_produced_quantity * v_factor) / p_yield_quantity;
END;
$$;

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
  PERFORM public.to_ml_strict(p_produced, p_unit);

  SELECT * INTO v_recipe FROM public.recipes WHERE id = p_recipe_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF coalesce(v_recipe.yield_quantity,0) <= 0 THEN RAISE EXCEPTION 'Recipe % has no yield quantity', v_recipe.name; END IF;
  IF public.unit_family(v_recipe.unit) <> 'volume' THEN
    RAISE EXCEPTION 'Beverage recipe % must have a volume yield such as liter or ml, not %', v_recipe.name, v_recipe.unit;
  END IF;

  v_scale := public.recipe_production_scale(p_produced, p_unit, v_recipe.yield_quantity, v_recipe.unit);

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
    p_produced, 0, v_cost, 'completed', p_note, auth.uid(), lower(btrim(p_unit)), p_produced, 0, p_label)
  RETURNING id INTO v_id;

  FOR v_ing IN SELECT * FROM jsonb_array_elements(v_deductions) AS e(d) LOOP
    UPDATE public.products
       SET quantity = quantity - (v_ing.d->>'quantity')::numeric
     WHERE id = (v_ing.d->>'product_id')::uuid;
  END LOOP;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Beverage batch: ' || v_recipe.name,
    jsonb_build_object('batch_id', v_id, 'produced', p_produced, 'unit', p_unit, 'cost', v_cost));

  PERFORM public.write_audit(v_business_id, 'beverage_batch', v_id, 'created', NULL,
    jsonb_build_object('recipe', v_recipe.name, 'recipe_yield', v_recipe.yield_quantity,
      'recipe_yield_unit', v_recipe.unit, 'scale', v_scale, 'produced', p_produced,
      'unit', p_unit, 'cost', v_cost, 'deductions', v_deductions), p_note);

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.add_buffet_production(
  p_session_id UUID,
  p_quantity NUMERIC,
  p_unit TEXT,
  p_recipe_id UUID DEFAULT NULL,
  p_product_id UUID DEFAULT NULL,
  p_item_name TEXT DEFAULT NULL,
  p_manual_unit_cost NUMERIC DEFAULT NULL,
  p_countable BOOLEAN DEFAULT false,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id UUID; v_session RECORD; v_recipe RECORD; v_prod RECORD; v_ing RECORD;
  v_scale NUMERIC; v_factor NUMERIC; v_need NUMERIC; v_cost NUMERIC := 0; v_count INT := 0;
  v_name TEXT; v_id UUID; v_deductions JSONB := '[]'::jsonb; v_d JSONB;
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
    IF lower(btrim(v_recipe.unit)) = 'plate' THEN RAISE EXCEPTION 'A buffet recipe yield must use the actual food unit, not plate'; END IF;
    v_name := COALESCE(NULLIF(btrim(COALESCE(p_item_name,'')),''), v_recipe.name);

    v_scale := public.recipe_production_scale(p_quantity, p_unit, v_recipe.yield_quantity, v_recipe.unit);

    FOR v_ing IN SELECT * FROM public.recipe_ingredients WHERE recipe_id = p_recipe_id AND business_id = v_business_id LOOP
      v_count := v_count + 1;
      SELECT * INTO v_prod FROM public.products
        WHERE id = v_ing.product_id AND business_id = v_business_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'An ingredient of % is missing from inventory', v_recipe.name; END IF;
      v_factor := public.unit_conversion_factor(COALESCE(v_ing.unit, v_prod.unit), v_prod.unit);
      IF v_factor IS NULL THEN
        RAISE EXCEPTION 'Cannot convert % to % for ingredient %', COALESCE(v_ing.unit, v_prod.unit), v_prod.unit, v_prod.name;
      END IF;
      v_need := v_ing.quantity * v_scale * v_factor;
      IF v_prod.quantity < v_need THEN
        RAISE EXCEPTION 'Not enough %: need % %, only % % in stock',
          v_prod.name, round(v_need,3), v_prod.unit, round(v_prod.quantity,3), v_prod.unit;
      END IF;
      v_cost := v_cost + v_need * v_prod.buying_price;
      v_deductions := v_deductions || jsonb_build_object('product_id', v_prod.id, 'product_name', v_prod.name,
        'quantity', v_need, 'unit', v_prod.unit);
    END LOOP;
    IF v_count = 0 THEN RAISE EXCEPTION 'Recipe % has no ingredients', v_recipe.name; END IF;

  ELSIF p_product_id IS NOT NULL THEN
    SELECT * INTO v_prod FROM public.products
      WHERE id = p_product_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    v_name := COALESCE(NULLIF(btrim(COALESCE(p_item_name,'')),''), v_prod.name);
    v_factor := public.unit_conversion_factor(p_unit, v_prod.unit);
    IF v_factor IS NULL THEN
      RAISE EXCEPTION 'Cannot convert % to % for %', p_unit, v_prod.unit, v_prod.name;
    END IF;
    v_need := p_quantity * v_factor;
    IF v_prod.quantity < v_need THEN
      RAISE EXCEPTION 'Not enough %: need % %, only % % in stock',
        v_prod.name, round(v_need,3), v_prod.unit, round(v_prod.quantity,3), v_prod.unit;
    END IF;
    v_cost := v_need * v_prod.buying_price;
    v_deductions := jsonb_build_array(jsonb_build_object('product_id', v_prod.id, 'product_name', v_prod.name,
      'quantity', v_need, 'unit', v_prod.unit));

  ELSE
    IF p_manual_unit_cost IS NULL OR p_manual_unit_cost < 0 THEN
      RAISE EXCEPTION 'Choose a recipe or a product, or enter the cost per unit';
    END IF;
    v_name := NULLIF(btrim(COALESCE(p_item_name,'')),'');
    IF v_name IS NULL THEN RAISE EXCEPTION 'A dish name is required'; END IF;
    v_cost := p_manual_unit_cost * p_quantity;
  END IF;

  FOR v_d IN SELECT * FROM jsonb_array_elements(v_deductions) LOOP
    UPDATE public.products SET quantity = quantity - (v_d->>'quantity')::NUMERIC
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
      'quantity', p_quantity, 'unit', p_unit, 'cost', v_cost, 'deductions', v_deductions), p_note);

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.reconcile_buffet_session(
  p_session_id UUID,
  p_items JSONB,
  p_expenses_total NUMERIC DEFAULT 0,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id UUID; v_session RECORD; v_row JSONB; v_item RECORD;
  v_leftover NUMERIC; v_staff NUMERIC; v_free NUMERIC;
  v_production NUMERIC := 0; v_remaining NUMERIC := 0; v_waste NUMERIC := 0;
  v_staff_val NUMERIC := 0; v_free_val NUMERIC := 0; v_consumed NUMERIC := 0;
  v_revenue NUMERIC := 0; v_plates INT := 0; v_gross NUMERIC; v_net NUMERIC; v_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can reconcile a buffet'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions
    WHERE id = p_session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;
  IF v_session.status <> 'closing'::public.buffet_session_status THEN
    RAISE EXCEPTION 'Close the buffet before reconciling it';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) LOOP
    SELECT * INTO v_item FROM public.buffet_session_items
      WHERE id = (v_row->>'item_id')::UUID AND session_id = p_session_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dish not found in this buffet'; END IF;
    v_leftover := GREATEST(0, COALESCE((v_row->>'leftover')::NUMERIC, 0));
    v_staff := GREATEST(0, COALESCE((v_row->>'staff_meal')::NUMERIC, v_item.staff_meal_quantity));
    v_free := GREATEST(0, COALESCE((v_row->>'complimentary')::NUMERIC, v_item.complimentary_quantity));
    IF v_leftover + v_staff + v_free + v_item.wasted_quantity > v_item.produced_quantity + 0.0001 THEN
      RAISE EXCEPTION 'For % the leftover, waste and free food are more than what was prepared', v_item.item_name;
    END IF;
    UPDATE public.buffet_session_items
       SET leftover_quantity = v_leftover, staff_meal_quantity = v_staff, complimentary_quantity = v_free
     WHERE id = v_item.id;
  END LOOP;

  FOR v_item IN SELECT * FROM public.buffet_session_items WHERE session_id = p_session_id LOOP
    v_production := v_production + v_item.production_cost;
    v_remaining := v_remaining + v_item.leftover_quantity * v_item.unit_cost;
    v_waste := v_waste + v_item.wasted_quantity * v_item.unit_cost;
    v_staff_val := v_staff_val + v_item.staff_meal_quantity * v_item.unit_cost;
    v_free_val := v_free_val + v_item.complimentary_quantity * v_item.unit_cost;
  END LOOP;

  v_consumed := GREATEST(0, v_production - v_remaining - v_waste - v_staff_val - v_free_val);

  SELECT COALESCE(SUM(total),0), COUNT(*) INTO v_revenue, v_plates
    FROM public.restaurant_sales WHERE session_id = p_session_id AND business_id = v_business_id;

  v_gross := v_revenue - v_consumed;
  v_net := v_gross - GREATEST(0, COALESCE(p_expenses_total,0));

  INSERT INTO public.buffet_reconciliations (business_id, session_id, plates_sold, expected_amount, actual_amount,
    variance, waste_value, note, reconciled_by, production_cost, remaining_value, consumed_cost,
    staff_meal_value, complimentary_value, revenue, gross_profit, expenses_total, net_profit)
  VALUES (v_business_id, p_session_id, v_plates, v_revenue, v_revenue, 0, v_waste, p_note, auth.uid(),
    v_production, v_remaining, v_consumed, v_staff_val, v_free_val, v_revenue, v_gross,
    GREATEST(0, COALESCE(p_expenses_total,0)), v_net)
  ON CONFLICT (session_id) DO UPDATE SET
    plates_sold = EXCLUDED.plates_sold, expected_amount = EXCLUDED.expected_amount,
    actual_amount = EXCLUDED.actual_amount, waste_value = EXCLUDED.waste_value, note = EXCLUDED.note,
    reconciled_by = EXCLUDED.reconciled_by, production_cost = EXCLUDED.production_cost,
    remaining_value = EXCLUDED.remaining_value, consumed_cost = EXCLUDED.consumed_cost,
    staff_meal_value = EXCLUDED.staff_meal_value, complimentary_value = EXCLUDED.complimentary_value,
    revenue = EXCLUDED.revenue, gross_profit = EXCLUDED.gross_profit,
    expenses_total = EXCLUDED.expenses_total, net_profit = EXCLUDED.net_profit
  RETURNING id INTO v_id;

  UPDATE public.buffet_sessions
     SET status = 'closed'::public.buffet_session_status, closed_at = now(), closed_by = auth.uid(),
         ended_at = COALESCE(ended_at, now())
   WHERE id = p_session_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'day_close', 'Buffet closed: ' || v_session.name,
    jsonb_build_object('session_id', p_session_id, 'revenue', v_revenue, 'consumed_cost', v_consumed,
      'gross_profit', v_gross, 'net_profit', v_net, 'plates', v_plates));

  PERFORM public.write_audit(v_business_id, 'buffet_reconciliation', v_id, 'created', NULL,
    jsonb_build_object('session_id', p_session_id, 'production_cost', v_production, 'remaining_value', v_remaining,
      'consumed_cost', v_consumed, 'waste_value', v_waste, 'staff_meal_value', v_staff_val,
      'complimentary_value', v_free_val, 'revenue', v_revenue, 'gross_profit', v_gross,
      'expenses', p_expenses_total, 'net_profit', v_net), p_note);

  RETURN v_id;
END $$;