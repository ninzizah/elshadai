-- P3.1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_acct uuid; v_start date; v_end date; v_entry uuid;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found'; END IF;
  SELECT id INTO v_acct FROM public.gl_accounts WHERE business_id = v_biz LIMIT 1;
  v_start := date_trunc('month', current_date - interval '40 days')::date;
  v_end := (date_trunc('month', current_date - interval '40 days') + interval '1 month - 1 day')::date;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  PERFORM public.close_accounting_period(v_start, v_end, 'P3 test close');

  EXECUTE 'SET LOCAL ROLE postgres'; -- gl_post is internal-only (definer context)
  BEGIN
    PERFORM public.gl_post(v_biz, v_start, 'P3 blocked', 'p3_test', gen_random_uuid(),
      jsonb_build_array(
        jsonb_build_object('account_id', v_acct, 'debit', 10, 'credit', 0),
        jsonb_build_object('account_id', v_acct, 'debit', 0, 'credit', 10)
      ));
    RAISE EXCEPTION 'FAIL: posting into closed period allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%closed%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 1: posting into closed period blocked';
  END;

  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.reopen_accounting_period(v_start, v_end, '   ');
    RAISE EXCEPTION 'FAIL: reopen without reason allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%reason%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 2: reopen requires reason';
  END;

  PERFORM public.reopen_accounting_period(v_start, v_end, 'P3 test reopen');
  EXECUTE 'SET LOCAL ROLE postgres';
  v_entry := public.gl_post(v_biz, v_start, 'P3 allowed after reopen', 'p3_test', gen_random_uuid(),
    jsonb_build_array(
      jsonb_build_object('account_id', v_acct, 'debit', 10, 'credit', 0),
      jsonb_build_object('account_id', v_acct, 'debit', 0, 'credit', 10)
    ));
  IF v_entry IS NULL THEN RAISE EXCEPTION 'FAIL: posting after reopen failed'; END IF;
  RAISE NOTICE 'PASS 3: posting works after authorised reopen';
END $$;
ROLLBACK;
