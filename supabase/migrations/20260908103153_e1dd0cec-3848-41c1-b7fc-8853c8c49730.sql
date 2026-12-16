
-- ============ chart of accounts ============
DO $$ BEGIN
  CREATE TYPE public.gl_account_type AS ENUM ('asset','liability','equity','revenue','expense');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.gl_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  type public.gl_account_type NOT NULL,
  is_cash boolean NOT NULL DEFAULT false,
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);

GRANT SELECT ON public.gl_accounts TO authenticated;
GRANT ALL ON public.gl_accounts TO service_role;
ALTER TABLE public.gl_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads own chart of accounts" ON public.gl_accounts;
CREATE POLICY "Owner reads own chart of accounts" ON public.gl_accounts
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE owner_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  entry_date date NOT NULL,
  memo text NOT NULL,
  source_type text NOT NULL,
  source_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, source_type, source_id)
);
GRANT SELECT ON public.journal_entries TO authenticated;
GRANT ALL ON public.journal_entries TO service_role;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads own journal" ON public.journal_entries;
CREATE POLICY "Owner reads own journal" ON public.journal_entries
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE owner_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.gl_accounts(id) ON DELETE RESTRICT,
  debit numeric NOT NULL DEFAULT 0,
  credit numeric NOT NULL DEFAULT 0,
  memo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS journal_lines_entry_idx ON public.journal_lines(entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_account_idx ON public.journal_lines(account_id);
CREATE INDEX IF NOT EXISTS journal_entries_biz_date_idx ON public.journal_entries(business_id, entry_date);
GRANT SELECT ON public.journal_lines TO authenticated;
GRANT ALL ON public.journal_lines TO service_role;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Owner reads own journal lines" ON public.journal_lines;
CREATE POLICY "Owner reads own journal lines" ON public.journal_lines
  FOR SELECT TO authenticated
  USING (business_id IN (SELECT id FROM public.businesses WHERE owner_id = auth.uid()));

-- ============ helpers ============
CREATE OR REPLACE FUNCTION public.gl_owner_business_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.businesses WHERE owner_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.gl_account(
  p_business_id uuid, p_code text, p_name text, p_type public.gl_account_type,
  p_is_cash boolean DEFAULT false, p_payment_account_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.gl_accounts(business_id, code, name, type, is_cash, payment_account_id)
  VALUES (p_business_id, p_code, p_name, p_type, p_is_cash, p_payment_account_id)
  ON CONFLICT (business_id, code) DO UPDATE
    SET name = EXCLUDED.name, updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.gl_ensure_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record;
BEGIN
  PERFORM public.gl_account(p_business_id, '1000', 'Cash on hand', 'asset', true);
  PERFORM public.gl_account(p_business_id, '1010', 'Bank', 'asset', true);
  PERFORM public.gl_account(p_business_id, '1020', 'Mobile money', 'asset', true);
  PERFORM public.gl_account(p_business_id, '1100', 'Money customers owe us', 'asset');
  PERFORM public.gl_account(p_business_id, '1200', 'Stock on hand', 'asset');
  PERFORM public.gl_account(p_business_id, '2000', 'Money we owe suppliers', 'liability');
  PERFORM public.gl_account(p_business_id, '3000', 'Owner funds', 'equity');
  PERFORM public.gl_account(p_business_id, '4000', 'Sales revenue', 'revenue');
  PERFORM public.gl_account(p_business_id, '5000', 'Cost of goods sold', 'expense');
  PERFORM public.gl_account(p_business_id, '5900', 'Stock losses', 'expense');
  PERFORM public.gl_account(p_business_id, '6000', 'Running costs', 'expense');
  FOR r IN SELECT id, name, method FROM public.payment_accounts WHERE business_id = p_business_id LOOP
    PERFORM public.gl_account(
      p_business_id,
      'PA' || replace(substr(r.id::text, 1, 8), '-', ''),
      r.name, 'asset', true, r.id);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.gl_cash_account(
  p_business_id uuid, p_payment_account_id uuid, p_method text, p_is_credit boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; r record;
BEGIN
  IF COALESCE(p_is_credit, false) OR COALESCE(p_method, '') = 'credit' THEN
    RETURN public.gl_account(p_business_id, '1100', 'Money customers owe us', 'asset');
  END IF;
  IF p_payment_account_id IS NOT NULL THEN
    SELECT * INTO r FROM public.payment_accounts WHERE id = p_payment_account_id;
    IF FOUND THEN
      RETURN public.gl_account(p_business_id,
        'PA' || replace(substr(r.id::text, 1, 8), '-', ''), r.name, 'asset', true, r.id);
    END IF;
  END IF;
  IF p_method IN ('mtn_momo', 'airtel_money', 'mobile_money', 'momo') THEN
    RETURN public.gl_account(p_business_id, '1020', 'Mobile money', 'asset', true);
  ELSIF p_method = 'bank' THEN
    RETURN public.gl_account(p_business_id, '1010', 'Bank', 'asset', true);
  END IF;
  RETURN public.gl_account(p_business_id, '1000', 'Cash on hand', 'asset', true);
END $$;

-- p_lines: [{"account_id":uuid,"debit":n,"credit":n,"memo":text}]
CREATE OR REPLACE FUNCTION public.gl_post(
  p_business_id uuid, p_date date, p_memo text, p_source_type text, p_source_id uuid, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entry uuid; v_debit numeric := 0; v_credit numeric := 0; l jsonb;
BEGIN
  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_debit := v_debit + round(COALESCE((l->>'debit')::numeric, 0), 2);
    v_credit := v_credit + round(COALESCE((l->>'credit')::numeric, 0), 2);
  END LOOP;
  IF round(v_debit, 2) <> round(v_credit, 2) THEN
    RAISE EXCEPTION 'Journal entry not balanced: debit % credit %', v_debit, v_credit;
  END IF;
  IF v_debit = 0 THEN RETURN NULL; END IF;

  DELETE FROM public.journal_entries
   WHERE business_id = p_business_id AND source_type = p_source_type AND source_id = p_source_id;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id)
  VALUES (p_business_id, p_date, p_memo, p_source_type, p_source_id)
  RETURNING id INTO v_entry;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_entry, p_business_id, (l->>'account_id')::uuid,
         round(COALESCE((l->>'debit')::numeric, 0), 2),
         round(COALESCE((l->>'credit')::numeric, 0), 2),
         l->>'memo'
  FROM jsonb_array_elements(p_lines) l
  WHERE round(COALESCE((l->>'debit')::numeric,0),2) <> 0
     OR round(COALESCE((l->>'credit')::numeric,0),2) <> 0;

  RETURN v_entry;
END $$;

-- ============ posters ============
CREATE OR REPLACE FUNCTION public.gl_post_sale(p_sale_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; v_cash uuid; v_rev uuid; v_cogs uuid; v_inv uuid; v_cost numeric; v_lines jsonb;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = p_sale_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(s.business_id);
  v_cash := public.gl_cash_account(s.business_id, s.payment_account_id, s.payment_method::text, s.is_credit);
  v_rev  := public.gl_account(s.business_id, '4000', 'Sales revenue', 'revenue');
  v_cogs := public.gl_account(s.business_id, '5000', 'Cost of goods sold', 'expense');
  v_inv  := public.gl_account(s.business_id, '1200', 'Stock on hand', 'asset');
  v_cost := GREATEST(COALESCE(s.total,0) - COALESCE(s.profit,0), 0);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_cash, 'debit', COALESCE(s.total,0), 'credit', 0, 'memo', 'Sale received'),
    jsonb_build_object('account_id', v_rev, 'debit', 0, 'credit', COALESCE(s.total,0), 'memo', 'Sale')
  );
  IF v_cost > 0 THEN
    v_lines := v_lines
      || jsonb_build_object('account_id', v_cogs, 'debit', v_cost, 'credit', 0, 'memo', 'Cost of items sold')
      || jsonb_build_object('account_id', v_inv, 'debit', 0, 'credit', v_cost, 'memo', 'Stock released');
  END IF;
  PERFORM public.gl_post(s.business_id, s.created_at::date, 'Sale', 'sale', s.id, v_lines);
END $$;

CREATE OR REPLACE FUNCTION public.gl_post_restaurant_sale(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; v_cash uuid; v_rev uuid; v_cogs uuid; v_inv uuid; v_lines jsonb;
BEGIN
  SELECT * INTO s FROM public.restaurant_sales WHERE id = p_id;
  IF NOT FOUND OR s.parent_sale_id IS NOT NULL THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(s.business_id);
  v_cash := public.gl_cash_account(s.business_id, s.payment_account_id, s.payment_method::text, s.is_credit);
  v_rev  := public.gl_account(s.business_id, '4000', 'Sales revenue', 'revenue');
  v_cogs := public.gl_account(s.business_id, '5000', 'Cost of goods sold', 'expense');
  v_inv  := public.gl_account(s.business_id, '1200', 'Stock on hand', 'asset');

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_cash, 'debit', COALESCE(s.total,0), 'credit', 0, 'memo', s.item_name),
    jsonb_build_object('account_id', v_rev, 'debit', 0, 'credit', COALESCE(s.total,0), 'memo', s.item_name)
  );
  IF COALESCE(s.cost,0) > 0 THEN
    v_lines := v_lines
      || jsonb_build_object('account_id', v_cogs, 'debit', s.cost, 'credit', 0, 'memo', 'Cost of items sold')
      || jsonb_build_object('account_id', v_inv, 'debit', 0, 'credit', s.cost, 'memo', 'Stock released');
  END IF;
  PERFORM public.gl_post(s.business_id, s.sold_at::date,
    CASE WHEN s.kind = 'buffet' THEN 'Buffet sale' ELSE 'Menu sale' END,
    'restaurant_sale', s.id, v_lines);
END $$;

CREATE OR REPLACE FUNCTION public.gl_post_expense(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e record; v_exp uuid; v_cash uuid; v_cat text;
BEGIN
  SELECT * INTO e FROM public.expenses WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(e.business_id);
  v_cat := COALESCE(NULLIF(e.category_name, ''), e.category::text, 'other');
  v_exp := public.gl_account(e.business_id,
    '6' || lpad((abs(hashtext(lower(v_cat))) % 900 + 100)::text, 3, '0') || '-' || left(regexp_replace(lower(v_cat), '[^a-z0-9]', '', 'g'), 12),
    initcap(v_cat), 'expense');
  v_cash := public.gl_cash_account(e.business_id, e.payment_account_id, NULL, false);
  PERFORM public.gl_post(e.business_id, e.created_at::date, 'Running cost: ' || v_cat, 'expense', e.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_exp, 'debit', COALESCE(e.amount,0), 'credit', 0, 'memo', COALESCE(e.note, v_cat)),
      jsonb_build_object('account_id', v_cash, 'debit', 0, 'credit', COALESCE(e.amount,0), 'memo', 'Paid')
    ));
