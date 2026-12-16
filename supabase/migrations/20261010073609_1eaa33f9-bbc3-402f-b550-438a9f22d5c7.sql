ALTER TYPE public.org_type ADD VALUE IF NOT EXISTS 'church';
ALTER TYPE public.business_type ADD VALUE IF NOT EXISTS 'church';

CREATE TABLE public.church_user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('pastor','secretary','choir_leader','preacher','projection_operator')),
  assigned_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, user_id, role)
);
CREATE INDEX church_user_roles_user_idx ON public.church_user_roles(user_id);

GRANT SELECT ON public.church_user_roles TO authenticated;
GRANT ALL ON public.church_user_roles TO service_role;
ALTER TABLE public.church_user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read own church roles" ON public.church_user_roles
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Org type gate" ON public.church_user_roles AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church')
  WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_user_roles
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE OR REPLACE FUNCTION public.has_church_role(_role text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT private.org_type_of(public.current_business_id())::text = 'church' AND (
    (_role = 'pastor' AND EXISTS (SELECT 1 FROM businesses WHERE id = public.current_business_id() AND owner_id = auth.uid()))
    OR EXISTS (SELECT 1 FROM church_user_roles WHERE business_id = public.current_business_id() AND user_id = auth.uid() AND role = _role)
  )
$$;

CREATE OR REPLACE FUNCTION public.my_church_roles()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(DISTINCT r), '{}') FROM (
    SELECT 'pastor' r FROM businesses
      WHERE id = public.current_business_id() AND owner_id = auth.uid() AND org_type::text = 'church'
    UNION
    SELECT role FROM church_user_roles WHERE business_id = public.current_business_id() AND user_id = auth.uid()
  ) x
$$;

CREATE OR REPLACE FUNCTION public.church_set_role(_user uuid, _role text, _grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b uuid := public.current_business_id(); v uuid;
BEGIN
  IF b IS NULL OR private.org_type_of(b)::text <> 'church' THEN RAISE EXCEPTION 'Not a church' USING ERRCODE = '42501'; END IF;
  IF NOT public.has_church_role('pastor') THEN RAISE EXCEPTION 'Only the pastor can change church roles' USING ERRCODE = '42501'; END IF;
  IF _role NOT IN ('pastor','secretary','choir_leader','preacher','projection_operator') THEN RAISE EXCEPTION 'Unknown role'; END IF;
  IF NOT EXISTS (SELECT 1 FROM staff_profiles WHERE business_id = b AND user_id = _user AND is_active)
     AND NOT EXISTS (SELECT 1 FROM businesses WHERE id = b AND owner_id = _user) THEN
    RAISE EXCEPTION 'This person is not a member of your church' USING ERRCODE = '42501';
  END IF;
  IF _grant THEN
    INSERT INTO church_user_roles(business_id, user_id, role, assigned_by) VALUES (b, _user, _role, auth.uid())
      ON CONFLICT (business_id, user_id, role) DO NOTHING RETURNING id INTO v;
    IF v IS NOT NULL THEN PERFORM write_audit(b, 'church_role', v, 'granted', NULL, jsonb_build_object('user', _user, 'role', _role), NULL); END IF;
  ELSE
    DELETE FROM church_user_roles WHERE business_id = b AND user_id = _user AND role = _role RETURNING id INTO v;
    IF v IS NOT NULL THEN PERFORM write_audit(b, 'church_role', v, 'removed', jsonb_build_object('user', _user, 'role', _role), NULL, NULL); END IF;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.has_church_role(text) FROM public, anon;
REVOKE ALL ON FUNCTION public.my_church_roles() FROM public, anon;
REVOKE ALL ON FUNCTION public.church_set_role(uuid, text, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_church_role(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_church_roles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_set_role(uuid, text, boolean) TO authenticated;