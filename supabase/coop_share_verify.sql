\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('coop_share_settings','coop_share_contributions') ORDER BY 1;
SELECT tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
 WHERE c.relnamespace='public'::regnamespace AND c.relname='coop_share_contributions'
   AND NOT t.tgisinternal ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public'
   AND p.proname IN ('coop_set_share_value','coop_record_share_contribution','coop_reverse_share_contribution','coop_member_share_balance','gl_ensure_coop_accounts')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
