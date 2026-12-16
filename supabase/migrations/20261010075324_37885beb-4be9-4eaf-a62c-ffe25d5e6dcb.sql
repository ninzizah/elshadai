CREATE OR REPLACE FUNCTION private.can_church(_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(_roles) r WHERE public.has_church_role(r))
$$;
REVOKE ALL ON FUNCTION private.can_church(text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION private.can_church(text[]) TO authenticated;

-- Songs
CREATE TABLE public.church_songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  song_key text CHECK (char_length(song_key) <= 10),
  tempo integer CHECK (tempo BETWEEN 20 AND 300),
  -- {"rw": {"sections":[{"type":"verse","text":"..."}], "order":[0,1,0,1]}, "en": {...}}
  versions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(versions) = 'object' AND octet_length(versions::text) < 200000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX church_songs_biz_idx ON public.church_songs(business_id, title);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.church_songs TO authenticated;
GRANT ALL ON public.church_songs TO service_role;
REVOKE ALL ON public.church_songs FROM anon;
ALTER TABLE public.church_songs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Church reads songs" ON public.church_songs FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Worship leaders add songs" ON public.church_songs FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Worship leaders edit songs" ON public.church_songs FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']))
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Worship leaders delete songs" ON public.church_songs FOR DELETE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Org type gate" ON public.church_songs AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church') WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_songs FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

-- Setlists (on existing services)
ALTER TABLE public.church_services ADD COLUMN setlist_ready boolean NOT NULL DEFAULT false;

CREATE TABLE public.church_setlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.church_services(id) ON DELETE CASCADE,
  song_id uuid NOT NULL REFERENCES public.church_songs(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  language text NOT NULL CHECK (language IN ('en','fr','rw','sw')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX church_setlist_items_service_idx ON public.church_setlist_items(service_id, position);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.church_setlist_items TO authenticated;
GRANT ALL ON public.church_setlist_items TO service_role;
REVOKE ALL ON public.church_setlist_items FROM anon;
ALTER TABLE public.church_setlist_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Church reads setlists" ON public.church_setlist_items FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Worship leaders add setlist songs" ON public.church_setlist_items FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Worship leaders edit setlist songs" ON public.church_setlist_items FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']))
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Worship leaders remove setlist songs" ON public.church_setlist_items FOR DELETE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','choir_leader']));
CREATE POLICY "Org type gate" ON public.church_setlist_items AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church') WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_setlist_items FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

-- Song and service must belong to the same church as the item, and the language version must exist.
CREATE OR REPLACE FUNCTION private.tg_setlist_item_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM church_services WHERE id = NEW.service_id AND business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'Service not found in this church' USING ERRCODE = '42501'; END IF;
  SELECT versions INTO v FROM church_songs WHERE id = NEW.song_id AND business_id = NEW.business_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Song not found in this church' USING ERRCODE = '42501'; END IF;
  IF NOT (v ? NEW.language) THEN RAISE EXCEPTION 'This song has no version in that language'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER setlist_item_check BEFORE INSERT OR UPDATE ON public.church_setlist_items FOR EACH ROW EXECUTE FUNCTION private.tg_setlist_item_check();

-- Only worship leaders may flip setlist_ready (existing service edit rules otherwise unchanged).
CREATE OR REPLACE FUNCTION private.tg_setlist_ready_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.setlist_ready IS DISTINCT FROM OLD.setlist_ready AND auth.uid() IS NOT NULL
     AND NOT private.can_church(array['pastor','choir_leader']) THEN
    RAISE EXCEPTION 'Only the pastor or choir leader can mark a setlist ready' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER setlist_ready_guard BEFORE UPDATE ON public.church_services FOR EACH ROW EXECUTE FUNCTION private.tg_setlist_ready_guard();

-- Worship leaders (choir leader) need to mark ready without general service-edit rights.
CREATE OR REPLACE FUNCTION public.church_set_setlist_ready(_service uuid, _ready boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT private.can_church(array['pastor','choir_leader']) THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  UPDATE church_services SET setlist_ready = _ready WHERE id = _service AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Service not found' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.church_set_setlist_ready(uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.church_set_setlist_ready(uuid, boolean) TO authenticated;

-- Projection: one live state row per church.
CREATE TABLE public.church_projection_state (
  business_id uuid PRIMARY KEY DEFAULT public.current_business_id() REFERENCES public.businesses(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.church_services(id) ON DELETE SET NULL,
  item_id uuid REFERENCES public.church_setlist_items(id) ON DELETE SET NULL,
  step integer NOT NULL DEFAULT 0 CHECK (step >= 0),
  blank boolean NOT NULL DEFAULT true,
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.church_projection_state TO authenticated;
GRANT ALL ON public.church_projection_state TO service_role;
REVOKE ALL ON public.church_projection_state FROM anon;
ALTER TABLE public.church_projection_state ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Church reads projection" ON public.church_projection_state FOR SELECT TO authenticated USING (business_id = public.current_business_id());
CREATE POLICY "Operators start projection" ON public.church_projection_state FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']));
CREATE POLICY "Operators control projection" ON public.church_projection_state FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']))
  WITH CHECK (business_id = public.current_business_id() AND private.can_church(array['pastor','projection_operator']));
CREATE POLICY "Org type gate" ON public.church_projection_state AS RESTRICTIVE FOR ALL TO authenticated
  USING (private.org_type_of(business_id)::text = 'church') WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_projection_state FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE OR REPLACE FUNCTION private.tg_projection_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.service_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM church_services WHERE id = NEW.service_id AND business_id = NEW.business_id AND setlist_ready) THEN
    RAISE EXCEPTION 'Setlist not ready or not in this church' USING ERRCODE = '42501'; END IF;
  IF NEW.item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM church_setlist_items WHERE id = NEW.item_id AND business_id = NEW.business_id AND service_id = NEW.service_id) THEN
    RAISE EXCEPTION 'Song not in this setlist' USING ERRCODE = '42501'; END IF;
  NEW.updated_by := auth.uid(); NEW.updated_at := now();
  IF TG_OP = 'UPDATE' THEN NEW.business_id := OLD.business_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER projection_check BEFORE INSERT OR UPDATE ON public.church_projection_state FOR EACH ROW EXECUTE FUNCTION private.tg_projection_check();

ALTER PUBLICATION supabase_realtime ADD TABLE public.church_projection_state;

-- Audit song and setlist changes
CREATE OR REPLACE FUNCTION private.tg_church_worship_audit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM write_audit(OLD.business_id, TG_TABLE_NAME, OLD.id, 'deleted', to_jsonb(OLD), NULL, NULL); RETURN OLD;
  END IF;
  PERFORM write_audit(NEW.business_id, TG_TABLE_NAME, NEW.id, lower(TG_OP), CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW), NULL);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.tg_church_worship_audit() FROM public, anon, authenticated;
CREATE TRIGGER church_songs_audit AFTER INSERT OR UPDATE OR DELETE ON public.church_songs FOR EACH ROW EXECUTE FUNCTION private.tg_church_worship_audit();
CREATE TRIGGER church_setlist_items_audit AFTER INSERT OR UPDATE OR DELETE ON public.church_setlist_items FOR EACH ROW EXECUTE FUNCTION private.tg_church_worship_audit();