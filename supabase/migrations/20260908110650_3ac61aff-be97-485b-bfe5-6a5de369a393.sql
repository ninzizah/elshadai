-- ===== Opening position analysis (read-only) =====
CREATE OR REPLACE FUNCTION public.gl_opening_position()
RETURNS TABLE(
  account_id uuid, code text, name text, type gl_account_type, is_cash boolean,
  known_now numeric, movements numeric, suggested_opening numeric,
  existing_opening numeric, status text, basis text, opening_date date
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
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
  debts AS (SELECT round(COALESCE(sum(d.remaining),0),2) AS v FROM public.customer_debts d WHERE d.business_id = v_biz AND d.remaining > 0)
  SELECT
    acct.id, acct.code, acct.name, acct.type, acct.is_cash,
    CASE acct.code WHEN '1200' THEN (SELECT v FROM stock) WHEN '1100' THEN (SELECT v FROM debts) ELSE NULL END AS known_now,
    -- movements in the account's natural sign (assets: debit+, liabilities: credit+)
    CASE WHEN acct.type = 'asset' THEN COALESCE(mov.bal,0) ELSE -COALESCE(mov.bal,0) END AS movements,
    CASE acct.code
      WHEN '1200' THEN (SELECT v FROM stock) - COALESCE(mov.bal,0)
      WHEN '1100' THEN (SELECT v FROM debts) - COALESCE(mov.bal,0)
      ELSE NULL END AS suggested_opening,
    CASE WHEN acct.type = 'asset' THEN COALESCE(opn.bal,0) ELSE -COALESCE(opn.bal,0) END AS existing_opening,
    CASE WHEN acct.code IN ('1200','1100') THEN 'calculated' ELSE 'needs_confirmation' END AS status,
    CASE acct.code
      WHEN '1200' THEN 'stock_records'
      WHEN '1100' THEN 'credit_records'
      WHEN '2000' THEN 'purchase_records'
      ELSE 'unknown' END AS basis,
    v_open
  FROM acct
  LEFT JOIN mov ON mov.account_id = acct.id
  LEFT JOIN opn ON opn.account_id = acct.id
  ORDER BY acct.type, acct.code;
END $$;

-- ===== Post confirmed opening position =====
-- p_lines: [{account_id, opening}] where opening is the balance in the account's natural sign.
CREATE OR REPLACE FUNCTION public.gl_post_opening_balances(p_lines jsonb, p_note text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_biz uuid; v_open date; v_eq uuid; v_assets numeric := 0; v_liab numeric := 0;
        v_lines jsonb := '[]'::jsonb; x jsonb; r record; v_amt numeric; v_entry uuid;
BEGIN
  v_biz := public.gl_owner_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'Only the business owner can set the starting position'; END IF;

  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_account(v_biz, '1500', 'Equipment & other assets', 'asset');
  PERFORM public.gl_account(v_biz, '2500', 'Loans & other debts', 'liability');
  v_eq := public.gl_account(v_biz, '3000', 'Owner funds', 'equity');

  SELECT COALESCE(min(je.entry_date) - 1, current_date) INTO v_open
  FROM public.journal_entries je WHERE je.business_id = v_biz AND je.source_type <> 'opening_balance';

  FOR x IN SELECT * FROM jsonb_array_elements(COALESCE(p_lines,'[]'::jsonb)) LOOP
    v_amt := round(COALESCE((x->>'opening')::numeric, 0), 2);
    IF v_amt = 0 THEN CONTINUE; END IF;
    SELECT * INTO r FROM public.gl_accounts a WHERE a.id = (x->>'account_id')::uuid AND a.business_id = v_biz AND a.type IN ('asset','liability');
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown account %', x->>'account_id'; END IF;
    IF r.type = 'asset' THEN
      v_assets := v_assets + v_amt;
      v_lines := v_lines || jsonb_build_object('account_id', r.id,
        'debit', greatest(v_amt,0), 'credit', greatest(-v_amt,0), 'memo', 'Opening balance');
    ELSE
      v_liab := v_liab + v_amt;
      v_lines := v_lines || jsonb_build_object('account_id', r.id,
        'credit', greatest(v_amt,0), 'debit', greatest(-v_amt,0), 'memo', 'Opening balance');
    END IF;
  END LOOP;

  -- Owner funds balance the entry (assets - liabilities)
  v_amt := round(v_assets - v_liab, 2);
  v_lines := v_lines || jsonb_build_object('account_id', v_eq,
    'credit', greatest(v_amt,0), 'debit', greatest(-v_amt,0), 'memo', 'Opening owner funds');

  IF jsonb_array_length(v_lines) <= 1 THEN
    DELETE FROM public.journal_entries WHERE business_id = v_biz AND source_type = 'opening_balance';
    RETURN NULL;
  END IF;

  v_entry := public.gl_post(v_biz, v_open, COALESCE(NULLIF(p_note,''), 'Starting position'), 'opening_balance', v_biz, v_lines);
  PERFORM public.write_audit(v_biz, 'opening_balance', v_entry, 'set', NULL,
    jsonb_build_object('date', v_open, 'assets', v_assets, 'liabilities', v_liab, 'lines', p_lines), p_note);
  RETURN v_entry;
END $$;

REVOKE ALL ON FUNCTION public.gl_opening_position() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_opening_position() TO authenticated;
REVOKE ALL ON FUNCTION public.gl_post_opening_balances(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_post_opening_balances(jsonb, text) TO authenticated;