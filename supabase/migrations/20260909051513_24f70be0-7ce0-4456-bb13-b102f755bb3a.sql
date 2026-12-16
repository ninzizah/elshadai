-- Daily snapshot: add "money received today"
CREATE OR REPLACE FUNCTION public.business_day_state(p_date date DEFAULT CURRENT_DATE)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_sales numeric := 0; v_cogs numeric := 0; v_expenses numeric := 0;
  v_money jsonb; v_cash numeric := 0; v_ar numeric := 0; v_ap numeric := 0;
  v_inv numeric := 0; v_assets numeric := 0; v_received numeric := 0;
  v_produced numeric := 0; v_waste numeric := 0; v_sale_count integer := 0;
  v_expense_count integer := 0; v_credit_sales integer := 0;
BEGIN
  IF v_biz IS NULL THEN RETURN NULL; END IF;

  SELECT
    COALESCE(SUM(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0),
    COALESCE(SUM(CASE WHEN a.code = '5000' THEN l.debit - l.credit END), 0),
    COALESCE(SUM(CASE WHEN a.type = 'expense' AND a.code <> '5000' THEN l.debit - l.credit END), 0),
    COALESCE(SUM(CASE WHEN a.is_cash THEN l.debit END), 0)
  INTO v_sales, v_cogs, v_expenses, v_received
  FROM public.journal_lines l
  JOIN public.journal_entries e ON e.id = l.entry_id
  JOIN public.gl_accounts a ON a.id = l.account_id
  WHERE l.business_id = v_biz AND e.entry_date = p_date;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.bal) ORDER BY x.name)
                  FILTER (WHERE x.bal <> 0), '[]'::jsonb),
         COALESCE(SUM(x.bal), 0)
  INTO v_money, v_cash
  FROM (
    SELECT a.name, SUM(l.debit - l.credit) AS bal
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.gl_accounts a ON a.id = l.account_id
    WHERE l.business_id = v_biz AND a.is_cash AND e.entry_date <= p_date
    GROUP BY a.name
  ) x;

  SELECT
    COALESCE(SUM(CASE WHEN a.code = '1100' THEN l.debit - l.credit END), 0),
    COALESCE(SUM(CASE WHEN a.code IN ('2000','2100','2500') THEN l.credit - l.debit END), 0),
    COALESCE(SUM(CASE WHEN a.code = '1200' THEN l.debit - l.credit END), 0),
    COALESCE(SUM(CASE WHEN a.code IN ('1500','1600') THEN l.debit - l.credit END), 0)
  INTO v_ar, v_ap, v_inv, v_assets
  FROM public.journal_lines l
  JOIN public.journal_entries e ON e.id = l.entry_id
  JOIN public.gl_accounts a ON a.id = l.account_id
  WHERE l.business_id = v_biz AND e.entry_date <= p_date;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE is_credit)
    INTO v_sale_count, v_credit_sales
    FROM public.sales WHERE business_id = v_biz AND created_at::date = p_date;
  SELECT v_sale_count + COUNT(*) INTO v_sale_count
    FROM public.restaurant_sales
    WHERE business_id = v_biz AND sold_at::date = p_date AND parent_sale_id IS NULL;
  SELECT COUNT(*) INTO v_expense_count
    FROM public.expenses WHERE business_id = v_biz AND created_at::date = p_date;
  SELECT COALESCE(SUM(produced), 0), COALESCE(SUM(wasted), 0) INTO v_produced, v_waste
    FROM public.production_records WHERE business_id = v_biz AND production_date = p_date;

  RETURN jsonb_build_object(
    'date', p_date,
    'sales', round(v_sales, 2),
    'cost_of_sales', round(v_cogs, 2),
    'expenses', round(v_expenses, 2),
    'profit', round(v_sales - v_cogs - v_expenses, 2),
    'money_received', round(v_received, 2),
    'money_total', round(v_cash, 2),
    'money_accounts', v_money,
    'customer_credit', round(v_ar, 2),
    'supplier_debts', round(v_ap, 2),
    'inventory_value', round(v_inv, 2),
    'asset_value', round(v_assets, 2),
    'sale_count', v_sale_count,
    'credit_sale_count', v_credit_sales,
    'expense_count', v_expense_count,
    'produced', round(v_produced, 2),
    'wasted', round(v_waste, 2)
  );
