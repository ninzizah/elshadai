-- Church People & Records: central person identity + members, baptisms, visitors (additive only)

CREATE TABLE public.church_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  person_number text NOT NULL,
  full_name text NOT NULL,
  phone text,
  address text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, person_number)
);
CREATE INDEX church_people_biz_name ON public.church_people (business_id, lower(full_name));

-- Column-level grant: notes is excluded so only the pastor-only function can read it.
GRANT SELECT (id, business_id, person_number, full_name, phone, address, created_by, created_at, updated_at) ON public.church_people TO authenticated;
GRANT ALL ON public.church_people TO service_role;

ALTER TABLE public.church_people ENABLE ROW LEVEL SECURITY;
CREATE POLICY church_people_select ON public.church_people FOR SELECT TO authenticated
  USING (business_id = public.current_business_id()
         AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
-- No INSERT/UPDATE/DELETE policies: writes go through role-checked SECURITY DEFINER functions only.

CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_people
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE TABLE public.church_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  person_id uuid NOT NULL REFERENCES public.church_people(id),
  member_number text NOT NULL,
  membership_date date,
  year_joined int,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','transferred','deceased')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, member_number),
  UNIQUE (business_id, person_id)
);
CREATE INDEX church_members_biz_status ON public.church_members (business_id, status);

GRANT SELECT ON public.church_members TO authenticated;
GRANT ALL ON public.church_members TO service_role;

ALTER TABLE public.church_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY church_members_select ON public.church_members FOR SELECT TO authenticated
  USING (business_id = public.current_business_id()
         AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));

CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_members
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE TABLE public.church_baptisms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  person_id uuid NOT NULL REFERENCES public.church_people(id),
  baptism_number text NOT NULL,
  baptism_date date NOT NULL,
  location text,
  minister text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, baptism_number)
);
CREATE INDEX church_baptisms_biz_date ON public.church_baptisms (business_id, baptism_date);

GRANT SELECT ON public.church_baptisms TO authenticated;
GRANT ALL ON public.church_baptisms TO service_role;

ALTER TABLE public.church_baptisms ENABLE ROW LEVEL SECURITY;
CREATE POLICY church_baptisms_select ON public.church_baptisms FOR SELECT TO authenticated
  USING (business_id = public.current_business_id()
         AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));

CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_baptisms
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

CREATE TABLE public.church_visitors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  person_id uuid NOT NULL REFERENCES public.church_people(id),
  visitor_number text NOT NULL,
  year_first_visited int,
  first_visit_date date,
  invited_by text,
  follow_up_status text NOT NULL DEFAULT 'not_contacted'
    CHECK (follow_up_status IN ('not_contacted','contacted','interested','joined','no_followup')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, visitor_number),
  UNIQUE (business_id, person_id)
);
CREATE INDEX church_visitors_biz_status ON public.church_visitors (business_id, follow_up_status);

GRANT SELECT ON public.church_visitors TO authenticated;
GRANT ALL ON public.church_visitors TO service_role;

ALTER TABLE public.church_visitors ENABLE ROW LEVEL SECURITY;
CREATE POLICY church_visitors_select ON public.church_visitors FOR SELECT TO authenticated
  USING (business_id = public.current_business_id()
         AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));

CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_visitors
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

-- Shared audit trigger: every change lands in audit_log.
CREATE OR REPLACE FUNCTION private.church_records_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  INSERT INTO public.audit_log (business_id, actor_id, actor_name, entity_type, entity_id, action, before_data, after_data)
  VALUES (
    COALESCE(NEW.business_id, OLD.business_id),
    auth.uid(),
    public.current_actor_name(),
    TG_TABLE_NAME,
    COALESCE(NEW.id, OLD.id),
    lower(TG_OP),
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END
  );
  RETURN COALESCE(NEW, OLD);
END
$fn$;

CREATE TRIGGER church_people_audit AFTER INSERT OR UPDATE ON public.church_people
  FOR EACH ROW EXECUTE FUNCTION private.church_records_audit();
CREATE TRIGGER church_members_audit AFTER INSERT OR UPDATE ON public.church_members
  FOR EACH ROW EXECUTE FUNCTION private.church_records_audit();
CREATE TRIGGER church_baptisms_audit AFTER INSERT OR UPDATE ON public.church_baptisms
  FOR EACH ROW EXECUTE FUNCTION private.church_records_audit();
CREATE TRIGGER church_visitors_audit AFTER INSERT OR UPDATE ON public.church_visitors
  FOR EACH ROW EXECUTE FUNCTION private.church_records_audit();

