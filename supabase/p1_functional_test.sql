-- P1 functional test. One transaction, ROLLBACK — writes nothing permanently.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_owner uuid; v_biz uuid;
  v_entry uuid; v_acct uuid; v_rev uuid; v_cnt int; v_audit_cnt int; v_rows int;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found'; END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1. Direct insert into a posted table is blocked.
  BEGIN
    INSERT INTO public.sales(business_id, total) VALUES (v_biz, 1);
    RAISE EXCEPTION 'FAIL: direct sales insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 1: direct sales insert blocked';
  END;

  -- 2. Direct update of expense affects no rows (restrictive USING false).
  UPDATE public.expenses SET amount = 1 WHERE business_id = v_biz;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: direct expense update affected % rows', v_rows; END IF;
  RAISE NOTICE 'PASS 2: direct expense update blocked (% rows)', v_rows;

  -- 3. Direct delete of posted sale affects no rows (restrictive USING false).
  DELETE FROM public.sales WHERE business_id = v_biz;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: direct sales delete affected % rows', v_rows; END IF;
  RAISE NOTICE 'PASS 3: direct sales delete blocked (% rows)', v_rows;

  -- 4. Clients cannot call the internal reversal helper.
  BEGIN
    PERFORM private.gl_reverse_audited(v_biz, ARRAY['test'], gen_random_uuid(), 'x', 'x');
    RAISE EXCEPTION 'FAIL: gl_reverse_audited callable';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 4: gl_reverse_audited denied to authenticated';
  END;

  EXECUTE 'SET LOCAL ROLE postgres';
  SELECT id INTO v_acct FROM public.gl_accounts WHERE business_id = v_biz LIMIT 1;

  -- 5. An unbalanced line is rejected by the deferred balance guard.
  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
    VALUES (v_biz, current_date, 'P1 functional test (rolled back)', 'p1_test', gen_random_uuid())
    RETURNING id INTO v_entry;
  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
    VALUES (v_entry, v_biz, v_acct, 10, 0, 'unbalanced');
  BEGIN
    SET CONSTRAINTS journal_balance_guard IMMEDIATE;
    RAISE EXCEPTION 'FAIL: unbalanced entry accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%not balanced%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 5: unbalanced journal entry rejected';
  END;

  -- 6. A line from a different organisation is rejected by the foreign key.
  BEGIN
    INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
      VALUES (v_entry, gen_random_uuid(), v_acct, 0, 10, 'wrong org');
    RAISE EXCEPTION 'FAIL: cross-org journal line accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'PASS 6: cross-org journal line rejected by FK';
  END;
  DELETE FROM public.journal_lines WHERE entry_id = v_entry;
  SET CONSTRAINTS journal_balance_guard IMMEDIATE;

  -- 7. gl_reverse_audited reverses + keeps original + writes audit.
  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
    VALUES (v_biz, current_date, 'P1 reversal test', 'p1_rev_test', gen_random_uuid())
    RETURNING id INTO v_entry;
  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
    VALUES (v_entry, v_biz, v_acct, 25, 0, 'dr'), (v_entry, v_biz, v_acct, 0, 25, 'cr');
  SET CONSTRAINTS journal_balance_guard IMMEDIATE;
  SELECT count(*) INTO v_cnt FROM private.gl_reverse_audited(v_biz, ARRAY['p1_rev_test'],
    (SELECT source_id FROM public.journal_entries WHERE id = v_entry), 'Reversed: P1 test', 'P1 test reason');
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: expected 1 reversal, got %', v_cnt; END IF;
  IF (SELECT reversed_at FROM public.journal_entries WHERE id = v_entry) IS NULL THEN
    RAISE EXCEPTION 'FAIL: original entry not marked reversed';
  END IF;
  SELECT count(*) INTO v_audit_cnt FROM public.audit_log
   WHERE business_id = v_biz AND action = 'reversed' AND reason = 'P1 test reason';
  IF v_audit_cnt < 1 THEN RAISE EXCEPTION 'FAIL: reversal not audited'; END IF;
  RAISE NOTICE 'PASS 7: audited reversal kept original and appended balancing reversal';
END $$;

ROLLBACK;
