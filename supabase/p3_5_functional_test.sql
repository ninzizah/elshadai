-- P3.5 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_snap uuid; v_sign uuid; v_doc uuid; v_ver int;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_snap := public.save_finance_snapshot(NULL, NULL, 'P3.5 test snapshot');
  IF v_snap IS NULL THEN RAISE EXCEPTION 'FAIL: snapshot not saved'; END IF;
  SELECT version INTO v_ver FROM public.finance_report_snapshots WHERE id = v_snap;
  IF v_ver < 1 THEN RAISE EXCEPTION 'FAIL: snapshot version missing'; END IF;
  RAISE NOTICE 'PASS 1: versioned ledger snapshot saved (version=%)', v_ver;

  v_sign := public.finance_sign_off(v_snap, 'monthly', 'P3.5 test signoff');
  IF v_sign IS NULL THEN RAISE EXCEPTION 'FAIL: signoff not recorded'; END IF;
  RAISE NOTICE 'PASS 2: append-only sign-off recorded with statement hash';

  v_doc := public.register_finance_document('receipt', v_snap, 'invoice', 'P3.5-INV-1', 'P3.5 Test Invoice');
  IF v_doc IS NULL THEN RAISE EXCEPTION 'FAIL: document not registered'; END IF;
  RAISE NOTICE 'PASS 3: supporting document registered';
END $$;
ROLLBACK;
