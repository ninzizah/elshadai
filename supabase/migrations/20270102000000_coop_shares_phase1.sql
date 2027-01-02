CREATE TABLE IF NOT EXISTS public.coop_share_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id),
  share_value numeric NOT NULL DEFAULT 10000 CHECK (share_value > 0),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coop_share_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  kind text NOT NULL CHECK (kind IN ('share', 'regular_contribution', 'special_contribution')),
  share_count integer CHECK (share_count IS NULL OR share_count > 0),
  amount numeric NOT NULL CHECK (amount > 0),
  share_value_at_posting numeric CHECK (share_value_at_posting IS NULL OR share_value_at_posting > 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash' CHECK (payment_method <> 'credit'),
  reference_no text,
  contribution_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CONSTRAINT coop_share_contribution_shape CHECK (
    (kind = 'share' AND share_count > 0 AND share_value_at_posting > 0
      AND amount = round(share_count * share_value_at_posting, 2))
    OR (kind <> 'share' AND share_count IS NULL AND share_value_at_posting IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS coop_share_contributions_biz_member ON public.coop_share_contributions (business_id, member_id, contribution_date DESC);
CREATE INDEX IF NOT EXISTS coop_share_contributions_entry ON public.coop_share_contributions (entry_id);

GRANT SELECT ON public.coop_share_settings TO authenticated;
GRANT SELECT ON public.coop_share_contributions TO authenticated;
GRANT ALL ON public.coop_share_settings TO service_role;
GRANT ALL ON public.coop_share_contributions TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_share_settings, public.coop_share_contributions FROM PUBLIC, anon, authenticated;

ALTER TABLE public.coop_share_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_share_contributions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_share_settings_select ON public.coop_share_settings;
CREATE POLICY coop_share_settings_select ON public.coop_share_settings FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_share_contributions_select ON public.coop_share_contributions;
CREATE POLICY coop_share_contributions_select ON public.coop_share_contributions FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());

DROP TRIGGER IF EXISTS org_type_gate ON public.coop_share_settings;
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.coop_share_settings
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('cooperative');
DROP TRIGGER IF EXISTS org_type_gate ON public.coop_share_contributions;
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.coop_share_contributions
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('cooperative');
DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.coop_share_settings;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.coop_share_settings
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();
DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.coop_share_contributions;
CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.coop_share_contributions
  FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard();
DROP TRIGGER IF EXISTS audit_financial_row ON public.coop_share_settings;
CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.coop_share_settings
  FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row();
DROP TRIGGER IF EXISTS audit_financial_row ON public.coop_share_contributions;
CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.coop_share_contributions
  FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row();

CREATE OR REPLACE FUNCTION public.gl_ensure_coop_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.gl_account(p_business_id, '2400', 'Member share capital', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2410', 'Member contributions', 'liability', false);
END $$;
REVOKE ALL ON FUNCTION public.gl_ensure_coop_accounts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coop_set_share_value(p_share_value numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can set the share value' USING ERRCODE = '42501';
  END IF;
  IF p_share_value IS NULL OR p_share_value <= 0 THEN
    RAISE EXCEPTION 'Share value must be greater than zero' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.coop_share_settings (business_id, share_value, created_by, updated_by)
  VALUES (v_biz, round(p_share_value, 2), auth.uid(), auth.uid())
  ON CONFLICT (business_id) DO UPDATE
    SET share_value = EXCLUDED.share_value, updated_by = auth.uid(), updated_at = now()
   WHERE public.coop_share_settings.share_value IS DISTINCT FROM EXCLUDED.share_value;
END $$;
REVOKE ALL ON FUNCTION public.coop_set_share_value(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_set_share_value(numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_share_contribution(
  p_member_id uuid,
  p_kind text,
  p_share_count integer DEFAULT NULL,
  p_amount numeric DEFAULT NULL,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_reference_no text DEFAULT NULL,
  p_contribution_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_value numeric; v_amount numeric; v_share_count integer; v_value_snapshot numeric;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_cash_code text; v_credit_code text; v_cash_id uuid; v_credit_id uuid;
  v_memo text; v_name text;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record contributions' USING ERRCODE = '42501';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit contributions are not allowed' USING ERRCODE = '23514';
  END IF;
  IF p_kind NOT IN ('share', 'regular_contribution', 'special_contribution') THEN
    RAISE EXCEPTION 'Invalid contribution kind' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  SELECT share_value INTO v_value FROM public.coop_share_settings WHERE business_id = v_biz;
  IF NOT FOUND THEN
    INSERT INTO public.coop_share_settings (business_id, share_value, created_by, updated_by)
    VALUES (v_biz, 10000, auth.uid(), auth.uid());
    v_value := 10000;
  END IF;

  IF p_kind = 'share' THEN
    IF p_share_count IS NULL OR p_share_count <= 0 THEN
      RAISE EXCEPTION 'Share count is required' USING ERRCODE = '23514';
    END IF;
    IF p_amount IS NOT NULL AND round(p_amount, 2) <> round(p_share_count * v_value, 2) THEN
      RAISE EXCEPTION 'Share amount does not match share value' USING ERRCODE = '23514';
    END IF;
    v_share_count := p_share_count;
    v_value_snapshot := v_value;
    v_amount := round(v_share_count * v_value_snapshot, 2);
  ELSE
    IF p_amount IS NULL OR p_amount <= 0 THEN
      RAISE EXCEPTION 'Amount is required' USING ERRCODE = '23514';
    END IF;
    v_share_count := NULL;
    v_value_snapshot := NULL;
    v_amount := round(p_amount, 2);
  END IF;

  v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
  v_credit_code := CASE WHEN p_kind = 'share' THEN '2400' ELSE '2410' END;
  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_cash_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  SELECT id INTO v_credit_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_credit_code;

  v_memo := initcap(replace(p_kind, '_', ' ')) || ' — ' || v_name;
  v_entry := public.gl_post(
    v_biz, COALESCE(p_contribution_date, current_date), v_memo,
    'coop_share_contributions', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_cash_id, 'debit', v_amount, 'credit', 0),
      jsonb_build_object('account_id', v_credit_id, 'debit', 0, 'credit', v_amount)
    ),
    'post:' || p_kind,
    jsonb_build_object('share_value', v_value_snapshot, 'share_count', v_share_count, 'member_id', p_member_id)
  );

  INSERT INTO public.coop_share_contributions
    (id, business_id, member_id, kind, share_count, amount, share_value_at_posting,
     payment_method, reference_no, contribution_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, p_kind, v_share_count, v_amount, v_value_snapshot,
     p_payment_method, NULLIF(btrim(COALESCE(p_reference_no, '')), ''),
     COALESCE(p_contribution_date, current_date), p_note, v_entry, auth.uid());

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_share_contribution(uuid, text, integer, numeric, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_share_contribution(uuid, text, integer, numeric, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_share_contribution(p_contribution_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_share_contributions;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse contributions' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_share_contributions
   WHERE id = p_contribution_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contribution not found or already reversed' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_contribution_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_share_contributions', p_contribution_id,
    'Reversed: ' || replace(v_row.kind, '_', ' '), btrim(p_reason));
  UPDATE public.coop_share_contributions
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_contribution_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_share_contribution(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_share_contribution(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_member_share_balance(p_member_id uuid)
RETURNS TABLE(kind text, share_count bigint, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.kind,
         SUM(COALESCE(c.share_count, 0))::bigint,
         ROUND(SUM(c.amount), 2)
    FROM public.coop_share_contributions c
   WHERE c.business_id = public.gl_owner_business_id()
     AND c.member_id = p_member_id
     AND c.voided_at IS NULL
   GROUP BY c.kind
   ORDER BY c.kind;
$$;
REVOKE ALL ON FUNCTION public.coop_member_share_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_member_share_balance(uuid) TO authenticated;

INSERT INTO public.accounting_rule_registry (rule_id, version, org_type, description)
VALUES
  ('post:share', 'rules-2026-12-01', 'cooperative', 'Member share purchase: Dr cash/bank, Cr 2400 member share capital'),
  ('post:regular_contribution', 'rules-2026-12-01', 'cooperative', 'Regular contribution: Dr cash/bank, Cr 2410 member contributions'),
  ('post:special_contribution', 'rules-2026-12-01', 'cooperative', 'Special contribution: Dr cash/bank, Cr 2410 member contributions')
ON CONFLICT (rule_id) DO NOTHING;
