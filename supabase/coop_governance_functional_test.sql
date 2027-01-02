-- Cooperative governance Phase 1 functional test. One transaction, ROLLBACK.
\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE
  v_owner uuid; v_biz uuid;
  v_a uuid; v_b uuid; v_c uuid;
  v_meeting uuid; v_res uuid; v_officer uuid;
  v_quorum int; v_yes int; v_no int; v_votes int;
  v_blocked bool := false; v_audit int;
BEGIN
  SET LOCAL ROLE postgres;
  SELECT id, owner_id INTO v_biz, v_owner FROM public.businesses WHERE org_type='cooperative' ORDER BY created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_owner::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_a := public.coop_register_member('Gov Member A', '0780000011');
  v_b := public.coop_register_member('Gov Member B', '0780000012');
  v_c := public.coop_register_member('Gov Member C', '0780000013');
  v_meeting := public.coop_schedule_meeting('Annual Assembly', 'general_assembly', current_date, 'Kigali', current_date - 7, 2);
  SELECT quorum_required INTO v_quorum FROM public.coop_meetings WHERE id=v_meeting;
  IF v_quorum < 1 THEN RAISE EXCEPTION 'FAIL: quorum not set'; END IF;
  PERFORM public.coop_record_attendance(v_meeting, v_a);
  PERFORM public.coop_record_attendance(v_meeting, v_b);
  PERFORM public.coop_finalize_meeting(v_meeting, 'Meeting held with minutes.');
  IF (SELECT status FROM public.coop_meetings WHERE id=v_meeting) <> 'held' THEN
    RAISE EXCEPTION 'FAIL: meeting not held';
  END IF;
  RAISE NOTICE 'PASS 1: meeting scheduled with quorum, attendance recorded and minutes finalized';

  v_blocked := false;
  BEGIN
    PERFORM public.coop_record_resolution(v_meeting, 'Invalid tie', 'ordinary', 'Tie vote',
      'passed', jsonb_build_array(
        jsonb_build_object('member_id', v_a, 'choice', 'yes'),
        jsonb_build_object('member_id', v_b, 'choice', 'no')));
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: tied passed resolution was not blocked'; END IF;

  v_res := public.coop_record_resolution(v_meeting, 'Elect chair', 'election', 'Elect Member A',
    'passed', jsonb_build_array(
      jsonb_build_object('member_id', v_a, 'choice', 'yes'),
      jsonb_build_object('member_id', v_b, 'choice', 'yes')));
  SELECT yes_votes, no_votes INTO v_yes, v_no FROM public.coop_resolutions WHERE id=v_res;
  IF v_yes <> 2 OR v_no <> 0 THEN RAISE EXCEPTION 'FAIL: vote tally %/%', v_yes, v_no; END IF;
  SELECT COUNT(*) INTO v_votes FROM public.coop_resolution_votes WHERE resolution_id=v_res;
  IF v_votes <> 2 THEN RAISE EXCEPTION 'FAIL: vote rows %', v_votes; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.coop_reverse_attendance(
      (SELECT id FROM public.coop_meeting_attendance WHERE meeting_id=v_meeting AND member_id=v_a), 'oops');
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: removing voter attendance was not blocked'; END IF;
  RAISE NOTICE 'PASS 2: votes tallied from attendance; tied passed vote and voter removal blocked';

  v_officer := public.coop_appoint_officer(v_a, 'chairperson', v_res, current_date, NULL);
  v_blocked := false;
  BEGIN
    PERFORM public.coop_appoint_officer(v_b, 'chairperson', v_res, current_date, NULL);
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: duplicate active chairperson was not blocked'; END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.coop_reverse_resolution(v_res, 'changed mind');
  EXCEPTION WHEN SQLSTATE '23514' THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'FAIL: reversing resolution with active officer was not blocked'; END IF;

  PERFORM public.coop_end_officer_term(v_officer, v_res, 'term completed');
  PERFORM public.coop_reverse_resolution(v_res, 'motion withdrawn');
  IF EXISTS (SELECT 1 FROM public.coop_resolution_votes WHERE resolution_id=v_res) THEN
    RAISE EXCEPTION 'FAIL: votes left after resolution reversal';
  END IF;
  SELECT COUNT(*) INTO v_audit FROM public.audit_log
   WHERE business_id=v_biz AND action='voided' AND reason='motion withdrawn';
  IF v_audit <> 1 THEN RAISE EXCEPTION 'FAIL: reversal reason not audited'; END IF;
  RAISE NOTICE 'PASS 3: officer term protected resolution; reversal requires reason and clears votes';
END $$;
ROLLBACK;
