\set ON_ERROR_STOP on
SELECT count(*) AS audit_triggers FROM pg_trigger WHERE tgname IN ('audit_financial_row','audit_journal_post') AND NOT tgisinternal;
SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='audit_log' AND column_name IN ('journal_id','source_type','source_id') ORDER BY 1;
SELECT proname, prosecdef FROM pg_proc WHERE proname IN ('audit_financial_row','audit_journal_entry','admin_set_business_status') ORDER BY 1;