-- Helper: next per-church number for a records table (callers hold the advisory lock).
CREATE OR REPLACE FUNCTION private.church_next_num(p_biz uuid, p_table text, p_prefix text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_col text := CASE p_table
    WHEN 'church_people' THEN 'person_number'
    WHEN 'church_members' THEN 'member_number'
    WHEN 'church_baptisms' THEN 'baptism_number'
    WHEN 'church_visitors' THEN 'visitor_number'
  END;
  v_num text;
BEGIN
  EXECUTE format(
    'SELECT %L || lpad((COALESCE(max((regexp_match(t.%I, ''^%s-(\d+)$''))[1]::int), 0) + 1)::text, 4, ''0'') FROM public.%I t WHERE t.business_id = $1',
    p_prefix, v_col, p_prefix, p_table)
    INTO v_num USING p_biz;
  RETURN v_num;
END
$fn$;

-- Duplicate candidates by name or phone; the user confirms, nothing auto-merges.
CREATE OR REPLACE FUNCTION public.church_find_duplicates(p_full_name text, p_phone text DEFAULT NULL)
RETURNS TABLE (person_id uuid, person_number text, full_name text, phone text, match_reason text)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.person_number, p.full_name, p.phone,
         CASE WHEN p.phone IS NOT NULL AND p_phone IS NOT NULL AND btrim(p.phone) = btrim(p_phone)
              THEN 'phone' ELSE 'name' END
    FROM public.church_people p
   WHERE p.business_id = public.current_business_id()
     AND (lower(btrim(p.full_name)) = lower(btrim(p_full_name))
          OR (p.phone IS NOT NULL AND p_phone IS NOT NULL AND btrim(p.phone) = btrim(p_phone)))
   ORDER BY p.created_at
   LIMIT 10;
END
$fn$;

-- Pastor-only read of private notes.
CREATE OR REPLACE FUNCTION public.church_get_person_notes(p_person_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_notes text;
BEGIN
  IF NOT public.has_church_role('pastor') THEN
    RAISE EXCEPTION 'Only the pastor can read private notes' USING ERRCODE = '42501';
  END IF;
  SELECT p.notes INTO v_notes FROM public.church_people p
   WHERE p.id = p_person_id AND p.business_id = public.current_business_id();
  RETURN v_notes;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_register_member(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_membership_date date DEFAULT NULL,
  p_year_joined int DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_person_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_person uuid := p_person_id;
  v_id uuid;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can register members' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v_biz::text || ':church_people'));
  IF v_person IS NULL THEN
    IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
      RAISE EXCEPTION 'Full name is required' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.church_people (business_id, person_number, full_name, phone, address, notes, created_by)
    VALUES (v_biz, private.church_next_num(v_biz, 'church_people', 'P'), btrim(p_full_name), p_phone, p_address,
            CASE WHEN public.has_church_role('pastor') THEN p_notes END, auth.uid())
    RETURNING id INTO v_person;
  ELSIF NOT EXISTS (SELECT 1 FROM public.church_people p WHERE p.id = v_person AND p.business_id = v_biz) THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.church_members (business_id, person_id, member_number, membership_date, year_joined, created_by)
  VALUES (v_biz, v_person, private.church_next_num(v_biz, 'church_members', 'M'), p_membership_date, p_year_joined, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_update_member(
  p_person_id uuid,
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_membership_date date DEFAULT NULL,
  p_year_joined int DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can update members' USING ERRCODE = '42501';
  END IF;
  IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
    RAISE EXCEPTION 'Full name is required' USING ERRCODE = '23514';
  END IF;
  UPDATE public.church_people
     SET full_name = btrim(p_full_name), phone = p_phone, address = p_address,
         notes = CASE WHEN public.has_church_role('pastor') THEN p_notes ELSE notes END,
         updated_at = now()
   WHERE id = p_person_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.church_members
     SET membership_date = p_membership_date, year_joined = p_year_joined, updated_at = now()
   WHERE person_id = p_person_id AND business_id = public.current_business_id();
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_set_member_status(p_member_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can change member status' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('active','inactive','transferred','deceased') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '23514';
  END IF;
  UPDATE public.church_members SET status = p_status, updated_at = now()
   WHERE id = p_member_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002'; END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_register_baptism(
  p_baptism_date date,
  p_full_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_minister text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_person_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_person uuid := p_person_id;
  v_id uuid;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can register baptisms' USING ERRCODE = '42501';
  END IF;
  IF p_baptism_date IS NULL THEN
    RAISE EXCEPTION 'Baptism date is required' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v_biz::text || ':church_people'));
  IF v_person IS NULL THEN
    IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
      RAISE EXCEPTION 'Full name is required' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.church_people (business_id, person_number, full_name, phone, address, created_by)
    VALUES (v_biz, private.church_next_num(v_biz, 'church_people', 'P'), btrim(p_full_name), p_phone, p_address, auth.uid())
    RETURNING id INTO v_person;
  ELSIF NOT EXISTS (SELECT 1 FROM public.church_people p WHERE p.id = v_person AND p.business_id = v_biz) THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.church_baptisms (business_id, person_id, baptism_number, baptism_date, location, minister, notes, created_by)
  VALUES (v_biz, v_person, private.church_next_num(v_biz, 'church_baptisms', 'B'), p_baptism_date, p_location, p_minister, p_notes, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_update_baptism(
  p_baptism_id uuid,
  p_baptism_date date,
  p_location text DEFAULT NULL,
  p_minister text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can update baptisms' USING ERRCODE = '42501';
  END IF;
  IF p_baptism_date IS NULL THEN
    RAISE EXCEPTION 'Baptism date is required' USING ERRCODE = '23514';
  END IF;
  UPDATE public.church_baptisms
     SET baptism_date = p_baptism_date, location = p_location, minister = p_minister, notes = p_notes, updated_at = now()
   WHERE id = p_baptism_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Baptism record not found' USING ERRCODE = 'P0002'; END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_register_visitor(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_year_first_visited int DEFAULT NULL,
  p_first_visit_date date DEFAULT NULL,
  p_invited_by text DEFAULT NULL,
  p_person_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_person uuid := p_person_id;
  v_id uuid;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can register visitors' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v_biz::text || ':church_people'));
  IF v_person IS NULL THEN
    IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
      RAISE EXCEPTION 'Full name is required' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.church_people (business_id, person_number, full_name, phone, address, created_by)
    VALUES (v_biz, private.church_next_num(v_biz, 'church_people', 'P'), btrim(p_full_name), p_phone, p_address, auth.uid())
    RETURNING id INTO v_person;
  ELSIF NOT EXISTS (SELECT 1 FROM public.church_people p WHERE p.id = v_person AND p.business_id = v_biz) THEN
    RAISE EXCEPTION 'Person not found' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO public.church_visitors (business_id, person_id, visitor_number, year_first_visited, first_visit_date, invited_by, created_by)
  VALUES (v_biz, v_person, private.church_next_num(v_biz, 'church_visitors', 'V'), p_year_first_visited, p_first_visit_date, p_invited_by, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.church_update_visitor(
  p_visitor_id uuid,
  p_year_first_visited int DEFAULT NULL,
  p_first_visit_date date DEFAULT NULL,
  p_invited_by text DEFAULT NULL,
  p_follow_up_status text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can update visitors' USING ERRCODE = '42501';
  END IF;
  IF p_follow_up_status IS NOT NULL AND p_follow_up_status NOT IN ('not_contacted','contacted','interested','joined','no_followup') THEN
    RAISE EXCEPTION 'Invalid follow-up status' USING ERRCODE = '23514';
  END IF;
  UPDATE public.church_visitors
     SET year_first_visited = p_year_first_visited, first_visit_date = p_first_visit_date,
         invited_by = p_invited_by,
         follow_up_status = COALESCE(p_follow_up_status, follow_up_status),
         updated_at = now()
   WHERE id = p_visitor_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Visitor not found' USING ERRCODE = 'P0002'; END IF;
END
$fn$;

-- Convert a newcomer into a member reusing the same person record.
CREATE OR REPLACE FUNCTION public.church_convert_visitor(
  p_visitor_id uuid,
  p_membership_date date DEFAULT NULL,
  p_year_joined int DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_person uuid;
  v_id uuid;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can convert visitors' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(v_biz::text || ':church_people'));
  SELECT person_id INTO v_person FROM public.church_visitors
   WHERE id = p_visitor_id AND business_id = v_biz;
  IF v_person IS NULL THEN RAISE EXCEPTION 'Visitor not found' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.church_members m WHERE m.person_id = v_person AND m.business_id = v_biz) THEN
    RAISE EXCEPTION 'This person is already a member' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.church_members (business_id, person_id, member_number, membership_date, year_joined, created_by)
  VALUES (v_biz, v_person, private.church_next_num(v_biz, 'church_members', 'M'),
          COALESCE(p_membership_date, current_date), p_year_joined, auth.uid())
  RETURNING id INTO v_id;
  UPDATE public.church_visitors SET follow_up_status = 'joined', updated_at = now()
   WHERE id = p_visitor_id;
  RETURN v_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.church_find_duplicates(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_get_person_notes(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_register_member(text, text, text, date, int, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_update_member(uuid, text, text, text, date, int, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_set_member_status(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_register_baptism(date, text, text, text, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_update_baptism(uuid, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_register_visitor(text, text, text, int, date, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_update_visitor(uuid, int, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.church_convert_visitor(uuid, date, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.church_find_duplicates(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_get_person_notes(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_register_member(text, text, text, date, int, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_update_member(uuid, text, text, text, date, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_set_member_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_register_baptism(date, text, text, text, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_update_baptism(uuid, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_register_visitor(text, text, text, int, date, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_update_visitor(uuid, int, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.church_convert_visitor(uuid, date, int) TO authenticated;