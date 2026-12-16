
-- Actor name helper
CREATE OR REPLACE FUNCTION public.current_actor_name()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT full_name FROM public.staff_profiles WHERE user_id = auth.uid() AND is_active LIMIT 1),
    (SELECT owner_name FROM public.businesses WHERE owner_id = auth.uid() LIMIT 1),
    'Unknown'
  );
$$;

CREATE OR REPLACE FUNCTION public.write_audit(
  p_business_id uuid, p_entity_type text, p_entity_id uuid, p_action text,
  p_before jsonb, p_after jsonb, p_reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_log (business_id, actor_id, actor_name, entity_type, entity_id, action, before_data, after_data, reason)
  VALUES (p_business_id, auth.uid(), public.current_actor_name(), p_entity_type, p_entity_id, p_action, p_before, p_after, p_reason);
$$;

-- Sales with department + payment method
DROP FUNCTION IF EXISTS public.record_sale(jsonb, text);
CREATE OR REPLACE FUNCTION public.record_sale(
  p_items jsonb,
  p_note text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_payment_method public.payment_method DEFAULT 'cash')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID; v_sale_id UUID; v_item JSONB; v_product RECORD;
  v_qty NUMERIC; v_price NUMERIC; v_line_total NUMERIC; v_line_profit NUMERIC;
  v_total NUMERIC := 0; v_profit NUMERIC := 0;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  INSERT INTO public.sales (business_id, total, profit, note, department_id, staff_id, payment_method)
    VALUES (v_business_id, 0, 0, p_note, p_department_id, auth.uid(), COALESCE(p_payment_method,'cash'))
    RETURNING id INTO v_sale_id;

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
    v_total := v_total + v_line_total; v_profit := v_profit + v_line_profit;
  END LOOP;

  UPDATE public.sales SET total = v_total, profit = v_profit WHERE id = v_sale_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Sale recorded',
      jsonb_build_object('sale_id', v_sale_id, 'total', v_total, 'items', jsonb_array_length(p_items)));

  PERFORM public.write_audit(v_business_id, 'sale', v_sale_id, 'created', NULL,
    jsonb_build_object('total', v_total, 'items', p_items, 'payment_method', COALESCE(p_payment_method,'cash')), NULL);

  RETURN v_sale_id;
END $$;

DROP FUNCTION IF EXISTS public.record_credit_sale(jsonb, uuid, date, text);
CREATE OR REPLACE FUNCTION public.record_credit_sale(
  p_items jsonb, p_customer_id uuid, p_due_date date DEFAULT NULL,
  p_note text DEFAULT NULL, p_department_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID; v_sale_id UUID; v_item JSONB; v_product RECORD;
  v_qty NUMERIC; v_price NUMERIC; v_line_total NUMERIC; v_line_profit NUMERIC;
  v_total NUMERIC := 0; v_profit NUMERIC := 0; v_customer_name TEXT;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT name INTO v_customer_name FROM public.customers WHERE id = p_customer_id AND business_id = v_business_id;
  IF v_customer_name IS NULL THEN RAISE EXCEPTION 'Customer not found'; END IF;

  INSERT INTO public.sales (business_id, total, profit, note, customer_id, is_credit, department_id, staff_id, payment_method)
    VALUES (v_business_id, 0, 0, p_note, p_customer_id, true, p_department_id, auth.uid(), 'credit')
    RETURNING id INTO v_sale_id;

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
    v_total := v_total + v_line_total; v_profit := v_profit + v_line_profit;
  END LOOP;

  UPDATE public.sales SET total = v_total, profit = v_profit WHERE id = v_sale_id;

  INSERT INTO public.customer_debts (business_id, customer_id, sale_id, amount, remaining, due_date, status)
    VALUES (v_business_id, p_customer_id, v_sale_id, v_total, v_total, p_due_date, 'open');

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Credit sale: ' || v_customer_name,
      jsonb_build_object('sale_id', v_sale_id, 'total', v_total, 'customer_id', p_customer_id, 'credit', true));

  PERFORM public.write_audit(v_business_id, 'sale', v_sale_id, 'created', NULL,
    jsonb_build_object('total', v_total, 'items', p_items, 'payment_method', 'credit', 'customer_id', p_customer_id), NULL);

  RETURN v_sale_id;
END $$;

