-- Cooperative production & services Phase 1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid; v_product uuid; v_service uuid; v_big_service uuid;
  v_delivery uuid; v_fee1 uuid; v_fee2 uuid; v_batch uuid; v_sale uuid; v_rev uuid;
  v_bal numeric; v_gl numeric; v_audit int; v_blocked bool := false;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_product := public.coop_set_delivery_product('Prod Milk', 'litres', 1000);
  v_service := public.coop_set_service_type('Grading', 500);
  v_big_service := public.coop_set_service_type('Huge Fee', 20000);
  v_member := public.coop_register_member('Production Test Member', '0780000007');
  v_delivery := public.coop_record_delivery(v_member, v_product, 10, current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  v_fee1 := public.coop_charge_service_fee(v_member, v_service, false, 'cash', 'FEE-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_fee2 := public.coop_charge_service_fee(v_member, v_service, true, NULL, 'FEE-2', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='4100';
  IF v_gl <> 1000 THEN RAISE EXCEPTION 'FAIL: GL 4100 balance %', v_gl; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='2500';
  IF v_gl <> 9500 THEN RAISE EXCEPTION 'FAIL: GL 2500 after fee deduction %', v_gl; END IF;
  v_bal := public.coop_member_payable_balance(v_member);
  IF v_bal <> 9500 THEN RAISE EXCEPTION 'FAIL: member payable after fee deduction %', v_bal; END IF;
  BEGIN
    PERFORM public.coop_charge_service_fee(v_member, v_big_service, true, NULL, 'OVER', current_date, 'test');
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: over-deduction was not blocked'; END IF;
  RAISE NOTICE 'PASS 1: cash and deducted service fees post to 4100/2500; over-deduction blocked';

  v_batch := public.coop_record_production('Cheese', 'kg', 6,
    jsonb_build_array(jsonb_build_object('delivery_id', v_delivery, 'quantity', 6)), current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1220';
  IF v_gl <> 6000 THEN RAISE EXCEPTION 'FAIL: GL 1220 balance %', v_gl; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1200';
  IF v_gl <> 4000 THEN RAISE EXCEPTION 'FAIL: GL 1200 balance %', v_gl; END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.coop_record_production('Too Much', 'kg', 5,
      jsonb_build_array(jsonb_build_object('delivery_id', v_delivery, 'quantity', 5)), current_date, 'test');
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: double-consuming delivery was not blocked'; END IF;
  RAISE NOTICE 'PASS 2: production moves raw cost 1200 to finished stock 1220; over-consumption blocked';

  v_sale := public.coop_sell_finished(v_batch, 3, 1500, 'cash', 'S-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1220';
  IF v_gl <> 3000 THEN RAISE EXCEPTION 'FAIL: GL 1220 after sale %', v_gl; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='4200';
  IF v_gl <> 1500 THEN RAISE EXCEPTION 'FAIL: GL 4200 margin %', v_gl; END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.coop_reverse_production(v_batch, 'too early');
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: batch reversal with active sale was not blocked'; END IF;

  v_rev := public.coop_reverse_finished_sale(v_sale, 'wrong price');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1220';
  IF v_gl <> 6000 THEN RAISE EXCEPTION 'FAIL: GL 1220 after sale reversal %', v_gl; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='4200';
  IF v_gl <> 0 THEN RAISE EXCEPTION 'FAIL: GL 4200 after sale reversal %', v_gl; END IF;
  v_rev := public.coop_reverse_production(v_batch, 'weighed twice');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1200';
  IF v_gl <> 10000 THEN RAISE EXCEPTION 'FAIL: GL 1200 after batch reversal %', v_gl; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='1220';
  IF v_gl <> 0 THEN RAISE EXCEPTION 'FAIL: GL 1220 after batch reversal %', v_gl; END IF;
  IF EXISTS (SELECT 1 FROM public.coop_production_inputs WHERE batch_id=v_batch) THEN
    RAISE EXCEPTION 'FAIL: production inputs left after reversal';
  END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND action='voided'
     AND reason IN ('wrong price','weighed twice');
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: reversal reasons not audited'; END IF;
  RAISE NOTICE 'PASS 3: sale margin posts to 4200; sale and batch reversals restore stock with reasons audited';
END $$;
ROLLBACK;
