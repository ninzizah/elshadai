
-- 1. Enums
CREATE TYPE public.business_type AS ENUM ('retail_shop','restaurant','bakery','canteen','pharmacy','grocery','hardware','salon','other');
CREATE TYPE public.staff_role AS ENUM ('owner','manager','cashier','bakery_staff','kitchen_staff','canteen_staff','general_staff');
CREATE TYPE public.payment_method AS ENUM ('cash','mtn_momo','airtel_money','bank','credit');

ALTER TYPE public.activity_kind ADD VALUE IF NOT EXISTS 'production';
ALTER TYPE public.activity_kind ADD VALUE IF NOT EXISTS 'transfer';
ALTER TYPE public.activity_kind ADD VALUE IF NOT EXISTS 'staff';
ALTER TYPE public.activity_kind ADD VALUE IF NOT EXISTS 'day_close';

ALTER TABLE public.businesses ADD COLUMN IF NOT EXISTS business_types public.business_type[] NOT NULL DEFAULT '{}';

-- 2. Departments
CREATE TABLE public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind public.business_type NOT NULL DEFAULT 'other',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments TO authenticated;
GRANT ALL ON public.departments TO service_role;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

-- 3. Staff profiles
CREATE TABLE public.staff_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  role public.staff_role NOT NULL DEFAULT 'cashier',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, business_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_profiles TO authenticated;
GRANT ALL ON public.staff_profiles TO service_role;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

-- 4. Membership helpers (security definer, no recursion)
CREATE OR REPLACE FUNCTION public.staff_business_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT business_id FROM public.staff_profiles
   WHERE user_id = auth.uid() AND is_active LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT id FROM public.businesses WHERE owner_id = auth.uid() LIMIT 1),
    (SELECT business_id FROM public.staff_profiles WHERE user_id = auth.uid() AND is_active LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS public.staff_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.businesses WHERE owner_id = auth.uid()) THEN 'owner'::public.staff_role
    ELSE (SELECT role FROM public.staff_profiles WHERE user_id = auth.uid() AND is_active LIMIT 1)
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.current_staff_role() IN ('owner','manager');
$$;

CREATE POLICY departments_member_read ON public.departments FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY departments_manager_write ON public.departments FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

CREATE POLICY staff_self_read ON public.staff_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR business_id = public.current_business_id());
CREATE POLICY staff_manager_write ON public.staff_profiles FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_manager())
  WITH CHECK (business_id = public.current_business_id() AND public.is_manager());

CREATE TRIGGER departments_set_updated_at BEFORE UPDATE ON public.departments
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE TRIGGER staff_profiles_set_updated_at BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 5. Department / staff stamps on existing tables
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS staff_id UUID;
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS payment_method public.payment_method NOT NULL DEFAULT 'cash';
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS staff_id UUID;
ALTER TABLE public.inventory_purchases ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.inventory_purchases ADD COLUMN IF NOT EXISTS staff_id UUID;
ALTER TABLE public.stock_adjustments ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;
ALTER TABLE public.stock_adjustments ADD COLUMN IF NOT EXISTS staff_id UUID;

-- 6. Production
CREATE TABLE public.production_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  produced NUMERIC NOT NULL DEFAULT 0,
  wasted NUMERIC NOT NULL DEFAULT 0,
  given_away NUMERIC NOT NULL DEFAULT 0,
  production_date DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  staff_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_records TO authenticated;
GRANT ALL ON public.production_records TO service_role;
ALTER TABLE public.production_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY production_member_all ON public.production_records FOR ALL TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER production_set_updated_at BEFORE UPDATE ON public.production_records
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 7. Internal transfers
CREATE TABLE public.internal_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  from_department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  to_department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  quantity NUMERIC NOT NULL,
  note TEXT,
  staff_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.internal_transfers TO authenticated;
GRANT ALL ON public.internal_transfers TO service_role;
ALTER TABLE public.internal_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY transfers_member_read ON public.internal_transfers FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY transfers_member_insert ON public.internal_transfers FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id());

-- 8. Day closings
CREATE TABLE public.day_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  close_date DATE NOT NULL DEFAULT CURRENT_DATE,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT,
  staff_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.day_closings TO authenticated;
GRANT ALL ON public.day_closings TO service_role;
ALTER TABLE public.day_closings ENABLE ROW LEVEL SECURITY;
CREATE POLICY closings_member_all ON public.day_closings FOR ALL TO authenticated
  USING (business_id = public.current_business_id())
  WITH CHECK (business_id = public.current_business_id());
CREATE TRIGGER closings_set_updated_at BEFORE UPDATE ON public.day_closings
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 9. Audit log (append only)
CREATE TABLE public.audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_id UUID,
  actor_name TEXT,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_member_read ON public.audit_log FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
CREATE POLICY audit_member_insert ON public.audit_log FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND actor_id = auth.uid());
