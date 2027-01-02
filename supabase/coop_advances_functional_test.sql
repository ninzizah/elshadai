-- Cooperative member advances Phase 1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid;
  v_a1 uuid; v_a2 uuid; v_rep uuid; v_rev uuid;
  v_bal numeric; v_gl numeric; v_audit int; v_over bool := false;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_member := public.coop_register_member('Advance Test Member', '0780000005');
  v_a1 := public.coop_record_advance(v_member, 10000, 'cash', 'ADV-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_a2 := public.coop_record_advance(v_member, 5000, 'cash', 'ADV-2', current_date + 1, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  v_bal := public.coop_member_advance_balance(v_member);
  IF v_bal <> 15000 THEN RAISE EXCEPTION 'FAIL: advance balance %', v_bal; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='2600';
  IF v_gl <> 15000 THEN RAISE EXCEPTION 'FAIL: GL 2600 balance %', v_gl; END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND entity_type='coop_member_advances'
     AND entity_id IN (v_a1, v_a2) AND action='created' AND journal_id IS NOT NULL;
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: missing linked audit rows %', v_audit; END IF;
  RAISE NOTICE 'PASS 1: two advances posted to 2600 with linked audit';

  BEGIN
    PERFORM public.coop_record_repayment(v_member, 15001, 'cash', 'OVER-1', current_date + 2, 'test');
  EXCEPTION WHEN SQLSTATE '23514' THEN
    v_over := true;
  END;
  IF NOT v_over THEN RAISE EXCEPTION 'FAIL: over-repayment was not blocked'; END IF;

  v_rep := public.coop_record_repayment(v_member, 12000, 'mtn_momo', 'REP-1', current_date + 2, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_bal := public.coop_member_advance_balance(v_member);
  IF v_bal <> 3000 THEN RAISE EXCEPTION 'FAIL: balance after repayment %', v_bal; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='2600';
  IF v_gl <> 3000 THEN RAISE EXCEPTION 'FAIL: GL 2600 after repayment %', v_gl; END IF;
  IF (SELECT SUM(amount) FROM public.coop_advance_allocations WHERE repayment_id=v_rep) <> 12000 THEN
    RAISE EXCEPTION 'FAIL: allocations do not match repayment';
  END IF;
  IF (SELECT SUM(amount) FROM public.coop_advance_allocations WHERE advance_id=v_a1) <> 10000 THEN
    RAISE EXCEPTION 'FAIL: FIFO did not clear oldest advance first';
  END IF;
  RAISE NOTICE 'PASS 2: over-repayment blocked; FIFO repayment clears oldest advance first';

  v_rev := public.coop_reverse_repayment(v_rep, 'wrong mobile money ref');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.coop_member_advance_balance(v_member) <> 15000 THEN
    RAISE EXCEPTION 'FAIL: balance after reversing repayment';
  END IF;
  IF EXISTS (SELECT 1 FROM public.coop_advance_allocations WHERE repayment_id=v_rep) THEN
    RAISE EXCEPTION 'FAIL: allocations left after repayment reversal';
  END IF;
  v_rev := public.coop_reverse_advance(v_a2, 'entered twice');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.coop_member_advance_balance(v_member) <> 10000 THEN
    RAISE EXCEPTION 'FAIL: balance after reversing advance';
  END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND action='voided' AND reason IN ('wrong mobile money ref','entered twice');
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: reversal reasons not audited'; END IF;
  RAISE NOTICE 'PASS 3: both repayment and advance reversals restore balances with reasons audited';
END $$;
ROLLBACK;
