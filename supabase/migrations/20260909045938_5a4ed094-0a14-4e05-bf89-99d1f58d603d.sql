-- ============ Phase 1: automatic recurring-expense allocation + business memory ============

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS recurring_expense_id uuid REFERENCES public.recurring_expenses(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.recurring_expense_accruals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recurring_id uuid NOT NULL REFERENCES public.recurring_expenses(id) ON DELETE CASCADE,
  accrual_date date NOT NULL,
  amount numeric NOT NULL,
  period_days integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recurring_id, accrual_date)
);
CREATE INDEX IF NOT EXISTS rec_accruals_biz_date_idx ON public.recurring_expense_accruals(business_id, accrual_date);

GRANT SELECT ON public.recurring_expense_accruals TO authenticated;
GRANT ALL ON public.recurring_expense_accruals TO service_role;
ALTER TABLE public.recurring_expense_accruals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Business reads own allocations" ON public.recurring_expense_accruals;
CREATE POLICY "Business reads own allocations" ON public.recurring_expense_accruals
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

-- expense payments that settle a recurring commitment clear the liability instead of
-- charging the cost a second time (the daily allocation already charged it).
CREATE OR REPLACE FUNCTION public.gl_post_expense(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e record; v_exp uuid; v_cash uuid; v_cat text;
BEGIN
  SELECT * INTO e FROM public.expenses WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(e.business_id);
  v_cat := COALESCE(NULLIF(e.category_name, ''), e.category::text, 'other');
  IF e.recurring_expense_id IS NOT NULL THEN
    v_exp := public.gl_account(e.business_id, '2100', 'Costs owing (not yet paid)', 'liability');
  ELSE
    v_exp := public.gl_account(e.business_id,
      '6' || lpad((abs(hashtext(lower(v_cat))) % 900 + 100)::text, 3, '0') || '-' || left(regexp_replace(lower(v_cat), '[^a-z0-9]', '', 'g'), 12),
      initcap(v_cat), 'expense');
  END IF;
  v_cash := public.gl_cash_account(e.business_id, e.payment_account_id, NULL, false);
  PERFORM public.gl_post(e.business_id, e.created_at::date, 'Running cost: ' || v_cat, 'expense', e.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_exp, 'debit', COALESCE(e.amount,0), 'credit', 0, 'memo', COALESCE(e.note, v_cat)),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', COALESCE(e.amount,0), 'memo', 'Paid')
    ));
END $$;
REVOKE ALL ON FUNCTION public.gl_post_expense(uuid) FROM PUBLIC, anon, authenticated;

-- daily share of a recurring cost, using the real number of days in that month/week
CREATE OR REPLACE FUNCTION public.recurring_daily_amount(p_amount numeric, p_period public.recurrence_period, p_day date)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN COALESCE(p_amount,0) <= 0 THEN 0
    WHEN p_period = 'daily' THEN p_amount
    WHEN p_period = 'weekly' THEN p_amount / 7.0
    ELSE p_amount / EXTRACT(DAY FROM (date_trunc('month', p_day) + interval '1 month - 1 day'))::numeric
  END;
$$;

CREATE OR REPLACE FUNCTION public.recurring_period_days(p_period public.recurrence_period, p_day date)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_period
    WHEN 'daily' THEN 1
    WHEN 'weekly' THEN 7
    ELSE EXTRACT(DAY FROM (date_trunc('month', p_day) + interval '1 month - 1 day'))::integer
  END;
$$;

-- Spread every active recurring cost over the days it covers, up to p_through.
-- Allocations are accounting accruals (cost incurred), never invented payments.
CREATE OR REPLACE FUNCTION public.accrue_recurring_expenses(p_through date DEFAULT CURRENT_DATE)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  r record; d date; v_from date; v_amount numeric; v_id uuid;
  v_exp uuid; v_liab uuid; v_cat text; n integer := 0;
BEGIN
  IF v_biz IS NULL THEN RETURN 0; END IF;
  PERFORM public.gl_ensure_accounts(v_biz);
  v_liab := public.gl_account(v_biz, '2100', 'Costs owing (not yet paid)', 'liability');

  FOR r IN SELECT * FROM public.recurring_expenses
            WHERE business_id = v_biz AND is_active = true LOOP
    v_cat := COALESCE(NULLIF(r.category_name, ''), 'other');
    v_exp := public.gl_account(v_biz,
      '6' || lpad((abs(hashtext(lower(v_cat))) % 900 + 100)::text, 3, '0') || '-' || left(regexp_replace(lower(v_cat), '[^a-z0-9]', '', 'g'), 12),
      initcap(v_cat), 'expense');

    -- never spread more than ~2 years back in one run
    v_from := GREATEST(r.start_date, p_through - 730);
    SELECT GREATEST(v_from, MAX(accrual_date) + 1) INTO v_from
      FROM public.recurring_expense_accruals WHERE recurring_id = r.id;
    v_from := COALESCE(v_from, GREATEST(r.start_date, p_through - 730));

    d := v_from;
    WHILE d <= LEAST(p_through, COALESCE(r.end_date, p_through)) LOOP
      v_amount := round(public.recurring_daily_amount(r.amount, r.period, d), 2);
      IF v_amount > 0 THEN
        INSERT INTO public.recurring_expense_accruals(business_id, recurring_id, accrual_date, amount, period_days)
        VALUES (v_biz, r.id, d, v_amount, public.recurring_period_days(r.period, d))
        ON CONFLICT (recurring_id, accrual_date) DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NOT NULL THEN
          PERFORM public.gl_post(v_biz, d, 'Share of ' || r.name, 'expense_accrual', v_id,
            jsonb_build_array(
              jsonb_build_object('account_id', v_exp, 'debit', v_amount, 'credit', 0, 'memo', r.name),
              jsonb_build_object('account_id', v_liab, 'debit', 0, 'credit', v_amount, 'memo', 'Owing')
            ));
          n := n + 1;
        END IF;
      END IF;
      d := d + 1;
    END LOOP;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.accrue_recurring_expenses(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accrue_recurring_expenses(date) TO authenticated;

-- ============ business memory: reconstruct any past day from existing records ============
CREATE OR REPLACE FUNCTION public.business_day_state(p_date date DEFAULT CURRENT_DATE)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_sales numeric := 0; v_cogs numeric := 0; v_expenses numeric := 0;
  v_money jsonb; v_cash numeric := 0; v_ar numeric := 0; v_ap numeric := 0;
  v_inv numeric := 0; v_assets numeric := 0;
  v_produced numeric := 0; v_waste numeric := 0; v_sale_count integer := 0;
  v_expense_count integer := 0; v_credit_sales integer := 0;
BEGIN
  IF v_biz IS NULL THEN RETURN NULL; END IF;

  -- day figures from the journal (the same records the Financial Center uses)
  SELECT
    COALESCE(SUM(CASE WHEN a.type = 'revenue' THEN l.credit - l.debit END), 0),
    COALESCE(SUM(CASE WHEN a.code = '5000' THEN l.debit - l.credit END), 0),
    COALESCE(SUM(CASE WHEN a.type = 'expense' AND a.code <> '5000' THEN l.debit - l.credit END), 0)
  INTO v_sales, v_cogs, v_expenses
  FROM public.journal_lines l
  JOIN public.journal_entries e ON e.id = l.entry_id
  JOIN public.gl_accounts a ON a.id = l.account_id
  WHERE l.business_id = v_biz AND e.entry_date = p_date;

  -- balances as at end of that day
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

  -- operational activity of that day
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
REVOKE ALL ON FUNCTION public.business_day_state(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_day_state(date) TO authenticated;