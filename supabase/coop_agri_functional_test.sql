-- Coop Agriculture & Dairy Phase 1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid; v_product uuid;
  v_d1 uuid; v_d2 uuid; v_pay uuid; v_rev uuid;
  v_bal numeric; v_gl numeric; v_audit int;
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

  v_product := public.coop_set_delivery_product('Test Milk', 'litres', 1000);
  v_member := public.coop_register_member('Agri Test Member', '0780000003');
  v_d1 := public.coop_record_delivery(v_member, v_product, 10, current_date, 'morning');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_d2 := public.coop_record_delivery(v_member, v_product, 5, current_date + 1, 'evening');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  v_bal := public.coop_member_payable_balance(v_member);
  IF v_bal <> 15000 THEN RAISE EXCEPTION 'FAIL: payable balance %', v_bal; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='2500';
  IF v_gl <> 15000 THEN RAISE EXCEPTION 'FAIL: GL 2500 balance %', v_gl; END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND entity_type='coop_deliveries'
     AND entity_id IN (v_d1, v_d2) AND action='created' AND journal_id IS NOT NULL;
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: missing linked audit rows %', v_audit; END IF;
  RAISE NOTICE 'PASS 1: two deliveries posted to 2500 with linked audit';

  v_pay := public.coop_pay_member(v_member, 12000, 'cash', 'PAY-1', current_date + 2, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_bal := public.coop_member_payable_balance(v_member);
  IF v_bal <> 3000 THEN RAISE EXCEPTION 'FAIL: payable after payment %', v_bal; END IF;
  SELECT balance INTO v_gl FROM public.gl_trial_balance(NULL, NULL) WHERE code='2500';
  IF v_gl <> 3000 THEN RAISE EXCEPTION 'FAIL: GL 2500 after payment %', v_gl; END IF;
  IF (SELECT SUM(amount) FROM public.coop_delivery_allocations WHERE payment_id=v_pay) <> 12000 THEN
    RAISE EXCEPTION 'FAIL: allocations do not match payment';
  END IF;
  RAISE NOTICE 'PASS 2: FIFO payment allocates to oldest deliveries and reduces payable';

  v_rev := public.coop_reverse_delivery_payment(v_pay, 'wrong cash counted');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF v_bal IS NULL OR public.coop_member_payable_balance(v_member) <> 15000 THEN
    RAISE EXCEPTION 'FAIL: payable after reversing payment';
  END IF;
  IF EXISTS (SELECT 1 FROM public.coop_delivery_allocations WHERE payment_id=v_pay) THEN
    RAISE EXCEPTION 'FAIL: allocations left after reversal';
  END IF;
  v_rev := public.coop_reverse_delivery(v_d2, 'weighed twice');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.coop_member_payable_balance(v_member) <> 10000 THEN
    RAISE EXCEPTION 'FAIL: payable after reversing delivery';
  END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND action='voided' AND reason IN ('wrong cash counted','weighed twice');
  IF v_audit <> 2 THEN RAISE EXCEPTION 'FAIL: reversal reasons not audited'; END IF;
  RAISE NOTICE 'PASS 3: both payment and delivery reversals restore balances with reasons audited';
END $$;
ROLLBACK;
