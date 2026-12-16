CREATE OR REPLACE FUNCTION public.gl_post_opening_balances(p_lines jsonb, p_note text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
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
    IF x ? 'account_id' AND NULLIF(x->>'account_id','') IS NOT NULL THEN
      SELECT * INTO r FROM public.gl_accounts a WHERE a.id = (x->>'account_id')::uuid AND a.business_id = v_biz AND a.type IN ('asset','liability');
    ELSE
      SELECT * INTO r FROM public.gl_accounts a WHERE a.code = x->>'code' AND a.business_id = v_biz AND a.type IN ('asset','liability');
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown account %', COALESCE(x->>'account_id', x->>'code'); END IF;
    -- Equipment only ever enters the books through the Assets register, never here.
    IF r.code = '1500' THEN CONTINUE; END IF;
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
END $fn$;
REVOKE ALL ON FUNCTION public.gl_post_opening_balances(jsonb, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.gl_post_opening_balances(jsonb, text) TO authenticated;