\set ON_ERROR_STOP on
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema='public' AND table_name='journal_entries'
   AND column_name IN ('rule_version','rule_id','mapping_snapshot','period_id','posted_by','entry_no')
 ORDER BY 1;
SELECT count(*) AS registered_rules FROM public.accounting_rule_registry;
SELECT proname, prosecdef FROM pg_proc WHERE proname IN ('gl_post','rule_coverage_check') ORDER BY 1;
