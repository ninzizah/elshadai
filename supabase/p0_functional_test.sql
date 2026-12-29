-- P0 functional test. Runs in one transaction and ROLLBACKs — writes nothing permanently.
-- Simulates a real owner via request.jwt.claim.sub + SET LOCAL ROLE authenticated.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_owner uuid;
  v_biz uuid;
  v_exp uuid;
  v_entry uuid;
  v_rev uuid;
  v_old_reversed timestamptz;
  v_audit int;
  v_bal numeric;
  v_count_before int;
  v_count_after int;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'No business found to test'; END IF;

  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1. gl_reverse must not be callable by clients
  BEGIN
    PERFORM public.gl_reverse(v_biz, 'expense', gen_random_uuid(), 'x', 'x');
    RAISE EXCEPTION 'FAIL: gl_reverse callable by authenticated';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 1: gl_reverse denied to authenticated';
  END;

  -- 2. write_audit must not be callable by clients
  BEGIN
    PERFORM public.write_audit(v_biz, 'test', gen_random_uuid(), 'test', NULL, NULL, NULL);
    RAISE EXCEPTION 'FAIL: write_audit callable by authenticated';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS 2: write_audit denied to authenticated';
  END;

  -- 3. create a synthetic expense (trigger posts journal via gl_post)
  INSERT INTO public.expenses(business_id, category, amount, note)
    VALUES (v_biz, 'other', 123.45, 'P0 functional test (rolled back)')
    RETURNING id INTO v_exp;

  SELECT id INTO v_entry FROM public.journal_entries
   WHERE business_id = v_biz AND source_type = 'expense' AND source_id = v_exp
     AND reversed_at IS NULL AND reverses_entry_id IS NULL;
  IF v_entry IS NULL THEN RAISE EXCEPTION 'FAIL: no journal entry for synthetic expense'; END IF;
  RAISE NOTICE 'PASS 3: expense posted to journal entry %', v_entry;

  -- 4. trigger-based repost (UPDATE) must reverse old entry, not delete it
  v_count_before := (SELECT count(*) FROM public.journal_entries WHERE business_id = v_biz);
  EXECUTE 'SET LOCAL ROLE postgres';
  UPDATE public.expenses SET amount = 200.00 WHERE id = v_exp;
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT reversed_at INTO v_old_reversed FROM public.journal_entries WHERE id = v_entry;
  IF v_old_reversed IS NULL THEN RAISE EXCEPTION 'FAIL: original entry not reversed on repost'; END IF;
  v_count_after := (SELECT count(*) FROM public.journal_entries WHERE business_id = v_biz);
  IF v_count_after < v_count_before + 2 THEN
    RAISE EXCEPTION 'FAIL: repost did not append reversal + new entry (before %, after %)', v_count_before, v_count_after;
  END IF;
  RAISE NOTICE 'PASS 4: repost appended reversal + new entry, original kept (before %, after %)', v_count_before, v_count_after;

  -- 5. void_transaction: reason required
  BEGIN
    PERFORM public.void_transaction('expense', v_exp, '   ');
    RAISE EXCEPTION 'FAIL: empty reason accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%reason is required%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 5: empty reason rejected';
  END;

  -- 6. void_transaction: valid correction reverses + audits, journal stays balanced
  v_rev := public.void_transaction('expense', v_exp, 'P0 functional test');
  IF v_rev IS NULL THEN RAISE EXCEPTION 'FAIL: void_transaction returned NULL'; END IF;
  SELECT count(*) INTO v_audit FROM public.audit_log
   WHERE business_id = v_biz AND entity_id = v_exp AND action IN ('corrected','reversed');
  IF v_audit < 2 THEN RAISE EXCEPTION 'FAIL: expected corrected + reversed audit rows, got %', v_audit; END IF;
  SELECT coalesce(sum(l.debit - l.credit), 0) INTO v_bal
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE e.business_id = v_biz;
  IF round(v_bal, 2) <> 0 THEN RAISE EXCEPTION 'FAIL: business journal out of balance by %', v_bal; END IF;
  RAISE NOTICE 'PASS 6: correction audited and journal balanced (balance %)', v_bal;

  -- 7. cross-org / no-business caller rejected
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  BEGIN
    PERFORM public.void_transaction('expense', v_exp, 'should fail');
    RAISE EXCEPTION 'FAIL: caller without business allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Not allowed%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 7: caller without business rejected';
  END;

  -- 8. business deletion blocked
  EXECUTE 'SET LOCAL ROLE postgres';
  BEGIN
    DELETE FROM public.businesses WHERE id = v_biz;
    RAISE EXCEPTION 'FAIL: business delete allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Organisation deletion is disabled%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 8: business delete blocked';
  END;
END $$;

ROLLBACK;
