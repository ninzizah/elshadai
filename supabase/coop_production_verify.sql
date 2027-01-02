\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('coop_service_types','coop_service_fees','coop_production_batches','coop_production_inputs','coop_finished_sales') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public'
   AND p.proname IN ('coop_set_service_type','coop_charge_service_fee','coop_reverse_service_fee',
     'coop_record_production','coop_reverse_production','coop_sell_finished','coop_reverse_finished_sale')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
