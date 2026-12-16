CREATE OR REPLACE FUNCTION public.admin_clone_version_to_draft(
  p_source_version_id bigint,
  p_label text DEFAULT NULL::text
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_src record;
  v_draft_id bigint;
  v_next_num int;
  v_s record;
  v_new_sess_id bigint;
  v_new_total int;
  v_per_group int;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT * INTO v_src FROM public.timetable_versions WHERE id = p_source_version_id;
  IF v_src.id IS NULL THEN
    RAISE EXCEPTION 'Source timetable version % not found', p_source_version_id USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_num FROM public.timetable_versions;
  INSERT INTO public.timetable_versions (version_number, label, status, split_mode_snapshot, created_by)
  VALUES (
    v_next_num,
    COALESCE(p_label, 'Draft from v' || v_src.version_number),
    'draft',
    v_src.split_mode_snapshot,
    auth.uid()
  )
  RETURNING id INTO v_draft_id;

  FOR v_s IN SELECT * FROM public.timetable_sessions WHERE version_id = p_source_version_id ORDER BY id LOOP
    SELECT COALESCE(SUM(LEAST(tss.assigned_students, sg.student_count)), 0)::int
    INTO v_new_total
    FROM public.timetable_session_subgroups tss
    JOIN public.cohort_subgroups sg ON sg.id = tss.subgroup_id
    WHERE tss.session_id = v_s.id
      AND sg.student_count > 0;

    IF v_new_total <= 0 THEN
      CONTINUE;
    END IF;

    v_per_group := CEIL(v_new_total::numeric / GREATEST(COALESCE(v_s.split_groups, 1), 1))::int;

    INSERT INTO public.timetable_sessions (
      version_id, status, course_id, doctor_id, room_id, session_type,
      section_label, student_count, split_groups, per_group_students, per_group_minutes,
      day_of_week, start_time, end_time, is_manually_modified
    )
    VALUES (
      v_draft_id, 'draft', v_s.course_id, v_s.doctor_id, v_s.room_id, v_s.session_type,
      v_s.section_label, v_new_total, v_s.split_groups, v_per_group, v_s.per_group_minutes,
      v_s.day_of_week, v_s.start_time, v_s.end_time, v_s.is_manually_modified
    )
    RETURNING id INTO v_new_sess_id;

    INSERT INTO public.timetable_session_subgroups (session_id, subgroup_id, assigned_students)
    SELECT v_new_sess_id, tss.subgroup_id, LEAST(tss.assigned_students, sg.student_count)
    FROM public.timetable_session_subgroups tss
    JOIN public.cohort_subgroups sg ON sg.id = tss.subgroup_id
    WHERE tss.session_id = v_s.id
      AND sg.student_count > 0;
  END LOOP;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_draft_id, auth.uid(), 'clone_to_draft', jsonb_build_object('source_version_id', p_source_version_id));

  RETURN v_draft_id;
END;
$function$;
