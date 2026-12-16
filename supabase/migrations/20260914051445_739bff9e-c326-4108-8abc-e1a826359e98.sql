DROP FUNCTION IF EXISTS public.gl_cash_flow(date, date);

-- Money that actually moved, grouped by what caused it.
-- Starting-position entries are NEVER movements: they belong to opening cash.
CREATE FUNCTION public.gl_cash_flow(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(bucket text, inflow numeric, outflow numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE e.source_type
           WHEN 'sale' THEN 'sales'
           WHEN 'restaurant_sale' THEN 'sales'
           WHEN 'customer_payment' THEN 'debts_collected'
           WHEN 'student_payment' THEN 'fees_collected'
           WHEN 'purchase' THEN 'stock_bought'
           WHEN 'school_purchase' THEN 'school_costs'
           WHEN 'school_purchase_payment' THEN 'suppliers_paid'
           WHEN 'expense' THEN 'running_costs'
           WHEN 'asset' THEN 'assets_bought'
           WHEN 'asset_disposal' THEN 'assets_sold'
           ELSE 'other' END AS bucket,
         round(COALESCE(SUM(l.debit), 0), 2),
         round(COALESCE(SUM(l.credit), 0), 2)
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.gl_accounts a ON a.id = l.account_id AND a.is_cash
   WHERE e.business_id = public.gl_owner_business_id()
     AND e.source_type <> 'opening_balance'
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY 1
  HAVING round(COALESCE(SUM(l.debit), 0), 2) <> 0 OR round(COALESCE(SUM(l.credit), 0), 2) <> 0
   ORDER BY 1;
$$;

-- Opening cash + what came in - what went out = closing cash,
-- plus the money-account total it must agree with.
CREATE OR REPLACE FUNCTION public.gl_cash_position(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(opening numeric, inflow numeric, outflow numeric, closing numeric, accounts_total numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH mv AS (
    SELECT e.source_type, e.entry_date, l.debit, l.credit
      FROM public.journal_lines l
      JOIN public.journal_entries e ON e.id = l.entry_id
      JOIN public.gl_accounts a ON a.id = l.account_id AND a.is_cash
     WHERE e.business_id = public.gl_owner_business_id()
       AND (p_to IS NULL OR e.entry_date <= p_to)
  ),
  o AS (
    SELECT round(COALESCE(SUM(debit - credit), 0), 2) AS v FROM mv
     WHERE source_type = 'opening_balance'
        OR (p_from IS NOT NULL AND entry_date < p_from)
  ),
  m AS (
    SELECT round(COALESCE(SUM(debit), 0), 2) AS i, round(COALESCE(SUM(credit), 0), 2) AS oflow
      FROM mv
     WHERE source_type <> 'opening_balance'
       AND (p_from IS NULL OR entry_date >= p_from)
  ),
  tot AS (SELECT round(COALESCE(SUM(debit - credit), 0), 2) AS v FROM mv)
  SELECT o.v, m.i, m.oflow, round(o.v + m.i - m.oflow, 2), tot.v FROM o, m, tot;
$$;

REVOKE ALL ON FUNCTION public.gl_cash_flow(date, date) FROM public, anon;
REVOKE ALL ON FUNCTION public.gl_cash_position(date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.gl_cash_flow(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gl_cash_position(date, date) TO authenticated;