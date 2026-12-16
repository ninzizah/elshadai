-- C3: audit history can only be written by trusted database code.
REVOKE EXECUTE ON FUNCTION public.write_audit(uuid, text, uuid, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.write_audit(p_business_id uuid, p_entity_type text, p_entity_id uuid, p_action text, p_before jsonb, p_after jsonb, p_reason text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.audit_log (business_id, actor_id, actor_name, entity_type, entity_id, action, before_data, after_data, reason)
  VALUES (COALESCE(public.current_business_id(), p_business_id), auth.uid(), public.current_actor_name(), p_entity_type, p_entity_id, p_action, p_before, p_after, p_reason);
$$;
REVOKE EXECUTE ON FUNCTION public.write_audit(uuid, text, uuid, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS audit_member_insert ON public.audit_log;
DROP POLICY IF EXISTS "Business owner writes activity" ON public.activity_log;

-- Activity feed entries the screens used to write are now written by the database.
CREATE OR REPLACE FUNCTION private.tg_activity_products()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF; -- trusted functions log for themselves
  IF TG_OP = 'INSERT' THEN
    INSERT INTO activity_log (business_id, kind, description, meta) VALUES (NEW.business_id, 'product_added', 'Added product: ' || NEW.name, jsonb_build_object('product_id', NEW.id));
  ELSIF (to_jsonb(NEW) - 'quantity' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'quantity' - 'updated_at') THEN
    INSERT INTO activity_log (business_id, kind, description, meta) VALUES (NEW.business_id, 'product_updated', 'Updated product: ' || NEW.name, jsonb_build_object('product_id', NEW.id));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activity_products AFTER INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION private.tg_activity_products();

CREATE OR REPLACE FUNCTION private.tg_activity_expenses()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF current_user <> 'authenticated' THEN RETURN NEW; END IF;
  INSERT INTO activity_log (business_id, kind, description, meta)
  VALUES (NEW.business_id, 'expense', COALESCE(NEW.category_name, 'Expense') || ': ' || NEW.amount::text, jsonb_build_object('expense_id', NEW.id));
  RETURN NEW;
END $$;
CREATE TRIGGER activity_expenses AFTER INSERT ON public.expenses FOR EACH ROW EXECUTE FUNCTION private.tg_activity_expenses();

-- C1/C2: posted money and stock records change only through the recording/correction functions.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales','sale_lines','sale_items','restaurant_sales','customer_payments','customer_debts',
    'inventory_purchases','inventory_purchase_items','stock_adjustments','subscription_collections','production_records',
    'production_batches','batch_adjustments','buffet_reconciliations','buffet_session_items'] LOOP
    EXECUTE format('CREATE POLICY "Recorded via functions only" ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false)', t);
    EXECUTE format('CREATE POLICY "No direct edits" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (false)', t);
    EXECUTE format('CREATE POLICY "No direct deletes" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (false)', t);
  END LOOP;
  -- Screens add these directly, but nobody edits or deletes them afterwards.
  FOREACH t IN ARRAY ARRAY['expenses','day_closings'] LOOP
    EXECUTE format('CREATE POLICY "No direct edits" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (false)', t);
    EXECUTE format('CREATE POLICY "No direct deletes" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (false)', t);
  END LOOP;
  -- Master data: anyone in the organisation may add, only owners/managers change or remove.
  FOREACH t IN ARRAY ARRAY['products','categories','customers','subscriptions','expense_categories','buffet_sessions'] LOOP
    EXECUTE format('CREATE POLICY "Managers edit" ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.is_manager())', t);
    EXECUTE format('CREATE POLICY "Managers delete" ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.is_manager())', t);
  END LOOP;
END $$;

-- C6: older rules written for every role now apply to signed-in users only; anonymous visitors get no table access.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND roles = '{public}' LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I TO authenticated', r.policyname, r.tablename);
  END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;

-- C4: no database function is callable without signing in. Signed-in access is kept exactly as before.
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, has_function_privilege('authenticated', p.oid, 'execute') AS auth_ok
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' LOOP
    IF f.auth_ok AND f.sig::text NOT LIKE 'write_audit(%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig); END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.sig);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

-- S2: school purchases may only name this school's own supplier.
CREATE OR REPLACE FUNCTION private.tg_school_purchase_supplier_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.supplier_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM school_suppliers WHERE id = NEW.supplier_id AND business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'Supplier not found' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER supplier_scope BEFORE INSERT OR UPDATE ON public.school_purchases FOR EACH ROW EXECUTE FUNCTION private.tg_school_purchase_supplier_scope();

CREATE OR REPLACE FUNCTION private.tg_buffet_session_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM departments WHERE id = NEW.department_id AND business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'Department not found' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER department_scope BEFORE INSERT OR UPDATE ON public.buffet_sessions FOR EACH ROW EXECUTE FUNCTION private.tg_buffet_session_scope();