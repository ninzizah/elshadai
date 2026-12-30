-- P3.2 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_user uuid; v_biz uuid; v_old_role public.staff_role; v_got uuid;
BEGIN
  SELECT user_id, business_id, role INTO v_user, v_biz, v_old_role
    FROM public.staff_profiles WHERE is_active ORDER BY created_at LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'No active staff profile to simulate'; END IF;

  EXECUTE 'SET LOCAL ROLE postgres';
  UPDATE public.staff_profiles SET role = 'auditor' WHERE user_id = v_user AND business_id = v_biz;
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  IF NOT public.is_auditor() THEN RAISE EXCEPTION 'FAIL: is_auditor() false'; END IF;
  RAISE NOTICE 'PASS 1: auditor recognised';

  v_got := public.gl_owner_business_id();
  IF v_got IS DISTINCT FROM v_biz THEN RAISE EXCEPTION 'FAIL: finance scope mismatch'; END IF;
  PERFORM public.gl_journal(NULL, NULL, 5);
  PERFORM public.finance_coverage_check();
  RAISE NOTICE 'PASS 2: finance reads allowed';

  BEGIN
    PERFORM public.close_accounting_period(current_date - 3, current_date - 1, 'test');
    RAISE EXCEPTION 'FAIL: auditor closed a period';
  EXCEPTION WHEN insufficient_privilege OR raise_exception THEN
    IF SQLERRM NOT IN ('Not allowed','Auditor role is read-only') AND SQLERRM NOT LIKE '%read-only%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 3: period close blocked';
  END;

  BEGIN
    INSERT INTO public.expenses (business_id, amount, category, note, payment_method)
    VALUES (v_biz, 100, 'other', 'auditor write test', 'cash');
    RAISE EXCEPTION 'FAIL: auditor inserted an expense';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%read-only%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 4: direct table write blocked';
  END;

  BEGIN
    PERFORM public.gl_post_opening_balances('[]'::jsonb);
    RAISE EXCEPTION 'FAIL: auditor invoked a definer write RPC';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%read-only%' THEN RAISE; END IF;
    RAISE NOTICE 'PASS 5: definer write RPC blocked';
  END;
END $$;
ROLLBACK;
