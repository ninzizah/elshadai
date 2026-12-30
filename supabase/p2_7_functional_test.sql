-- P2.7 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_pkg jsonb;
BEGIN
  SELECT owner_id INTO v_owner FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_pkg := public.finance_evidence_package(NULL, NULL);
  IF v_pkg IS NULL OR v_pkg->'trial_balance' IS NULL OR v_pkg->'journal' IS NULL
     OR v_pkg->'audit_events' IS NULL OR v_pkg->'coverage' IS NULL
     OR v_pkg->'accounting_periods' IS NULL OR v_pkg->'cash_flow' IS NULL THEN
    RAISE EXCEPTION 'FAIL: incomplete evidence package';
  END IF;
  RAISE NOTICE 'PASS 1: evidence package returns all sections';
  RAISE NOTICE 'Sections: trial_balance=%, journal=%, audit_events=%, coverage=%, periods=%',
    jsonb_array_length(v_pkg->'trial_balance'), jsonb_array_length(v_pkg->'journal'),
    jsonb_array_length(v_pkg->'audit_events'), jsonb_array_length(v_pkg->'coverage'),
    jsonb_array_length(v_pkg->'accounting_periods');
END $$;
ROLLBACK;
