-- P3.4 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_exp uuid; v_cnt int;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.expenses (business_id, amount, category, note)
  VALUES (v_biz, 130, 'other', 'P3.4 exceptions test') RETURNING id INTO v_exp;
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT count(*) INTO v_cnt FROM public.finance_exceptions() WHERE source_id = v_exp OR detail LIKE '%P3.4%';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: clean post reported % exceptions', v_cnt; END IF;
  RAISE NOTICE 'PASS 1: clean post produces zero exceptions';

  SET LOCAL ROLE postgres;
  DELETE FROM public.audit_log a
   USING public.journal_entries e
   WHERE e.source_type = 'expense' AND e.source_id = v_exp AND e.business_id = v_biz
     AND a.business_id = v_biz
     AND (a.journal_id = e.id OR (a.entity_type = 'journal_entry' AND a.entity_id = e.id));
  SELECT count(*) INTO v_cnt FROM public.finance_exceptions() WHERE kind = 'journal_missing_audit';
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL: missing audit not detected'; END IF;
  RAISE NOTICE 'PASS 2: missing journal audit detected as exception';
END $$;
ROLLBACK;
