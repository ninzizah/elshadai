-- Cooperative member advances Phase 3 reconciliation test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid;
  v_a1 uuid; v_rep uuid;
  v_gl numeric; v_sub numeric; v_diff numeric; v_hits int;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_member := public.coop_register_member('Recon Advance Member', '0780000006');
  v_a1 := public.coop_record_advance(v_member, 10000, 'cash', 'ADV-REC', current_date, 'recon');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_rep := public.coop_record_repayment(v_member, 4000, 'cash', 'REP-REC', current_date, 'recon');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT gl_balance, subledger_balance, difference INTO v_gl, v_sub, v_diff
    FROM public.finance_subledger_check() WHERE subledger='member_advances_receivable';
  IF v_gl IS NULL OR ABS(v_gl - 6000) > 0.01 OR ABS(v_sub - 6000) > 0.01 OR ABS(v_diff) > 0.01 THEN
    RAISE EXCEPTION 'FAIL: 2600 reconciliation gl=% sub=% diff=%', v_gl, v_sub, v_diff;
  END IF;
  RAISE NOTICE 'PASS 1: 2600 GL balance equals cooperative advance subledger totals';

  SELECT COUNT(*) INTO v_hits FROM public.finance_exceptions()
   WHERE kind='source_missing_journal'
     AND ((source_type='coop_member_advances' AND source_id=v_a1)
       OR (source_type='coop_advance_repayments' AND source_id=v_rep));
  IF v_hits <> 0 THEN
    RAISE EXCEPTION 'FAIL: false source_missing_journal exceptions %', v_hits;
  END IF;
  SELECT COUNT(*) INTO v_hits FROM public.finance_exceptions()
   WHERE kind='subledger_mismatch' AND detail LIKE 'member_advances_receivable%';
  IF v_hits <> 0 THEN
    RAISE EXCEPTION 'FAIL: false subledger_mismatch exception';
  END IF;
  RAISE NOTICE 'PASS 2: posted advances and repayments appear in exception coverage with no false positives';
END $$;
ROLLBACK;
