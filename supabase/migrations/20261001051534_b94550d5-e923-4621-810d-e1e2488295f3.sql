CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- Organisation type of the row's own organisation. Lives outside the exposed API.
CREATE OR REPLACE FUNCTION private.org_type_of(_business_id uuid)
RETURNS public.org_type LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT org_type FROM public.businesses WHERE id = _business_id
$$;
REVOKE ALL ON FUNCTION private.org_type_of(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.org_type_of(uuid) TO authenticated, service_role;

-- Blocks writes for the wrong organisation type, including writes made by internal functions.
CREATE OR REPLACE FUNCTION private.tg_require_org_type()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF private.org_type_of(NEW.business_id)::text <> TG_ARGV[0] THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('batch_adjustments','business'),('beverages','business'),('buffet_plate_items','business'),
    ('buffet_reconciliations','business'),('buffet_session_items','business'),('buffet_sessions','business'),
    ('buffet_waste_events','business'),('categories','business'),('customer_debts','business'),
    ('customer_payments','business'),('customers','business'),('day_closings','business'),
    ('ingredient_consumption','business'),('internal_transfers','business'),('inventory_purchases','business'),
    ('production_batches','business'),('production_records','business'),('products','business'),
    ('recipe_ingredients','business'),('recipes','business'),('restaurant_sales','business'),
    ('sale_batch_allocations','business'),('sale_lines','business'),('sales','business'),
    ('serving_sizes','business'),('stock_adjustments','business'),('subscription_collections','business'),
    ('subscriptions','business'),
    ('students','school'),('student_fees','school'),('student_payments','school'),('school_suppliers','school'),
    ('school_purchases','school'),('school_purchase_payments','school'),('school_budgets','school'),
    ('construction_activity','construction'),('construction_attendance','construction'),
    ('construction_evidence','construction'),('construction_expenses','construction'),
    ('construction_material_usage','construction'),('construction_materials','construction'),
    ('construction_projects','construction'),('construction_purchases','construction'),
    ('construction_stages','construction'),('construction_supplier_payments','construction'),
    ('construction_suppliers','construction'),('construction_workers','construction')
  ) AS t(tbl, org) LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Org type gate" ON public.%I', r.tbl);
    EXECUTE format(
      'CREATE POLICY "Org type gate" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.org_type_of(business_id) = %L::public.org_type) WITH CHECK (private.org_type_of(business_id) = %L::public.org_type)',
      r.tbl, r.org, r.org);
    EXECUTE format('DROP TRIGGER IF EXISTS org_type_gate ON public.%I', r.tbl);
    EXECUTE format(
      'CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(%L)',
      r.tbl, r.org);
  END LOOP;
END $$;