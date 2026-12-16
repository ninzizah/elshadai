
DO $$ BEGIN
  CREATE TYPE public.asset_category AS ENUM ('equipment','furniture','utensils','vehicle','electronics','building','other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id uuid REFERENCES public.departments(id) ON DELETE SET NULL,
  name text NOT NULL,
  category public.asset_category NOT NULL DEFAULT 'equipment',
  quantity numeric NOT NULL DEFAULT 1,
  acquisition_date date NOT NULL DEFAULT current_date,
  acquisition_cost numeric NOT NULL DEFAULT 0,
  useful_life_years numeric,
  salvage_value numeric NOT NULL DEFAULT 0,
  already_owned boolean NOT NULL DEFAULT false,
  payment_account_id uuid REFERENCES public.payment_accounts(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active',
  disposed_on date,
  disposal_amount numeric NOT NULL DEFAULT 0,
  disposal_note text,
  note text,
  staff_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.assets TO authenticated;
GRANT ALL ON public.assets TO service_role;
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assets read" ON public.assets;
CREATE POLICY "assets read" ON public.assets FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
DROP POLICY IF EXISTS "assets insert" ON public.assets;
CREATE POLICY "assets insert" ON public.assets FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id());
DROP POLICY IF EXISTS "assets update" ON public.assets;
CREATE POLICY "assets update" ON public.assets FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());
DROP POLICY IF EXISTS "assets delete" ON public.assets;
CREATE POLICY "assets delete" ON public.assets FOR DELETE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager());

DROP TRIGGER IF EXISTS assets_set_updated_at ON public.assets;
CREATE TRIGGER assets_set_updated_at BEFORE UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX IF NOT EXISTS assets_business_idx ON public.assets(business_id, status);

-- ---------- accounting ----------

CREATE OR REPLACE FUNCTION public.asset_months_elapsed(p_from date, p_to date)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT GREATEST(0, (date_part('year', age(date_trunc('month', p_to::timestamp), date_trunc('month', p_from::timestamp))) * 12
         + date_part('month', age(date_trunc('month', p_to::timestamp), date_trunc('month', p_from::timestamp))))::int);
$$;

CREATE OR REPLACE FUNCTION public.asset_depreciation_to_date(p_asset_id uuid, p_as_of date DEFAULT current_date)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a record; v_months int; v_total int; v_depreciable numeric;
BEGIN
  SELECT * INTO a FROM public.assets WHERE id = p_asset_id;
  IF NOT FOUND OR COALESCE(a.useful_life_years, 0) <= 0 THEN RETURN 0; END IF;
  v_total := GREATEST(1, round(a.useful_life_years * 12)::int);
  v_depreciable := GREATEST(0, COALESCE(a.acquisition_cost,0) - COALESCE(a.salvage_value,0));
  v_months := LEAST(v_total, public.asset_months_elapsed(a.acquisition_date,
    LEAST(p_as_of, COALESCE(a.disposed_on, p_as_of))));
  RETURN round(v_depreciable * v_months / v_total, 2);
END $$;

-- purchase / opening entry for one asset
CREATE OR REPLACE FUNCTION public.gl_post_asset(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a record; v_asset uuid; v_credit uuid;
BEGIN
  SELECT * INTO a FROM public.assets WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.gl_ensure_accounts(a.business_id);
  v_asset := public.gl_account(a.business_id, '1500', 'Equipment & other assets', 'asset');
  IF a.already_owned THEN
    v_credit := public.gl_account(a.business_id, '3000', 'Owner funds', 'equity');
  ELSE
    v_credit := public.gl_cash_account(a.business_id, a.payment_account_id, NULL, false);
  END IF;
  PERFORM public.gl_post(a.business_id, a.acquisition_date, 'Asset: ' || a.name, 'asset', a.id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_asset, 'debit', COALESCE(a.acquisition_cost,0), 'credit', 0, 'memo', a.name),
      jsonb_build_object('account_id', v_credit, 'debit', 0, 'credit', COALESCE(a.acquisition_cost,0),
        'memo', CASE WHEN a.already_owned THEN 'Owned before' ELSE 'Paid' END)
    ));
END $$;

-- disposal / write-off entry
CREATE OR REPLACE FUNCTION public.gl_post_asset_disposal(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a record; v_asset uuid; v_accum uuid; v_cash uuid; v_gain uuid; v_loss uuid;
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

  v_dep := public.asset_depreciation_to_date(a.id, a.disposed_on);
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

CREATE OR REPLACE FUNCTION public.tg_gl_post_asset() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.journal_entries WHERE business_id = OLD.business_id
      AND source_type IN ('asset','asset_disposal','asset_depreciation') AND source_id = OLD.id;
    RETURN OLD;
  END IF;
  PERFORM public.gl_post_asset(NEW.id);
  PERFORM public.gl_post_asset_disposal(NEW.id);
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS assets_gl ON public.assets;
CREATE TRIGGER assets_gl AFTER INSERT OR UPDATE OR DELETE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.tg_gl_post_asset();

-- rolling depreciation: one cumulative entry per asset, kept up to date
CREATE OR REPLACE FUNCTION public.post_asset_depreciation(p_as_of date DEFAULT current_date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_biz uuid; a record; v_dep numeric; v_exp uuid; v_accum uuid; v_n int := 0; v_date date;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No business'; END IF;
  PERFORM public.gl_ensure_accounts(v_biz);
  v_exp := public.gl_account(v_biz, '6900', 'Value lost on assets', 'expense');
  v_accum := public.gl_account(v_biz, '1600', 'Value used up on assets', 'asset');
  FOR a IN SELECT * FROM public.assets WHERE business_id = v_biz AND COALESCE(useful_life_years,0) > 0 LOOP
    IF a.status = 'disposed' THEN
      DELETE FROM public.journal_entries WHERE business_id = v_biz AND source_type = 'asset_depreciation' AND source_id = a.id;
      CONTINUE;
    END IF;
    v_dep := public.asset_depreciation_to_date(a.id, p_as_of);
    v_date := LEAST(p_as_of, GREATEST(a.acquisition_date, p_as_of));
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

REVOKE ALL ON FUNCTION public.gl_post_asset(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.gl_post_asset_disposal(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.post_asset_depreciation(date) FROM public, anon;
REVOKE ALL ON FUNCTION public.asset_depreciation_to_date(uuid, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.post_asset_depreciation(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.asset_depreciation_to_date(uuid, date) TO authenticated;