END $$;

CREATE OR REPLACE FUNCTION public.gl_post_purchase(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; v_inv uuid; v_credit_acct uuid;
BEGIN
  SELECT * INTO p FROM public.inventory_purchases WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(p.business_id);
  v_inv := public.gl_account(p.business_id, '1200', 'Stock on hand', 'asset');
  IF lower(COALESCE(p.payment_method, '')) = 'credit' THEN
    v_credit_acct := public.gl_account(p.business_id, '2000', 'Money we owe suppliers', 'liability');
  ELSE
    v_credit_acct := public.gl_cash_account(p.business_id, p.payment_account_id, lower(COALESCE(p.payment_method,'cash')), false);
  END IF;
  PERFORM public.gl_post(p.business_id, p.purchase_date, 'Stock purchase', 'purchase', p.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_inv, 'debit', COALESCE(p.total_cost,0), 'credit', 0, 'memo', COALESCE(p.supplier, 'Stock bought')),
      jsonb_build_object('account_id', v_credit_acct, 'debit', 0, 'credit', COALESCE(p.total_cost,0), 'memo', 'Paid for stock')
    ));
END $$;

CREATE OR REPLACE FUNCTION public.gl_post_customer_payment(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; v_cash uuid; v_ar uuid;
BEGIN
  SELECT * INTO c FROM public.customer_payments WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(c.business_id);
  v_cash := public.gl_cash_account(c.business_id, c.payment_account_id, NULL, false);
  v_ar := public.gl_account(c.business_id, '1100', 'Money customers owe us', 'asset');
  PERFORM public.gl_post(c.business_id, c.created_at::date, 'Customer paid a debt', 'customer_payment', c.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash, 'debit', COALESCE(c.amount,0), 'credit', 0, 'memo', 'Debt repaid'),
      jsonb_build_object('account_id', v_ar, 'debit', 0, 'credit', COALESCE(c.amount,0), 'memo', 'Debt cleared')
    ));
