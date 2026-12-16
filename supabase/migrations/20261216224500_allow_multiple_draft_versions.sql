DROP INDEX IF EXISTS public.timetable_versions_one_draft_idx;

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
    INSERT INTO public.timetable_sessions (
      version_id, status, course_id, doctor_id, room_id, session_type,
      section_label, student_count, split_groups, per_group_students, per_group_minutes,
      day_of_week, start_time, end_time, is_manually_modified
    )
    VALUES (
      v_draft_id, 'draft', v_s.course_id, v_s.doctor_id, v_s.room_id, v_s.session_type,
      v_s.section_label, v_s.student_count, v_s.split_groups, v_s.per_group_students, v_s.per_group_minutes,
      v_s.day_of_week, v_s.start_time, v_s.end_time, v_s.is_manually_modified
    )
    RETURNING id INTO v_new_sess_id;

    INSERT INTO public.timetable_session_subgroups (session_id, subgroup_id, assigned_students)
    SELECT v_new_sess_id, subgroup_id, assigned_students
    FROM public.timetable_session_subgroups WHERE session_id = v_s.id;
  END LOOP;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_draft_id, auth.uid(), 'clone_to_draft', jsonb_build_object('source_version_id', p_source_version_id));

  RETURN v_draft_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_replace_timetable(
  p_sessions jsonb,
  p_label text DEFAULT NULL::text,
  p_validation_summary jsonb DEFAULT NULL::jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_version_id bigint;
  v_next_num int;
  v_split_mode text;
  v_s jsonb;
  v_sess_id bigint;
  v_sg jsonb;
  v_sum_sg int;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT split_mode INTO v_split_mode FROM public.timetable_settings WHERE id = 1;
  SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_num FROM public.timetable_versions;

  INSERT INTO public.timetable_versions (version_number, label, status, split_mode_snapshot, validation_summary, created_by)
  VALUES (v_next_num, COALESCE(p_label, 'Draft v' || v_next_num), 'draft', v_split_mode, p_validation_summary, auth.uid())
  RETURNING id INTO v_version_id;

  FOR v_s IN SELECT * FROM jsonb_array_elements(COALESCE(p_sessions, '[]'::jsonb)) LOOP
    INSERT INTO public.timetable_sessions (
      version_id, status, course_id, doctor_id, room_id, session_type,
      section_label, student_count, split_groups, per_group_students, per_group_minutes,
      day_of_week, start_time, end_time, is_manually_modified
    )
    VALUES (
      v_version_id,
      'draft',
      (v_s->>'course_id')::bigint,
      NULLIF(v_s->>'doctor_id', '')::bigint,
      (v_s->>'room_id')::bigint,
      v_s->>'session_type',
      nullif(v_s->>'section_label', ''),
      (v_s->>'student_count')::int,
      COALESCE((v_s->>'split_groups')::smallint, 1),
      (v_s->>'per_group_students')::int,
      CASE WHEN v_s->>'per_group_minutes' IS NULL OR v_s->>'per_group_minutes' = '' THEN NULL ELSE (v_s->>'per_group_minutes')::smallint END,
      (v_s->>'day_of_week')::smallint,
      (v_s->>'start_time')::time,
      (v_s->>'end_time')::time,
      COALESCE((v_s->>'is_manually_modified')::boolean, false)
    )
    RETURNING id INTO v_sess_id;

    v_sum_sg := 0;
    FOR v_sg IN SELECT * FROM jsonb_array_elements(COALESCE(v_s->'subgroups', '[]'::jsonb)) LOOP
      INSERT INTO public.timetable_session_subgroups (session_id, subgroup_id, assigned_students)
      VALUES (v_sess_id, (v_sg->>'subgroup_id')::bigint, (v_sg->>'assigned_students')::int);
      v_sum_sg := v_sum_sg + (v_sg->>'assigned_students')::int;
    END LOOP;

    IF v_sum_sg <> (v_s->>'student_count')::int THEN
      RAISE EXCEPTION 'Session student_count (%) does not match sum of subgroups (%)',
        (v_s->>'student_count')::int, v_sum_sg USING ERRCODE = '23514';
    END IF;
  END LOOP;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_version_id, auth.uid(), 'generate_draft', jsonb_build_object('session_count', jsonb_array_length(COALESCE(p_sessions, '[]'::jsonb))));

  RETURN v_version_id;
END;
$function$;
