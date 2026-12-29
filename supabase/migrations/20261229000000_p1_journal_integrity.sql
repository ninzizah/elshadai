-- P1: finish append-only journal history, add a database balance guard, and apply
-- the remaining restrictive RLS policies from 0006_security_hardening_phase1.sql.
CREATE OR REPLACE FUNCTION private.gl_reverse_audited(
  p_business_id uuid, p_source_types text[], p_source_id uuid, p_memo text, p_reason text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE e record; v_new uuid; v_old jsonb; v_count integer := 0;
BEGIN
  FOR e IN
    SELECT id, memo, entry_date, source_type, source_id
      FROM public.journal_entries
     WHERE business_id = p_business_id AND source_type = ANY(p_source_types)
       AND source_id = p_source_id AND reversed_at IS NULL AND reverses_entry_id IS NULL
     ORDER BY created_at DESC
  LOOP
    v_old := jsonb_build_object('id', e.id, 'memo', e.memo, 'entry_date', e.entry_date,
                               'source_type', e.source_type, 'source_id', e.source_id);
    v_new := private.gl_reverse_internal(p_business_id, e.source_type, p_source_id, p_memo, p_reason);
    IF v_new IS NOT NULL THEN
      PERFORM public.write_audit(p_business_id, 'journal_entry', p_source_id, 'reversed',
        v_old, jsonb_build_object('reversal_entry_id', v_new, 'memo', p_memo), p_reason);
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END $fn$;
REVOKE ALL ON FUNCTION private.gl_reverse_audited(uuid, text[], uuid, text, text) FROM PUBLIC, anon, authenticated;

-- 1. gl_post_asset_disposal: reverse instead of delete when an asset is no longer disposed.
CREATE OR REPLACE FUNCTION public.gl_post_asset_disposal(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE a record; v_asset uuid; v_accum uuid; v_cash uuid; v_gain uuid; v_loss uuid; v_exp uuid;
        v_dep numeric; v_book numeric; v_diff numeric; v_lines jsonb;
BEGIN
  SELECT * INTO a FROM public.assets WHERE id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  IF public.current_business_id() IS NOT NULL AND public.current_business_id() <> a.business_id THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;
  IF a.status <> 'disposed' OR a.disposed_on IS NULL THEN
    PERFORM private.gl_reverse_audited(a.business_id, ARRAY['asset_disposal'], a.id,
      'Reversed: asset disposal cleared', 'Asset no longer disposed');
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
END $fn$;
REVOKE ALL ON FUNCTION public.gl_post_asset_disposal(uuid) FROM PUBLIC, anon, authenticated;

-- 2. tg_asset_payment_deleted: reverse instead of delete.
CREATE OR REPLACE FUNCTION public.tg_asset_payment_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  PERFORM private.gl_reverse_audited(OLD.business_id, ARRAY['asset_payment'], OLD.id,
    'Reversed: asset payment removed', 'Asset payment record deleted');
  UPDATE public.assets SET amount_paid = greatest(COALESCE(amount_paid,0) - OLD.amount, 0) WHERE id = OLD.asset_id;
  RETURN OLD;
END $fn$;
REVOKE ALL ON FUNCTION public.tg_asset_payment_deleted() FROM PUBLIC, anon, authenticated;

-- 3. tg_gl_post_asset DELETE: reverse instead of delete.
CREATE OR REPLACE FUNCTION public.tg_gl_post_asset() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM private.gl_reverse_audited(OLD.business_id,
      ARRAY['asset','asset_disposal','asset_depreciation'], OLD.id,
      'Reversed: asset removed', 'Asset record deleted');
    RETURN OLD;
  END IF;
  PERFORM public.gl_post_asset(NEW.id);
  PERFORM public.gl_post_asset_disposal(NEW.id);
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.tg_gl_post_asset() FROM PUBLIC, anon, authenticated;

-- 4. tg_school_purchase_payment_deleted: reverse instead of delete.
CREATE OR REPLACE FUNCTION public.tg_school_purchase_payment_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  PERFORM private.gl_reverse_audited(OLD.business_id, ARRAY['school_purchase_payment'], OLD.id,
    'Reversed: school purchase payment removed', 'School purchase payment record deleted');
  UPDATE public.school_purchases SET amount_paid = greatest(COALESCE(amount_paid,0) - OLD.amount, 0) WHERE id = OLD.purchase_id;
  RETURN OLD;
END $fn$;
REVOKE ALL ON FUNCTION public.tg_school_purchase_payment_deleted() FROM PUBLIC, anon, authenticated;

-- 5. gl_post_opening_balances: reverse instead of delete when cleared.
CREATE OR REPLACE FUNCTION public.gl_post_opening_balances(p_lines jsonb, p_note text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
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
    PERFORM private.gl_reverse_audited(v_biz, ARRAY['opening_balance'], v_biz,
      'Reversed: starting position cleared', 'Starting position reset to zero');
    RETURN NULL;
  END IF;

  v_entry := public.gl_post(v_biz, v_open, COALESCE(NULLIF(p_note,''), 'Starting position'), 'opening_balance', v_biz, v_lines);
  PERFORM public.write_audit(v_biz, 'opening_balance', v_entry, 'set', NULL,
    jsonb_build_object('entry_id', v_entry, 'lines', v_lines), p_note);
  RETURN v_entry;
END $fn$;
REVOKE ALL ON FUNCTION public.gl_post_opening_balances(jsonb, text) FROM PUBLIC, anon, authenticated;

-- Database-level balance and organisation-consistency guard for every journal entry.
CREATE OR REPLACE FUNCTION private.tg_journal_balance_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_entry uuid := COALESCE(NEW.entry_id, OLD.entry_id);
        v_bal numeric; v_mismatch integer;
BEGIN
  IF v_entry IS NULL THEN RETURN NULL; END IF;
  SELECT round(COALESCE(sum(l.debit - l.credit), 0), 2) INTO v_bal
    FROM public.journal_lines l WHERE l.entry_id = v_entry;
  IF v_bal <> 0 THEN
    RAISE EXCEPTION 'Journal entry % is not balanced (difference %)', v_entry, v_bal;
  END IF;
  SELECT count(*) INTO v_mismatch
    FROM public.journal_lines l JOIN public.journal_entries e ON e.id = l.entry_id
   WHERE l.entry_id = v_entry AND l.business_id <> e.business_id;
  IF v_mismatch > 0 THEN
    RAISE EXCEPTION 'Journal line organisation mismatch on entry %', v_entry;
  END IF;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.tg_journal_balance_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS journal_balance_guard ON public.journal_lines;
CREATE CONSTRAINT TRIGGER journal_balance_guard AFTER INSERT OR UPDATE OR DELETE ON public.journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.tg_journal_balance_guard();

-- Remaining restrictive RLS from 0006_security_hardening_phase1.sql.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales','sale_lines','sale_items','restaurant_sales','customer_payments','customer_debts',
    'inventory_purchases','inventory_purchase_items','stock_adjustments','subscription_collections','production_records',
    'production_batches','batch_adjustments','buffet_reconciliations','buffet_session_items'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='Recorded via functions only') THEN
      EXECUTE format('CREATE POLICY "Recorded via functions only" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false)', t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='No direct edits') THEN
      EXECUTE format('CREATE POLICY "No direct edits" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (false)', t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='No direct deletes') THEN
      EXECUTE format('CREATE POLICY "No direct deletes" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (false)', t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['expenses','day_closings'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='No direct edits') THEN
      EXECUTE format('CREATE POLICY "No direct edits" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (false)', t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='No direct deletes') THEN
      EXECUTE format('CREATE POLICY "No direct deletes" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (false)', t);
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['products','categories','customers','subscriptions','expense_categories','buffet_sessions'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='Managers edit') THEN
      EXECUTE format('CREATE POLICY "Managers edit" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.is_manager())', t);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='Managers delete') THEN
      EXECUTE format('CREATE POLICY "Managers delete" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.is_manager())', t);
    END IF;
  END LOOP;
END $$;
