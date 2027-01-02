-- Cooperative production & services Phase 3 reconciliation functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_member uuid; v_product uuid; v_service uuid;
  v_delivery uuid; v_batch uuid; v_row record; v_exc int;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_product := public.coop_set_delivery_product('Recon Milk', 'litres', 1000);
  v_service := public.coop_set_service_type('Recon Grading', 500);
  v_member := public.coop_register_member('Recon Test Member', '0780000008');
  v_delivery := public.coop_record_delivery(v_member, v_product, 10, current_date, 'test');
  PERFORM public.coop_charge_service_fee(v_member, v_service, false, 'cash', 'R-1', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  PERFORM public.coop_charge_service_fee(v_member, v_service, true, NULL, 'R-2', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_batch := public.coop_record_production('Recon Cheese', 'kg', 6,
    jsonb_build_array(jsonb_build_object('delivery_id', v_delivery, 'quantity', 6)), current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  PERFORM public.coop_sell_finished(v_batch, 3, 1500, 'cash', 'R-3', current_date, 'test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  FOR v_row IN SELECT subledger, gl_balance, subledger_balance, difference
                 FROM public.finance_subledger_check()
                WHERE subledger IN ('2500','1220','4100','4200') LOOP
    IF ABS(v_row.difference) > 0.01 THEN
      RAISE EXCEPTION 'FAIL: subledger % GL % vs subledger %', v_row.subledger, v_row.gl_balance, v_row.subledger_balance;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS 1: 2500, 1220, 4100 and 4200 GL balances equal cooperative subledger totals';

  SELECT COUNT(*) INTO v_exc FROM public.finance_exceptions()
   WHERE kind = 'source_missing_journal'
     AND source_type IN ('coop_service_fees','coop_production_batches','coop_finished_sales');
  IF v_exc <> 0 THEN RAISE EXCEPTION 'FAIL: % missing journal exceptions', v_exc; END IF;
  RAISE NOTICE 'PASS 2: posted service fees, production batches and finished sales appear in exception coverage with no false positives';
END $$;
ROLLBACK;
