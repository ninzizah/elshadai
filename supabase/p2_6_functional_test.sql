-- P2.6 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_exp uuid; v_entry uuid; v_trace jsonb;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.expenses (business_id, amount, category, note)
  VALUES (v_biz, 120, 'other', 'P2.6 drilldown test') RETURNING id INTO v_exp;
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT entry_id INTO v_entry FROM public.gl_journal(NULL, NULL, 10)
   WHERE source_type='expense' AND source_id=v_exp LIMIT 1;
  IF v_entry IS NULL THEN RAISE EXCEPTION 'FAIL: gl_journal missing source_id'; END IF;
  RAISE NOTICE 'PASS 1: gl_journal returns source_id';

  IF NOT EXISTS (SELECT 1 FROM public.gl_ledger(
       (SELECT id FROM public.gl_accounts WHERE business_id=v_biz AND is_cash LIMIT 1), NULL, NULL, 10)
     WHERE entry_id=v_entry AND source_id=v_exp) THEN
    RAISE EXCEPTION 'FAIL: gl_ledger missing source_id';
  END IF;
  RAISE NOTICE 'PASS 2: gl_ledger returns source_id';

  SELECT to_jsonb(t) INTO v_trace FROM public.finance_entry_trace(v_entry) t;
  IF v_trace IS NULL OR jsonb_array_length(v_trace->'lines') < 2
     OR jsonb_array_length(v_trace->'source_documents') < 1
     OR jsonb_array_length(v_trace->'audit_events') < 1 THEN
    RAISE EXCEPTION 'FAIL: incomplete trace %', v_trace;
  END IF;
  RAISE NOTICE 'PASS 3: finance_entry_trace returns lines, source snapshot and audit events';

  PERFORM public.void_transaction('expense', v_exp, 'P2.6 test void');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  SELECT to_jsonb(t) INTO v_trace FROM public.finance_entry_trace(v_entry) t;
  IF jsonb_array_length(v_trace->'reversals') < 1 THEN
    RAISE EXCEPTION 'FAIL: reversal link missing';
  END IF;
  RAISE NOTICE 'PASS 4: reversal link included in trace';
END $$;
ROLLBACK;