END $$;

CREATE OR REPLACE FUNCTION public.gl_post_stock_adjustment(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a record; v_cost numeric; v_loss uuid; v_inv uuid; v_price numeric;
BEGIN
  SELECT * INTO a FROM public.stock_adjustments WHERE id = p_id;
  IF NOT FOUND OR a.delta >= 0 THEN RETURN; END IF;
  SELECT buying_price INTO v_price FROM public.products WHERE id = a.product_id;
  v_cost := round(abs(a.delta) * COALESCE(v_price, 0), 2);
  IF v_cost <= 0 THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(a.business_id);
  v_loss := public.gl_account(a.business_id, '5900', 'Stock losses', 'expense');
  v_inv := public.gl_account(a.business_id, '1200', 'Stock on hand', 'asset');
  PERFORM public.gl_post(a.business_id, a.created_at::date, 'Stock loss: ' || a.reason::text, 'stock_adjustment', a.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_loss, 'debit', v_cost, 'credit', 0, 'memo', a.reason::text),
      jsonb_build_object('account_id', v_inv, 'debit', 0, 'credit', v_cost, 'memo', 'Stock written off')
    ));
END $$;

-- ============ triggers ============
CREATE OR REPLACE FUNCTION public.tg_gl_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'sales' THEN PERFORM public.gl_post_sale(NEW.id);
  ELSIF TG_TABLE_NAME = 'restaurant_sales' THEN PERFORM public.gl_post_restaurant_sale(NEW.id);
  ELSIF TG_TABLE_NAME = 'expenses' THEN PERFORM public.gl_post_expense(NEW.id);
  ELSIF TG_TABLE_NAME = 'inventory_purchases' THEN PERFORM public.gl_post_purchase(NEW.id);
  ELSIF TG_TABLE_NAME = 'customer_payments' THEN PERFORM public.gl_post_customer_payment(NEW.id);
  ELSIF TG_TABLE_NAME = 'stock_adjustments' THEN PERFORM public.gl_post_stock_adjustment(NEW.id);
  ELSIF TG_TABLE_NAME = 'payment_accounts' THEN PERFORM public.gl_ensure_accounts(NEW.business_id);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS gl_post_sales ON public.sales;
