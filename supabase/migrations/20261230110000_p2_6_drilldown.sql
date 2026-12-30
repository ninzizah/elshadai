DROP FUNCTION IF EXISTS public.gl_ledger(uuid, date, date);
DROP FUNCTION IF EXISTS public.gl_ledger(uuid, date, date, integer);
DROP FUNCTION IF EXISTS public.gl_journal(date, date, integer);

CREATE OR REPLACE FUNCTION public.gl_ledger(
  p_account_id uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_limit integer DEFAULT 500
)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, source_id uuid, reversed_at timestamptz, reverses_entry_id uuid, line_memo text, debit numeric, credit numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type, e.source_id, e.reversed_at, e.reverses_entry_id, l.memo, l.debit, l.credit
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE l.account_id = p_account_id
     AND e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT COALESCE(p_limit, 500);
$$;

CREATE OR REPLACE FUNCTION public.gl_journal(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_limit integer DEFAULT 200)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, source_id uuid, reversed_at timestamptz, reverses_entry_id uuid, lines jsonb, total numeric, total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type, e.source_id, e.reversed_at, e.reverses_entry_id,
         jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
                   ORDER BY l.debit DESC),
         SUM(l.debit),
         COUNT(*) OVER()
    FROM public.journal_entries e
    JOIN public.journal_lines l ON l.entry_id = e.id
    JOIN public.gl_accounts a ON a.id = l.account_id
   WHERE e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY e.id, e.entry_date, e.memo, e.source_type, e.source_id, e.reversed_at, e.reverses_entry_id
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT COALESCE(p_limit, 200);
$$;

CREATE OR REPLACE FUNCTION public.finance_entry_trace(p_entry_id uuid)
RETURNS TABLE(entry jsonb, lines jsonb, source_documents jsonb, audit_events jsonb, reversals jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH target AS (
    SELECT e.* FROM public.journal_entries e
     WHERE e.id = p_entry_id AND e.business_id = public.gl_owner_business_id()
  ),
  links AS (
    SELECT id, entry_date, memo, source_type, source_id, reversed_at, reverses_entry_id, 'reversal'::text AS relation
      FROM public.journal_entries
     WHERE business_id = public.gl_owner_business_id()
       AND (reverses_entry_id = p_entry_id OR id = (SELECT reverses_entry_id FROM target))
  )
  SELECT
    to_jsonb(e),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
                       ORDER BY l.debit DESC)
        FROM public.journal_lines l JOIN public.gl_accounts a ON a.id = l.account_id
       WHERE l.entry_id = e.id
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('entity_type', al.entity_type, 'entity_id', al.entity_id, 'action', al.action, 'before_data', al.before_data, 'after_data', al.after_data, 'reason', al.reason, 'created_at', al.created_at)
                       ORDER BY al.created_at DESC)
        FROM public.audit_log al
       WHERE al.business_id = e.business_id
         AND ((e.source_id IS NOT NULL AND al.entity_id = e.source_id AND al.entity_type <> 'journal_entry')
              OR (al.entity_type = 'journal_entry' AND al.entity_id = e.id))
    ), '[]'::jsonb),
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', al.id, 'actor_name', al.actor_name, 'entity_type', al.entity_type, 'action', al.action, 'reason', al.reason, 'journal_id', al.journal_id, 'created_at', al.created_at)
                       ORDER BY al.created_at DESC)
        FROM public.audit_log al
       WHERE al.business_id = e.business_id
         AND (al.journal_id = e.id OR (al.entity_type = 'journal_entry' AND al.entity_id = e.id)
              OR (e.source_id IS NOT NULL AND al.entity_id = e.source_id))
    ), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.entry_date DESC) FROM links x), '[]'::jsonb)
  FROM target e;
$$;

REVOKE ALL ON FUNCTION public.gl_ledger(uuid, date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_journal(date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_entry_trace(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_ledger(uuid, date, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gl_journal(date, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_entry_trace(uuid) TO authenticated;
