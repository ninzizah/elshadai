ALTER TABLE public.production_records
  ADD COLUMN IF NOT EXISTS ingredient_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS recipe_id uuid REFERENCES public.recipes(id);

-- ============================================================
-- ONE SALE FOR EVERYTHING
-- ============================================================
CREATE OR REPLACE FUNCTION public.record_universal_sale(
  p_lines jsonb,
  p_payment_method payment_method DEFAULT 'cash'::payment_method,
  p_payment_account_id uuid DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_override boolean DEFAULT false,
  p_override_reason text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id uuid; v_sale_id uuid; v_line jsonb; v_kind text;
  v_customer_name text; v_credit boolean;
  v_basket numeric := 0; v_retail_total numeric := 0; v_retail_profit numeric := 0;
  v_product RECORD; v_qty numeric; v_price numeric; v_line_total numeric; v_line_cost numeric;
  v_ss RECORD; v_recipe RECORD; v_needed_ml numeric; v_left_ml numeric; v_available_ml numeric;
  v_batch RECORD; v_batch_ml numeric; v_take_ml numeric; v_batch_unit_ml numeric; v_alloc_cost numeric;
  v_session RECORD; v_item RECORD; v_sel jsonb; v_amount numeric; v_rsale_id uuid;
  v_dept uuid; v_names text[] := '{}';
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'The sale is empty'; END IF;

  v_credit := COALESCE(p_payment_method,'cash') = 'credit';
  IF p_override AND NOT public.is_manager() THEN
    RAISE EXCEPTION 'You are not allowed to sell beyond the remaining stock';
  END IF;
  IF v_credit THEN
    IF p_customer_id IS NULL THEN RAISE EXCEPTION 'A customer is required for a credit sale'; END IF;
    SELECT name INTO v_customer_name FROM public.customers
      WHERE id = p_customer_id AND business_id = v_business_id;
    IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;
  END IF;

  INSERT INTO public.sales (business_id, total, profit, basket_total, kind, note, customer_id,
    is_credit, department_id, staff_id, payment_method, payment_account_id)
  VALUES (v_business_id, 0, 0, 0, 'universal', p_note, p_customer_id,
    v_credit, p_department_id, auth.uid(), COALESCE(p_payment_method,'cash'),
    CASE WHEN v_credit THEN NULL ELSE p_payment_account_id END)
  RETURNING id INTO v_sale_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_kind := COALESCE(v_line->>'kind', 'product');

    ------------------------------------------------------------------ product
    IF v_kind = 'product' THEN
      v_qty := COALESCE((v_line->>'quantity')::numeric, 0);
      IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;

      SELECT * INTO v_product FROM public.products
        WHERE id = (v_line->>'product_id')::uuid AND business_id = v_business_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
      IF v_product.product_type = 'ingredient' THEN
        RAISE EXCEPTION '% is a raw ingredient and cannot be sold', v_product.name;
      END IF;
      IF v_product.quantity < v_qty AND NOT p_override THEN
        RAISE EXCEPTION 'Not enough % in stock', v_product.name;
      END IF;

      v_price := COALESCE((v_line->>'unit_price')::numeric, v_product.selling_price);
      v_line_total := v_qty * v_price;
      v_line_cost := v_qty * v_product.buying_price;
      v_dept := COALESCE((v_line->>'department_id')::uuid, v_product.department_id, p_department_id);

      INSERT INTO public.sale_items (sale_id, product_id, product_name, quantity, unit_price,
        buying_price_snapshot, line_total, line_profit)
      VALUES (v_sale_id, v_product.id, v_product.name, v_qty, v_price,
        v_product.buying_price, v_line_total, v_line_total - v_line_cost);

      INSERT INTO public.sale_lines (business_id, sale_id, line_kind, product_id, department_id,
        item_name, quantity, unit, unit_price, line_total, cost, profit)
      VALUES (v_business_id, v_sale_id, 'product', v_product.id, v_dept,
        v_product.name, v_qty, v_product.unit, v_price, v_line_total, v_line_cost, v_line_total - v_line_cost);

      UPDATE public.products SET quantity = GREATEST(0, quantity - v_qty) WHERE id = v_product.id;

      v_retail_total := v_retail_total + v_line_total;
      v_retail_profit := v_retail_profit + (v_line_total - v_line_cost);
      v_basket := v_basket + v_line_total;
      v_names := array_append(v_names, v_product.name);

    ------------------------------------------------------------ drink / serving
    ELSIF v_kind = 'serving_size' THEN
      v_qty := COALESCE((v_line->>'quantity')::numeric, 0);
      IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;

      SELECT * INTO v_ss FROM public.serving_sizes
        WHERE id = (v_line->>'serving_size_id')::uuid AND business_id = v_business_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Serving size not found'; END IF;
      IF v_ss.recipe_id IS NULL THEN RAISE EXCEPTION 'Serving size % has no drink', v_ss.name; END IF;
      SELECT * INTO v_recipe FROM public.recipes WHERE id = v_ss.recipe_id AND business_id = v_business_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Recipe not found'; END IF;

      v_needed_ml := public.to_ml_strict(v_ss.volume, v_ss.unit) * v_qty;
      IF v_needed_ml <= 0 THEN RAISE EXCEPTION 'Serving size % has no volume', v_ss.name; END IF;
      v_left_ml := v_needed_ml; v_alloc_cost := 0;

      SELECT COALESCE(SUM(public.to_ml_strict(remaining_quantity, unit)), 0) INTO v_available_ml
        FROM public.production_batches
       WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0;
      IF v_available_ml < v_needed_ml AND NOT p_override THEN
        RAISE EXCEPTION 'Not enough % remaining', v_recipe.name;
      END IF;

      v_line_total := v_ss.price * v_qty;
      v_dept := COALESCE((v_line->>'department_id')::uuid, p_department_id, v_recipe.department_id);

      INSERT INTO public.restaurant_sales (business_id, department_id, recipe_id, serving_size_id,
        customer_id, kind, item_name, quantity, unit_price, total, payment_method, payment_account_id,
        note, staff_id, volume, volume_unit, cost, profit, override, override_by, override_at,
        override_reason, is_credit, parent_sale_id)
      VALUES (v_business_id, v_dept, v_ss.recipe_id, v_ss.id, p_customer_id, 'a_la_carte',
        v_recipe.name || ' — ' || v_ss.name, v_qty, v_ss.price, v_line_total,
        COALESCE(p_payment_method,'cash'),
        CASE WHEN v_credit THEN NULL ELSE p_payment_account_id END,
        p_note, auth.uid(), v_needed_ml, 'ml', 0, 0,
        p_override, CASE WHEN p_override THEN auth.uid() END,
        CASE WHEN p_override THEN now() END,
        CASE WHEN p_override THEN p_override_reason END, v_credit, v_sale_id)
      RETURNING id INTO v_rsale_id;

      FOR v_batch IN
        SELECT * FROM public.production_batches
         WHERE business_id = v_business_id AND recipe_id = v_ss.recipe_id AND remaining_quantity > 0
         ORDER BY batch_date ASC, created_at ASC FOR UPDATE
      LOOP
        EXIT WHEN v_left_ml <= 0;
        v_batch_unit_ml := public.to_ml_strict(1, v_batch.unit);
        v_batch_ml := public.to_ml_strict(v_batch.remaining_quantity, v_batch.unit);
        v_take_ml := LEAST(v_left_ml, v_batch_ml);
        v_line_cost := 0;
        IF public.to_ml_strict(v_batch.produced_quantity, v_batch.unit) > 0 THEN
          v_line_cost := v_take_ml * (v_batch.ingredient_cost / public.to_ml_strict(v_batch.produced_quantity, v_batch.unit));
        END IF;
        v_alloc_cost := v_alloc_cost + v_line_cost;

        INSERT INTO public.sale_batch_allocations (business_id, restaurant_sale_id, batch_id, volume_ml, cost)
        VALUES (v_business_id, v_rsale_id, v_batch.id, v_take_ml, v_line_cost);

        UPDATE public.production_batches
           SET remaining_quantity = GREATEST(0, remaining_quantity - (v_take_ml / v_batch_unit_ml)),
               sold_quantity = sold_quantity + (v_take_ml / v_batch_unit_ml)
         WHERE id = v_batch.id;

        v_left_ml := v_left_ml - v_take_ml;
      END LOOP;

      UPDATE public.restaurant_sales SET cost = v_alloc_cost, profit = v_line_total - v_alloc_cost
        WHERE id = v_rsale_id;

      INSERT INTO public.sale_lines (business_id, sale_id, restaurant_sale_id, line_kind, serving_size_id,
        recipe_id, department_id, item_name, quantity, unit, unit_price, line_total, cost, profit)
      VALUES (v_business_id, v_sale_id, v_rsale_id, 'serving_size', v_ss.id, v_ss.recipe_id, v_dept,
        v_recipe.name || ' — ' || v_ss.name, v_qty, v_ss.unit, v_ss.price, v_line_total,
        v_alloc_cost, v_line_total - v_alloc_cost);

      v_basket := v_basket + v_line_total;
      v_names := array_append(v_names, v_recipe.name || ' — ' || v_ss.name);

    ------------------------------------------------------------------- buffet
    ELSIF v_kind = 'buffet' THEN
      v_amount := COALESCE((v_line->>'amount')::numeric, 0);
      IF v_amount < 0 THEN RAISE EXCEPTION 'The amount cannot be negative'; END IF;

      SELECT * INTO v_session FROM public.buffet_sessions
        WHERE id = (v_line->>'session_id')::uuid AND business_id = v_business_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;
      IF v_session.status <> 'open'::public.buffet_session_status THEN
        RAISE EXCEPTION 'This buffet is not open for sales';
      END IF;

      INSERT INTO public.restaurant_sales (business_id, department_id, session_id, customer_id, kind,
        item_name, quantity, unit_price, total, payment_method, payment_account_id, note, staff_id,
        volume, volume_unit, cost, profit, is_credit, parent_sale_id)
      VALUES (v_business_id, v_session.department_id, v_session.id, p_customer_id, 'buffet',
        v_session.name, 1, v_amount, v_amount, COALESCE(p_payment_method,'cash'),
        CASE WHEN v_credit THEN NULL ELSE p_payment_account_id END,
        p_note, auth.uid(), 0, NULL, 0, 0, v_credit, v_sale_id)
      RETURNING id INTO v_rsale_id;

      FOR v_sel IN SELECT * FROM jsonb_array_elements(COALESCE(v_line->'selections', '[]'::jsonb)) LOOP
        SELECT * INTO v_item FROM public.buffet_session_items
          WHERE id = (v_sel->>'session_item_id')::uuid AND session_id = v_session.id
            AND business_id = v_business_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'That food is not part of this buffet'; END IF;
        v_qty := COALESCE((v_sel->>'quantity')::numeric, 1);
        IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;
        IF NOT v_item.countable THEN v_qty := 1; END IF;

        INSERT INTO public.buffet_plate_items (business_id, session_id, restaurant_sale_id,
          session_item_id, item_name, quantity, countable)
        VALUES (v_business_id, v_session.id, v_rsale_id, v_item.id, v_item.item_name, v_qty, v_item.countable);

        INSERT INTO public.sale_lines (business_id, sale_id, restaurant_sale_id, line_kind,
          session_item_id, department_id, item_name, quantity, unit_price, line_total, cost, profit)
        VALUES (v_business_id, v_sale_id, v_rsale_id, 'buffet_dish', v_item.id, v_session.department_id,
          v_item.item_name, v_qty, 0, 0, 0, 0);
      END LOOP;

      -- the plate price itself is one revenue line
      INSERT INTO public.sale_lines (business_id, sale_id, restaurant_sale_id, line_kind,
        department_id, item_name, quantity, unit_price, line_total, cost, profit)
      VALUES (v_business_id, v_sale_id, v_rsale_id, 'buffet_dish', v_session.department_id,
        v_session.name, 1, v_amount, v_amount, 0, v_amount);

      v_basket := v_basket + v_amount;
      v_names := array_append(v_names, v_session.name);
    ELSE
      RAISE EXCEPTION 'Unknown line type %', v_kind;
    END IF;
  END LOOP;

  UPDATE public.sales
     SET total = v_retail_total, profit = v_retail_profit, basket_total = v_basket
   WHERE id = v_sale_id;

  IF v_credit THEN
    INSERT INTO public.customer_debts (business_id, customer_id, sale_id, amount, remaining, due_date, status)
    VALUES (v_business_id, p_customer_id, v_sale_id, v_basket, v_basket, p_due_date, 'open');
  END IF;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'sale', 'Sale: ' || array_to_string(v_names, ', '),
    jsonb_build_object('sale_id', v_sale_id, 'total', v_basket,
      'payment_method', COALESCE(p_payment_method,'cash'), 'credit', v_credit));

  PERFORM public.write_audit(v_business_id, 'sale', v_sale_id, 'created', NULL,
    jsonb_build_object('basket_total', v_basket, 'lines', p_lines,
      'payment_method', COALESCE(p_payment_method,'cash'),
      'payment_account_id', p_payment_account_id, 'customer_id', p_customer_id), p_note);

  RETURN v_sale_id;
