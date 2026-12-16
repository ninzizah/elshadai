
REVOKE ALL ON FUNCTION public.gl_account(uuid, text, text, public.gl_account_type, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_ensure_accounts(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_cash_account(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post(uuid, date, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_sale(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_restaurant_sale(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_expense(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_purchase(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_customer_payment(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_post_stock_adjustment(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_gl_post() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_owner_business_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_trial_balance(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_ledger(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_journal(date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_cash_flow(date, date) FROM PUBLIC, anon;
