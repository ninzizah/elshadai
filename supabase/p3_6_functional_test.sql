-- P3.6 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_student uuid; v_diff numeric;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id INTO v_biz FROM public.businesses WHERE org_type='school' ORDER BY created_at LIMIT 1;
  IF v_biz IS NULL THEN
    SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
    ALTER TABLE public.businesses DISABLE TRIGGER businesses_lock_org_type;
    UPDATE public.businesses SET org_type='school' WHERE id=v_biz;
  ELSE
    SELECT owner_id INTO v_owner FROM public.businesses WHERE id=v_biz;
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.students (business_id, full_name) VALUES (v_biz, 'P3.6 Test Student') RETURNING id INTO v_student;
  PERFORM public.gl_ensure_school_accounts(v_biz);
  PERFORM public.record_student_fee(v_student, 'Term 1', 500, 'charge', NULL, current_date, 'P3.6 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;
  PERFORM public.record_student_payment(v_student, 700, 'cash', NULL, current_date, 'P3.6-R1', 'P3.6 test');
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT MAX(ABS(difference)) INTO v_diff FROM public.finance_subledger_check();
  IF v_diff > 0.01 THEN RAISE EXCEPTION 'FAIL: subledger mismatch %', v_diff; END IF;
  RAISE NOTICE 'PASS 1: 1110/2300 GL balances equal subledger totals';
END $$;
ROLLBACK;
