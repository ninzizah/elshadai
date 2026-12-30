-- Roadmap 15: configurable statement framework/mapping engine (capability, not certification).

CREATE TABLE IF NOT EXISTS public.finance_frameworks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  framework text NOT NULL,
  effective_from date NOT NULL DEFAULT current_date,
  is_active boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.finance_frameworks ENABLE ROW LEVEL SECURITY;
DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.finance_frameworks;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.finance_frameworks
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();
DROP POLICY IF EXISTS "finance readers see frameworks" ON public.finance_frameworks;
CREATE POLICY "finance readers see frameworks" ON public.finance_frameworks
  FOR SELECT TO authenticated USING (business_id = public.gl_owner_business_id());
REVOKE ALL ON public.finance_frameworks FROM PUBLIC, anon;
GRANT SELECT ON public.finance_frameworks TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.finance_frameworks FROM authenticated;

CREATE OR REPLACE FUNCTION public.save_finance_framework(
  p_framework text, p_effective_from date DEFAULT current_date, p_config jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.gl_owner_business_id(); v_id uuid;
        v_key text; v_line text;
        v_allowed text[] := ARRAY[
          'cash','receivables','inventory','fixed_assets','other_assets',
          'payables','advances','other_liabilities','equity',
          'revenue','cogs','running_costs','other_expenses'];
BEGIN
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF jsonb_typeof(p_config) <> 'object' THEN RAISE EXCEPTION 'Config must be a JSON object'; END IF;
  FOR v_key, v_line IN SELECT * FROM jsonb_each_text(p_config) LOOP
    IF NOT (v_line = ANY(v_allowed)) THEN
      RAISE EXCEPTION 'Invalid statement line "%" for account "%"', v_line, v_key;
    END IF;
  END LOOP;

  UPDATE public.finance_frameworks SET is_active = false
   WHERE business_id = v_biz AND is_active = true;

  INSERT INTO public.finance_frameworks(business_id, framework, effective_from, is_active, config, created_by)
  VALUES (v_biz, p_framework, p_effective_from, true, p_config, auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.write_audit(v_biz, 'finance_framework', v_id, 'configured', NULL,
    jsonb_build_object('framework', p_framework, 'effective_from', p_effective_from, 'config', p_config), NULL);
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_finance_framework(text, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_finance_framework(text, date, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.finance_statement_by_framework(
  p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_as_of date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH fw AS (
    SELECT * FROM public.finance_frameworks
     WHERE business_id = public.gl_owner_business_id() AND is_active = true
     ORDER BY effective_from DESC, created_at DESC LIMIT 1
  ),
  lines AS (
    SELECT coalesce(fw.config->>tb.code,
             CASE WHEN tb.type='asset' THEN
                   CASE WHEN tb.is_cash THEN 'cash'
                        WHEN tb.code LIKE '11%' THEN 'receivables'
                        WHEN tb.code LIKE '12%' THEN 'inventory'
                        WHEN tb.code LIKE '15%' THEN 'fixed_assets' ELSE 'other_assets' END
                  WHEN tb.type='liability' THEN
                   CASE WHEN tb.code LIKE '23%' THEN 'advances'
                        WHEN tb.code LIKE '2%' THEN 'payables' ELSE 'other_liabilities' END
                  WHEN tb.type='equity' THEN 'equity'
                  WHEN tb.code IN ('4000','4100') THEN 'revenue'
                  WHEN tb.code = '5000' THEN 'cogs' ELSE 'running_costs' END) AS statement_line,
           tb.code, tb.name, tb.type, tb.is_cash, tb.balance,
           (fw.config ? tb.code) AS explicitly_mapped
      FROM public.gl_trial_balance(p_from, p_to) tb CROSS JOIN fw
  )
  SELECT jsonb_build_object(
    'framework', (SELECT framework FROM fw),
    'framework_id', (SELECT id FROM fw),
    'effective_from', (SELECT effective_from FROM fw),
    'from', p_from, 'to', p_to, 'as_of', p_as_of,
    'lines', COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.statement_line, x.code) FROM lines x), '[]'::jsonb),
    'totals_by_line', COALESCE((
      SELECT jsonb_object_agg(x.statement_line, x.total) FROM (
        SELECT statement_line, SUM(balance) AS total FROM lines GROUP BY 1
      ) x
    ), '{}'::jsonb)
  );
$$;
REVOKE ALL ON FUNCTION public.finance_statement_by_framework(date, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_statement_by_framework(date, date, date) TO authenticated;
