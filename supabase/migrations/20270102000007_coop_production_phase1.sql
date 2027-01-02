-- Cooperative production & services (Phase 1: ledger + RPCs)
CREATE TABLE IF NOT EXISTS public.coop_service_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  name text NOT NULL,
  fee numeric NOT NULL CHECK (fee > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

CREATE TABLE IF NOT EXISTS public.coop_service_fees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  service_type_id uuid NOT NULL REFERENCES public.coop_service_types(id),
  amount numeric NOT NULL CHECK (amount > 0),
  deduct_from_produce boolean NOT NULL DEFAULT false,
  payment_method public.payment_method,
  reference_no text,
  service_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CONSTRAINT coop_service_fee_payment_check CHECK (
    (deduct_from_produce AND payment_method IS NULL)
    OR (NOT deduct_from_produce AND payment_method IS NOT NULL AND payment_method <> 'credit')
  )
);
CREATE INDEX IF NOT EXISTS coop_service_fees_biz_member ON public.coop_service_fees (business_id, member_id, service_date DESC);
CREATE INDEX IF NOT EXISTS coop_service_fees_entry ON public.coop_service_fees (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_production_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  name text NOT NULL,
  output_unit text NOT NULL CHECK (btrim(output_unit) <> ''),
  output_quantity numeric NOT NULL CHECK (output_quantity > 0),
  total_cost numeric NOT NULL CHECK (total_cost > 0),
  unit_cost numeric NOT NULL CHECK (unit_cost > 0),
  quantity_sold numeric NOT NULL DEFAULT 0 CHECK (quantity_sold >= 0 AND quantity_sold <= output_quantity),
  production_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_production_batches_biz ON public.coop_production_batches (business_id, production_date DESC);
CREATE INDEX IF NOT EXISTS coop_production_batches_entry ON public.coop_production_batches (entry_id);

CREATE TABLE IF NOT EXISTS public.coop_production_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  batch_id uuid NOT NULL REFERENCES public.coop_production_batches(id),
  delivery_id uuid NOT NULL REFERENCES public.coop_deliveries(id),
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price > 0),
  amount numeric NOT NULL CHECK (amount = round(quantity * unit_price, 2)),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS coop_production_inputs_batch ON public.coop_production_inputs (batch_id);
CREATE INDEX IF NOT EXISTS coop_production_inputs_delivery ON public.coop_production_inputs (delivery_id);

