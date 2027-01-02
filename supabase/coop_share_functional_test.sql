-- Coop Shares Phase 1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid;
  v_share uuid; v_regular uuid; v_rev uuid;
  v_bal record; v_gl numeric; v_audit int; v_total numeric;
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

  PERFORM public.coop_set_share_value(10000);
  v_member := public.coop_register_member('Coop Shares Test Member', '0780000001');
  v_share := public.coop_record_share_contribution(v_member, 'share', 2, NULL, 'cash', 'CS-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_regular := public.coop_record_share_contribution(v_member, 'regular_contribution', NULL, 5000, 'mtn_momo', 'CS-2', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT * INTO v_bal FROM public.coop_member_share_balance(v_member) WHERE kind='share';
  IF v_bal.share_count <> 2 OR v_bal.amount <> 20000 THEN
    RAISE EXCEPTION 'FAIL: share balance % / %', v_bal.share_count, v_bal.amount;
  END IF;
  SELECT * INTO v_bal FROM public.coop_member_share_balance(v_member) WHERE kind='regular_contribution';
  IF v_bal.amount <> 5000 THEN RAISE EXCEPTION 'FAIL: regular balance %', v_bal.amount; END IF;

  SELECT SUM(balance) INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code IN ('2400','2410');
  IF v_gl <> 25000 THEN RAISE EXCEPTION 'FAIL: GL liability balance %', v_gl; END IF;

  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND entity_type='coop_share_contributions'
     AND entity_id IN (v_share, v_regular) AND action='created'
     AND journal_id IS NOT NULL;
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: missing linked audit rows %', v_audit; END IF;
  RAISE NOTICE 'PASS 1: share purchase 2400 and contribution 2410 posted with linked audit';

  v_rev := public.coop_reverse_share_contribution(v_share, 'entry mistakes');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF v_rev IS NULL THEN RAISE EXCEPTION 'FAIL: reversal entry missing'; END IF;
  SELECT SUM(balance) INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code IN ('2400','2410');
  IF v_gl <> 5000 THEN RAISE EXCEPTION 'FAIL: GL after reversal %', v_gl; END IF;
  SELECT SUM(amount) INTO v_total FROM public.coop_member_share_balance(v_member);
  IF v_total <> 5000 THEN RAISE EXCEPTION 'FAIL: member balance after reversal %', v_total; END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND entity_type='coop_share_contributions'
     AND entity_id=v_share AND action='voided' AND reason='entry mistakes';
  IF v_audit <> 1 THEN RAISE EXCEPTION 'FAIL: void audit missing'; END IF;
  RAISE NOTICE 'PASS 2: reversal restores GL and balances; reason audited';
END $$;
ROLLBACK;
