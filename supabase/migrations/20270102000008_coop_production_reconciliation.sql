-- Cooperative production & services: subledger reconciliation and exception coverage
CREATE OR REPLACE FUNCTION public.finance_subledger_check()
RETURNS TABLE(subledger text, gl_balance numeric, subledger_balance numeric, difference numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH biz AS (SELECT public.gl_owner_business_id() AS id),
  gl AS (
    SELECT a.code, tb.balance
      FROM public.gl_trial_balance(NULL, NULL) tb
      JOIN public.gl_accounts a ON a.id = tb.account_id
  ),
  alloc AS (
    SELECT da.delivery_id, SUM(da.amount) AS allocated
      FROM public.coop_delivery_allocations da
      JOIN public.coop_delivery_payments p ON p.id = da.payment_id AND p.voided_at IS NULL
     GROUP BY da.delivery_id
  ),
  adv_alloc AS (
    SELECT al.advance_id, SUM(al.amount) AS allocated
      FROM public.coop_advance_allocations al
      JOIN public.coop_advance_repayments r ON r.id = al.repayment_id AND r.voided_at IS NULL
     GROUP BY al.advance_id
  ),
  sub AS (
    SELECT '2300'::text AS code,
           COALESCE(SUM(p.advance_amount - p.applied_amount), 0) AS balance
      FROM public.student_payments p, biz WHERE p.business_id = biz.id
    UNION ALL
    SELECT '1110'::text AS code,
           COALESCE(SUM(public.student_fee_outstanding(s.id)), 0) AS balance
      FROM public.students s, biz WHERE s.business_id = biz.id
    UNION ALL
    SELECT '2400'::text AS code,
           COALESCE(SUM(c.amount), 0) AS balance
      FROM public.coop_share_contributions c, biz
     WHERE c.business_id = biz.id AND c.kind = 'share' AND c.voided_at IS NULL
    UNION ALL
    SELECT '2410'::text AS code,
           COALESCE(SUM(c.amount), 0) AS balance
      FROM public.coop_share_contributions c, biz
     WHERE c.business_id = biz.id AND c.kind <> 'share' AND c.voided_at IS NULL
    UNION ALL
    SELECT '2500'::text AS code,
           COALESCE(SUM(d.amount - COALESCE(al.allocated, 0)), 0)
           - COALESCE((
               SELECT SUM(f.amount) FROM public.coop_service_fees f
                WHERE f.business_id = biz.id AND f.deduct_from_produce AND f.voided_at IS NULL
             ), 0) AS balance
      FROM public.coop_deliveries d
      CROSS JOIN biz
      LEFT JOIN alloc al ON al.delivery_id = d.id
     WHERE d.business_id = biz.id AND d.voided_at IS NULL
    UNION ALL
    SELECT '2600'::text AS code,
           COALESCE(SUM(a.amount - COALESCE(aa.allocated, 0)), 0) AS balance
      FROM public.coop_member_advances a
      CROSS JOIN biz
      LEFT JOIN adv_alloc aa ON aa.advance_id = a.id
     WHERE a.business_id = biz.id AND a.voided_at IS NULL
    UNION ALL
    SELECT '1220'::text AS code,
           COALESCE((SELECT SUM(b.total_cost) FROM public.coop_production_batches b
                      WHERE b.business_id = biz.id AND b.voided_at IS NULL), 0)
           - COALESCE((SELECT SUM(s.cost_amount) FROM public.coop_finished_sales s
                        WHERE s.business_id = biz.id AND s.voided_at IS NULL), 0) AS balance
      FROM biz
    UNION ALL
    SELECT '4100'::text AS code,
           COALESCE(SUM(f.amount), 0) AS balance
      FROM public.coop_service_fees f, biz
     WHERE f.business_id = biz.id AND f.voided_at IS NULL
    UNION ALL
    SELECT '4200'::text AS code,
           COALESCE(SUM(s.amount - s.cost_amount), 0) AS balance
      FROM public.coop_finished_sales s, biz
     WHERE s.business_id = biz.id AND s.voided_at IS NULL
  )
  SELECT CASE s.code
            WHEN '2300' THEN 'student_advance_liability'
            WHEN '1110' THEN 'student_fee_receivable'
            WHEN '2400' THEN 'member_share_capital'
            WHEN '2410' THEN 'member_contributions'
            WHEN '2500' THEN 'member_produce_payable'
            WHEN '2600' THEN 'member_advances_receivable'
            WHEN '1220' THEN 'finished_cooperative_products'
            WHEN '4100' THEN 'member_service_fees'
            ELSE 'finished_goods_sales'
          END,
          COALESCE(g.balance, 0), s.balance, ROUND(COALESCE(g.balance, 0) - s.balance, 2)
     FROM sub s LEFT JOIN gl g ON g.code = s.code;
$$;
REVOKE ALL ON FUNCTION public.finance_subledger_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_subledger_check() TO authenticated;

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
       'construction_supplier_payments','internal_transfers','recurring_expenses','coop_share_contributions',
       'coop_deliveries','coop_delivery_payments','coop_member_advances','coop_advance_repayments',
       'coop_service_fees','coop_production_batches','coop_finished_sales')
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
  UNION ALL
  SELECT 'subledger_mismatch'::text, 'critical'::text, NULL::text, NULL::uuid, NULL::uuid,
         s.subledger || ': GL ' || s.gl_balance::text || ' vs subledger ' || s.subledger_balance::text, now()
    FROM public.finance_subledger_check() s
   WHERE ABS(s.difference) > 0.01
   ORDER BY 2 DESC, 1, 7 DESC;
$$;
REVOKE ALL ON FUNCTION public.finance_exceptions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_exceptions() TO authenticated;
