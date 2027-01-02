\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('coop_member_advances','coop_advance_repayments','coop_advance_allocations') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public'
   AND p.proname IN ('coop_record_advance','coop_record_repayment','coop_member_advance_balance','coop_reverse_advance','coop_reverse_repayment')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
