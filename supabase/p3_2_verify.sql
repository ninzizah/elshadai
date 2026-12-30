\set ON_ERROR_STOP on
SELECT to_regtype('public.staff_role') AS role_type;
SELECT enumlabel FROM pg_enum WHERE enumtypid = 'public.staff_role'::regtype ORDER BY enumsortorder;
SELECT proname, prosecdef FROM pg_proc WHERE proname IN ('is_auditor','assert_not_auditor','tg_auditor_readonly_guard') ORDER BY 1;
SELECT count(*) AS guarded_tables FROM pg_trigger WHERE tgname = 'auditor_readonly_guard' AND NOT tgisinternal;
SELECT polname FROM pg_policy WHERE polrelid IN ('gl_accounts'::regclass,'journal_entries'::regclass,'journal_lines'::regclass) AND polname LIKE 'Finance readers%' ORDER BY 1;
