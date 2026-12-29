-- P1 structural verification (read-only). All checks should return the expected value.
\set ON_ERROR_STOP on

-- 1. No live function deletes journal entries. Expect 0 rows.
SELECT count(*) AS delete_from_journal_functions
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.prosrc ILIKE '%DELETE FROM public.journal_entries%';

-- 2. Balance guard trigger exists and is deferred. Expect 1 row with both t.
SELECT t.tgname, t.tgdeferrable, x.condeferred
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_constraint x ON x.oid = t.tgconstraint
 WHERE c.oid = 'public.journal_lines'::regclass AND t.tgname = 'journal_balance_guard';

-- 3. Audit + reversal helper not callable by clients. Expect all f.
SELECT proname,
       has_function_privilege('anon', oid, 'execute') AS anon_exec,
       has_function_privilege('authenticated', oid, 'execute') AS auth_exec
  FROM pg_proc
 WHERE proname IN ('gl_reverse_audited', 'tg_journal_balance_guard', 'gl_post_asset_disposal')
 ORDER BY proname;

-- 4. Restrictive RLS policy counts. Expect 15 / 17 / 12.
SELECT policyname, count(*) AS n
  FROM pg_policies
 WHERE schemaname = 'public'
   AND policyname IN ('Recorded via functions only','No direct edits','No direct deletes','Managers edit','Managers delete')
 GROUP BY policyname ORDER BY policyname;

-- 5. Existing data still balanced and same-organisation. Expect 0 rows.
SELECT e.id
  FROM public.journal_entries e
  LEFT JOIN (SELECT entry_id, round(sum(debit - credit), 2) AS bal FROM public.journal_lines GROUP BY entry_id) l
    ON l.entry_id = e.id
 WHERE coalesce(l.bal, 0) <> 0
    OR EXISTS (SELECT 1 FROM public.journal_lines x WHERE x.entry_id = e.id AND x.business_id <> e.business_id);

-- 6. Row counts preserved.
SELECT 'businesses' AS tbl, count(*) FROM public.businesses
UNION ALL SELECT 'audit_log', count(*) FROM public.audit_log
UNION ALL SELECT 'journal_entries', count(*) FROM public.journal_entries
UNION ALL SELECT 'journal_lines', count(*) FROM public.journal_lines
UNION ALL SELECT 'expenses', count(*) FROM public.expenses
UNION ALL SELECT 'products', count(*) FROM public.products;
