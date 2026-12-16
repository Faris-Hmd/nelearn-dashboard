-- Drop redundant timetable_session_cohorts and timetable_session_groups tables.
-- timetable_session_subgroups is now the single attendance table (cohort is derived via cohort_subgroups.cohort_id).
-- in_slot split info lives directly on timetable_sessions (split_groups, per_group_students, per_group_minutes).

DROP TABLE IF EXISTS public.timetable_session_cohorts CASCADE;
DROP TABLE IF EXISTS public.timetable_session_groups CASCADE;
DROP FUNCTION IF EXISTS private.validate_session_cohort();
DROP FUNCTION IF EXISTS private.validate_session_group();

CREATE OR REPLACE FUNCTION private.student_can_access_timetable_session(p_session_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.timetable_sessions ts
    WHERE ts.id = p_session_id
      AND ts.status = 'published'
      AND (
        (
          private.current_subgroup_id() IS NOT NULL
          AND EXISTS (
            SELECT 1
            FROM public.timetable_session_subgroups tss
            WHERE tss.session_id = ts.id
              AND tss.subgroup_id = private.current_subgroup_id()
          )
        )
        OR
        (
          private.current_subgroup_id() IS NULL
          AND private.current_cohort_id() IS NOT NULL
          AND ts.session_type = 'lecture'
          AND EXISTS (
            SELECT 1
            FROM public.timetable_session_subgroups tss
            JOIN public.cohort_subgroups cs ON cs.id = tss.subgroup_id
            WHERE tss.session_id = ts.id
              AND cs.cohort_id = private.current_cohort_id()
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.validate_session_subgroup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_sess record;
  v_sg record;
  v_other_cohort_count int;
  v_other_sem smallint;
BEGIN
  SELECT id, version_id, course_id, session_type, day_of_week, time_range INTO v_sess
  FROM public.timetable_sessions WHERE id = NEW.session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session % not found', NEW.session_id USING ERRCODE = '23503';
  END IF;

  SELECT sg.id, sg.cohort_id, sg.student_count, c.semester
  INTO v_sg
  FROM public.cohort_subgroups sg
  JOIN public.cohorts c ON c.id = sg.cohort_id
  WHERE sg.id = NEW.subgroup_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subgroup % not found', NEW.subgroup_id USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.course_targets ct
    WHERE ct.course_id = v_sess.course_id
      AND ct.cohort_id = v_sg.cohort_id
  ) THEN
    RAISE EXCEPTION 'Subgroup % cohort (%) is not eligible for course %', NEW.subgroup_id, v_sg.cohort_id, v_sess.course_id
      USING ERRCODE = '23514';
  END IF;

  IF NEW.assigned_students > v_sg.student_count THEN
    RAISE EXCEPTION 'Subgroup assigned_students (%) exceeds subgroup size (%)',
      NEW.assigned_students, v_sg.student_count
      USING ERRCODE = '23514';
  END IF;

  SELECT count(DISTINCT cs.cohort_id), min(c.semester)
  INTO v_other_cohort_count, v_other_sem
  FROM public.timetable_session_subgroups tss
  JOIN public.cohort_subgroups cs ON cs.id = tss.subgroup_id
  JOIN public.cohorts c ON c.id = cs.cohort_id
  WHERE tss.session_id = NEW.session_id
    AND cs.cohort_id <> v_sg.cohort_id;

  IF v_sess.session_type IN ('lab', 'practice') AND v_other_cohort_count > 0 THEN
    RAISE EXCEPTION 'Lab and practice sessions can only be assigned to one cohort'
      USING ERRCODE = '23514';
  END IF;

  IF v_sess.session_type = 'lecture' AND v_other_sem IS NOT NULL AND v_other_sem <> v_sg.semester THEN
    RAISE EXCEPTION 'Shared lecture cohorts must belong to the same semester (% vs %)',
      v_other_sem, v_sg.semester
      USING ERRCODE = '23514';
  END IF;

  NEW.version_id := v_sess.version_id;
  NEW.day_of_week := v_sess.day_of_week;
  NEW.time_range := v_sess.time_range;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_clone_version_to_draft(
  p_source_version_id bigint,
  p_label text DEFAULT NULL::text
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private', 'extensions'
AS $$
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

  SELECT id INTO v_draft_id FROM public.timetable_versions WHERE status = 'draft' FOR UPDATE;
  IF v_draft_id IS NOT NULL THEN
    DELETE FROM public.timetable_sessions WHERE version_id = v_draft_id;
    UPDATE public.timetable_versions
    SET label = COALESCE(p_label, 'Cloned from v' || v_src.version_number),
        split_mode_snapshot = v_src.split_mode_snapshot,
        updated_at = now()
    WHERE id = v_draft_id;
  ELSE
    SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_next_num FROM public.timetable_versions;
    INSERT INTO public.timetable_versions (version_number, label, status, split_mode_snapshot, created_by)
    VALUES (v_next_num, COALESCE(p_label, 'Cloned from v' || v_src.version_number), 'draft', v_src.split_mode_snapshot, auth.uid())
    RETURNING id INTO v_draft_id;
  END IF;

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
$$;

CREATE OR REPLACE FUNCTION public.admin_replace_timetable(
  p_sessions jsonb,
  p_label text DEFAULT NULL::text,
  p_validation_summary jsonb DEFAULT NULL::jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private', 'extensions'
AS $$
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

  SELECT id INTO v_version_id FROM public.timetable_versions WHERE status = 'draft' FOR UPDATE;
  IF v_version_id IS NOT NULL THEN
    DELETE FROM public.timetable_sessions WHERE version_id = v_version_id;
    UPDATE public.timetable_versions
    SET label = COALESCE(p_label, label),
        split_mode_snapshot = v_split_mode,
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
$$;
