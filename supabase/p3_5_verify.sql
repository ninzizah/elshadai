\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('finance_report_snapshots','finance_documents','finance_signoffs') ORDER BY 1;
SELECT proname, prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND proname IN ('save_finance_snapshot','finance_sign_off','register_finance_document') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public' AND p.proname IN ('save_finance_snapshot','finance_sign_off','register_finance_document')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
