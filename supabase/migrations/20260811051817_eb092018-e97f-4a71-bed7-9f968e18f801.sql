REVOKE ALL ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_beverage_batch(uuid, numeric, text, uuid, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.add_buffet_production(uuid, numeric, text, uuid, uuid, text, numeric, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_buffet_production(uuid, numeric, text, uuid, uuid, text, numeric, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.reconcile_buffet_session(uuid, jsonb, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_buffet_session(uuid, jsonb, numeric, text) TO authenticated;