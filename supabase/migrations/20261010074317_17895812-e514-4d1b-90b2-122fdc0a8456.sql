CREATE TABLE public.church_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE CASCADE,
  service_date date NOT NULL,
  service_type text NOT NULL DEFAULT 'sunday' CHECK (service_type IN ('sunday','midweek','prayer','youth','special','other')),
  title text CHECK (char_length(title) <= 120),
  notes text CHECK (char_length(notes) <= 1000),
  adults integer CHECK (adults >= 0 AND adults <= 100000),
  children integer CHECK (children >= 0 AND children <= 100000),
  attendance_total integer CHECK (attendance_total >= 0 AND attendance_total <= 200000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX church_services_biz_date_idx ON public.church_services(business_id, service_date DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.church_services TO authenticated;
GRANT ALL ON public.church_services TO service_role;
REVOKE ALL ON public.church_services FROM anon;
ALTER TABLE public.church_services ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Church members read services" ON public.church_services
  FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Pastor or secretary add services" ON public.church_services
  FOR INSERT TO authenticated WITH CHECK (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
CREATE POLICY "Pastor or secretary edit services" ON public.church_services
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')))
  WITH CHECK (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
CREATE POLICY "Pastor deletes services" ON public.church_services
  FOR DELETE TO authenticated USING (business_id = public.current_business_id() AND public.has_church_role('pastor'));
CREATE POLICY "Org type gate" ON public.church_services AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church')
  WITH CHECK (private.org_type_of(business_id)::text = 'church');

CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_services
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

-- Total is always adults + children when either is given; creator and church cannot be changed afterwards.
CREATE OR REPLACE FUNCTION private.tg_church_service_fill()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.adults IS NOT NULL OR NEW.children IS NOT NULL THEN
    NEW.attendance_total := coalesce(NEW.adults,0) + coalesce(NEW.children,0);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.business_id := OLD.business_id; NEW.created_by := OLD.created_by; NEW.created_at := OLD.created_at;
  ELSE
    NEW.created_by := auth.uid();
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER church_service_fill BEFORE INSERT OR UPDATE ON public.church_services
  FOR EACH ROW EXECUTE FUNCTION private.tg_church_service_fill();

CREATE OR REPLACE FUNCTION private.tg_church_service_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM write_audit(OLD.business_id, 'church_service', OLD.id, 'deleted', to_jsonb(OLD), NULL, NULL); RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM write_audit(NEW.business_id, 'church_service', NEW.id, 'updated', to_jsonb(OLD), to_jsonb(NEW), NULL);
  ELSE
    PERFORM write_audit(NEW.business_id, 'church_service', NEW.id, 'created', NULL, to_jsonb(NEW), NULL);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.tg_church_service_audit() FROM public, anon, authenticated;
CREATE TRIGGER church_service_audit AFTER INSERT OR UPDATE OR DELETE ON public.church_services
  FOR EACH ROW EXECUTE FUNCTION private.tg_church_service_audit();