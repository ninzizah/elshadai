-- P2.5: read-only coverage check (journals vs audit) for owner review.
CREATE OR REPLACE FUNCTION public.finance_coverage_check()
RETURNS TABLE(source_type text, active_journals bigint, reversed_journals bigint, audit_rows bigint, journals_missing_audit bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH biz AS (SELECT public.gl_owner_business_id() AS id),
  j AS (
    SELECT je.source_type,
           count(*) FILTER (WHERE je.reversed_at IS NULL AND je.reverses_entry_id IS NULL) AS active_journals,
           count(*) FILTER (WHERE je.reversed_at IS NOT NULL OR je.reverses_entry_id IS NOT NULL) AS reversed_journals,
           count(*) FILTER (WHERE je.reversed_at IS NULL AND je.reverses_entry_id IS NULL
             AND NOT EXISTS (
               SELECT 1 FROM public.audit_log a
               WHERE a.business_id = je.business_id AND a.entity_id = je.source_id
             )) AS missing_audit
      FROM public.journal_entries je, biz
     WHERE je.business_id = biz.id
     GROUP BY je.source_type
  ),
  au AS (
    SELECT a.entity_type, count(*) AS audit_rows
      FROM public.audit_log a, biz
     WHERE a.business_id = biz.id
     GROUP BY a.entity_type
  )
  SELECT COALESCE(j.source_type, au.entity_type) AS source_type,
         COALESCE(j.active_journals, 0)::bigint AS active_journals,
         COALESCE(j.reversed_journals, 0)::bigint AS reversed_journals,
         COALESCE(au.audit_rows, 0)::bigint AS audit_rows,
         COALESCE(j.missing_audit, 0)::bigint AS journals_missing_audit
    FROM j FULL OUTER JOIN au ON au.entity_type = j.source_type
   ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION public.finance_coverage_check() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finance_coverage_check() TO authenticated;
