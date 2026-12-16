DROP FUNCTION IF EXISTS public.admin_replace_timetable(jsonb, text, jsonb);

CREATE OR REPLACE FUNCTION public.admin_replace_timetable(
  p_sessions jsonb,
  p_label text DEFAULT NULL::text,
  p_validation_summary jsonb DEFAULT NULL::jsonb,
  p_target_version_id bigint DEFAULT NULL::bigint
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private', 'extensions'
AS $function$
DECLARE
  v_version_id bigint;
  v_next_num int;
  v_split_mode text;
  v_target_status text;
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

  IF p_target_version_id IS NOT NULL THEN
    SELECT status INTO v_target_status
    FROM public.timetable_versions
    WHERE id = p_target_version_id
    FOR UPDATE;

    IF v_target_status IS NULL THEN
      RAISE EXCEPTION 'Target timetable version % not found', p_target_version_id USING ERRCODE = 'P0002';
    END IF;
    IF v_target_status <> 'draft' THEN
      RAISE EXCEPTION 'Only a draft timetable can be auto-filled (current status: %)', v_target_status USING ERRCODE = '22023';
    END IF;

    v_version_id := p_target_version_id;
    DELETE FROM public.timetable_sessions WHERE version_id = v_version_id;
    UPDATE public.timetable_versions
    SET split_mode_snapshot = v_split_mode,
        validation_summary = p_validation_summary,
        updated_at = now()
    WHERE id = v_version_id;
  ELSE
    SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_num FROM public.timetable_versions;
    INSERT INTO public.timetable_versions (version_number, label, status, split_mode_snapshot, validation_summary, created_by)
    VALUES (v_next_num, COALESCE(p_label, 'Draft v' || v_next_num), 'draft', v_split_mode, p_validation_summary, auth.uid())
    RETURNING id INTO v_version_id;
  END IF;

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
