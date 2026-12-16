
-- 1. Roles
CREATE TYPE public.app_role AS ENUM ('admin', 'owner');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

CREATE POLICY "Users can view their own roles"
  ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

-- 2. Products.is_active
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- 3. Businesses status + last activity
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS last_active_at timestamptz;

-- Auto-grant 'owner' role on business creation
CREATE OR REPLACE FUNCTION public.grant_owner_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.owner_id, 'owner')
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_business_created_grant_owner ON public.businesses;
CREATE TRIGGER on_business_created_grant_owner
  AFTER INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.grant_owner_role();

-- Backfill owner roles for existing businesses
INSERT INTO public.user_roles (user_id, role)
SELECT owner_id, 'owner' FROM public.businesses
ON CONFLICT (user_id, role) DO NOTHING;

-- 4. Update last_active_at from activity_log
CREATE OR REPLACE FUNCTION public.bump_business_last_active()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.businesses SET last_active_at = NEW.created_at WHERE id = NEW.business_id;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_activity_log_bump ON public.activity_log;
CREATE TRIGGER on_activity_log_bump
  AFTER INSERT ON public.activity_log
  FOR EACH ROW EXECUTE FUNCTION public.bump_business_last_active();

-- 5. Admin actions audit
CREATE TABLE public.admin_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  kind text NOT NULL,
  note text,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.admin_actions TO authenticated;
GRANT ALL ON public.admin_actions TO service_role;
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view admin actions"
  ON public.admin_actions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert admin actions"
  ON public.admin_actions FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND admin_id = auth.uid());

-- 6. Admin cross-tenant SELECT on core tables (additive; owner policies preserved)
CREATE POLICY "Admins can view all businesses"
  ON public.businesses FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update businesses"
  ON public.businesses FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all products"
  ON public.products FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all sales"
  ON public.sales FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all sale_items"
  ON public.sale_items FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all expenses"
  ON public.expenses FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can view all activity"
  ON public.activity_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- 7. Overview stats view (admin-consumed)
CREATE OR REPLACE VIEW public.admin_overview_stats AS
SELECT
  (SELECT count(*) FROM auth.users) AS total_users,
  (SELECT count(*) FROM public.businesses) AS total_businesses,
  (SELECT count(*) FROM public.businesses WHERE status = 'active') AS active_businesses,
  (SELECT count(*) FROM public.businesses WHERE status = 'suspended') AS suspended_businesses,
  (SELECT count(*) FROM public.businesses WHERE last_active_at > now() - interval '30 days') AS active_last_30d,
  (SELECT count(*) FROM public.products) AS total_products,
  (SELECT count(*) FROM public.sales) AS total_sales,
  (SELECT coalesce(sum(total),0) FROM public.sales) AS total_revenue,
  (SELECT count(*) FROM public.businesses WHERE created_at > now() - interval '7 days') AS new_businesses_7d,
  (SELECT count(*) FROM public.businesses WHERE created_at > now() - interval '30 days') AS new_businesses_30d;

GRANT SELECT ON public.admin_overview_stats TO authenticated;
