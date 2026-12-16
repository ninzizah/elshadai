CREATE TABLE public.church_branding (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  preset text NOT NULL DEFAULT 'forest' CHECK (preset IN ('forest','olive','sea')),
  accent text NOT NULL DEFAULT 'gold' CHECK (accent IN ('gold','bronze','sage','burgundy','slate')),
  logo_path text CHECK (logo_path IS NULL OR logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.church_branding TO authenticated;
GRANT ALL ON public.church_branding TO service_role;
ALTER TABLE public.church_branding ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Org type gate" ON public.church_branding AS RESTRICTIVE FOR ALL TO authenticated
  USING ((private.org_type_of(business_id))::text = 'church') WITH CHECK ((private.org_type_of(business_id))::text = 'church');
CREATE POLICY "Church reads branding" ON public.church_branding FOR SELECT TO authenticated USING (business_id = current_business_id());
CREATE POLICY "Pastor adds branding" ON public.church_branding FOR INSERT TO authenticated WITH CHECK (business_id = current_business_id() AND private.can_church(ARRAY['pastor']));
CREATE POLICY "Pastor edits branding" ON public.church_branding FOR UPDATE TO authenticated USING (business_id = current_business_id() AND private.can_church(ARRAY['pastor'])) WITH CHECK (business_id = current_business_id() AND private.can_church(ARRAY['pastor']));
CREATE POLICY "Pastor deletes branding" ON public.church_branding FOR DELETE TO authenticated USING (business_id = current_business_id() AND private.can_church(ARRAY['pastor']));
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_branding FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS theme_mode text NOT NULL DEFAULT 'light' CHECK (theme_mode IN ('light','dark','system')),
  ADD COLUMN IF NOT EXISTS large_text boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reduced_motion boolean NOT NULL DEFAULT false;

CREATE POLICY "Church members read logos" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'church-logos' AND (storage.foldername(name))[1] = current_business_id()::text);
CREATE POLICY "Pastor uploads logo" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'church-logos' AND (storage.foldername(name))[1] = current_business_id()::text AND private.can_church(ARRAY['pastor']));
CREATE POLICY "Pastor updates logo" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'church-logos' AND (storage.foldername(name))[1] = current_business_id()::text AND private.can_church(ARRAY['pastor']));
CREATE POLICY "Pastor deletes logo" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'church-logos' AND (storage.foldername(name))[1] = current_business_id()::text AND private.can_church(ARRAY['pastor']));