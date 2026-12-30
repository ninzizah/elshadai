\set ON_ERROR_STOP on
SELECT to_regclass('public.accounting_periods') AS periods_table;
SELECT proname, prosecdef FROM pg_proc WHERE proname IN ('close_accounting_period','reopen_accounting_period','assert_period_open') ORDER BY 1;
SELECT conname FROM pg_constraint WHERE conrelid = 'public.accounting_periods'::regclass ORDER BY 1;
