CREATE OR REPLACE FUNCTION public.gl_opening_position()
RETURNS TABLE(account_id uuid, code text, name text, type public.gl_account_type, is_cash boolean,
  known_now numeric, movements numeric, suggested_opening numeric, existing_opening numeric,
  status text, basis text, opening_date date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $fn$
DECLARE v_biz uuid; v_open date;
BEGIN
  v_biz := public.gl_owner_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'Only the business owner can view the starting position'; END IF;

  SELECT COALESCE(min(je.entry_date) - 1, current_date) INTO v_open
  FROM public.journal_entries je WHERE je.business_id = v_biz AND je.source_type <> 'opening_balance';

  RETURN QUERY
  WITH acct AS (
    SELECT a.id, a.code, a.name, a.type, a.is_cash, a.payment_account_id
    FROM public.gl_accounts a
    WHERE a.business_id = v_biz AND a.type IN ('asset','liability')
      AND (a.payment_account_id IS NULL OR EXISTS (SELECT 1 FROM public.payment_accounts pa WHERE pa.id = a.payment_account_id AND pa.is_active))
  ),
  mov AS (
    SELECT l.account_id, sum(l.debit - l.credit) AS bal
    FROM public.journal_lines l JOIN public.journal_entries je ON je.id = l.entry_id
    WHERE l.business_id = v_biz AND je.source_type <> 'opening_balance'
    GROUP BY l.account_id
  ),
  opn AS (
    SELECT l.account_id, sum(l.debit - l.credit) AS bal
    FROM public.journal_lines l JOIN public.journal_entries je ON je.id = l.entry_id
    WHERE l.business_id = v_biz AND je.source_type = 'opening_balance'
    GROUP BY l.account_id
  ),
  stock AS (SELECT round(COALESCE(sum(greatest(p.quantity,0) * p.buying_price),0),2) AS v FROM public.products p WHERE p.business_id = v_biz),
  debts AS (SELECT round(COALESCE(sum(d.remaining),0),2) AS v FROM public.customer_debts d WHERE d.business_id = v_biz AND d.remaining > 0),
  regs AS (SELECT round(COALESCE(sum(a.acquisition_cost),0),2) AS v FROM public.assets a WHERE a.business_id = v_biz AND a.status = 'active')
  SELECT
    acct.id, acct.code, acct.name, acct.type, acct.is_cash,
    CASE acct.code WHEN '1200' THEN (SELECT v FROM stock) WHEN '1100' THEN (SELECT v FROM debts) WHEN '1500' THEN (SELECT v FROM regs) ELSE NULL END AS known_now,
    CASE WHEN acct.type = 'asset' THEN COALESCE(mov.bal,0) ELSE -COALESCE(mov.bal,0) END AS movements,
    CASE acct.code
      WHEN '1200' THEN (SELECT v FROM stock) - COALESCE(mov.bal,0)
      WHEN '1100' THEN (SELECT v FROM debts) - COALESCE(mov.bal,0)
      WHEN '1500' THEN (SELECT v FROM regs) - COALESCE(mov.bal,0)
      ELSE NULL END AS suggested_opening,
    CASE WHEN acct.type = 'asset' THEN COALESCE(opn.bal,0) ELSE -COALESCE(opn.bal,0) END AS existing_opening,
    CASE WHEN acct.code IN ('1200','1100','1500') THEN 'calculated' ELSE 'needs_confirmation' END AS status,
    CASE acct.code
      WHEN '1200' THEN 'stock_records'
      WHEN '1100' THEN 'credit_records'
      WHEN '1500' THEN 'asset_records'
      WHEN '2000' THEN 'purchase_records'
      ELSE 'unknown' END AS basis,
    v_open
  FROM acct
  LEFT JOIN mov ON mov.account_id = acct.id
  LEFT JOIN opn ON opn.account_id = acct.id
  ORDER BY acct.type, acct.code;
END $fn$;
REVOKE ALL ON FUNCTION public.gl_opening_position() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.gl_opening_position() TO authenticated;