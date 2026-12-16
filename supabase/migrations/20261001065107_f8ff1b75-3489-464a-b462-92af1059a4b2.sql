CREATE OR REPLACE FUNCTION public.gl_cash_flow(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(bucket text, inflow numeric, outflow numeric)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE e.source_type
           WHEN 'sale' THEN 'sales'
           WHEN 'restaurant_sale' THEN 'sales'
           WHEN 'customer_payment' THEN 'debts_collected'
           WHEN 'student_payment' THEN 'fees_collected'
           WHEN 'purchase' THEN 'stock_bought'
           WHEN 'school_purchase' THEN 'school_costs'
           WHEN 'school_purchase_payment' THEN 'suppliers_paid'
           WHEN 'asset_payment' THEN 'suppliers_paid'
           WHEN 'expense' THEN 'running_costs'
           WHEN 'asset' THEN 'assets_bought'
           WHEN 'asset_disposal' THEN 'assets_sold'
           WHEN 'payroll_payment' THEN 'salaries_paid'
           WHEN 'staff_advance' THEN 'staff_advances'
           WHEN 'staff_advance_repayment' THEN 'staff_advances'
           ELSE 'other' END AS bucket,
         round(COALESCE(SUM(l.debit), 0), 2),
         round(COALESCE(SUM(l.credit), 0), 2)
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.gl_accounts a ON a.id = l.account_id AND a.is_cash
   WHERE e.business_id = public.gl_owner_business_id()
     AND e.source_type NOT IN ('opening_balance', 'money_transfer')
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY 1
  HAVING round(COALESCE(SUM(l.debit), 0), 2) <> 0 OR round(COALESCE(SUM(l.credit), 0), 2) <> 0
   ORDER BY 1;
$function$;