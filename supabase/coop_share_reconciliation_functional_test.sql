-- Coop Shares Phase 3 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid; v_share uuid;
  v_diff numeric; v_ex int;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  IF v_biz IS NULL THEN
    SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses ORDER BY created_at LIMIT 1;
    ALTER TABLE public.businesses DISABLE TRIGGER businesses_lock_org_type;
    UPDATE public.businesses SET org_type='cooperative' WHERE id=v_biz;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_member := public.coop_register_member('Coop Recon Test Member', '0780000002');
  v_share := public.coop_record_share_contribution(v_member, 'share', 3, NULL, 'cash', 'CR-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_share := public.coop_record_share_contribution(v_member, 'regular_contribution', NULL, 7000, 'bank', 'CR-2', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT MAX(ABS(difference)) INTO v_diff FROM public.finance_subledger_check()
   WHERE subledger IN ('member_share_capital','member_contributions');
  IF v_diff > 0.01 THEN RAISE EXCEPTION 'FAIL: cooperative subledger mismatch %', v_diff; END IF;
  RAISE NOTICE 'PASS 1: 2400/2410 GL balances equal cooperative subledger totals';

  SELECT COUNT(*) INTO v_ex FROM public.finance_exceptions()
   WHERE kind='source_missing_journal' AND source_id IN (
     SELECT id FROM public.coop_share_contributions WHERE business_id=v_biz);
  IF v_ex > 0 THEN RAISE EXCEPTION 'FAIL: contribution flagged as missing journal %', v_ex; END IF;
  RAISE NOTICE 'PASS 2: posted contributions appear in exception coverage with no false positives';
END $$;
ROLLBACK;