CREATE TRIGGER gl_post_sales AFTER INSERT OR UPDATE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_post_restaurant_sales ON public.restaurant_sales;
CREATE TRIGGER gl_post_restaurant_sales AFTER INSERT OR UPDATE ON public.restaurant_sales
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_post_expenses ON public.expenses;
CREATE TRIGGER gl_post_expenses AFTER INSERT OR UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_post_purchases ON public.inventory_purchases;
CREATE TRIGGER gl_post_purchases AFTER INSERT OR UPDATE ON public.inventory_purchases
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_post_customer_payments ON public.customer_payments;
CREATE TRIGGER gl_post_customer_payments AFTER INSERT OR UPDATE ON public.customer_payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_post_stock_adjustments ON public.stock_adjustments;
CREATE TRIGGER gl_post_stock_adjustments AFTER INSERT OR UPDATE ON public.stock_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();
DROP TRIGGER IF EXISTS gl_sync_payment_accounts ON public.payment_accounts;
CREATE TRIGGER gl_sync_payment_accounts AFTER INSERT OR UPDATE ON public.payment_accounts
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post();

-- ============ backfill ============
CREATE OR REPLACE FUNCTION public.gl_backfill(p_business_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT id FROM public.sales WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_sale(r.id); n := n + 1; END LOOP;
  FOR r IN SELECT id FROM public.restaurant_sales WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_restaurant_sale(r.id); n := n + 1; END LOOP;
  FOR r IN SELECT id FROM public.expenses WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_expense(r.id); n := n + 1; END LOOP;
  FOR r IN SELECT id FROM public.inventory_purchases WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_purchase(r.id); n := n + 1; END LOOP;
  FOR r IN SELECT id FROM public.customer_payments WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_customer_payment(r.id); n := n + 1; END LOOP;
  FOR r IN SELECT id FROM public.stock_adjustments WHERE p_business_id IS NULL OR business_id = p_business_id LOOP
    PERFORM public.gl_post_stock_adjustment(r.id); n := n + 1; END LOOP;
  RETURN n;
END $$;

-- ============ reporting ============
CREATE OR REPLACE FUNCTION public.gl_trial_balance(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(account_id uuid, code text, name text, type public.gl_account_type, is_cash boolean, debit numeric, credit numeric, balance numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id, a.code, a.name, a.type, a.is_cash,
         COALESCE(SUM(l.debit), 0), COALESCE(SUM(l.credit), 0),
         CASE WHEN a.type IN ('asset','expense')
              THEN COALESCE(SUM(l.debit),0) - COALESCE(SUM(l.credit),0)
              ELSE COALESCE(SUM(l.credit),0) - COALESCE(SUM(l.debit),0) END
    FROM public.gl_accounts a
    LEFT JOIN public.journal_lines l ON l.account_id = a.id
    LEFT JOIN public.journal_entries e ON e.id = l.entry_id
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   WHERE a.business_id = public.gl_owner_business_id()
     AND (l.id IS NULL OR e.id IS NOT NULL)
   GROUP BY a.id, a.code, a.name, a.type, a.is_cash
   ORDER BY a.code;
$$;

CREATE OR REPLACE FUNCTION public.gl_ledger(p_account_id uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, line_memo text, debit numeric, credit numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type, l.memo, l.debit, l.credit
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE l.account_id = p_account_id
     AND e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT 500;
$$;

CREATE OR REPLACE FUNCTION public.gl_journal(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_limit integer DEFAULT 200)
RETURNS TABLE(entry_id uuid, entry_date date, memo text, source_type text, lines jsonb, total numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.id, e.entry_date, e.memo, e.source_type,
         jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'debit', l.debit, 'credit', l.credit, 'memo', l.memo)
                   ORDER BY l.debit DESC),
         SUM(l.debit)
    FROM public.journal_entries e
    JOIN public.journal_lines l ON l.entry_id = e.id
    JOIN public.gl_accounts a ON a.id = l.account_id
   WHERE e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY e.id, e.entry_date, e.memo, e.source_type
   ORDER BY e.entry_date DESC, e.created_at DESC
   LIMIT COALESCE(p_limit, 200);
$$;

CREATE OR REPLACE FUNCTION public.gl_cash_flow(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
RETURNS TABLE(bucket text, inflow numeric, outflow numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE e.source_type
           WHEN 'sale' THEN 'sales'
           WHEN 'restaurant_sale' THEN 'sales'
           WHEN 'customer_payment' THEN 'debts_collected'
           WHEN 'purchase' THEN 'stock_bought'
           WHEN 'expense' THEN 'running_costs'
           ELSE 'other' END,
         COALESCE(SUM(l.debit), 0), COALESCE(SUM(l.credit), 0)
    FROM public.journal_lines l
    JOIN public.journal_entries e ON e.id = l.entry_id
    JOIN public.gl_accounts a ON a.id = l.account_id AND a.is_cash
   WHERE e.business_id = public.gl_owner_business_id()
     AND (p_from IS NULL OR e.entry_date >= p_from)
     AND (p_to IS NULL OR e.entry_date <= p_to)
   GROUP BY 1
   ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION public.gl_trial_balance(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_ledger(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_journal(date, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_cash_flow(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.gl_backfill(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gl_trial_balance(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gl_ledger(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gl_journal(date, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.gl_cash_flow(date, date) TO authenticated;
