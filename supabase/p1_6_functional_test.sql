-- P1.6 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_exp uuid; v_jentry uuid; v_cnt int;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found'; END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.expenses (business_id, amount, category, note)
  VALUES (v_biz, 100, 'other', 'P1.6 audit coverage test') RETURNING id INTO v_exp;
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT count(*) INTO v_cnt FROM public.audit_log
   WHERE business_id = v_biz AND entity_type = 'expenses' AND entity_id = v_exp
     AND action = 'created' AND actor_id = v_owner AND after_data IS NOT NULL;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 expense audit event, got %', v_cnt; END IF;
  RAISE NOTICE 'PASS 1: expense insert auto-audited in same transaction';

  SELECT id INTO v_jentry FROM public.journal_entries
   WHERE business_id = v_biz AND source_type = 'expense' AND source_id = v_exp
     AND reversed_at IS NULL ORDER BY created_at DESC LIMIT 1;
  IF v_jentry IS NULL THEN RAISE EXCEPTION 'FAIL: expense journal not posted'; END IF;

  SELECT count(*) INTO v_cnt FROM public.audit_log
   WHERE business_id = v_biz AND entity_type = 'journal_entry' AND entity_id = v_jentry
     AND action = 'posted' AND journal_id = v_jentry AND source_id = v_exp
     AND after_data->'lines' IS NOT NULL;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 journal post audit event, got %', v_cnt; END IF;
  RAISE NOTICE 'PASS 2: journal post auto-audited with lines and source link';

  UPDATE public.expenses SET voided_at = now(), voided_reason = 'P1.6 test void' WHERE id = v_exp;
  SELECT count(*) INTO v_cnt FROM public.audit_log
   WHERE business_id = v_biz AND entity_type = 'expenses' AND entity_id = v_exp
     AND action = 'voided' AND reason = 'P1.6 test void' AND before_data IS NOT NULL;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 expense void audit event, got %', v_cnt; END IF;
  RAISE NOTICE 'PASS 3: void auto-audited with reason and before snapshot';
END $$;
ROLLBACK;
