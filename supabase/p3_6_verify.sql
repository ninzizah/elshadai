\set ON_ERROR_STOP on
SELECT proname, prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND proname IN ('finance_subledger_check','finance_exceptions') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public' AND p.proname='finance_subledger_check'
   AND a.rolname IN ('anon','authenticated') ORDER BY 1;
