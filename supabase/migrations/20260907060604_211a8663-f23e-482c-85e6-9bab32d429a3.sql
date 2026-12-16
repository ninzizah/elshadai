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
  v_cur_method payment_method; v_cur_credit boolean;
BEGIN
  v_business_id := public.current_business_id();
  IF v_business_id IS NULL THEN RAISE EXCEPTION 'No business for user'; END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Please say why you are changing this sale';
  END IF;

  SELECT * INTO v_sale FROM public.sales WHERE id = p_sale_id AND business_id = v_business_id FOR UPDATE;
  IF FOUND THEN
    v_cur_method := v_sale.payment_method;
    v_cur_credit := v_sale.is_credit;
  ELSE
    SELECT * INTO v_rsale FROM public.restaurant_sales
      WHERE id = p_sale_id AND business_id = v_business_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
    IF v_rsale.parent_sale_id IS NOT NULL THEN
      RAISE EXCEPTION 'Please correct this on the whole sale instead';
    END IF;
    v_is_restaurant := true;
    v_cur_method := v_rsale.payment_method;
    v_cur_credit := v_rsale.is_credit;
  END IF;

  v_method := COALESCE(p_payment_method, v_cur_method);

  IF (v_method = 'credit') <> COALESCE(v_cur_credit, false) THEN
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
