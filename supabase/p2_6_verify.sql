\set ON_ERROR_STOP on
SELECT p.proname, p.prosecdef, pg_get_function_result(p.oid) AS returns
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('gl_ledger','gl_journal','finance_entry_trace') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public' AND p.proname='finance_entry_trace' AND a.rolname IN ('anon','authenticated') ORDER BY 1;
