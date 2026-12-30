\set ON_ERROR_STOP on
SELECT p.proname, p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname IN ('record_student_fee','record_student_payment','apply_student_advance','finance_correct_journal','student_fee_outstanding','student_advance_available','gl_ensure_school_accounts') ORDER BY 1;
SELECT table_name FROM information_schema.columns
 WHERE table_schema='public' AND column_name='advance_amount' AND table_name='student_payments';
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public' AND p.proname IN ('apply_student_advance','finance_correct_journal')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
