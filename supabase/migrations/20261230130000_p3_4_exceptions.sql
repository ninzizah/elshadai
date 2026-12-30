CREATE OR REPLACE FUNCTION public.finance_exceptions()
RETURNS TABLE(kind text, severity text, source_type text, source_id uuid, entry_id uuid, detail text, detected_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH biz AS (SELECT public.gl_owner_business_id() AS id)
  SELECT 'journal_missing_audit'::text, 'high'::text, e.source_type, e.source_id, e.id,
         'Journal ' || e.entry_date::text || ' (' || e.memo || ') has no audit event', now()
    FROM public.journal_entries e, biz
   WHERE e.business_id = biz.id
     AND NOT EXISTS (
       SELECT 1 FROM public.audit_log al
        WHERE al.business_id = biz.id
          AND (al.journal_id = e.id OR (al.entity_type = 'journal_entry' AND al.entity_id = e.id))
     )
  UNION ALL
  SELECT 'source_missing_journal'::text, 'high'::text, al.entity_type, al.entity_id, NULL::uuid,
         'Created record ' || al.entity_type || ' (' || al.entity_id::text || ') has no active journal', now()
    FROM public.audit_log al, biz
   WHERE al.business_id = biz.id AND al.action = 'created'
     AND al.entity_type IN ('sales','restaurant_sales','expenses','inventory_purchases','customer_payments',
       'student_payments','stock_adjustments','assets','asset_payments','payroll_runs','staff_advances',
       'school_purchases','school_purchase_payments','construction_purchases','construction_expenses',
       'construction_supplier_payments','internal_transfers','recurring_expenses')
     AND al.entity_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.journal_entries e
        WHERE e.business_id = biz.id AND e.source_id = al.entity_id
          AND e.reversed_at IS NULL AND e.reverses_entry_id IS NULL
     )
  UNION ALL
  SELECT 'unbalanced_journal'::text, 'critical'::text, e.source_type, e.source_id, e.id,
         'Journal ' || e.entry_date::text || ' debits do not equal credits', now()
    FROM public.journal_entries e, biz
   WHERE e.business_id = biz.id
     AND EXISTS (
       SELECT 1 FROM public.journal_lines l WHERE l.entry_id = e.id
         HAVING COALESCE(SUM(l.debit),0) <> COALESCE(SUM(l.credit),0)
     )
  UNION ALL
  SELECT 'closed_period_entry'::text, 'critical'::text, e.source_type, e.source_id, e.id,
         'Journal ' || e.entry_date::text || ' falls inside a closed accounting period', now()
    FROM public.journal_entries e, biz
   WHERE e.business_id = biz.id
     AND EXISTS (
       SELECT 1 FROM public.accounting_periods p
        WHERE p.business_id = biz.id AND p.status = 'closed'
          AND e.entry_date BETWEEN p.period_start AND p.period_end
     )
  UNION ALL
  SELECT 'reversal_missing_reason'::text, 'medium'::text, e.source_type, e.source_id, e.id,
         'Reversed journal ' || e.id::text || ' has no recorded reason', now()
    FROM public.journal_entries e, biz
   WHERE e.business_id = biz.id AND e.reversed_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.audit_log al
        WHERE al.business_id = biz.id AND al.journal_id = e.id
          AND al.reason IS NOT NULL
     )
  UNION ALL
  SELECT 'orphan_journal_line'::text, 'critical'::text, NULL::text, NULL::uuid, l.entry_id,
         'Journal line ' || l.id::text || ' has no parent journal entry', now()
    FROM public.journal_lines l, biz
   WHERE l.business_id = biz.id
     AND NOT EXISTS (
     SELECT 1 FROM public.journal_entries e
      WHERE e.id = l.entry_id AND e.business_id = biz.id
   )
  ORDER BY 2 DESC, 1, 7 DESC;
$$;

REVOKE ALL ON FUNCTION public.finance_exceptions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_exceptions() TO authenticated;
