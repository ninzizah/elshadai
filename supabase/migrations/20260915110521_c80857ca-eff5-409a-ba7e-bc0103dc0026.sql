CREATE OR REPLACE FUNCTION public.construction_project_report(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_biz uuid; p record; v jsonb;
        v_spent numeric; v_purch numeric; v_exp numeric; v_labor numeric; v_owed numeric;
BEGIN
  v_biz := public.current_business_id();
  IF v_biz IS NULL OR NOT public.is_manager() THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT * INTO p FROM public.construction_projects WHERE id = p_project_id AND business_id = v_biz;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project not found'; END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_purch FROM public.construction_purchases
   WHERE project_id = p.id AND voided_at IS NULL;
  SELECT COALESCE(SUM(amount), 0) INTO v_exp FROM public.construction_expenses
   WHERE project_id = p.id AND voided_at IS NULL;
  SELECT COALESCE(SUM(labor_cost), 0) INTO v_labor FROM public.construction_attendance
   WHERE project_id = p.id;
  SELECT COALESCE(SUM(amount - amount_paid), 0) INTO v_owed FROM public.construction_purchases
   WHERE project_id = p.id AND voided_at IS NULL;
  v_spent := v_purch + v_exp;

  v := jsonb_build_object(
    'project', to_jsonb(p),
    'progress', public.construction_progress(p.id),
    'finance', jsonb_build_object(
      'budget', p.budget,
      'purchases', v_purch,
      'expenses', v_exp,
      'labor_cost', v_labor,
      'spent', v_spent,
      'remaining', p.budget - v_spent,
      'utilisation', CASE WHEN p.budget > 0 THEN round(v_spent / p.budget * 100, 1) ELSE NULL END,
      'owed_to_suppliers', v_owed),
    'stages', COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sort_order)
        FROM public.construction_stages s WHERE s.project_id = p.id), '[]'::jsonb),
    'materials', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', m.id, 'name', m.name, 'unit', m.unit, 'min_qty', m.min_qty,
          'purchased', COALESCE((SELECT SUM(quantity) FROM public.construction_purchases cp
                                  WHERE cp.material_id = m.id AND cp.voided_at IS NULL), 0),
          'used', COALESCE((SELECT SUM(quantity) FROM public.construction_material_usage u
                             WHERE u.material_id = m.id AND u.voided_at IS NULL), 0),
          'cost', COALESCE((SELECT SUM(amount) FROM public.construction_purchases cp
                             WHERE cp.material_id = m.id AND cp.voided_at IS NULL), 0))
        ORDER BY m.name) FROM public.construction_materials m WHERE m.project_id = p.id), '[]'::jsonb),
    'workers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', w.id, 'full_name', w.full_name, 'job_role', w.job_role, 'daily_rate', w.daily_rate,
          'days', COALESCE((SELECT COUNT(*) FROM public.construction_attendance a
                             WHERE a.worker_id = w.id AND a.status IN ('present','late')), 0),
          'hours', COALESCE((SELECT SUM(hours_worked) FROM public.construction_attendance a WHERE a.worker_id = w.id), 0),
          'cost', COALESCE((SELECT SUM(labor_cost) FROM public.construction_attendance a WHERE a.worker_id = w.id), 0))
        ORDER BY w.full_name) FROM public.construction_workers w WHERE w.project_id = p.id), '[]'::jsonb),
    'expenses_by_category', COALESCE((SELECT jsonb_object_agg(category, total) FROM (
          SELECT category, SUM(amount) AS total FROM public.construction_expenses
           WHERE project_id = p.id AND voided_at IS NULL GROUP BY category) x), '{}'::jsonb),
    'suppliers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'supplier_id', s.supplier_id, 'name', s.name,
          'purchases', s.purchases, 'paid', s.paid,
          'outstanding', s.outstanding, 'count', s.cnt) ORDER BY s.name)
        FROM (
          SELECT cp.supplier_id,
                 COALESCE(cp.supplier_name, 'Unknown') AS name,
                 SUM(cp.amount) AS purchases,
                 SUM(cp.amount_paid) AS paid,
                 SUM(cp.amount - cp.amount_paid) AS outstanding,
                 COUNT(*) AS cnt
            FROM public.construction_purchases cp
           WHERE cp.project_id = p.id AND cp.voided_at IS NULL
           GROUP BY cp.supplier_id, COALESCE(cp.supplier_name, 'Unknown')
        ) s), '[]'::jsonb),
    'evidence_count', (SELECT COUNT(*) FROM public.construction_evidence e WHERE e.project_id = p.id),
    'activity', COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.activity_date DESC)
        FROM public.construction_activity a WHERE a.project_id = p.id), '[]'::jsonb),
    'generated_at', now());
  RETURN v;
END $function$;