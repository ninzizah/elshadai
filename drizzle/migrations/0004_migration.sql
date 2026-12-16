-- Projector Presentation Studio: idle screen, custom text, per-church display appearance.
ALTER TABLE public.church_projection_state
  ADD COLUMN idle_mode text NOT NULL DEFAULT 'welcome' CHECK (idle_mode IN ('welcome','black')),
  ADD COLUMN custom_title text CHECK (char_length(custom_title) <= 120),
  ADD COLUMN custom_text text CHECK (char_length(custom_text) <= 1500);

CREATE TABLE public.church_presentation_settings (
  business_id uuid PRIMARY KEY DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE CASCADE,
  font text NOT NULL DEFAULT 'sans' CHECK (font IN ('sans','serif','classic','system')),
  text_size text NOT NULL DEFAULT 'md' CHECK (text_size IN ('sm','md','lg','xl')),
  text_align text NOT NULL DEFAULT 'center' CHECK (text_align IN ('left','center','right')),
  text_color text NOT NULL DEFAULT 'white' CHECK (text_color IN ('white','ivory','gold','black')),
  bg_kind text NOT NULL DEFAULT 'solid' CHECK (bg_kind IN ('solid','scenic','custom')),
  bg_value text NOT NULL DEFAULT 'black',
  transition text NOT NULL DEFAULT 'fade' CHECK (transition IN ('fade','cut','none')),
  welcome_message text CHECK (char_length(welcome_message) <= 200),
  welcome_verse text CHECK (char_length(welcome_verse) <= 400),
  show_date boolean NOT NULL DEFAULT true,
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bg_allowed CHECK (
    (bg_kind = 'solid' AND bg_value IN ('black','forest','navy','burgundy','ivory'))
    OR (bg_kind = 'scenic' AND bg_value IN ('mountains','sunrise','water','field'))
    OR (bg_kind = 'custom' AND bg_value LIKE business_id::text || '/%')
  ),
  -- Readability: dark text only on the light solid; light text never on the light solid.
  CONSTRAINT readable_contrast CHECK (
    (text_color = 'black') = (bg_kind = 'solid' AND bg_value = 'ivory')
  )
);
GRANT SELECT, INSERT, UPDATE ON public.church_presentation_settings TO authenticated;
GRANT ALL ON public.church_presentation_settings TO service_role;
REVOKE ALL ON public.church_presentation_settings FROM anon;
ALTER TABLE public.church_presentation_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Church reads presentation" ON public.church_presentation_settings FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Operators create presentation" ON public.church_presentation_settings FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']));
CREATE POLICY "Operators update presentation" ON public.church_presentation_settings FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']))
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']));
CREATE POLICY "Org type gate" ON public.church_presentation_settings AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church') WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_presentation_settings FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE OR REPLACE FUNCTION private.tg_presentation_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_by := auth.uid(); NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN NEW.business_id := OLD.business_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER presentation_stamp BEFORE INSERT OR UPDATE ON public.church_presentation_settings FOR EACH ROW EXECUTE FUNCTION private.tg_presentation_stamp();
ALTER PUBLICATION supabase_realtime ADD TABLE public.church_presentation_settings;

-- Staff cannot read businesses; give church members their own church name for the welcome screen.
CREATE OR REPLACE FUNCTION public.church_display_name()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT name FROM businesses WHERE id = public.current_business_id() AND org_type::text = 'church'
$$;
REVOKE ALL ON FUNCTION public.church_display_name() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.church_display_name() TO authenticated;

-- Custom projector backgrounds: readable by the church's own members; writes only via the validated server function.
CREATE POLICY "Church members read backgrounds" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'church-backgrounds' AND (storage.foldername(name))[1] = public.current_business_id()::text);