-- Edit a sale (reason mandatory)
CREATE OR REPLACE FUNCTION public.edit_sale(
  p_sale_id uuid, p_items jsonb, p_reason text,
  p_note text DEFAULT NULL, p_payment_method public.payment_method DEFAULT NULL,
  p_department_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID; v_sale RECORD; v_before JSONB; v_item JSONB; v_product RECORD;
  v_qty NUMERIC; v_price NUMERIC; v_line_total NUMERIC; v_line_profit NUMERIC;
  v_total NUMERIC := 0; v_profit NUMERIC := 0; v_old RECORD; v_debt RECORD; v_paid NUMERIC;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required to edit a sale'; END IF;

  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;

  SELECT jsonb_build_object(
      'total', v_sale.total, 'profit', v_sale.profit, 'note', v_sale.note,
      'payment_method', v_sale.payment_method, 'department_id', v_sale.department_id,
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('product_id', product_id, 'product_name', product_name, 'quantity', quantity, 'unit_price', unit_price)) FROM public.sale_items WHERE sale_id = p_sale_id), '[]'::jsonb))
    INTO v_before;

  -- restore stock from old lines
  FOR v_old IN SELECT * FROM public.sale_items WHERE sale_id = p_sale_id LOOP
    UPDATE public.products SET quantity = quantity + v_old.quantity WHERE id = v_old.product_id;
  END LOOP;
  DELETE FROM public.sale_items WHERE sale_id = p_sale_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'quantity')::NUMERIC;
    v_price := (v_item->>'unit_price')::NUMERIC;
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
    SELECT * INTO v_product FROM public.products
      WHERE id = (v_item->>'product_id')::UUID AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
    IF v_product.quantity < v_qty THEN RAISE EXCEPTION 'Insufficient stock for %', v_product.name; END IF;

    v_line_total := v_qty * v_price;
    v_line_profit := v_qty * (v_price - v_product.buying_price);

    INSERT INTO public.sale_items (sale_id, product_id, product_name, quantity, unit_price, buying_price_snapshot, line_total, line_profit)
      VALUES (p_sale_id, v_product.id, v_product.name, v_qty, v_price, v_product.buying_price, v_line_total, v_line_profit);

    UPDATE public.products SET quantity = quantity - v_qty WHERE id = v_product.id;
    v_total := v_total + v_line_total; v_profit := v_profit + v_line_profit;
  END LOOP;

  UPDATE public.sales
     SET total = v_total, profit = v_profit,
         note = COALESCE(p_note, note),
         payment_method = COALESCE(p_payment_method, payment_method),
         department_id = COALESCE(p_department_id, department_id)
   WHERE id = p_sale_id;

  -- keep any linked debt in sync (preserve amount already paid)
  FOR v_debt IN SELECT * FROM public.customer_debts WHERE sale_id = p_sale_id FOR UPDATE LOOP
    v_paid := GREATEST(0, v_debt.amount - v_debt.remaining);
    UPDATE public.customer_debts
       SET amount = v_total,
           remaining = GREATEST(0, v_total - v_paid),
           status = CASE WHEN GREATEST(0, v_total - v_paid) <= 0 THEN 'paid' ELSE 'open' END
     WHERE id = v_debt.id;
  END LOOP;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'sale', 'Sale edited',
      jsonb_build_object('sale_id', p_sale_id, 'total', v_total, 'reason', p_reason));

  PERFORM public.write_audit(v_business_id, 'sale', p_sale_id, 'edited', v_before,
    jsonb_build_object('total', v_total, 'profit', v_profit, 'items', p_items,
      'payment_method', COALESCE(p_payment_method, v_sale.payment_method),
      'department_id', COALESCE(p_department_id, v_sale.department_id)), p_reason);

  RETURN p_sale_id;
END $$;

-- Production
CREATE OR REPLACE FUNCTION public.record_production(
  p_product_id uuid, p_produced numeric, p_department_id uuid DEFAULT NULL,
  p_wasted numeric DEFAULT 0, p_given_away numeric DEFAULT 0,
  p_date date DEFAULT CURRENT_DATE, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID; v_product RECORD; v_id UUID; v_delta NUMERIC;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;

  IF COALESCE(p_produced,0) < 0 OR COALESCE(p_wasted,0) < 0 OR COALESCE(p_given_away,0) < 0 THEN
    RAISE EXCEPTION 'Quantities cannot be negative';
  END IF;

  v_delta := COALESCE(p_produced,0) - COALESCE(p_wasted,0) - COALESCE(p_given_away,0);

  INSERT INTO public.production_records (business_id, department_id, product_id, product_name, produced, wasted, given_away, production_date, note, staff_id)
    VALUES (v_business_id, p_department_id, v_product.id, v_product.name, COALESCE(p_produced,0), COALESCE(p_wasted,0), COALESCE(p_given_away,0), COALESCE(p_date, CURRENT_DATE), p_note, auth.uid())
    RETURNING id INTO v_id;

  UPDATE public.products SET quantity = GREATEST(0, quantity + v_delta) WHERE id = v_product.id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'production', 'Production: ' || v_product.name,
      jsonb_build_object('production_id', v_id, 'produced', p_produced, 'wasted', p_wasted, 'given_away', p_given_away));

  PERFORM public.write_audit(v_business_id, 'production', v_id, 'created', NULL,
    jsonb_build_object('product', v_product.name, 'produced', p_produced, 'wasted', p_wasted, 'given_away', p_given_away), p_note);

  RETURN v_id;
END $$;

-- Internal transfer between departments (shared stock, no customer sale)
CREATE OR REPLACE FUNCTION public.record_internal_transfer(
  p_product_id uuid, p_quantity numeric, p_from_department_id uuid DEFAULT NULL,
  p_to_department_id uuid DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_business_id UUID; v_product RECORD; v_id UUID;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  SELECT * INTO v_product FROM public.products WHERE id = p_product_id AND business_id = v_business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product not found'; END IF;
  IF v_product.quantity < p_quantity THEN RAISE EXCEPTION 'Insufficient stock for %', v_product.name; END IF;

  INSERT INTO public.internal_transfers (business_id, from_department_id, to_department_id, product_id, product_name, quantity, note, staff_id)
    VALUES (v_business_id, p_from_department_id, p_to_department_id, v_product.id, v_product.name, p_quantity, p_note, auth.uid())
    RETURNING id INTO v_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
    VALUES (v_business_id, 'transfer', 'Internal transfer: ' || v_product.name,
      jsonb_build_object('transfer_id', v_id, 'quantity', p_quantity));

  PERFORM public.write_audit(v_business_id, 'transfer', v_id, 'created', NULL,
    jsonb_build_object('product', v_product.name, 'quantity', p_quantity,
      'from', p_from_department_id, 'to', p_to_department_id), p_note);

  RETURN v_id;
END $$;
