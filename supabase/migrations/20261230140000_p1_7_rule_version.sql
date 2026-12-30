-- Roadmap 7: every journal posting records which accounting rule/version produced it.

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS rule_version text NOT NULL DEFAULT 'rules-2026-12-01',
  ADD COLUMN IF NOT EXISTS rule_id text,
  ADD COLUMN IF NOT EXISTS mapping_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS period_id uuid REFERENCES public.accounting_periods(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS posted_by uuid,
  ADD COLUMN IF NOT EXISTS entry_no bigint;

CREATE SEQUENCE IF NOT EXISTS public.journal_entry_no_seq;

CREATE TABLE IF NOT EXISTS public.accounting_rule_registry (
  rule_id text PRIMARY KEY,
  version text NOT NULL,
  org_type text,
  description text NOT NULL,
  effective_from date NOT NULL DEFAULT current_date,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.accounting_rule_registry ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "accounting_rule_registry_read" ON public.accounting_rule_registry;
CREATE POLICY "accounting_rule_registry_read" ON public.accounting_rule_registry
  FOR SELECT TO authenticated USING (true);
REVOKE ALL ON public.accounting_rule_registry FROM PUBLIC, anon;
GRANT SELECT ON public.accounting_rule_registry TO authenticated;

INSERT INTO public.accounting_rule_registry (rule_id, version, description) VALUES
  ('post:sale', 'rules-2026-12-01', 'Cash/credit sale: debit cash or receivable, credit sales revenue, debit COGS, credit stock'),
  ('post:expense', 'rules-2026-12-01', 'Running expense: debit expense category, credit cash/bank/payable'),
  ('post:purchase', 'rules-2026-12-01', 'Stock purchase: debit stock, credit cash/bank/payable'),
  ('post:student_fee', 'rules-2026-12-01', 'School fee charge or discount: debit student receivable (1110), credit fee revenue (4100)'),
  ('post:student_payment', 'rules-2026-12-01', 'Student payment: split between outstanding fees (1110) and advance liability (2300)'),
  ('post:student_advance_application', 'rules-2026-12-01', 'Apply advance to fee charge: debit advance liability (2300), credit student receivable (1110)'),
  ('post:correction', 'rules-2026-12-01', 'Idempotent transactional replacement of a reversed journal entry'),
  ('reversal', 'rules-2026-12-01', 'Append-only exact debit/credit reversal of a prior journal entry')
ON CONFLICT (rule_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.gl_reverse_internal(
  p_business_id uuid, p_source_type text, p_source_id uuid, p_memo text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE e record; v_new uuid;
BEGIN
  SELECT * INTO e FROM public.journal_entries je
   WHERE je.business_id = p_business_id AND je.source_type = p_source_type AND je.source_id = p_source_id
     AND je.reversed_at IS NULL AND je.reverses_entry_id IS NULL
   ORDER BY je.created_at DESC LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.journal_entries(
    business_id, entry_date, memo, source_type, source_id, reverses_entry_id,
    rule_id, rule_version, posted_by, entry_no)
  VALUES (p_business_id, current_date, p_memo, p_source_type, gen_random_uuid(), e.id,
          'reversal', 'rules-2026-12-01', auth.uid(), nextval('public.journal_entry_no_seq'))
  RETURNING id INTO v_new;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_new, p_business_id, l.account_id, l.credit, l.debit, l.memo
    FROM public.journal_lines l WHERE l.entry_id = e.id;

  UPDATE public.journal_entries SET reversed_at = now(), reversed_reason = p_reason WHERE id = e.id;
  RETURN v_new;
END $fn$;
REVOKE ALL ON FUNCTION private.gl_reverse_internal(uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.gl_post(uuid, date, text, text, uuid, jsonb);
CREATE OR REPLACE FUNCTION public.gl_post(
  p_business_id uuid, p_date date, p_memo text, p_source_type text, p_source_id uuid, p_lines jsonb,
  p_rule_id text DEFAULT NULL, p_mapping_snapshot jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entry uuid; v_debit numeric := 0; v_credit numeric := 0; v_line jsonb; v_rev uuid;
        v_period uuid;
BEGIN
  PERFORM private.assert_period_open(p_business_id, p_date);

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := v_debit + round(COALESCE((v_line->>'debit')::numeric, 0), 2);
    v_credit := v_credit + round(COALESCE((v_line->>'credit')::numeric, 0), 2);
  END LOOP;
  IF round(v_debit, 2) <> round(v_credit, 2) THEN
    RAISE EXCEPTION 'Journal entry not balanced: debit % credit %', v_debit, v_credit;
  END IF;
  IF v_debit = 0 THEN RETURN NULL; END IF;

  SELECT id INTO v_period FROM public.accounting_periods
   WHERE business_id = p_business_id AND p_date BETWEEN period_start AND period_end
   ORDER BY period_end DESC LIMIT 1;

  v_rev := private.gl_reverse_internal(p_business_id, p_source_type, p_source_id,
             'Replaced: ' || p_memo, 'Automatic reversal before repost');
  IF v_rev IS NOT NULL THEN
    PERFORM public.write_audit(p_business_id, 'journal_entry', p_source_id, 'reposted',
      jsonb_build_object('reversal_entry_id', v_rev),
      jsonb_build_object('memo', p_memo, 'lines', p_lines), 'Automatic reversal before repost');
  END IF;

  INSERT INTO public.journal_entries(
    business_id, entry_date, memo, source_type, source_id,
    rule_id, rule_version, mapping_snapshot, period_id, posted_by, entry_no)
  VALUES (p_business_id, p_date, p_memo, p_source_type, p_source_id,
          COALESCE(NULLIF(btrim(p_rule_id), ''), 'post:' || p_source_type),
          'rules-2026-12-01', p_mapping_snapshot, v_period, auth.uid(),
          nextval('public.journal_entry_no_seq'))
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_entry, p_business_id, (x.val->>'account_id')::uuid,
         round(COALESCE((x.val->>'debit')::numeric, 0), 2),
         round(COALESCE((x.val->>'credit')::numeric, 0), 2),
         x.val->>'memo'
  FROM (SELECT jsonb_array_elements(p_lines) AS val) x
  WHERE round(COALESCE((x.val->>'debit')::numeric,0),2) <> 0
     OR round(COALESCE((x.val->>'credit')::numeric,0),2) <> 0;

  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.gl_post(uuid, date, text, text, uuid, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rule_coverage_check()
RETURNS TABLE(total_entries bigint, entries_with_rule bigint, distinct_rules bigint, versions bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*), count(rule_id), count(DISTINCT rule_id), count(DISTINCT rule_version)
    FROM public.journal_entries WHERE business_id = public.gl_owner_business_id();
$$;
REVOKE ALL ON FUNCTION public.rule_coverage_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rule_coverage_check() TO authenticated;
