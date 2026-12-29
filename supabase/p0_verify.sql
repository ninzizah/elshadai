-- P0 verification (read-only). Run in staging and production after apply.

-- 1. Active-source partial uniqueness exists and full unique constraint is gone.
SELECT conname FROM pg_constraint
 WHERE conrelid = 'public.journal_entries'::regclass
   AND conname = 'journal_entries_business_id_source_type_source_id_key';
SELECT indexname, indexdef FROM pg_indexes
 WHERE schemaname = 'public' AND tablename = 'journal_entries'
   AND indexname = 'journal_entries_active_source_key';

-- 2. No more than one active entry per (business, source_type, source_id).
SELECT business_id, source_type, source_id, count(*) AS active_entries
  FROM public.journal_entries
 WHERE reversed_at IS NULL AND reverses_entry_id IS NULL
   AND source_id IS NOT NULL
 GROUP BY 1,2,3 HAVING count(*) > 1;

-- 3. All journal entries balanced.
SELECT e.id, sum(l.debit) AS debit, sum(l.credit) AS credit
  FROM public.journal_entries e
  JOIN public.journal_lines l ON l.entry_id = e.id
 GROUP BY e.id HAVING round(sum(l.debit),2) <> round(sum(l.credit),2);

-- 4. Reversal helpers and write_audit are not callable by anon/authenticated.
SELECT p.oid::regprocedure AS fn,
       has_function_privilege('anon', p.oid, 'execute') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') AS auth_exec
  FROM pg_proc p
 WHERE p.pronamespace IN ('public'::regnamespace, 'private'::regnamespace)
   AND p.proname IN ('gl_reverse','gl_post','gl_reverse_internal','write_audit','tg_block_business_delete')
 ORDER BY 1;

-- 5. No direct client insert/update/delete on audit_log or activity_log; no TRUNCATE.
SELECT has_table_privilege('authenticated','public.audit_log','INSERT') AS audit_ins,
       has_table_privilege('authenticated','public.audit_log','UPDATE') AS audit_upd,
       has_table_privilege('authenticated','public.audit_log','DELETE') AS audit_del,
       has_table_privilege('authenticated','public.audit_log','TRUNCATE') AS audit_trunc,
       has_table_privilege('authenticated','public.activity_log','INSERT') AS act_ins,
       has_table_privilege('authenticated','public.activity_log','TRUNCATE') AS act_trunc,
       has_table_privilege('anon','public.journal_entries','TRUNCATE') AS anon_je_trunc;

-- 6. No anon table privileges in public; default privileges revoked.
SELECT count(*) AS anon_table_grants
  FROM information_schema.role_table_grants
 WHERE grantee = 'anon' AND table_schema = 'public';

-- 7. Business delete is blocked.
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.businesses'::regclass AND tgname = 'block_business_delete';

-- 8. Audit rows for any reversed/reposted entries.
SELECT entity_type, action, count(*) FROM public.audit_log
 WHERE action IN ('reversed','reposted') GROUP BY 1,2;
