CREATE OR REPLACE FUNCTION public.finance_evidence_package(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.gl_owner_business_id();
  v_result jsonb;
BEGIN
  IF v_biz IS NULL THEN
    RAISE EXCEPTION 'No organisation for current user';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'business_id', v_biz,
    'business_name', b.name,
    'currency', b.currency,
    'from', p_from,
    'to', p_to,
    'trial_balance', COALESCE((
      SELECT jsonb_agg(to_jsonb(x)) FROM public.gl_trial_balance(p_from, p_to) x
    ), '[]'::jsonb),
    'cumulative_trial_balance', COALESCE((
      SELECT jsonb_agg(to_jsonb(x)) FROM public.gl_trial_balance(NULL, p_to) x
    ), '[]'::jsonb),
    'cash_flow', COALESCE((
      SELECT jsonb_agg(to_jsonb(x)) FROM public.gl_cash_flow(p_from, p_to) x
    ), '[]'::jsonb),
    'cash_position', (
      SELECT to_jsonb(x) FROM public.gl_cash_position(p_from, p_to) x LIMIT 1
    ),
    'journal', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'entry_id', e.id,
        'entry_date', e.entry_date,
        'memo', e.memo,
        'source_type', e.source_type,
        'source_id', e.source_id,
        'reversed_at', e.reversed_at,
        'reverses_entry_id', e.reverses_entry_id,
        'created_at', e.created_at,
        'lines', (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'code', a.code, 'name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo
                 ) ORDER BY l.debit DESC), '[]'::jsonb)
            FROM public.journal_lines l JOIN public.gl_accounts a ON a.id = l.account_id
           WHERE l.entry_id = e.id
        )
      ) ORDER BY e.entry_date DESC, e.created_at DESC)
        FROM public.journal_entries e
       WHERE e.business_id = v_biz
         AND (p_from IS NULL OR e.entry_date >= p_from)
         AND (p_to IS NULL OR e.entry_date <= p_to)
    ), '[]'::jsonb),
    'audit_events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', al.id, 'created_at', al.created_at, 'actor_name', al.actor_name,
        'actor_id', al.actor_id, 'action', al.action, 'entity_type', al.entity_type,
        'entity_id', al.entity_id, 'journal_id', al.journal_id,
        'source_type', al.source_type, 'source_id', al.source_id,
        'reason', al.reason, 'before_data', al.before_data, 'after_data', al.after_data
      ) ORDER BY al.created_at DESC)
        FROM public.audit_log al
       WHERE al.business_id = v_biz
         AND (p_from IS NULL OR al.created_at::date >= p_from)
         AND (p_to IS NULL OR al.created_at::date <= p_to)
    ), '[]'::jsonb),
    'coverage', COALESCE((
      SELECT jsonb_agg(to_jsonb(x)) FROM public.finance_coverage_check() x
    ), '[]'::jsonb),
    'accounting_periods', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC)
        FROM public.accounting_periods x
       WHERE x.business_id = v_biz
    ), '[]'::jsonb)
  ) INTO v_result
    FROM public.businesses b WHERE b.id = v_biz;

  RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION public.finance_evidence_package(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_evidence_package(date, date) TO authenticated;
