CREATE OR REPLACE FUNCTION public.to_ml(p_qty numeric, p_unit text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT p_qty * CASE lower(btrim(coalesce(p_unit,'ml')))
    WHEN 'l' THEN 1000 WHEN 'liter' THEN 1000 WHEN 'litre' THEN 1000 WHEN 'liters' THEN 1000 WHEN 'litres' THEN 1000
    WHEN 'cl' THEN 10 WHEN 'dl' THEN 100
    ELSE 1 END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_beverage_batch(uuid, numeric, text, numeric, jsonb, uuid, text, text) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.record_beverage_sale(uuid, numeric, payment_method, uuid, uuid, uuid, uuid, boolean, text) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.record_batch_adjustment(uuid, numeric, batch_adjustment_reason, text) FROM anon, public;

GRANT EXECUTE ON FUNCTION public.record_beverage_batch(uuid, numeric, text, numeric, jsonb, uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_beverage_sale(uuid, numeric, payment_method, uuid, uuid, uuid, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_batch_adjustment(uuid, numeric, batch_adjustment_reason, text) TO authenticated;