END $$;

GRANT EXECUTE ON FUNCTION public.business_day_state(date) TO authenticated;

-- Stock position as it stood at the end of a chosen day.
-- Rebuilt by removing every movement recorded after that day from today's stock.
CREATE OR REPLACE FUNCTION public.day_stock_position(p_date date DEFAULT CURRENT_DATE)
RETURNS TABLE(product_id uuid, name text, unit text, quantity numeric, value numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL THEN RETURN; END IF;
  RETURN QUERY
  WITH after AS (
    SELECT ipi.product_id AS pid, SUM(ipi.quantity) AS delta
      FROM public.inventory_purchase_items ipi
      JOIN public.inventory_purchases ip ON ip.id = ipi.purchase_id
     WHERE ip.business_id = v_biz AND ip.purchase_date > p_date
     GROUP BY ipi.product_id
    UNION ALL
    SELECT pr.product_id, SUM(pr.produced - pr.wasted - pr.given_away)
      FROM public.production_records pr
     WHERE pr.business_id = v_biz AND pr.production_date > p_date
     GROUP BY pr.product_id
    UNION ALL
    SELECT ic.product_id, -SUM(ic.quantity)
      FROM public.ingredient_consumption ic
     WHERE ic.business_id = v_biz AND ic.created_at::date > p_date
     GROUP BY ic.product_id
    UNION ALL
    SELECT sl.product_id, -SUM(sl.quantity)
      FROM public.sale_lines sl
     WHERE sl.business_id = v_biz AND sl.product_id IS NOT NULL AND sl.sold_at::date > p_date
     GROUP BY sl.product_id
    UNION ALL
    SELECT sa.product_id, SUM(sa.delta)
      FROM public.stock_adjustments sa
     WHERE sa.business_id = v_biz AND sa.created_at::date > p_date
     GROUP BY sa.product_id
    UNION ALL
    SELECT sc.product_id, -SUM(sc.quantity)
      FROM public.subscription_collections sc
     WHERE sc.business_id = v_biz AND sc.collected_at::date > p_date
     GROUP BY sc.product_id
  ), net AS (
    SELECT pid, SUM(delta) AS delta FROM after GROUP BY pid
  )
  SELECT p.id, p.name, p.unit,
         round(p.quantity - COALESCE(n.delta, 0), 3) AS quantity,
         round((p.quantity - COALESCE(n.delta, 0)) * p.buying_price, 2) AS value
    FROM public.products p
    LEFT JOIN net n ON n.pid = p.id
   WHERE p.business_id = v_biz
   ORDER BY p.name;
END $$;

REVOKE EXECUTE ON FUNCTION public.day_stock_position(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.day_stock_position(date) TO authenticated;

-- Every sale line recorded on a chosen day, for the "view activity" list.
CREATE OR REPLACE FUNCTION public.day_sales_activity(p_date date DEFAULT CURRENT_DATE)
RETURNS TABLE(sold_at timestamptz, item_name text, quantity numeric, unit text,
              amount numeric, payment_method text, department text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL THEN RETURN; END IF;
  RETURN QUERY
  SELECT sl.sold_at, sl.item_name, sl.quantity, sl.unit, sl.line_total,
         COALESCE(s.payment_method::text, rs.payment_method::text, 'cash') AS payment_method,
         d.name AS department
    FROM public.sale_lines sl
    LEFT JOIN public.sales s ON s.id = sl.sale_id
    LEFT JOIN public.restaurant_sales rs ON rs.id = sl.restaurant_sale_id
    LEFT JOIN public.departments d ON d.id = sl.department_id
   WHERE sl.business_id = v_biz AND sl.sold_at::date = p_date
   ORDER BY sl.sold_at DESC;
END $$;

REVOKE EXECUTE ON FUNCTION public.day_sales_activity(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.day_sales_activity(date) TO authenticated;