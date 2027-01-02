-- Cooperative members bootstrap (idempotent; applies drizzle/0009 to live project)

-- Cooperative Phase 1: real member management (additive only; no existing data touched)

CREATE TABLE IF NOT EXISTS public.coop_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_number text NOT NULL,
  full_name text NOT NULL,
  phone text,
  national_id text,
  address text,
  membership_date date NOT NULL DEFAULT current_date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','suspended')),
  role_label text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deactivated_at timestamptz,
  deactivation_reason text,
  UNIQUE (business_id, member_number)
);
CREATE INDEX coop_members_biz_status ON public.coop_members (business_id, status);

GRANT SELECT ON public.coop_members TO authenticated;
GRANT ALL ON public.coop_members TO service_role;

ALTER TABLE public.coop_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_members_select ON public.coop_members;
CREATE POLICY coop_members_select ON public.coop_members FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());
-- No INSERT/UPDATE/DELETE policies: writes go through role-checked SECURITY DEFINER functions only.

DROP TRIGGER IF EXISTS org_type_gate ON public.coop_members;
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.coop_members
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('cooperative');

CREATE TABLE IF NOT EXISTS public.coop_member_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  title text NOT NULL,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coop_member_documents_member ON public.coop_member_documents (member_id);

GRANT SELECT ON public.coop_member_documents TO authenticated;
GRANT ALL ON public.coop_member_documents TO service_role;

ALTER TABLE public.coop_member_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_member_documents_select ON public.coop_member_documents;
CREATE POLICY coop_member_documents_select ON public.coop_member_documents FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP TRIGGER IF EXISTS org_type_gate ON public.coop_member_documents;
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.coop_member_documents
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('cooperative');

-- Audit trail: every member change is recorded in audit_log from day one.
CREATE OR REPLACE FUNCTION private.coop_members_audit()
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
    'coop_member',
    COALESCE(NEW.id, OLD.id),
    lower(TG_OP),
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE to_jsonb(OLD) END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE to_jsonb(NEW) END
  );
  RETURN COALESCE(NEW, OLD);
END
$fn$;

DROP TRIGGER IF EXISTS coop_members_audit ON public.coop_members;
CREATE TRIGGER coop_members_audit AFTER INSERT OR UPDATE ON public.coop_members
  FOR EACH ROW EXECUTE FUNCTION private.coop_members_audit();

-- Write functions: manager/owner only, server-enforced.
CREATE OR REPLACE FUNCTION public.coop_register_member(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_national_id text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_membership_date date DEFAULT current_date,
  p_role_label text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_num text;
  v_id uuid;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can register members' USING ERRCODE = '42501';
  END IF;
  IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
    RAISE EXCEPTION 'Member name is required' USING ERRCODE = '23514';
  END IF;
  -- One advisory lock per cooperative keeps member numbers unique under concurrency.
  PERFORM pg_advisory_xact_lock(hashtext(v_biz::text));
  SELECT 'M-' || lpad((COALESCE(max((regexp_match(m.member_number, '^M-(\d+)$'))[1]::int), 0) + 1)::text, 4, '0')
    INTO v_num
    FROM public.coop_members m
   WHERE m.business_id = v_biz;
  INSERT INTO public.coop_members (business_id, member_number, full_name, phone, national_id, address, membership_date, role_label, notes, created_by)
  VALUES (v_biz, v_num, btrim(p_full_name), p_phone, p_national_id, p_address, COALESCE(p_membership_date, current_date), p_role_label, p_notes, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END
$fn$;

CREATE OR REPLACE FUNCTION public.coop_update_member(
  p_member_id uuid,
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_national_id text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_role_label text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can update members' USING ERRCODE = '42501';
  END IF;
  IF p_full_name IS NULL OR btrim(p_full_name) = '' THEN
    RAISE EXCEPTION 'Member name is required' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_members
     SET full_name = btrim(p_full_name), phone = p_phone, national_id = p_national_id,
         address = p_address, role_label = p_role_label, notes = p_notes, updated_at = now()
   WHERE id = p_member_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002'; END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.coop_set_member_status(
  p_member_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can change member status' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('active','inactive','suspended') THEN
    RAISE EXCEPTION 'Invalid status' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_members
     SET status = p_status,
         deactivated_at = CASE WHEN p_status = 'active' THEN NULL ELSE now() END,
         deactivation_reason = CASE WHEN p_status = 'active' THEN NULL ELSE p_reason END,
         updated_at = now()
   WHERE id = p_member_id AND business_id = public.current_business_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002'; END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.coop_add_member_document(
  p_member_id uuid,
  p_title text,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can add member documents' USING ERRCODE = '42501';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'Title is required' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.coop_member_documents (business_id, member_id, title, note, created_by)
  SELECT public.current_business_id(), p_member_id, btrim(p_title), p_note, auth.uid()
    FROM public.coop_members m
   WHERE m.id = p_member_id AND m.business_id = public.current_business_id()
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'Member not found' USING ERRCODE = 'P0002'; END IF;
  RETURN v_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.coop_register_member(text, text, text, text, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.coop_update_member(uuid, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.coop_set_member_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.coop_add_member_document(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_register_member(text, text, text, text, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.coop_update_member(uuid, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.coop_set_member_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.coop_add_member_document(uuid, text, text) TO authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_members, public.coop_member_documents FROM PUBLIC, anon, authenticated;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coop_members','coop_member_documents'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname = t
         AND tg.tgname = 'auditor_readonly_guard'
    ) THEN
      EXECUTE format('CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()', t);
    END IF;
  END LOOP;
END $$;
