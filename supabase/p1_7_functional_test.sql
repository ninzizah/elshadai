-- P1.7 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid; v_exp uuid; v_entry uuid;
  v_rule text; v_ver text; v_no bigint;
BEGIN
  SELECT owner_id, id INTO v_owner, v_biz FROM public.businesses ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO public.expenses (business_id, amount, category, note)
  VALUES (v_biz, 140, 'other', 'P1.7 rule version test') RETURNING id INTO v_exp;
  SET CONSTRAINTS audit_journal_post IMMEDIATE;

  SELECT id, rule_id, rule_version, entry_no INTO v_entry, v_rule, v_ver, v_no
    FROM public.journal_entries WHERE business_id=v_biz AND source_type='expense' AND source_id=v_exp;
  IF v_rule IS DISTINCT FROM 'post:expense' OR v_ver IS DISTINCT FROM 'rules-2026-12-01' OR v_no IS NULL THEN
    RAISE EXCEPTION 'FAIL: missing rule metadata % % %', v_rule, v_ver, v_no;
  END IF;
  RAISE NOTICE 'PASS 1: journal records rule_id, rule_version, entry_no';

  IF NOT EXISTS (SELECT 1 FROM public.accounting_rule_registry WHERE rule_id = v_rule) THEN
    RAISE EXCEPTION 'FAIL: rule not in registry';
  END IF;
  RAISE NOTICE 'PASS 2: rule documented in registry';
END $$;
ROLLBACK;
