-- P3.1: accounting period close. Blocks posting into a closed period (except authorised reopen).

CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  closed_at timestamptz,
  closed_by uuid,
  closed_reason text,
  reopened_at timestamptz,
  reopened_by uuid,
  reopen_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounting_periods_range CHECK (period_start <= period_end),
  CONSTRAINT accounting_periods_unique UNIQUE (business_id, period_start, period_end)
);

ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "accounting_periods_select" ON public.accounting_periods;
CREATE POLICY "accounting_periods_select" ON public.accounting_periods
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS "accounting_periods_insert" ON public.accounting_periods;
CREATE POLICY "accounting_periods_insert" ON public.accounting_periods
  FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

DROP POLICY IF EXISTS "accounting_periods_update" ON public.accounting_periods;
CREATE POLICY "accounting_periods_update" ON public.accounting_periods
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

REVOKE ALL ON public.accounting_periods FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.accounting_periods TO authenticated;
REVOKE DELETE, TRUNCATE ON public.accounting_periods FROM authenticated, anon;

CREATE OR REPLACE FUNCTION private.assert_period_open(p_business_id uuid, p_date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v record;
BEGIN
  SELECT * INTO v
    FROM public.accounting_periods p
   WHERE p.business_id = p_business_id
     AND p.status = 'closed'
     AND p_date BETWEEN p.period_start AND p.period_end
   ORDER BY p.period_end DESC
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Accounting period % to % is closed. Reopen it with a reason before posting to %.',
      v.period_start, v.period_end, p_date;
  END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.assert_period_open(uuid, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.close_accounting_period(p_start date, p_end date, p_reason text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_biz uuid; v_id uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start > p_end THEN RAISE EXCEPTION 'Invalid period range'; END IF;

  INSERT INTO public.accounting_periods (business_id, period_start, period_end, status, closed_at, closed_by, closed_reason)
  VALUES (v_biz, p_start, p_end, 'closed', now(), auth.uid(), NULLIF(btrim(p_reason), ''))
  ON CONFLICT (business_id, period_start, period_end) DO UPDATE
    SET status = 'closed', closed_at = now(), closed_by = auth.uid(),
        closed_reason = COALESCE(NULLIF(btrim(p_reason), ''), accounting_periods.closed_reason),
        reopened_at = NULL, reopened_by = NULL, reopen_reason = NULL
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_biz, 'accounting_period', v_id, 'closed', NULL,
    jsonb_build_object('period_start', p_start, 'period_end', p_end), NULLIF(btrim(p_reason), ''));
  RETURN v_id;
END $fn$;
REVOKE ALL ON FUNCTION public.close_accounting_period(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_accounting_period(date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reopen_accounting_period(p_start date, p_end date, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_biz uuid; v_id uuid;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN RAISE EXCEPTION 'A reason is required to reopen a period'; END IF;

  UPDATE public.accounting_periods
     SET status = 'open', reopened_at = now(), reopened_by = auth.uid(), reopen_reason = btrim(p_reason)
   WHERE business_id = v_biz AND period_start = p_start AND period_end = p_end AND status = 'closed'
   RETURNING id INTO v_id;

  IF v_id IS NULL THEN RAISE EXCEPTION 'Closed period not found'; END IF;

  PERFORM public.write_audit(v_biz, 'accounting_period', v_id, 'reopened',
    NULL, jsonb_build_object('period_start', p_start, 'period_end', p_end), btrim(p_reason));
  RETURN v_id;
END $fn$;
REVOKE ALL ON FUNCTION public.reopen_accounting_period(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_accounting_period(date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.gl_post(
  p_business_id uuid, p_date date, p_memo text, p_source_type text, p_source_id uuid, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entry uuid; v_debit numeric := 0; v_credit numeric := 0; v_line jsonb; v_rev uuid;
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

  v_rev := private.gl_reverse_internal(p_business_id, p_source_type, p_source_id,
             'Replaced: ' || p_memo, 'Automatic reversal before repost');
  IF v_rev IS NOT NULL THEN
    PERFORM public.write_audit(p_business_id, 'journal_entry', p_source_id, 'reposted',
      jsonb_build_object('reversal_entry_id', v_rev),
      jsonb_build_object('memo', p_memo, 'lines', p_lines), 'Automatic reversal before repost');
  END IF;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
  VALUES (p_business_id, p_date, p_memo, p_source_type, p_source_id)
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
REVOKE ALL ON FUNCTION public.gl_post(uuid, date, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
