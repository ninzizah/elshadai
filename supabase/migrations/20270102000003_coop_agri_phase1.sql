CREATE TABLE IF NOT EXISTS public.coop_delivery_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  name text NOT NULL,
  unit text NOT NULL CHECK (btrim(unit) <> ''),
  price_per_unit numeric NOT NULL CHECK (price_per_unit > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS public.coop_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  product_id uuid NOT NULL REFERENCES public.coop_delivery_products(id),
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price > 0),
  amount numeric NOT NULL CHECK (amount > 0),
  delivery_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CONSTRAINT coop_delivery_amount_check CHECK (amount = round(quantity * unit_price, 2))
);
CREATE INDEX IF NOT EXISTS coop_deliveries_biz_member ON public.coop_deliveries (business_id, member_id, delivery_date DESC);
CREATE INDEX IF NOT EXISTS coop_deliveries_entry ON public.coop_deliveries (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_delivery_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  amount numeric NOT NULL CHECK (amount > 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash' CHECK (payment_method <> 'credit'),
  reference_no text,
  payment_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_delivery_payments_biz_member ON public.coop_delivery_payments (business_id, member_id, payment_date DESC);
CREATE INDEX IF NOT EXISTS coop_delivery_payments_entry ON public.coop_delivery_payments (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_delivery_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  payment_id uuid NOT NULL REFERENCES public.coop_delivery_payments(id),
  delivery_id uuid NOT NULL REFERENCES public.coop_deliveries(id),
  amount numeric NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coop_delivery_allocations_payment ON public.coop_delivery_allocations (payment_id);
CREATE INDEX IF NOT EXISTS coop_delivery_allocations_delivery ON public.coop_delivery_allocations (delivery_id);

GRANT SELECT ON public.coop_delivery_products, public.coop_deliveries,
  public.coop_delivery_payments, public.coop_delivery_allocations TO authenticated;
GRANT ALL ON public.coop_delivery_products, public.coop_deliveries,
  public.coop_delivery_payments, public.coop_delivery_allocations TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_delivery_products, public.coop_deliveries,
  public.coop_delivery_payments, public.coop_delivery_allocations FROM PUBLIC, anon, authenticated;

ALTER TABLE public.coop_delivery_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_delivery_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_delivery_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_delivery_products_select ON public.coop_delivery_products;
CREATE POLICY coop_delivery_products_select ON public.coop_delivery_products FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_deliveries_select ON public.coop_deliveries;
CREATE POLICY coop_deliveries_select ON public.coop_deliveries FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_delivery_payments_select ON public.coop_delivery_payments;
CREATE POLICY coop_delivery_payments_select ON public.coop_delivery_payments FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_delivery_allocations_select ON public.coop_delivery_allocations;
CREATE POLICY coop_delivery_allocations_select ON public.coop_delivery_allocations FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coop_delivery_products','coop_deliveries','coop_delivery_payments','coop_delivery_allocations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS org_type_gate ON public.%I', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''cooperative'')', t);
    EXECUTE format('DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.%I', t);
    EXECUTE format('CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()', t);
    IF t <> 'coop_delivery_allocations' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_financial_row ON public.%I', t);
      EXECUTE format('CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row()', t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.gl_ensure_coop_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.gl_account(p_business_id, '2400', 'Member share capital', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2410', 'Member contributions', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2500', 'Money owed to members for produce', 'liability', false);
END $$;
REVOKE ALL ON FUNCTION public.gl_ensure_coop_accounts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coop_set_delivery_product(
  p_name text, p_unit text, p_price_per_unit numeric, p_is_active boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id(); v_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can set delivery products' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR btrim(p_name) = '' OR p_unit IS NULL OR btrim(p_unit) = ''
     OR p_price_per_unit IS NULL OR p_price_per_unit <= 0 THEN
    RAISE EXCEPTION 'Name, unit and positive price are required' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.coop_delivery_products (business_id, name, unit, price_per_unit, is_active, created_by, updated_by)
  VALUES (v_biz, btrim(p_name), btrim(p_unit), round(p_price_per_unit, 2), COALESCE(p_is_active, true), auth.uid(), auth.uid())
  ON CONFLICT (business_id, name) DO UPDATE
    SET unit = EXCLUDED.unit, price_per_unit = EXCLUDED.price_per_unit,
        is_active = EXCLUDED.is_active, updated_by = auth.uid(), updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_set_delivery_product(text, text, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_set_delivery_product(text, text, numeric, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_delivery(
  p_member_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_delivery_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_name text; v_price numeric; v_unit text; v_amount numeric;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_stock_id uuid; v_payable_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record deliveries' USING ERRCODE = '42501';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  SELECT price_per_unit, unit INTO v_price, v_unit FROM public.coop_delivery_products
   WHERE id = p_product_id AND business_id = v_biz AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active product not found' USING ERRCODE = 'P0002'; END IF;

  v_amount := round(p_quantity * v_price, 2);
  IF v_amount <= 0 THEN RAISE EXCEPTION 'Delivery amount must be greater than zero' USING ERRCODE = '23514'; END IF;

  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_stock_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '1200';
  SELECT id INTO v_payable_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '2500';

  v_entry := public.gl_post(
    v_biz, COALESCE(p_delivery_date, current_date), 'Produce delivery — ' || v_name,
    'coop_deliveries', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_stock_id, 'debit', v_amount, 'credit', 0),
      jsonb_build_object('account_id', v_payable_id, 'debit', 0, 'credit', v_amount)
    ),
    'post:coop_delivery',
    jsonb_build_object('product_id', p_product_id, 'quantity', p_quantity, 'unit_price', v_price, 'unit', v_unit, 'member_id', p_member_id)
  );

  INSERT INTO public.coop_deliveries
    (id, business_id, member_id, product_id, quantity, unit_price, amount, delivery_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, p_product_id, p_quantity, v_price, v_amount,
     COALESCE(p_delivery_date, current_date), p_note, v_entry, auth.uid());

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_delivery(uuid, uuid, numeric, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_delivery(uuid, uuid, numeric, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_member_payable_balance(p_member_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(SUM(d.amount - COALESCE(a.allocated, 0)), 0)
    FROM public.coop_deliveries d
    LEFT JOIN LATERAL (
      SELECT SUM(al.amount) AS allocated
        FROM public.coop_delivery_allocations al
        JOIN public.coop_delivery_payments p ON p.id = al.payment_id AND p.voided_at IS NULL
       WHERE al.delivery_id = d.id
    ) a ON true
   WHERE d.business_id = public.gl_owner_business_id()
     AND d.member_id = p_member_id
     AND d.voided_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.coop_member_payable_balance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_member_payable_balance(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_pay_member(
  p_member_id uuid,
  p_amount numeric,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_reference_no text DEFAULT NULL,
  p_payment_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_name text; v_owed numeric; v_remaining numeric; v_alloc numeric; v_d record;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_cash_code text; v_payable_id uuid; v_cash_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can pay members' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero' USING ERRCODE = '23514';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit payments are not allowed' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_member_id::text, 0));
  v_owed := public.coop_member_payable_balance(p_member_id);
  IF round(p_amount, 2) > round(v_owed, 2) THEN
    RAISE EXCEPTION 'Payment exceeds amount owed to member (%)', v_owed USING ERRCODE = '23514';
  END IF;

  v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_cash_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  SELECT id INTO v_payable_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '2500';

  v_entry := public.gl_post(
    v_biz, COALESCE(p_payment_date, current_date), 'Payment to member — ' || v_name,
    'coop_delivery_payments', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_payable_id, 'debit', round(p_amount, 2), 'credit', 0),
      jsonb_build_object('account_id', v_cash_id, 'debit', 0, 'credit', round(p_amount, 2))
    ),
    'post:coop_delivery_payment',
    jsonb_build_object('member_id', p_member_id, 'payment_method', p_payment_method)
  );

  INSERT INTO public.coop_delivery_payments
    (id, business_id, member_id, amount, payment_method, reference_no, payment_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, round(p_amount, 2), p_payment_method,
     NULLIF(btrim(COALESCE(p_reference_no, '')), ''), COALESCE(p_payment_date, current_date), p_note, v_entry, auth.uid());

  v_remaining := round(p_amount, 2);
  FOR v_d IN
    SELECT d.id, d.amount - COALESCE((
      SELECT SUM(al.amount) FROM public.coop_delivery_allocations al
       WHERE al.delivery_id = d.id
    ), 0) AS outstanding
      FROM public.coop_deliveries d
     WHERE d.business_id = v_biz AND d.member_id = p_member_id AND d.voided_at IS NULL
     ORDER BY d.delivery_date, d.created_at
  LOOP
    EXIT WHEN v_remaining <= 0;
    IF v_d.outstanding <= 0 THEN CONTINUE; END IF;
    v_alloc := LEAST(v_remaining, v_d.outstanding);
    INSERT INTO public.coop_delivery_allocations (business_id, payment_id, delivery_id, amount)
    VALUES (v_biz, v_id, v_d.id, v_alloc);
    v_remaining := round(v_remaining - v_alloc, 2);
  END LOOP;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_pay_member(uuid, numeric, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_pay_member(uuid, numeric, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_delivery(p_delivery_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_deliveries;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse deliveries' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_deliveries
   WHERE id = p_delivery_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Delivery not found or already reversed' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.coop_delivery_allocations WHERE delivery_id = p_delivery_id) THEN
    RAISE EXCEPTION 'Reverse the payments on this delivery first' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_delivery_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_deliveries', p_delivery_id,
    'Reversed: produce delivery', btrim(p_reason));
  UPDATE public.coop_deliveries
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_delivery_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_delivery(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_delivery(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_delivery_payment(p_payment_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_delivery_payments;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse payments' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_delivery_payments
   WHERE id = p_payment_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found or already reversed' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_payment_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_delivery_payments', p_payment_id,
    'Reversed: payment to member', btrim(p_reason));
  DELETE FROM public.coop_delivery_allocations WHERE payment_id = p_payment_id;
  UPDATE public.coop_delivery_payments
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_payment_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_delivery_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_delivery_payment(uuid, text) TO authenticated;

INSERT INTO public.accounting_rule_registry (rule_id, version, org_type, description)
VALUES
  ('post:coop_delivery', 'rules-2026-12-01', 'cooperative', 'Produce delivery: Dr 1200 produce stock, Cr 2500 member produce payable'),
  ('post:coop_delivery_payment', 'rules-2026-12-01', 'cooperative', 'Member payment: Dr 2500 member produce payable, Cr cash/bank')
ON CONFLICT (rule_id) DO NOTHING;
