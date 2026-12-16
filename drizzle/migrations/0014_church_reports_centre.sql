
-- Fellowships, meetings and events records (minimal module feeding reports)
CREATE TABLE public.church_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL DEFAULT public.current_business_id(),
  kind text NOT NULL CHECK (kind IN ('fellowship','meeting','event')),
  activity_date date NOT NULL,
  title text NOT NULL,
  attendance integer CHECK (attendance IS NULL OR attendance >= 0),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.church_activities TO authenticated;
GRANT ALL ON public.church_activities TO service_role;
ALTER TABLE public.church_activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Org type gate" ON public.church_activities AS RESTRICTIVE FOR ALL
  USING (private.org_type_of(business_id)::text = 'church')
  WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE POLICY "Church members read activities" ON public.church_activities FOR SELECT
  USING (business_id = public.current_business_id());
CREATE POLICY "Pastor or secretary add activities" ON public.church_activities FOR INSERT
  WITH CHECK (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
CREATE POLICY "Pastor or secretary edit activities" ON public.church_activities FOR UPDATE
  USING (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')))
  WITH CHECK (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
CREATE POLICY "Pastor deletes activities" ON public.church_activities FOR DELETE
  USING (business_id = public.current_business_id() AND public.has_church_role('pastor'));
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_activities
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');
CREATE TRIGGER church_activities_audit AFTER INSERT OR UPDATE OR DELETE ON public.church_activities
  FOR EACH ROW EXECUTE FUNCTION private.church_records_audit();

-- Archived daily report snapshots (one per church per calendar date)
CREATE TABLE public.church_report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  report_date date NOT NULL,
  totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','no_activity','failed')),
  error text,
  generated_at timestamptz NOT NULL DEFAULT now(),
  generated_by uuid DEFAULT auth.uid(),
  UNIQUE (business_id, report_date)
);
GRANT SELECT ON public.church_report_snapshots TO authenticated;
GRANT ALL ON public.church_report_snapshots TO service_role;
ALTER TABLE public.church_report_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Org type gate" ON public.church_report_snapshots AS RESTRICTIVE FOR ALL
  USING (private.org_type_of(business_id)::text = 'church')
  WITH CHECK (private.org_type_of(business_id)::text = 'church');
CREATE POLICY "Pastor or secretary read snapshots" ON public.church_report_snapshots FOR SELECT
  USING (business_id = public.current_business_id() AND (public.has_church_role('pastor') OR public.has_church_role('secretary')));
CREATE TRIGGER org_type_gate BEFORE INSERT OR UPDATE ON public.church_report_snapshots
  FOR EACH ROW EXECUTE FUNCTION private.tg_require_org_type('church');

-- Per-day totals used by snapshots
CREATE OR REPLACE FUNCTION private.church_day_totals(v_biz uuid, d date)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
  SELECT jsonb_build_object(
    'members_registered', (SELECT count(*) FROM public.church_members WHERE business_id = v_biz AND membership_date = d),
    'visitors_recorded', (SELECT count(*) FROM public.church_visitors WHERE business_id = v_biz AND first_visit_date = d),
    'baptisms', (SELECT count(*) FROM public.church_baptisms WHERE business_id = v_biz AND baptism_date = d),
    'services', (SELECT count(*) FROM public.church_services WHERE business_id = v_biz AND service_date = d),
    'attendance', (SELECT COALESCE(sum(attendance_total), 0) FROM public.church_services WHERE business_id = v_biz AND service_date = d),
    'activities', (SELECT count(*) FROM public.church_activities WHERE business_id = v_biz AND activity_date = d),
    'total_members', (SELECT count(*) FROM public.church_members WHERE business_id = v_biz AND (membership_date IS NULL OR membership_date <= d)),
    'total_visitors', (SELECT count(*) FROM public.church_visitors WHERE business_id = v_biz AND (first_visit_date IS NULL OR first_visit_date <= d)),
    'total_baptisms', (SELECT count(*) FROM public.church_baptisms WHERE business_id = v_biz AND baptism_date <= d)
  )
$fn$;

-- Idempotent catch-up: fills missing daily snapshots up to yesterday (Africa/Kigali), max 62 per call
CREATE OR REPLACE FUNCTION public.church_reports_catchup()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
  v_start date;
  v_end date;
  v_d date;
  v_created int := 0;
  v_totals jsonb;
  v_status text;
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can generate reports' USING ERRCODE = '42501';
  END IF;
  v_end := (now() AT TIME ZONE 'Africa/Kigali')::date - 1;
  SELECT min(d) INTO v_start FROM (
    SELECT min(membership_date) AS d FROM public.church_members WHERE business_id = v_biz
    UNION ALL SELECT min(first_visit_date) FROM public.church_visitors WHERE business_id = v_biz
    UNION ALL SELECT min(baptism_date) FROM public.church_baptisms WHERE business_id = v_biz
    UNION ALL SELECT min(service_date) FROM public.church_services WHERE business_id = v_biz
    UNION ALL SELECT min(activity_date) FROM public.church_activities WHERE business_id = v_biz
  ) s WHERE d IS NOT NULL;
  v_start := COALESCE(v_start, v_end);
  v_d := v_start;
  WHILE v_d <= v_end AND v_created < 62 LOOP
    IF NOT EXISTS (SELECT 1 FROM public.church_report_snapshots WHERE business_id = v_biz AND report_date = v_d) THEN
      BEGIN
        v_totals := private.church_day_totals(v_biz, v_d);
        v_status := CASE WHEN (v_totals->>'members_registered')::int + (v_totals->>'visitors_recorded')::int
          + (v_totals->>'baptisms')::int + (v_totals->>'services')::int + (v_totals->>'activities')::int = 0
          THEN 'no_activity' ELSE 'saved' END;
        INSERT INTO public.church_report_snapshots (business_id, report_date, totals, status)
        VALUES (v_biz, v_d, v_totals, v_status)
        ON CONFLICT (business_id, report_date) DO NOTHING;
      EXCEPTION WHEN OTHERS THEN
        INSERT INTO public.church_report_snapshots (business_id, report_date, totals, status, error)
        VALUES (v_biz, v_d, '{}'::jsonb, 'failed', SQLERRM)
        ON CONFLICT (business_id, report_date) DO UPDATE SET status = 'failed', error = EXCLUDED.error, generated_at = now();
      END;
      v_created := v_created + 1;
    END IF;
    v_d := v_d + 1;
  END LOOP;
  RETURN jsonb_build_object('created', v_created, 'through', v_end, 'complete', v_d > v_end);
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.church_reports_catchup() FROM anon, public;
GRANT EXECUTE ON FUNCTION public.church_reports_catchup() TO authenticated;

-- Period report across all categories, computed from live records
CREATE OR REPLACE FUNCTION public.church_report(p_from date, p_to date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE
  v_biz uuid := public.current_business_id();
BEGIN
  IF v_biz IS NULL THEN RAISE EXCEPTION 'No organisation selected' USING ERRCODE = '42501'; END IF;
  IF NOT (public.has_church_role('pastor') OR public.has_church_role('secretary')) THEN
    RAISE EXCEPTION 'Only the pastor or secretary can view reports' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid date range' USING ERRCODE = '23514';
  END IF;
  RETURN jsonb_build_object(
    'from', p_from, 'to', p_to, 'generated_at', now(),
    'membership', jsonb_build_object(
      'total', (SELECT count(*) FROM public.church_members WHERE business_id = v_biz),
      'new_in_period', (SELECT count(*) FROM public.church_members WHERE business_id = v_biz AND membership_date BETWEEN p_from AND p_to),
      'by_status', (SELECT COALESCE(jsonb_object_agg(COALESCE(status,'active'), n), '{}'::jsonb) FROM (SELECT status, count(*) n FROM public.church_members WHERE business_id = v_biz GROUP BY status) s),
      'trend', (SELECT COALESCE(jsonb_agg(jsonb_build_object('month', m, 'count', n) ORDER BY m), '[]'::jsonb) FROM (SELECT to_char(membership_date, 'YYYY-MM') m, count(*) n FROM public.church_members WHERE business_id = v_biz AND membership_date IS NOT NULL GROUP BY 1) s)
    ),
    'visitors', jsonb_build_object(
      'total', (SELECT count(*) FROM public.church_visitors WHERE business_id = v_biz),
      'new_in_period', (SELECT count(*) FROM public.church_visitors WHERE business_id = v_biz AND first_visit_date BETWEEN p_from AND p_to),
      'converted', (SELECT count(*) FROM public.church_visitors v WHERE v.business_id = v_biz AND EXISTS (SELECT 1 FROM public.church_members m WHERE m.person_id = v.person_id AND m.business_id = v_biz)),
      'converted_in_period', (SELECT count(*) FROM public.church_visitors v WHERE v.business_id = v_biz AND v.first_visit_date BETWEEN p_from AND p_to AND EXISTS (SELECT 1 FROM public.church_members m WHERE m.person_id = v.person_id AND m.business_id = v_biz))
    ),
    'baptisms', jsonb_build_object(
      'total', (SELECT count(*) FROM public.church_baptisms WHERE business_id = v_biz),
      'in_period', (SELECT count(*) FROM public.church_baptisms WHERE business_id = v_biz AND baptism_date BETWEEN p_from AND p_to),
      'linked_to_members', (SELECT count(*) FROM public.church_baptisms b WHERE b.business_id = v_biz AND EXISTS (SELECT 1 FROM public.church_members m WHERE m.person_id = b.person_id AND m.business_id = v_biz))
    ),
    'services', jsonb_build_object(
      'count', (SELECT count(*) FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to),
      'attendance_total', (SELECT COALESCE(sum(attendance_total),0) FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to),
      'attendance_avg', (SELECT COALESCE(round(avg(attendance_total)),0) FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to AND attendance_total IS NOT NULL),
      'adults', (SELECT COALESCE(sum(adults),0) FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to),
      'children', (SELECT COALESCE(sum(children),0) FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to),
      'by_type', (SELECT COALESCE(jsonb_object_agg(service_type, n), '{}'::jsonb) FROM (SELECT service_type, count(*) n FROM public.church_services WHERE business_id = v_biz AND service_date BETWEEN p_from AND p_to GROUP BY service_type) s)
    ),
    'activities', jsonb_build_object(
      'count', (SELECT count(*) FROM public.church_activities WHERE business_id = v_biz AND activity_date BETWEEN p_from AND p_to),
      'attendance_total', (SELECT COALESCE(sum(attendance),0) FROM public.church_activities WHERE business_id = v_biz AND activity_date BETWEEN p_from AND p_to),
      'by_kind', (SELECT COALESCE(jsonb_object_agg(kind, n), '{}'::jsonb) FROM (SELECT kind, count(*) n FROM public.church_activities WHERE business_id = v_biz AND activity_date BETWEEN p_from AND p_to GROUP BY kind) s)
    )
  );
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.church_report(date, date) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.church_report(date, date) TO authenticated;
