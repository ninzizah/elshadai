-- ============ Stage 4: Buffet sales & reconciliation ============
-- Additive only. No existing table, function or policy is modified.

ALTER TYPE public.buffet_session_status ADD VALUE IF NOT EXISTS 'draft' BEFORE 'open';
ALTER TYPE public.buffet_session_status ADD VALUE IF NOT EXISTS 'closing' BEFORE 'closed';

-- ---------- sessions ----------
ALTER TABLE public.buffet_sessions
  ADD COLUMN IF NOT EXISTS shift TEXT,
  ADD COLUMN IF NOT EXISTS chef_id UUID,
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS closed_by UUID,
  ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reopened_by UUID,
  ADD COLUMN IF NOT EXISTS reopen_reason TEXT;

-- ---------- dishes prepared for the session ----------
ALTER TABLE public.buffet_session_items
  ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'kg',
  ADD COLUMN IF NOT EXISTS produced_quantity NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_cost NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS production_cost NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS staff_meal_quantity NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS complimentary_quantity NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS countable BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS note TEXT;

-- ---------- what each customer took ----------
CREATE TABLE IF NOT EXISTS public.buffet_plate_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.buffet_sessions(id) ON DELETE CASCADE,
  restaurant_sale_id UUID NOT NULL REFERENCES public.restaurant_sales(id) ON DELETE CASCADE,
  session_item_id UUID REFERENCES public.buffet_session_items(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  quantity NUMERIC NOT NULL DEFAULT 1,
  countable BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.buffet_plate_items TO authenticated;
GRANT ALL ON public.buffet_plate_items TO service_role;
ALTER TABLE public.buffet_plate_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buffet plate items in my business"
  ON public.buffet_plate_items FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

CREATE INDEX IF NOT EXISTS buffet_plate_items_session_idx ON public.buffet_plate_items(session_id);

-- ---------- waste / adjustments ----------
CREATE TABLE IF NOT EXISTS public.buffet_waste_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES public.buffet_sessions(id) ON DELETE CASCADE,
  session_item_id UUID NOT NULL REFERENCES public.buffet_session_items(id) ON DELETE CASCADE,
  quantity NUMERIC NOT NULL,
  unit TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  staff_id UUID,
  reverses_event_id UUID REFERENCES public.buffet_waste_events(id),
  corrected BOOLEAN NOT NULL DEFAULT false,
  corrected_at TIMESTAMPTZ,
  corrected_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.buffet_waste_events TO authenticated;
GRANT ALL ON public.buffet_waste_events TO service_role;
ALTER TABLE public.buffet_waste_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buffet waste in my business"
  ON public.buffet_waste_events FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

CREATE INDEX IF NOT EXISTS buffet_waste_session_idx ON public.buffet_waste_events(session_id);

-- ---------- frozen reconciliation results ----------
ALTER TABLE public.buffet_reconciliations
  ADD COLUMN IF NOT EXISTS production_cost NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remaining_value NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consumed_cost NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS staff_meal_value NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS complimentary_value NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS revenue NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gross_profit NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expenses_total NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_profit NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS corrected BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS corrected_by UUID,
  ADD COLUMN IF NOT EXISTS correction_reason TEXT;

-- ================= server-side actions =================

CREATE OR REPLACE FUNCTION public.create_buffet_session(
  p_name TEXT,
  p_session_date DATE DEFAULT CURRENT_DATE,
  p_shift TEXT DEFAULT NULL,
  p_department_id UUID DEFAULT NULL,
  p_chef_id UUID DEFAULT NULL,
  p_price_per_plate NUMERIC DEFAULT 0,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_business_id UUID; v_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can create a buffet'; END IF;
  IF p_name IS NULL OR btrim(p_name) = '' THEN RAISE EXCEPTION 'A buffet name is required'; END IF;

  INSERT INTO public.buffet_sessions (business_id, department_id, name, session_date, shift, chef_id,
    price_per_plate, status, note, staff_id)
  VALUES (v_business_id, p_department_id, btrim(p_name), COALESCE(p_session_date, CURRENT_DATE),
    NULLIF(btrim(COALESCE(p_shift,'')),''), p_chef_id, GREATEST(0, COALESCE(p_price_per_plate,0)),
    'draft'::public.buffet_session_status, p_note, auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_business_id, 'buffet_session', v_id, 'created', NULL,
    jsonb_build_object('name', p_name, 'date', p_session_date, 'shift', p_shift), p_note);
  RETURN v_id;
END $$;

-- Record a dish prepared for the buffet. Cost is computed now and frozen.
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
    v_name := COALESCE(NULLIF(btrim(COALESCE(p_item_name,'')),''), v_recipe.name);

    v_factor := public.unit_conversion_factor(p_unit, v_recipe.unit);
    IF v_factor IS NULL THEN
      RAISE EXCEPTION 'Cannot convert % to the recipe unit % for %', p_unit, v_recipe.unit, v_recipe.name;
    END IF;
    v_scale := (p_quantity * v_factor) / v_recipe.yield_quantity;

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
    jsonb_build_object('session_id', p_session_id, 'dish', v_name, 'quantity', p_quantity,
      'unit', p_unit, 'cost', v_cost, 'deductions', v_deductions), p_note);

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.set_buffet_status(
  p_session_id UUID,
  p_status TEXT,
  p_reason TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_business_id UUID; v_session RECORD; v_new public.buffet_session_status;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can change the buffet status'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions
    WHERE id = p_session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;

  v_new := p_status::public.buffet_session_status;

  IF v_new = 'open'::public.buffet_session_status THEN
    IF v_session.status = 'closed'::public.buffet_session_status THEN
      IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required to reopen a closed buffet'; END IF;
      UPDATE public.buffet_sessions
         SET status = v_new, reopened_at = now(), reopened_by = auth.uid(), reopen_reason = p_reason,
             ended_at = NULL, closed_at = NULL
       WHERE id = p_session_id;
    ELSE
      UPDATE public.buffet_sessions SET status = v_new, started_at = COALESCE(started_at, now()) WHERE id = p_session_id;
    END IF;
  ELSIF v_new = 'closing'::public.buffet_session_status THEN
    IF v_session.status <> 'open'::public.buffet_session_status THEN RAISE EXCEPTION 'Only an open buffet can be closed'; END IF;
    UPDATE public.buffet_sessions SET status = v_new, ended_at = now() WHERE id = p_session_id;
  ELSE
    RAISE EXCEPTION 'Unsupported status change';
  END IF;

  PERFORM public.write_audit(v_business_id, 'buffet_session', p_session_id, 'status_changed',
    jsonb_build_object('status', v_session.status), jsonb_build_object('status', v_new), p_reason);
END $$;

-- One customer plate: sale + food selections in a single all-or-nothing step.
CREATE OR REPLACE FUNCTION public.record_buffet_plate(
  p_session_id UUID,
  p_selections JSONB,
  p_amount NUMERIC,
  p_payment_method payment_method DEFAULT 'cash',
  p_payment_account_id UUID DEFAULT NULL,
  p_customer_id UUID DEFAULT NULL,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_business_id UUID; v_session RECORD; v_sale_id UUID; v_sel JSONB; v_item RECORD;
  v_qty NUMERIC; v_names TEXT[] := '{}'; v_count INT := 0; v_customer_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN RAISE EXCEPTION 'The amount cannot be negative'; END IF;
  IF p_selections IS NULL OR jsonb_array_length(p_selections) = 0 THEN RAISE EXCEPTION 'Select at least one food'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions
    WHERE id = p_session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;
  IF v_session.status <> 'open'::public.buffet_session_status THEN
    RAISE EXCEPTION 'This buffet is not open for sales';
  END IF;

  IF p_payment_method = 'credit' THEN
    IF p_customer_id IS NULL THEN RAISE EXCEPTION 'A customer is required for a credit sale'; END IF;
    SELECT name INTO v_customer_name FROM public.customers
      WHERE id = p_customer_id AND business_id = v_business_id;
    IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;
  END IF;

  INSERT INTO public.restaurant_sales (business_id, department_id, session_id, customer_id, kind, item_name,
    quantity, unit_price, total, payment_method, payment_account_id, note, staff_id,
    volume, volume_unit, cost, profit, is_credit)
  VALUES (v_business_id, v_session.department_id, p_session_id, p_customer_id, 'buffet',
    v_session.name, 1, p_amount, p_amount, COALESCE(p_payment_method,'cash'),
    CASE WHEN p_payment_method = 'credit' THEN NULL ELSE p_payment_account_id END,
    p_note, auth.uid(), 0, NULL, 0, 0, p_payment_method = 'credit')
  RETURNING id INTO v_sale_id;

  FOR v_sel IN SELECT * FROM jsonb_array_elements(p_selections) LOOP
    SELECT * INTO v_item FROM public.buffet_session_items
      WHERE id = (v_sel->>'session_item_id')::UUID AND session_id = p_session_id AND business_id = v_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That food is not part of this buffet'; END IF;
    v_qty := COALESCE((v_sel->>'quantity')::NUMERIC, 1);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
    IF NOT v_item.countable THEN v_qty := 1; END IF;

    INSERT INTO public.buffet_plate_items (business_id, session_id, restaurant_sale_id, session_item_id,
      item_name, quantity, countable)
    VALUES (v_business_id, p_session_id, v_sale_id, v_item.id, v_item.item_name, v_qty, v_item.countable);

    v_names := array_append(v_names, v_item.item_name || CASE WHEN v_item.countable THEN ' x' || v_qty::TEXT ELSE '' END);
    v_count := v_count + 1;
  END LOOP;

  IF p_payment_method = 'credit' THEN
    INSERT INTO public.customer_debts (business_id, customer_id, sale_id, amount, remaining, status)
    VALUES (v_business_id, p_customer_id, NULL, p_amount, p_amount, 'open');
  END IF;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'sale', 'Buffet plate: ' || v_session.name,
    jsonb_build_object('session_id', p_session_id, 'restaurant_sale_id', v_sale_id, 'total', p_amount,
      'payment_method', COALESCE(p_payment_method,'cash'), 'foods', v_names));

  PERFORM public.write_audit(v_business_id, 'buffet_sale', v_sale_id, 'created', NULL,
    jsonb_build_object('session_id', p_session_id, 'amount', p_amount, 'foods', v_names,
      'payment_method', COALESCE(p_payment_method,'cash'), 'payment_account_id', p_payment_account_id,
      'customer_id', p_customer_id), p_note);

  RETURN v_sale_id;
END $$;

CREATE OR REPLACE FUNCTION public.record_buffet_waste(
  p_session_item_id UUID,
  p_quantity NUMERIC,
  p_reason TEXT,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_business_id UUID; v_item RECORD; v_session RECORD; v_used NUMERIC; v_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF public.current_staff_role() = 'cashier' THEN RAISE EXCEPTION 'You are not allowed to record buffet waste'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO v_item FROM public.buffet_session_items
    WHERE id = p_session_item_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dish not found'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions WHERE id = v_item.session_id FOR UPDATE;
  IF v_session.status = 'closed'::public.buffet_session_status THEN
    RAISE EXCEPTION 'This buffet is closed. Use a correction instead.';
  END IF;

  v_used := v_item.leftover_quantity + v_item.wasted_quantity + v_item.staff_meal_quantity + v_item.complimentary_quantity;
  IF v_used + p_quantity > v_item.produced_quantity THEN
    RAISE EXCEPTION 'That is more than the quantity prepared for %', v_item.item_name;
  END IF;

  INSERT INTO public.buffet_waste_events (business_id, session_id, session_item_id, quantity, unit, reason, note, staff_id)
  VALUES (v_business_id, v_item.session_id, v_item.id, p_quantity, v_item.unit, p_reason, p_note, auth.uid())
  RETURNING id INTO v_id;

  IF p_reason = 'staff_meal' THEN
    UPDATE public.buffet_session_items SET staff_meal_quantity = staff_meal_quantity + p_quantity WHERE id = v_item.id;
  ELSIF p_reason = 'complimentary' THEN
    UPDATE public.buffet_session_items SET complimentary_quantity = complimentary_quantity + p_quantity WHERE id = v_item.id;
  ELSE
    UPDATE public.buffet_session_items SET wasted_quantity = wasted_quantity + p_quantity WHERE id = v_item.id;
  END IF;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'production', 'Buffet waste: ' || v_item.item_name,
    jsonb_build_object('session_id', v_item.session_id, 'quantity', p_quantity, 'unit', v_item.unit, 'reason', p_reason));

  PERFORM public.write_audit(v_business_id, 'buffet_waste', v_id, 'created', NULL,
    jsonb_build_object('session_id', v_item.session_id, 'dish', v_item.item_name, 'quantity', p_quantity,
      'unit', v_item.unit, 'reason', p_reason), p_note);

  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.correct_buffet_waste(
  p_event_id UUID,
  p_actual_quantity NUMERIC,
  p_reason TEXT,
  p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_business_id UUID; v_ev RECORD; v_item RECORD; v_delta NUMERIC; v_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can correct a waste record'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;
  IF p_actual_quantity IS NULL OR p_actual_quantity < 0 THEN RAISE EXCEPTION 'The corrected quantity cannot be negative'; END IF;

  SELECT * INTO v_ev FROM public.buffet_waste_events
    WHERE id = p_event_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Waste record not found'; END IF;
  IF v_ev.corrected THEN RAISE EXCEPTION 'This record has already been corrected'; END IF;
  IF v_ev.reverses_event_id IS NOT NULL THEN RAISE EXCEPTION 'A correction cannot itself be corrected'; END IF;
  IF v_ev.quantity <= 0 THEN RAISE EXCEPTION 'Only a waste entry can be corrected'; END IF;
  IF p_actual_quantity > v_ev.quantity THEN RAISE EXCEPTION 'The corrected quantity cannot be more than the original'; END IF;

  v_delta := v_ev.quantity - p_actual_quantity;

  SELECT * INTO v_item FROM public.buffet_session_items WHERE id = v_ev.session_item_id FOR UPDATE;

  INSERT INTO public.buffet_waste_events (business_id, session_id, session_item_id, quantity, unit, reason,
    note, staff_id, reverses_event_id)
  VALUES (v_business_id, v_ev.session_id, v_ev.session_item_id, -v_delta, v_ev.unit, 'correction',
    p_note, auth.uid(), v_ev.id)
  RETURNING id INTO v_id;

  UPDATE public.buffet_waste_events
     SET corrected = true, corrected_at = now(), corrected_by = auth.uid()
   WHERE id = v_ev.id;

  IF v_ev.reason = 'staff_meal' THEN
    UPDATE public.buffet_session_items SET staff_meal_quantity = GREATEST(0, staff_meal_quantity - v_delta) WHERE id = v_item.id;
  ELSIF v_ev.reason = 'complimentary' THEN
    UPDATE public.buffet_session_items SET complimentary_quantity = GREATEST(0, complimentary_quantity - v_delta) WHERE id = v_item.id;
  ELSE
    UPDATE public.buffet_session_items SET wasted_quantity = GREATEST(0, wasted_quantity - v_delta) WHERE id = v_item.id;
  END IF;

  PERFORM public.write_audit(v_business_id, 'buffet_waste', v_id, 'corrected',
    jsonb_build_object('event_id', v_ev.id, 'quantity', v_ev.quantity, 'unit', v_ev.unit, 'reason', v_ev.reason),
    jsonb_build_object('corrected_to', p_actual_quantity, 'returned', v_delta), p_reason);

  RETURN v_id;
END $$;

-- Enter leftovers / staff meals / complimentary food, then freeze the financial result.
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

  -- Food that stays usable is not charged to the buffet.
  v_consumed := GREATEST(0, v_production - v_remaining);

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

-- Post-closure correction: the original stays, a compensating record is written.
CREATE OR REPLACE FUNCTION public.correct_buffet_reconciliation(
  p_session_id UUID,
  p_revenue_adjustment NUMERIC DEFAULT 0,
  p_cost_adjustment NUMERIC DEFAULT 0,
  p_expenses_total NUMERIC DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_business_id UUID; v_rec RECORD; v_before JSONB; v_consumed NUMERIC; v_revenue NUMERIC;
        v_expenses NUMERIC; v_gross NUMERIC; v_net NUMERIC;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF NOT public.is_manager() THEN RAISE EXCEPTION 'Only an owner or manager can correct a closed buffet'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO v_rec FROM public.buffet_reconciliations
    WHERE session_id = p_session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This buffet has not been reconciled yet'; END IF;

  v_before := jsonb_build_object('revenue', v_rec.revenue, 'consumed_cost', v_rec.consumed_cost,
    'expenses_total', v_rec.expenses_total, 'gross_profit', v_rec.gross_profit, 'net_profit', v_rec.net_profit);

  v_revenue := v_rec.revenue + COALESCE(p_revenue_adjustment,0);
  v_consumed := GREATEST(0, v_rec.consumed_cost + COALESCE(p_cost_adjustment,0));
  v_expenses := GREATEST(0, COALESCE(p_expenses_total, v_rec.expenses_total));
  v_gross := v_revenue - v_consumed;
  v_net := v_gross - v_expenses;

  UPDATE public.buffet_reconciliations
     SET revenue = v_revenue, consumed_cost = v_consumed, expenses_total = v_expenses,
         gross_profit = v_gross, net_profit = v_net, corrected = true, corrected_at = now(),
         corrected_by = auth.uid(), correction_reason = p_reason
   WHERE id = v_rec.id;

  PERFORM public.write_audit(v_business_id, 'buffet_reconciliation', v_rec.id, 'corrected', v_before,
    jsonb_build_object('revenue', v_revenue, 'consumed_cost', v_consumed, 'expenses_total', v_expenses,
      'gross_profit', v_gross, 'net_profit', v_net), p_reason);

  RETURN v_rec.id;
END $$;