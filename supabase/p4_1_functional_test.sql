-- P4.1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_fw uuid; v_stmt jsonb;
BEGIN
  SELECT owner_id INTO v_owner FROM public.businesses ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_fw := public.save_finance_framework('ifrs_for_smes_mapping', current_date,
    jsonb_build_object('1010', 'cash', '2300', 'advances', '4100', 'revenue'));
  IF v_fw IS NULL THEN RAISE EXCEPTION 'FAIL: framework not saved'; END IF;
  RAISE NOTICE 'PASS 1: framework mapping version saved';

  v_stmt := public.finance_statement_by_framework(NULL, NULL, current_date);
  IF v_stmt->>'framework' IS DISTINCT FROM 'ifrs_for_smes_mapping'
     OR jsonb_array_length(v_stmt->'lines') = 0 THEN
    RAISE EXCEPTION 'FAIL: statement not mapped';
  END IF;
  RAISE NOTICE 'PASS 2: statement generated from configured framework';
END $$;
ROLLBACK;
