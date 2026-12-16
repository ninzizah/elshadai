
CREATE OR REPLACE FUNCTION public.gl_post_asset_disposal(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a record; v_asset uuid; v_accum uuid; v_cash uuid; v_gain uuid; v_loss uuid; v_exp uuid;
        v_dep numeric; v_book numeric; v_diff numeric; v_lines jsonb;
BEGIN
  SELECT * INTO a FROM public.assets WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF a.status <> 'disposed' OR a.disposed_on IS NULL THEN
    DELETE FROM public.journal_entries WHERE business_id = a.business_id AND source_type = 'asset_disposal' AND source_id = a.id;
    RETURN;
  END IF;
  PERFORM public.gl_ensure_accounts(a.business_id);
  v_asset := public.gl_account(a.business_id, '1500', 'Equipment & other assets', 'asset');
  v_accum := public.gl_account(a.business_id, '1600', 'Value used up on assets', 'asset');
  v_cash  := public.gl_cash_account(a.business_id, a.payment_account_id, NULL, false);
  v_gain  := public.gl_account(a.business_id, '4900', 'Other income', 'revenue');
  v_loss  := public.gl_account(a.business_id, '5950', 'Asset losses', 'expense');
  v_exp   := public.gl_account(a.business_id, '6900', 'Value lost on assets', 'expense');

  v_dep := public.asset_depreciation_to_date(a.id, a.disposed_on);

  -- make sure the value used up is on the books before removing the asset
  IF v_dep > 0 THEN
    PERFORM public.gl_post(a.business_id, a.disposed_on, 'Value used up: ' || a.name, 'asset_depreciation', a.id,
      jsonb_build_array(
        jsonb_build_object('account_id', v_exp, 'debit', v_dep, 'credit', 0, 'memo', a.name),
        jsonb_build_object('account_id', v_accum, 'debit', 0, 'credit', v_dep, 'memo', a.name)
      ));
  END IF;

  v_book := GREATEST(0, COALESCE(a.acquisition_cost,0) - v_dep);
  v_diff := COALESCE(a.disposal_amount,0) - v_book;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_accum, 'debit', v_dep, 'credit', 0, 'memo', 'Value already used up'),
    jsonb_build_object('account_id', v_asset, 'debit', 0, 'credit', COALESCE(a.acquisition_cost,0), 'memo', a.name)
  );
  IF COALESCE(a.disposal_amount,0) > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_cash, 'debit', a.disposal_amount, 'credit', 0, 'memo', 'Received'));
  END IF;
  IF v_diff > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_gain, 'debit', 0, 'credit', v_diff, 'memo', 'Gain on asset'));
  ELSIF v_diff < 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_loss, 'debit', -v_diff, 'credit', 0, 'memo', 'Loss on asset'));
  END IF;

  PERFORM public.gl_post(a.business_id, a.disposed_on, 'Asset removed: ' || a.name, 'asset_disposal', a.id, v_lines);
END $$;

CREATE OR REPLACE FUNCTION public.post_asset_depreciation(p_as_of date DEFAULT current_date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; a record; v_dep numeric; v_exp uuid; v_accum uuid; v_n int := 0;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No business'; END IF;
  PERFORM public.gl_ensure_accounts(v_biz);
  v_exp := public.gl_account(v_biz, '6900', 'Value lost on assets', 'expense');
  v_accum := public.gl_account(v_biz, '1600', 'Value used up on assets', 'asset');
  FOR a IN SELECT * FROM public.assets WHERE business_id = v_biz AND COALESCE(useful_life_years,0) > 0 AND status <> 'disposed' LOOP
    v_dep := public.asset_depreciation_to_date(a.id, p_as_of);
    IF v_dep > 0 THEN
      PERFORM public.gl_post(v_biz, p_as_of, 'Value used up: ' || a.name, 'asset_depreciation', a.id,
        jsonb_build_array(
          jsonb_build_object('account_id', v_exp, 'debit', v_dep, 'credit', 0, 'memo', a.name),
          jsonb_build_object('account_id', v_accum, 'debit', 0, 'credit', v_dep, 'memo', a.name)
        ));
      v_n := v_n + 1;
    END IF;
  END LOOP;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.gl_post_asset_disposal(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.post_asset_depreciation(date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.post_asset_depreciation(date) TO authenticated;
