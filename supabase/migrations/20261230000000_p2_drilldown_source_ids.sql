-- P2.2: expose source_id in journal/ledger reads for drill-down (read-only change).
DROP FUNCTION IF EXISTS public.gl_journal(date, date, integer);
CREATE FUNCTION public.gl_journal(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_limit integer DEFAULT 200)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, source_id uuid, lines jsonb, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type, e.source_id,
         jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
                   ORDER BY l.debit DESC),
         SUM(l.debit)
    FROM public.journal_entries e
    JOIN public.journal_lines l ON l.entry_id = e.id
    JOIN public.gl_accounts a ON a.id = l.account_id
   WHERE e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY e.id, e.entry_date, e.memo, e.source_type, e.source_id
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT COALESCE(p_limit, 200);
$$;

DROP FUNCTION IF EXISTS public.gl_ledger(uuid, date, date);
CREATE FUNCTION public.gl_ledger(p_account_id uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, source_id uuid, line_memo text, debit numeric, credit numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type, e.source_id, l.memo, l.debit, l.credit
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE l.account_id = p_account_id
     AND e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT 500;
$$;

REVOKE ALL ON FUNCTION public.gl_journal(date, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_journal(date, date, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.gl_ledger(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_ledger(uuid, date, date) TO authenticated;
