DROP FUNCTION IF EXISTS public.record_sale(jsonb, text, uuid, payment_method);
DROP FUNCTION IF EXISTS public.record_payment(uuid, numeric, text);
DROP FUNCTION IF EXISTS public.record_inventory_purchase(jsonb, text, date, text, text);