\set ON_ERROR_STOP on
SELECT table_name FROM information_schema.tables
 WHERE table_schema='public' AND table_name IN ('coop_meetings','coop_meeting_attendance',
   'coop_resolutions','coop_resolution_votes','coop_officer_terms') ORDER BY 1;
SELECT a.rolname, p.proname, has_function_privilege(a.rolname, p.oid, 'EXECUTE') AS can_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN pg_roles a
 WHERE n.nspname='public'
   AND p.proname IN ('coop_schedule_meeting','coop_record_attendance','coop_reverse_attendance',
     'coop_finalize_meeting','coop_cancel_meeting','coop_record_resolution',
     'coop_reverse_resolution','coop_appoint_officer','coop_end_officer_term')
   AND a.rolname IN ('anon','authenticated') ORDER BY 2,1;
