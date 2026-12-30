-- P1.5 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_student uuid; v_fee uuid; v_pay1 uuid; v_pay2 uuid;
  v_app uuid; v_corr uuid; v_corr2 uuid; v_out numeric; v_adv numeric; v_entry uuid;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id INTO v_biz FROM public.businesses WHERE org_type = 'school' ORDER BY created_at LIMIT 1;
  IF v_biz IS NULL THEN
    SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
    ALTER TABLE public.businesses DISABLE TRIGGER businesses_lock_org_type;
    UPDATE public.businesses SET org_type = 'school' WHERE id = v_biz;
  ELSE
    SELECT owner_id INTO v_owner FROM public.businesses WHERE id = v_biz;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.students (business_id, full_name) VALUES (v_biz, 'P1.5 Test Student') RETURNING id INTO v_student;
  PERFORM public.gl_ensure_school_accounts(v_biz);
  v_fee := public.record_student_fee(v_student, 'Term 1', 1000, 'charge', NULL, current_date, 'P1.5 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.student_fee_outstanding(v_student) <> 1000 THEN RAISE EXCEPTION 'FAIL: outstanding should be 1000'; END IF;

  v_pay1 := public.record_student_payment(v_student, 600, 'cash', NULL, current_date, 'P1.5-R1', 'P1.5 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.student_fee_outstanding(v_student) <> 400 OR public.student_advance_available(v_student) <> 0 THEN
    RAISE EXCEPTION 'FAIL: fee split 600 incorrect';
  END IF;
  RAISE NOTICE 'PASS 1: payment applied to fee first, no advance created';

  v_pay2 := public.record_student_payment(v_student, 500, 'cash', NULL, current_date, 'P1.5-R2', 'P1.5 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_out := public.student_fee_outstanding(v_student);
  v_adv := public.student_advance_available(v_student);
  IF v_out <> 0 OR v_adv <> 100 THEN RAISE EXCEPTION 'FAIL: expected 0 outstanding, 100 advance, got % / %', v_out, v_adv; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.journal_lines l JOIN public.journal_entries e ON e.id=l.entry_id
                 JOIN public.gl_accounts a ON a.id=l.account_id
                  WHERE e.source_type='student_payment' AND e.source_id=v_pay2 AND a.code='2300' AND l.credit=100) THEN
    RAISE EXCEPTION 'FAIL: 2300 advance liability not credited';
  END IF;
  RAISE NOTICE 'PASS 2: excess split into 2300 advance liability';

  PERFORM public.record_student_fee(v_student, 'Term 2', 300, 'charge', NULL, current_date, 'P1.5 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_app := public.apply_student_advance(v_student, 300, 'P1.5 apply');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  IF public.student_fee_outstanding(v_student) <> 0 OR public.student_advance_available(v_student) <> 100 THEN
    RAISE EXCEPTION 'FAIL: advance application incorrect';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.journal_lines l JOIN public.journal_entries e ON e.id=l.entry_id
                 JOIN public.gl_accounts a ON a.id=l.account_id
                  WHERE e.id=v_app AND a.code='2300' AND l.debit=300) THEN
    RAISE EXCEPTION 'FAIL: 2300 not debited on advance application';
  END IF;
  RAISE NOTICE 'PASS 3: advance application debits 2300, credits 1110';

  SELECT id INTO v_entry FROM public.journal_entries
   WHERE business_id=v_biz AND source_type='student_fee' AND reversed_at IS NULL
     AND memo LIKE '%Term 2%' LIMIT 1;
  v_corr := public.finance_correct_journal(v_entry,
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account(v_biz, '1110', 'Student fees receivable', 'asset'), 'debit', 250, 'credit', 0),
      jsonb_build_object('account_id', public.gl_account(v_biz, '4100', 'School fees income', 'revenue'), 'debit', 0, 'credit', 250)),
    'Corrected Term 2', 'P1.5 correction test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  v_corr2 := public.finance_correct_journal(v_entry,
    jsonb_build_array(
      jsonb_build_object('account_id', public.gl_account(v_biz, '1110', 'Student fees receivable', 'asset'), 'debit', 999, 'credit', 0),
      jsonb_build_object('account_id', public.gl_account(v_biz, '4100', 'School fees income', 'revenue'), 'debit', 0, 'credit', 999)),
    'Second attempt', 'P1.5 correction test');
  IF v_corr IS NULL OR v_corr2 IS DISTINCT FROM v_corr THEN
    RAISE EXCEPTION 'FAIL: correction not idempotent (% vs %)', v_corr, v_corr2;
  END IF;
  RAISE NOTICE 'PASS 4: transactional correction is idempotent';
END $$;
ROLLBACK;
