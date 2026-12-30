\set ON_ERROR_STOP on
SELECT p.proname, p.prosecdef, pg_get_function_result(p.oid) AS returns
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname='finance_evidence_package';
SELECT a.rolname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public' AND p.proname='finance_evidence_package' AND a.rolname IN ('anon','authenticated') ORDER BY 1;