END $function$;

REVOKE ALL ON FUNCTION public.record_universal_sale(jsonb, payment_method, uuid, uuid, uuid, date, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_universal_sale(jsonb, payment_method, uuid, uuid, uuid, date, text, boolean, text) TO authenticated;

-- ============================================================
-- CORRECTING HOW A SALE WAS PAID
-- ============================================================
CREATE OR REPLACE FUNCTION public.edit_universal_sale(
  p_sale_id uuid,
  p_reason text,
  p_payment_method payment_method DEFAULT NULL,
  p_payment_account_id uuid DEFAULT NULL,
  p_customer_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id uuid; v_sale RECORD; v_rsale RECORD; v_before jsonb; v_after jsonb;
  v_method payment_method; v_account uuid; v_is_restaurant boolean := false;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Please say why you are changing this sale';
  END IF;

  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN
    SELECT * INTO v_rsale FROM public.restaurant_sales
      WHERE id = p_sale_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
    IF v_rsale.parent_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'Please correct this on the whole sale instead';
    END IF;
    v_is_restaurant := true;
  END IF;

  v_method := COALESCE(p_payment_method,
    CASE WHEN v_is_restaurant THEN v_rsale.payment_method ELSE v_sale.payment_method END);

  IF (v_method = 'credit') <> (CASE WHEN v_is_restaurant THEN v_rsale.is_credit ELSE v_sale.is_credit END) THEN
    RAISE EXCEPTION 'A credit sale cannot be switched here — record a payment instead';
  END IF;

  v_account := CASE WHEN v_method = 'credit' THEN NULL ELSE p_payment_account_id END;
  IF v_account IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_accounts WHERE id = v_account AND business_id = v_business_id
  ) THEN RAISE EXCEPTION 'Payment account not found'; END IF;

  IF v_is_restaurant THEN
    v_before := jsonb_build_object('payment_method', v_rsale.payment_method,
      'payment_account_id', v_rsale.payment_account_id, 'customer_id', v_rsale.customer_id,
      'note', v_rsale.note, 'total', v_rsale.total);
    UPDATE public.restaurant_sales
       SET payment_method = v_method,
           payment_account_id = v_account,
           customer_id = COALESCE(p_customer_id, customer_id),
           note = COALESCE(p_note, note),
           updated_at = now()
     WHERE id = p_sale_id;
    v_after := jsonb_build_object('payment_method', v_method, 'payment_account_id', v_account,
      'customer_id', COALESCE(p_customer_id, v_rsale.customer_id),
      'note', COALESCE(p_note, v_rsale.note), 'total', v_rsale.total);
    PERFORM public.write_audit(v_business_id,
      CASE WHEN v_rsale.kind = 'buffet' THEN 'buffet_sale' ELSE 'beverage_sale' END,
      p_sale_id, 'payment_corrected', v_before, v_after, p_reason);
  ELSE
    v_before := jsonb_build_object('payment_method', v_sale.payment_method,
      'payment_account_id', v_sale.payment_account_id, 'customer_id', v_sale.customer_id,
      'note', v_sale.note, 'total', v_sale.basket_total);
    UPDATE public.sales
       SET payment_method = v_method,
           payment_account_id = v_account,
           customer_id = COALESCE(p_customer_id, customer_id),
           note = COALESCE(p_note, note)
     WHERE id = p_sale_id;
    UPDATE public.restaurant_sales
       SET payment_method = v_method, payment_account_id = v_account,
           customer_id = COALESCE(p_customer_id, customer_id), updated_at = now()
     WHERE parent_sale_id = p_sale_id;
    v_after := jsonb_build_object('payment_method', v_method, 'payment_account_id', v_account,
      'customer_id', COALESCE(p_customer_id, v_sale.customer_id),
      'note', COALESCE(p_note, v_sale.note), 'total', v_sale.basket_total);
    PERFORM public.write_audit(v_business_id, 'sale', p_sale_id, 'payment_corrected',
      v_before, v_after, p_reason);
  END IF;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'sale', 'Sale payment corrected',
    jsonb_build_object('sale_id', p_sale_id, 'before', v_before, 'after', v_after, 'reason', p_reason));

  RETURN p_sale_id;
