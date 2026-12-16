CREATE OR REPLACE FUNCTION public.edit_buffet_plate(
  p_sale_id uuid,
  p_selections jsonb,
  p_amount numeric,
  p_reason text,
  p_payment_method payment_method DEFAULT 'cash'::payment_method,
  p_payment_account_id uuid DEFAULT NULL::uuid,
  p_note text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID; v_sale RECORD; v_session RECORD; v_sel JSONB; v_item RECORD;
  v_qty NUMERIC; v_names TEXT[] := '{}'; v_before JSONB; v_old_names TEXT[] := '{}';
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'An edit reason is required'; END IF;
  IF p_amount IS NULL OR p_amount < 0 THEN RAISE EXCEPTION 'The amount cannot be negative'; END IF;
  IF p_selections IS NULL OR jsonb_array_length(p_selections) = 0 THEN RAISE EXCEPTION 'Select at least one food'; END IF;

  SELECT * INTO v_sale FROM public.restaurant_sales
    WHERE id = p_sale_id AND business_id = v_business_id AND kind = 'buffet' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet sale not found'; END IF;

  SELECT * INTO v_session FROM public.buffet_sessions
    WHERE id = v_sale.session_id AND business_id = v_business_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Buffet not found'; END IF;
  IF v_session.status NOT IN ('open'::public.buffet_session_status, 'closing'::public.buffet_session_status) THEN
    RAISE EXCEPTION 'This buffet is already closed, the sale can no longer be edited';
  END IF;

  IF v_sale.is_credit OR p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit sales cannot be edited here, record a payment instead';
  END IF;

  SELECT array_agg(item_name || CASE WHEN countable THEN ' x' || quantity::TEXT ELSE '' END)
    INTO v_old_names FROM public.buffet_plate_items WHERE restaurant_sale_id = p_sale_id;

  v_before := jsonb_build_object('amount', v_sale.total, 'payment_method', v_sale.payment_method,
    'payment_account_id', v_sale.payment_account_id, 'note', v_sale.note,
    'foods', COALESCE(v_old_names, '{}'));

  DELETE FROM public.buffet_plate_items WHERE restaurant_sale_id = p_sale_id;

  FOR v_sel IN SELECT * FROM jsonb_array_elements(p_selections) LOOP
    SELECT * INTO v_item FROM public.buffet_session_items
      WHERE id = (v_sel->>'session_item_id')::UUID AND session_id = v_sale.session_id AND business_id = v_business_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That food is not part of this buffet'; END IF;
    v_qty := COALESCE((v_sel->>'quantity')::NUMERIC, 1);
    IF v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
    IF NOT v_item.countable THEN v_qty := 1; END IF;

    INSERT INTO public.buffet_plate_items (business_id, session_id, restaurant_sale_id, session_item_id,
      item_name, quantity, countable)
    VALUES (v_business_id, v_sale.session_id, p_sale_id, v_item.id, v_item.item_name, v_qty, v_item.countable);

    v_names := array_append(v_names, v_item.item_name || CASE WHEN v_item.countable THEN ' x' || v_qty::TEXT ELSE '' END);
  END LOOP;

  UPDATE public.restaurant_sales SET
    unit_price = p_amount,
    total = p_amount,
    payment_method = COALESCE(p_payment_method, 'cash'),
    payment_account_id = p_payment_account_id,
    note = p_note,
    override = TRUE,
    override_by = auth.uid(),
    override_at = now(),
    override_reason = p_reason,
    updated_at = now()
  WHERE id = p_sale_id;

  INSERT INTO public.activity_log (business_id, kind, description, meta)
  VALUES (v_business_id, 'sale', 'Buffet plate edited: ' || v_session.name,
    jsonb_build_object('session_id', v_sale.session_id, 'restaurant_sale_id', p_sale_id,
      'total', p_amount, 'reason', p_reason));

  PERFORM public.write_audit(v_business_id, 'buffet_sale', p_sale_id, 'updated', v_before,
    jsonb_build_object('amount', p_amount, 'payment_method', COALESCE(p_payment_method,'cash'),
      'payment_account_id', p_payment_account_id, 'note', p_note, 'foods', v_names), p_reason);

  RETURN p_sale_id;
END $function$;

REVOKE ALL ON FUNCTION public.edit_buffet_plate(uuid, jsonb, numeric, text, payment_method, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.edit_buffet_plate(uuid, jsonb, numeric, text, payment_method, uuid, text) TO authenticated;