\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('coop_delivery_products','coop_deliveries','coop_delivery_payments','coop_delivery_allocations') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public'
   AND p.proname IN ('coop_set_delivery_product','coop_record_delivery','coop_pay_member','coop_member_payable_balance','coop_reverse_delivery','coop_reverse_delivery_payment')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
