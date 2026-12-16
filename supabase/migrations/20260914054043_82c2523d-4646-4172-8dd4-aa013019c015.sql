ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS reverses_entry_id uuid REFERENCES public.journal_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reversed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reversed_reason text;

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;
ALTER TABLE public.student_fees ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;
ALTER TABLE public.student_payments ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;
ALTER TABLE public.school_purchases ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;
ALTER TABLE public.school_purchase_payments ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;
ALTER TABLE public.asset_payments ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS voided_by uuid, ADD COLUMN IF NOT EXISTS voided_reason text;

-- Posts the exact opposite of an existing entry and links the two together.
CREATE OR REPLACE FUNCTION public.gl_reverse(p_business_id uuid, p_source_type text, p_source_id uuid, p_memo text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE e record; v_new uuid;
BEGIN
  SELECT * INTO e FROM public.journal_entries je
   WHERE je.business_id = p_business_id AND je.source_type = p_source_type AND je.source_id = p_source_id
     AND je.reversed_at IS NULL AND je.reverses_entry_id IS NULL
   ORDER BY je.created_at DESC LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.journal_entries(business_id, entry_date, memo, source_type, source_id, reverses_entry_id)
  VALUES (p_business_id, current_date, p_memo, p_source_type, gen_random_uuid(), e.id)
  RETURNING id INTO v_new;

  INSERT INTO public.journal_lines(entry_id, business_id, account_id, debit, credit, memo)
  SELECT v_new, p_business_id, l.account_id, l.credit, l.debit, l.memo
    FROM public.journal_lines l WHERE l.entry_id = e.id;

  UPDATE public.journal_entries SET reversed_at = now(), reversed_reason = p_reason WHERE id = e.id;
  RETURN v_new;
END $fn$;
REVOKE ALL ON FUNCTION public.gl_reverse(uuid, text, uuid, text, text) FROM public, anon;

-- Corrects a posted transaction: opposite accounting entry + audit trail, original kept.
CREATE OR REPLACE FUNCTION public.void_transaction(p_kind text, p_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE v_biz uuid; v_entry uuid; v_amount numeric; v_parent uuid; v_memo text; v_ok boolean;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF COALESCE(btrim(p_reason),'') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  IF p_kind = 'expense' THEN
    UPDATE public.expenses SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'student_fee' THEN
    UPDATE public.student_fees SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'student_payment' THEN
    UPDATE public.student_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'school_purchase' THEN
    SELECT EXISTS (SELECT 1 FROM public.school_purchase_payments sp WHERE sp.purchase_id = p_id AND sp.voided_at IS NULL) INTO v_ok;
    IF v_ok THEN RAISE EXCEPTION 'Correct the payments on this purchase first'; END IF;
    UPDATE public.school_purchases SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason, amount_paid = 0
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount INTO v_amount;
  ELSIF p_kind = 'school_purchase_payment' THEN
    UPDATE public.school_purchase_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount, purchase_id INTO v_amount, v_parent;
    IF v_amount IS NOT NULL THEN
      UPDATE public.school_purchases SET amount_paid = greatest(COALESCE(amount_paid,0) - v_amount, 0) WHERE id = v_parent;
    END IF;
  ELSIF p_kind = 'asset_payment' THEN
    UPDATE public.asset_payments SET voided_at = now(), voided_by = auth.uid(), voided_reason = p_reason
     WHERE id = p_id AND business_id = v_biz AND voided_at IS NULL RETURNING amount, asset_id INTO v_amount, v_parent;
    IF v_amount IS NOT NULL THEN
      UPDATE public.assets SET amount_paid = greatest(COALESCE(amount_paid,0) - v_amount, 0) WHERE id = v_parent;
    END IF;
  ELSE
    RAISE EXCEPTION 'This kind of record cannot be corrected';
  END IF;

  IF v_amount IS NULL THEN RAISE EXCEPTION 'Record not found, or already corrected'; END IF;

  v_memo := 'Correction: ' || p_kind;
  v_entry := public.gl_reverse(v_biz, p_kind, p_id, v_memo, p_reason);
  PERFORM public.write_audit(v_biz, p_kind, p_id, 'corrected', jsonb_build_object('amount', v_amount), NULL, p_reason);
  RETURN v_entry;
END $fn$;
REVOKE ALL ON FUNCTION public.void_transaction(text, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.void_transaction(text, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.business_day_state(p_date date DEFAULT current_date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $fn$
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
    FROM public.expenses WHERE business_id = v_biz AND created_at::date = p_date AND voided_at IS NULL;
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
END $fn$;
REVOKE ALL ON FUNCTION public.business_day_state(date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.business_day_state(date) TO authenticated;