CREATE TABLE IF NOT EXISTS public.coop_finished_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  batch_id uuid NOT NULL REFERENCES public.coop_production_batches(id),
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price > 0),
  amount numeric NOT NULL CHECK (amount = round(quantity * unit_price, 2)),
  cost_amount numeric NOT NULL CHECK (cost_amount >= 0),
  payment_method public.payment_method NOT NULL CHECK (payment_method <> 'credit'),
  reference_no text,
  sale_date date NOT NULL DEFAULT current_date,
  note text,
  entry_id uuid REFERENCES public.journal_entries(id),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_finished_sales_biz ON public.coop_finished_sales (business_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS coop_finished_sales_batch ON public.coop_finished_sales (batch_id);
CREATE INDEX IF NOT EXISTS coop_finished_sales_entry ON public.coop_finished_sales (entry_id);

GRANT SELECT ON public.coop_service_types, public.coop_service_fees,
  public.coop_production_batches, public.coop_production_inputs,
  public.coop_finished_sales TO authenticated;
GRANT ALL ON public.coop_service_types, public.coop_service_fees,
  public.coop_production_batches, public.coop_production_inputs,
  public.coop_finished_sales TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_service_types, public.coop_service_fees,
  public.coop_production_batches, public.coop_production_inputs,
  public.coop_finished_sales FROM PUBLIC, anon, authenticated;

ALTER TABLE public.coop_service_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_service_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_production_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_production_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_finished_sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_service_types_select ON public.coop_service_types;
CREATE POLICY coop_service_types_select ON public.coop_service_types FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_service_fees_select ON public.coop_service_fees;
CREATE POLICY coop_service_fees_select ON public.coop_service_fees FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_production_batches_select ON public.coop_production_batches;
CREATE POLICY coop_production_batches_select ON public.coop_production_batches FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_production_inputs_select ON public.coop_production_inputs;
CREATE POLICY coop_production_inputs_select ON public.coop_production_inputs FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_finished_sales_select ON public.coop_finished_sales;
CREATE POLICY coop_finished_sales_select ON public.coop_finished_sales FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coop_service_types','coop_service_fees','coop_production_batches','coop_production_inputs','coop_finished_sales'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS org_type_gate ON public.%I', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''cooperative'')', t);
    EXECUTE format('DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.%I', t);
    EXECUTE format('CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()', t);
    IF t <> 'coop_production_inputs' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_financial_row ON public.%I', t);
      EXECUTE format('CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row()', t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.gl_ensure_coop_accounts(p_business_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.gl_account(p_business_id, '1220', 'Finished cooperative products', 'asset', false);
  PERFORM public.gl_account(p_business_id, '2400', 'Member share capital', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2410', 'Member contributions', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2500', 'Money owed to members for produce', 'liability', false);
  PERFORM public.gl_account(p_business_id, '2600', 'Member advances receivable', 'asset', false);
  PERFORM public.gl_account(p_business_id, '4100', 'Member service fees', 'revenue', false);
  PERFORM public.gl_account(p_business_id, '4200', 'Finished goods sales', 'revenue', false);
END $$;
REVOKE ALL ON FUNCTION public.gl_ensure_coop_accounts(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.coop_member_payable_balance(p_member_id uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT GREATEST(0,
    COALESCE(SUM(d.amount - COALESCE(a.allocated, 0)), 0)
    - COALESCE((
        SELECT SUM(f.amount) FROM public.coop_service_fees f
         WHERE f.business_id = public.gl_owner_business_id()
           AND f.member_id = p_member_id
           AND f.deduct_from_produce
           AND f.voided_at IS NULL
      ), 0)
  )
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

CREATE OR REPLACE FUNCTION public.coop_set_service_type(
  p_name text, p_fee numeric, p_is_active boolean DEFAULT true)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id(); v_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can set service types' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR btrim(p_name) = '' OR p_fee IS NULL OR p_fee <= 0 THEN
    RAISE EXCEPTION 'Name and positive fee are required' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.coop_service_types (business_id, name, fee, is_active, created_by, updated_by)
  VALUES (v_biz, btrim(p_name), round(p_fee, 2), COALESCE(p_is_active, true), auth.uid(), auth.uid())
  ON CONFLICT (business_id, name) DO UPDATE
    SET fee = EXCLUDED.fee, is_active = EXCLUDED.is_active,
        updated_by = auth.uid(), updated_at = now()
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_set_service_type(text, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_set_service_type(text, numeric, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_charge_service_fee(
  p_member_id uuid,
  p_service_type_id uuid,
  p_deduct_from_produce boolean DEFAULT false,
  p_payment_method public.payment_method DEFAULT NULL,
  p_reference_no text DEFAULT NULL,
  p_service_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_name text; v_service text; v_fee numeric; v_payable numeric;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_cash_code text; v_cash_id uuid; v_payable_id uuid; v_fee_id uuid;
  v_dr_id uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can charge service fees' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_deduct_from_produce, false) AND p_payment_method IS NOT NULL THEN
    RAISE EXCEPTION 'Deducted fees cannot also specify a payment method' USING ERRCODE = '23514';
  END IF;
  IF NOT COALESCE(p_deduct_from_produce, false) AND (p_payment_method IS NULL OR p_payment_method = 'credit') THEN
    RAISE EXCEPTION 'A non-credit payment method is required' USING ERRCODE = '23514';
  END IF;

  SELECT full_name INTO v_name FROM public.coop_members
   WHERE id = p_member_id AND business_id = v_biz AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002'; END IF;

  SELECT name, fee INTO v_service, v_fee FROM public.coop_service_types
   WHERE id = p_service_type_id AND business_id = v_biz AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active service type not found' USING ERRCODE = 'P0002'; END IF;

  IF p_deduct_from_produce THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_member_id::text, 0));
    v_payable := public.coop_member_payable_balance(p_member_id);
    IF round(v_fee, 2) > round(v_payable, 2) THEN
      RAISE EXCEPTION 'Deduction exceeds amount owed to member (%)', v_payable USING ERRCODE = '23514';
    END IF;
  END IF;

  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_payable_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '2500';
  SELECT id INTO v_fee_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '4100';
  IF p_deduct_from_produce THEN
    v_dr_id := v_payable_id;
  ELSE
    v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
    SELECT id INTO v_dr_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  END IF;

  v_entry := public.gl_post(
    v_biz, COALESCE(p_service_date, current_date), 'Service fee ' || v_service || ' — ' || v_name,
    'coop_service_fees', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_dr_id, 'debit', round(v_fee, 2), 'credit', 0),
      jsonb_build_object('account_id', v_fee_id, 'debit', 0, 'credit', round(v_fee, 2))
    ),
    'post:coop_service_fee',
    jsonb_build_object('member_id', p_member_id, 'service_type_id', p_service_type_id,
      'deduct_from_produce', COALESCE(p_deduct_from_produce, false), 'payment_method', p_payment_method)
  );

  INSERT INTO public.coop_service_fees
    (id, business_id, member_id, service_type_id, amount, deduct_from_produce,
     payment_method, reference_no, service_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_member_id, p_service_type_id, round(v_fee, 2), COALESCE(p_deduct_from_produce, false),
     CASE WHEN COALESCE(p_deduct_from_produce, false) THEN NULL ELSE p_payment_method END,
     NULLIF(btrim(COALESCE(p_reference_no, '')), ''), COALESCE(p_service_date, current_date),
     p_note, v_entry, auth.uid());

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_charge_service_fee(uuid, uuid, boolean, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_charge_service_fee(uuid, uuid, boolean, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_service_fee(p_fee_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_service_fees;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse service fees' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_service_fees
   WHERE id = p_fee_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service fee not found or already reversed' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_fee_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_service_fees', p_fee_id,
    'Reversed: cooperative service fee', btrim(p_reason));
  UPDATE public.coop_service_fees
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_fee_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_service_fee(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_service_fee(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_production(
  p_name text,
  p_output_unit text,
  p_output_quantity numeric,
  p_input_deliveries jsonb,
  p_production_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_raw_id uuid; v_finished_id uuid;
  v_item jsonb; v_delivery public.coop_deliveries;
  v_qty numeric; v_consumed numeric; v_amount numeric; v_total numeric := 0;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record production' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR btrim(p_name) = '' OR p_output_unit IS NULL OR btrim(p_output_unit) = ''
     OR p_output_quantity IS NULL OR p_output_quantity <= 0 THEN
    RAISE EXCEPTION 'Name, output unit and positive output quantity are required' USING ERRCODE = '23514';
  END IF;
  IF p_input_deliveries IS NULL OR jsonb_typeof(p_input_deliveries) <> 'array' OR jsonb_array_length(p_input_deliveries) = 0 THEN
    RAISE EXCEPTION 'At least one input delivery is required' USING ERRCODE = '23514';
  END IF;

  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_raw_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '1200';
  SELECT id INTO v_finished_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '1220';

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_input_deliveries) LOOP
    IF v_item->>'delivery_id' IS NULL OR (v_item->>'quantity')::numeric IS NULL
       OR (v_item->>'quantity')::numeric <= 0 THEN
      RAISE EXCEPTION 'Each input needs a delivery_id and positive quantity' USING ERRCODE = '23514';
    END IF;
    v_qty := round((v_item->>'quantity')::numeric, 2);
    SELECT * INTO v_delivery FROM public.coop_deliveries
     WHERE id = (v_item->>'delivery_id')::uuid AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Active delivery not found' USING ERRCODE = 'P0002'; END IF;
    SELECT COALESCE(SUM(i.quantity), 0) INTO v_consumed
      FROM public.coop_production_inputs i
      JOIN public.coop_production_batches b ON b.id = i.batch_id AND b.voided_at IS NULL
     WHERE i.delivery_id = v_delivery.id;
    IF round(v_qty, 2) > round(v_delivery.quantity - v_consumed, 2) THEN
      RAISE EXCEPTION 'Input quantity exceeds remaining delivery quantity (%)', v_delivery.quantity - v_consumed
        USING ERRCODE = '23514';
    END IF;
    v_amount := round(v_qty * v_delivery.unit_price, 2);
    v_total := round(v_total + v_amount, 2);
  END LOOP;

  IF v_total <= 0 THEN RAISE EXCEPTION 'Production cost must be greater than zero' USING ERRCODE = '23514'; END IF;

  v_entry := public.gl_post(
    v_biz, COALESCE(p_production_date, current_date),
    'Production ' || btrim(p_name), 'coop_production_batches', v_id,
    jsonb_build_array(
      jsonb_build_object('account_id', v_finished_id, 'debit', v_total, 'credit', 0),
      jsonb_build_object('account_id', v_raw_id, 'debit', 0, 'credit', v_total)
    ),
    'post:coop_production',
    jsonb_build_object('output_quantity', p_output_quantity, 'output_unit', p_output_unit, 'input_count', jsonb_array_length(p_input_deliveries))
  );

  INSERT INTO public.coop_production_batches
    (id, business_id, name, output_unit, output_quantity, total_cost, unit_cost,
     production_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, btrim(p_name), btrim(p_output_unit), p_output_quantity, v_total,
     round(v_total / p_output_quantity, 6), COALESCE(p_production_date, current_date), p_note, v_entry, auth.uid());

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_input_deliveries) LOOP
    v_qty := round((v_item->>'quantity')::numeric, 2);
    SELECT * INTO v_delivery FROM public.coop_deliveries WHERE id = (v_item->>'delivery_id')::uuid;
    INSERT INTO public.coop_production_inputs (business_id, batch_id, delivery_id, quantity, unit_price, amount)
    VALUES (v_biz, v_id, v_delivery.id, v_qty, v_delivery.unit_price, round(v_qty * v_delivery.unit_price, 2));
  END LOOP;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_production(text, text, numeric, jsonb, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_production(text, text, numeric, jsonb, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_production(p_batch_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_production_batches;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse production' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_production_batches
   WHERE id = p_batch_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Production batch not found or already reversed' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.coop_finished_sales WHERE batch_id = p_batch_id AND voided_at IS NULL) THEN
    RAISE EXCEPTION 'Reverse the sales on this batch first' USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_batch_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_production_batches', p_batch_id,
    'Reversed: cooperative production batch', btrim(p_reason));
  DELETE FROM public.coop_production_inputs WHERE batch_id = p_batch_id;
  UPDATE public.coop_production_batches
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_batch_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_production(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_production(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_sell_finished(
  p_batch_id uuid,
  p_quantity numeric,
  p_unit_price numeric,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_reference_no text DEFAULT NULL,
  p_sale_date date DEFAULT current_date,
  p_note text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_batch public.coop_production_batches;
  v_id uuid := gen_random_uuid(); v_entry uuid;
  v_amount numeric; v_cost numeric; v_cost_remaining numeric;
  v_cash_code text; v_cash_id uuid; v_finished_id uuid; v_sales_id uuid;
  v_lines jsonb;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can sell finished goods' USING ERRCODE = '42501';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_unit_price IS NULL OR p_unit_price <= 0 THEN
    RAISE EXCEPTION 'Positive quantity and unit price are required' USING ERRCODE = '23514';
  END IF;
  IF p_payment_method = 'credit' THEN
    RAISE EXCEPTION 'Credit sales are not allowed' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_batch FROM public.coop_production_batches
   WHERE id = p_batch_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active production batch not found' USING ERRCODE = 'P0002'; END IF;
  IF round(p_quantity, 2) > round(v_batch.output_quantity - v_batch.quantity_sold, 2) THEN
    RAISE EXCEPTION 'Sale exceeds remaining finished stock (%)', v_batch.output_quantity - v_batch.quantity_sold
      USING ERRCODE = '23514';
  END IF;

  v_amount := round(p_quantity * p_unit_price, 2);
  v_cost := round(p_quantity * v_batch.unit_cost, 2);
  SELECT COALESCE(SUM(s.cost_amount), 0) INTO v_cost_remaining
    FROM public.coop_finished_sales s WHERE s.batch_id = p_batch_id AND s.voided_at IS NULL;
  v_cost := LEAST(v_cost, round(v_batch.total_cost - v_cost_remaining, 2));

  v_cash_code := CASE p_payment_method WHEN 'cash' THEN '1000' WHEN 'bank' THEN '1010' ELSE '1020' END;
  PERFORM public.gl_ensure_accounts(v_biz);
  PERFORM public.gl_ensure_coop_accounts(v_biz);
  SELECT id INTO v_cash_id FROM public.gl_accounts WHERE business_id = v_biz AND code = v_cash_code;
  SELECT id INTO v_finished_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '1220';
  SELECT id INTO v_sales_id FROM public.gl_accounts WHERE business_id = v_biz AND code = '4200';

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_cash_id, 'debit', v_amount, 'credit', 0),
    jsonb_build_object('account_id', v_finished_id, 'debit', 0, 'credit', v_cost)
  );
  IF v_amount > v_cost THEN
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_sales_id, 'debit', 0, 'credit', round(v_amount - v_cost, 2))
    );
  ELSIF v_cost > v_amount THEN
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_id', v_sales_id, 'debit', round(v_cost - v_amount, 2), 'credit', 0)
    );
  END IF;

  v_entry := public.gl_post(
    v_biz, COALESCE(p_sale_date, current_date), 'Finished goods sale — ' || v_batch.name,
    'coop_finished_sales', v_id, v_lines,
    'post:coop_finished_sale',
    jsonb_build_object('batch_id', p_batch_id, 'quantity', p_quantity, 'unit_price', p_unit_price,
      'cost_amount', v_cost, 'payment_method', p_payment_method)
  );

  INSERT INTO public.coop_finished_sales
    (id, business_id, batch_id, quantity, unit_price, amount, cost_amount,
     payment_method, reference_no, sale_date, note, entry_id, created_by)
  VALUES
    (v_id, v_biz, p_batch_id, p_quantity, p_unit_price, v_amount, v_cost,
     p_payment_method, NULLIF(btrim(COALESCE(p_reference_no, '')), ''),
     COALESCE(p_sale_date, current_date), p_note, v_entry, auth.uid());

  UPDATE public.coop_production_batches
     SET quantity_sold = round(quantity_sold + p_quantity, 2)
   WHERE id = p_batch_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_sell_finished(uuid, numeric, numeric, public.payment_method, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_sell_finished(uuid, numeric, numeric, public.payment_method, text, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_finished_sale(p_sale_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_finished_sales;
  v_entry uuid;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse finished goods sales' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_finished_sales
   WHERE id = p_sale_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Finished goods sale not found or already reversed' USING ERRCODE = 'P0002'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_sale_id::text, 0));
  v_entry := private.gl_reverse_internal(v_biz, 'coop_finished_sales', p_sale_id,
    'Reversed: cooperative finished goods sale', btrim(p_reason));
  UPDATE public.coop_production_batches
     SET quantity_sold = round(quantity_sold - v_row.quantity, 2)
   WHERE id = v_row.batch_id;
  UPDATE public.coop_finished_sales
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_sale_id;
  RETURN v_entry;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_finished_sale(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_finished_sale(uuid, text) TO authenticated;

INSERT INTO public.accounting_rule_registry (rule_id, version, org_type, description)
VALUES
  ('post:coop_service_fee', 'rules-2026-12-01', 'cooperative', 'Service fee: Dr cash or 2500 produce payable, Cr 4100 member service fees'),
  ('post:coop_production', 'rules-2026-12-01', 'cooperative', 'Production batch: Dr 1220 finished cooperative products, Cr 1200 raw produce stock'),
  ('post:coop_finished_sale', 'rules-2026-12-01', 'cooperative', 'Finished goods sale: Dr cash, Cr 1220 finished stock, margin or loss on 4200')
ON CONFLICT (rule_id) DO NOTHING;
