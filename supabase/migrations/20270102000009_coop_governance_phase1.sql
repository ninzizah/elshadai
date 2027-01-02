-- Cooperative governance & meetings (Phase 1: records + RPCs, no ledger postings)
CREATE TABLE IF NOT EXISTS public.coop_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  title text NOT NULL,
  meeting_type text NOT NULL CHECK (meeting_type IN ('general_assembly', 'board', 'committee')),
  meeting_date date NOT NULL,
  location text,
  notice_date date,
  quorum_required integer NOT NULL CHECK (quorum_required > 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'held', 'cancelled')),
  minutes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text
);
CREATE INDEX IF NOT EXISTS coop_meetings_biz ON public.coop_meetings (business_id, meeting_date DESC);

CREATE TABLE IF NOT EXISTS public.coop_meeting_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  meeting_id uuid NOT NULL REFERENCES public.coop_meetings(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  proxy_for_member_id uuid REFERENCES public.coop_members(id),
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CHECK (proxy_for_member_id IS NULL OR proxy_for_member_id <> member_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS coop_meeting_attendance_active_key
  ON public.coop_meeting_attendance (meeting_id, member_id) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS coop_meeting_attendance_meeting
  ON public.coop_meeting_attendance (meeting_id);

CREATE TABLE IF NOT EXISTS public.coop_resolutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  meeting_id uuid NOT NULL REFERENCES public.coop_meetings(id),
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('ordinary', 'special', 'election', 'financial')),
  motion text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('passed', 'rejected', 'deferred')),
  yes_votes integer NOT NULL DEFAULT 0 CHECK (yes_votes >= 0),
  no_votes integer NOT NULL DEFAULT 0 CHECK (no_votes >= 0),
  abstentions integer NOT NULL DEFAULT 0 CHECK (abstentions >= 0),
  attendance_count integer NOT NULL CHECK (attendance_count > 0),
  minutes_excerpt text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CHECK (yes_votes + no_votes + abstentions <= attendance_count)
);
CREATE INDEX IF NOT EXISTS coop_resolutions_biz ON public.coop_resolutions (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS coop_resolutions_meeting ON public.coop_resolutions (meeting_id);

CREATE TABLE IF NOT EXISTS public.coop_resolution_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  meeting_id uuid NOT NULL REFERENCES public.coop_meetings(id),
  resolution_id uuid NOT NULL REFERENCES public.coop_resolutions(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  choice text NOT NULL CHECK (choice IN ('yes', 'no', 'abstain')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS coop_resolution_votes_key
  ON public.coop_resolution_votes (resolution_id, member_id);
CREATE INDEX IF NOT EXISTS coop_resolution_votes_resolution
  ON public.coop_resolution_votes (resolution_id);

CREATE TABLE IF NOT EXISTS public.coop_officer_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  member_id uuid NOT NULL REFERENCES public.coop_members(id),
  position text NOT NULL CHECK (position IN ('chairperson', 'treasurer', 'secretary', 'committee_member')),
  appointed_by_resolution_id uuid NOT NULL REFERENCES public.coop_resolutions(id),
  start_date date NOT NULL,
  end_date date,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  voided_by uuid,
  voided_reason text,
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS coop_officer_terms_biz ON public.coop_officer_terms (business_id, position);

GRANT SELECT ON public.coop_meetings, public.coop_meeting_attendance,
  public.coop_resolutions, public.coop_resolution_votes,
  public.coop_officer_terms TO authenticated;
GRANT ALL ON public.coop_meetings, public.coop_meeting_attendance,
  public.coop_resolutions, public.coop_resolution_votes,
  public.coop_officer_terms TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.coop_meetings, public.coop_meeting_attendance,
  public.coop_resolutions, public.coop_resolution_votes,
  public.coop_officer_terms FROM PUBLIC, anon, authenticated;

ALTER TABLE public.coop_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_meeting_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_resolution_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coop_officer_terms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS coop_meetings_select ON public.coop_meetings;
CREATE POLICY coop_meetings_select ON public.coop_meetings FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_meeting_attendance_select ON public.coop_meeting_attendance;
CREATE POLICY coop_meeting_attendance_select ON public.coop_meeting_attendance FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_resolutions_select ON public.coop_resolutions;
CREATE POLICY coop_resolutions_select ON public.coop_resolutions FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_resolution_votes_select ON public.coop_resolution_votes;
CREATE POLICY coop_resolution_votes_select ON public.coop_resolution_votes FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());
DROP POLICY IF EXISTS coop_officer_terms_select ON public.coop_officer_terms;
CREATE POLICY coop_officer_terms_select ON public.coop_officer_terms FOR SELECT TO authenticated
  USING (business_id = public.gl_owner_business_id());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coop_meetings','coop_meeting_attendance','coop_resolutions','coop_resolution_votes','coop_officer_terms'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS org_type_gate ON public.%I', t);
    EXECUTE format('CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type(''cooperative'')', t);
    EXECUTE format('DROP TRIGGER IF EXISTS auditor_readonly_guard ON public.%I', t);
    EXECUTE format('CREATE TRIGGER auditor_readonly_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.tg_auditor_readonly_guard()', t);
    IF t IN ('coop_meetings', 'coop_resolutions', 'coop_officer_terms') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_financial_row ON public.%I', t);
      EXECUTE format('CREATE TRIGGER audit_financial_row AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.audit_financial_row()', t);
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.coop_schedule_meeting(
  p_title text,
  p_meeting_type text,
  p_meeting_date date,
  p_location text DEFAULT NULL,
  p_notice_date date DEFAULT NULL,
  p_quorum_required integer DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_count integer; v_quorum integer; v_id uuid := gen_random_uuid();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can schedule meetings' USING ERRCODE = '42501';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' OR p_meeting_type IS NULL OR p_meeting_date IS NULL THEN
    RAISE EXCEPTION 'Title, type and date are required' USING ERRCODE = '23514';
  END IF;
  IF p_notice_date IS NOT NULL AND p_notice_date > p_meeting_date THEN
    RAISE EXCEPTION 'Notice date cannot be after the meeting date' USING ERRCODE = '23514';
  END IF;
  SELECT COUNT(*) INTO v_count FROM public.coop_members
   WHERE business_id = v_biz AND status = 'active';
  v_quorum := COALESCE(p_quorum_required, GREATEST(1, CEIL(v_count::numeric / 2)::integer));
  IF v_quorum <= 0 THEN RAISE EXCEPTION 'Quorum must be greater than zero' USING ERRCODE = '23514'; END IF;

  INSERT INTO public.coop_meetings
    (id, business_id, title, meeting_type, meeting_date, location, notice_date, quorum_required, created_by)
  VALUES
    (v_id, v_biz, btrim(p_title), p_meeting_type, p_meeting_date,
     NULLIF(btrim(COALESCE(p_location, '')), ''), p_notice_date, v_quorum, auth.uid());
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_schedule_meeting(text, text, date, text, date, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_schedule_meeting(text, text, date, text, date, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_attendance(
  p_meeting_id uuid,
  p_member_id uuid,
  p_proxy_for_member_id uuid DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_status text; v_id uuid := gen_random_uuid();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record attendance' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO v_status FROM public.coop_meetings
   WHERE id = p_meeting_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_status = 'cancelled' THEN
    RAISE EXCEPTION 'Active meeting not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.coop_members WHERE id = p_member_id AND business_id = v_biz AND status = 'active') THEN
    RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_proxy_for_member_id IS NOT NULL THEN
    IF p_proxy_for_member_id = p_member_id OR NOT EXISTS (
      SELECT 1 FROM public.coop_members WHERE id = p_proxy_for_member_id AND business_id = v_biz AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'Invalid proxy member' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.coop_meeting_attendance
              WHERE meeting_id = p_meeting_id AND member_id = p_member_id AND voided_at IS NULL) THEN
    RAISE EXCEPTION 'Attendance already recorded for this member' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.coop_meeting_attendance
    (id, business_id, meeting_id, member_id, proxy_for_member_id, recorded_by)
  VALUES (v_id, v_biz, p_meeting_id, p_member_id, p_proxy_for_member_id, auth.uid());
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_attendance(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_attendance(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_attendance(p_attendance_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_row public.coop_meeting_attendance;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse attendance' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_row FROM public.coop_meeting_attendance
   WHERE id = p_attendance_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Attendance not found or already reversed' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.coop_resolution_votes v
    JOIN public.coop_resolutions r ON r.id = v.resolution_id AND r.voided_at IS NULL AND r.outcome = 'passed'
    WHERE v.meeting_id = v_row.meeting_id AND v.member_id = v_row.member_id
  ) THEN
    RAISE EXCEPTION 'Cannot remove attendance of a member who voted on a passed resolution' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_meeting_attendance
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_attendance_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_attendance(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_attendance(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_finalize_meeting(p_meeting_id uuid, p_minutes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can finalize meetings' USING ERRCODE = '42501';
  END IF;
  IF p_minutes IS NULL OR btrim(p_minutes) = '' THEN
    RAISE EXCEPTION 'Minutes are required' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_meetings
     SET status = 'held', minutes = btrim(p_minutes)
   WHERE id = p_meeting_id AND business_id = v_biz AND voided_at IS NULL AND status = 'planned';
  IF NOT FOUND THEN RAISE EXCEPTION 'Planned meeting not found' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.coop_finalize_meeting(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_finalize_meeting(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_cancel_meeting(p_meeting_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can cancel meetings' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.coop_resolutions WHERE meeting_id = p_meeting_id AND voided_at IS NULL AND outcome = 'passed') THEN
    RAISE EXCEPTION 'Reverse the passed resolutions before cancelling this meeting' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_meetings
     SET status = 'cancelled', voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_meeting_id AND business_id = v_biz AND voided_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active meeting not found' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.coop_cancel_meeting(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_cancel_meeting(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_record_resolution(
  p_meeting_id uuid,
  p_title text,
  p_kind text,
  p_motion text,
  p_outcome text,
  p_votes jsonb DEFAULT '[]'::jsonb,
  p_minutes_excerpt text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_meeting public.coop_meetings;
  v_id uuid := gen_random_uuid();
  v_attendance integer; v_quorum integer;
  v_yes integer := 0; v_no integer := 0; v_abstain integer := 0;
  v_item jsonb; v_member uuid; v_choice text;
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can record resolutions' USING ERRCODE = '42501';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' OR p_motion IS NULL OR btrim(p_motion) = '' THEN
    RAISE EXCEPTION 'Title and motion are required' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO v_meeting FROM public.coop_meetings
   WHERE id = p_meeting_id AND business_id = v_biz AND voided_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_meeting.status <> 'held' THEN
    RAISE EXCEPTION 'A held meeting is required' USING ERRCODE = '23514';
  END IF;
  SELECT COUNT(*) INTO v_attendance FROM public.coop_meeting_attendance
   WHERE meeting_id = p_meeting_id AND voided_at IS NULL;
  v_quorum := v_meeting.quorum_required;
  IF p_outcome = 'passed' AND v_attendance < v_quorum THEN
    RAISE EXCEPTION 'Quorum not met: % attended, % required', v_attendance, v_quorum USING ERRCODE = '23514';
  END IF;

  IF p_votes IS NOT NULL AND jsonb_typeof(p_votes) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_votes) LOOP
      v_member := NULLIF(v_item->>'member_id', '')::uuid;
      v_choice := v_item->>'choice';
      IF v_member IS NULL OR v_choice NOT IN ('yes', 'no', 'abstain') THEN
        RAISE EXCEPTION 'Each vote needs a member_id and yes/no/abstain choice' USING ERRCODE = '23514';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.coop_meeting_attendance
                      WHERE meeting_id = p_meeting_id AND member_id = v_member AND voided_at IS NULL) THEN
        RAISE EXCEPTION 'Voter was not marked as attending this meeting' USING ERRCODE = '23514';
      END IF;
      IF v_choice = 'yes' THEN v_yes := v_yes + 1;
      ELSIF v_choice = 'no' THEN v_no := v_no + 1;
      ELSE v_abstain := v_abstain + 1;
      END IF;
    END LOOP;
  END IF;
  IF v_yes + v_no + v_abstain > v_attendance THEN
    RAISE EXCEPTION 'More votes than attendees' USING ERRCODE = '23514';
  END IF;
  IF p_outcome = 'passed' AND v_yes <= v_no THEN
    RAISE EXCEPTION 'A passed resolution needs more yes than no votes' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.coop_resolutions
    (id, business_id, meeting_id, title, kind, motion, outcome,
     yes_votes, no_votes, abstentions, attendance_count, minutes_excerpt, created_by)
  VALUES
    (v_id, v_biz, p_meeting_id, btrim(p_title), p_kind, btrim(p_motion), p_outcome,
     v_yes, v_no, v_abstain, v_attendance,
     NULLIF(btrim(COALESCE(p_minutes_excerpt, '')), ''), auth.uid());

  IF p_votes IS NOT NULL AND jsonb_typeof(p_votes) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_votes) LOOP
      INSERT INTO public.coop_resolution_votes (business_id, meeting_id, resolution_id, member_id, choice)
      VALUES (v_biz, p_meeting_id, v_id, NULLIF(v_item->>'member_id', '')::uuid, v_item->>'choice');
    END LOOP;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_record_resolution(uuid, text, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_record_resolution(uuid, text, text, text, text, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_reverse_resolution(p_resolution_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can reverse resolutions' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.coop_officer_terms
              WHERE appointed_by_resolution_id = p_resolution_id AND voided_at IS NULL) THEN
    RAISE EXCEPTION 'End officer terms appointed by this resolution first' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_resolutions
     SET voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_resolution_id AND business_id = v_biz AND voided_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resolution not found or already reversed' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM public.coop_resolution_votes WHERE resolution_id = p_resolution_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_reverse_resolution(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_reverse_resolution(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_appoint_officer(
  p_member_id uuid,
  p_position text,
  p_resolution_id uuid,
  p_start_date date DEFAULT current_date,
  p_end_date date DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_biz uuid := public.current_business_id();
  v_id uuid := gen_random_uuid();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can appoint officers' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.coop_resolutions
                  WHERE id = p_resolution_id AND business_id = v_biz
                    AND voided_at IS NULL AND outcome = 'passed') THEN
    RAISE EXCEPTION 'An active passed resolution is required' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.coop_members
                  WHERE id = p_member_id AND business_id = v_biz AND status = 'active') THEN
    RAISE EXCEPTION 'Active member not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.coop_officer_terms t
     WHERE t.business_id = v_biz AND t.position = p_position AND t.voided_at IS NULL
       AND t.start_date <= COALESCE(p_end_date, 'infinity'::date)
       AND COALESCE(t.end_date, 'infinity'::date) >= p_start_date
  ) THEN
    RAISE EXCEPTION 'Another active term already covers this position for those dates' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.coop_officer_terms
    (id, business_id, member_id, position, appointed_by_resolution_id, start_date, end_date, created_by)
  VALUES (v_id, v_biz, p_member_id, p_position, p_resolution_id, p_start_date, p_end_date, auth.uid());
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.coop_appoint_officer(uuid, text, uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_appoint_officer(uuid, text, uuid, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.coop_end_officer_term(
  p_officer_id uuid,
  p_resolution_id uuid,
  p_reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL OR public.current_org_type() <> 'cooperative' THEN
    RAISE EXCEPTION 'This module is not available for this organisation type' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_manager() OR public.has_role(auth.uid(), 'owner')) THEN
    RAISE EXCEPTION 'Only managers and owners can end officer terms' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.coop_resolutions
                  WHERE id = p_resolution_id AND business_id = v_biz
                    AND voided_at IS NULL AND outcome = 'passed') THEN
    RAISE EXCEPTION 'An active passed resolution is required' USING ERRCODE = '23514';
  END IF;
  UPDATE public.coop_officer_terms
     SET end_date = current_date, voided_at = now(), voided_by = auth.uid(), voided_reason = btrim(p_reason)
   WHERE id = p_officer_id AND business_id = v_biz AND voided_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active officer term not found' USING ERRCODE = 'P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.coop_end_officer_term(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coop_end_officer_term(uuid, uuid, text) TO authenticated;