END $function$;

REVOKE ALL ON FUNCTION public.edit_universal_sale(uuid, text, payment_method, uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.edit_universal_sale(uuid, text, payment_method, uuid, uuid, text) TO authenticated;

-- ============================================================
-- PRODUCTION NOW CONSUMES INGREDIENTS
-- ============================================================
CREATE OR REPLACE FUNCTION public.record_production(
  p_product_id uuid, p_produced numeric, p_department_id uuid DEFAULT NULL,
  p_wasted numeric DEFAULT 0, p_given_away numeric DEFAULT 0,
  p_date date DEFAULT CURRENT_DATE, p_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id uuid; v_product RECORD; v_id uuid; v_delta numeric;
  v_recipe RECORD; v_scale numeric; v_ing RECORD; v_need numeric; v_taken numeric;
  v_short numeric; v_cost numeric := 0; v_ing_cost numeric;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT * INTO v_product FROM public.products
    WHERE id = p_product_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

  IF COALESCE(p_produced,0) < 0 OR COALESCE(p_wasted,0) < 0 OR COALESCE(p_given_away,0) < 0 THEN
    RAISE EXCEPTION 'Quantities cannot be negative';
  END IF;

  SELECT * INTO v_recipe FROM public.recipes
    WHERE business_id = v_business_id AND output_product_id = p_product_id AND is_active
    ORDER BY created_at DESC LIMIT 1;

  v_delta := COALESCE(p_produced,0) - COALESCE(p_wasted,0) - COALESCE(p_given_away,0);

  INSERT INTO public.production_records (business_id, department_id, product_id, product_name,
    produced, wasted, given_away, production_date, note, staff_id, recipe_id)
  VALUES (v_business_id, COALESCE(p_department_id, v_product.department_id), v_product.id, v_product.name,
    COALESCE(p_produced,0), COALESCE(p_wasted,0), COALESCE(p_given_away,0),
    COALESCE(p_date, CURRENT_DATE), p_note, auth.uid(), v_recipe.id)
  RETURNING id INTO v_id;

  IF v_recipe.id IS NOT NULL AND COALESCE(p_produced,0) > 0 THEN
    BEGIN
      v_scale := public.recipe_production_scale(p_produced, v_product.unit,
                   v_recipe.yield_quantity, v_recipe.unit);
    EXCEPTION WHEN OTHERS THEN
      v_scale := NULL;
    END;
    IF v_scale IS NULL OR v_scale <= 0 THEN
      v_scale := p_produced / NULLIF(v_recipe.yield_quantity, 0);
    END IF;
    v_scale := COALESCE(v_scale, 0);

    FOR v_ing IN
      SELECT ri.quantity, ri.unit AS ri_unit, p.id AS pid, p.name, p.unit AS p_unit,
             p.buying_price, p.quantity AS stock
        FROM public.recipe_ingredients ri
        JOIN public.products p ON p.id = ri.product_id
       WHERE ri.recipe_id = v_recipe.id AND ri.business_id = v_business_id
       FOR UPDATE OF p
    LOOP
      v_need := v_ing.quantity * v_scale;
      BEGIN
        v_need := v_need * COALESCE(public.unit_conversion_factor(COALESCE(v_ing.ri_unit, v_ing.p_unit), v_ing.p_unit), 1);
      EXCEPTION WHEN OTHERS THEN NULL;
      END;
      v_taken := LEAST(v_need, GREATEST(0, v_ing.stock));
      v_short := GREATEST(0, v_need - v_taken);
      v_ing_cost := v_taken * COALESCE(v_ing.buying_price, 0);
      v_cost := v_cost + v_ing_cost;

      UPDATE public.products SET quantity = GREATEST(0, quantity - v_taken) WHERE id = v_ing.pid;

      INSERT INTO public.ingredient_consumption (business_id, product_id, ingredient_name, quantity,
        unit, cost, source, source_id, recipe_id, output_name, shortfall, staff_id)
      VALUES (v_business_id, v_ing.pid, v_ing.name, v_taken, v_ing.p_unit, v_ing_cost,
        'production', v_id, v_recipe.id, v_product.name, v_short, auth.uid());

      IF v_short > 0 THEN
        PERFORM public.write_audit(v_business_id, 'production', v_id, 'ingredient_shortfall', NULL,
          jsonb_build_object('ingredient', v_ing.name, 'needed', v_need, 'used', v_taken,
            'shortfall', v_short, 'product', v_product.name),
          'Recorded production used more ' || v_ing.name || ' than was in stock');
      END IF;
    END LOOP;

    UPDATE public.production_records SET ingredient_cost = v_cost WHERE id = v_id;

    IF v_product.product_type <> 'produced' THEN
      UPDATE public.products SET product_type = 'produced' WHERE id = v_product.id;
    END IF;
  END IF;

  UPDATE public.products
     SET quantity = GREATEST(0, quantity + v_delta),
         buying_price = CASE
           WHEN v_recipe.id IS NOT NULL AND COALESCE(p_produced,0) > 0 AND v_cost > 0
             THEN v_cost / p_produced ELSE buying_price END
   WHERE id = v_product.id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Produced: ' || v_product.name,
    jsonb_build_object('product_id', v_product.id, 'produced', COALESCE(p_produced,0),
      'wasted', COALESCE(p_wasted,0), 'given_away', COALESCE(p_given_away,0),
      'ingredient_cost', v_cost, 'recipe_id', v_recipe.id));

  RETURN v_id;
END $function$;

REVOKE ALL ON FUNCTION public.record_production(uuid, numeric, uuid, numeric, numeric, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_production(uuid, numeric, uuid, numeric, numeric, date, text) TO authenticated;
