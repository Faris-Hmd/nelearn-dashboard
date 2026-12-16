-- Run this once in the Supabase SQL Editor (Project: nilearn)
-- Adds atomic whole-semester promotion (+1), graduation (Sem 10), and year-repeat (-1 for even semesters)

CREATE OR REPLACE FUNCTION public.admin_advance_semester_cohort(
  p_from_semester integer,
  p_action text DEFAULT 'advance',
  p_entry_year integer DEFAULT NULL,
  p_repeat_student_ids text[] DEFAULT NULL,
  p_allow_merge boolean DEFAULT false,
  p_lab_capacity integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_to_semester integer;
  v_repeat_semester integer;
  v_repeat_ids text[] := COALESCE(p_repeat_student_ids, ARRAY[]::text[]);
  v_passing_count integer := 0;
  v_repeating_count integer := 0;
  v_target_count integer := 0;
  v_synced integer := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF p_from_semester < 1 OR p_from_semester > 10 THEN
    RAISE EXCEPTION 'Semester must be between 1 and 10' USING ERRCODE = '22023';
  END IF;

  IF p_action NOT IN ('advance', 'repeat', 'graduate') THEN
    RAISE EXCEPTION 'Action must be advance, repeat, or graduate' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'advance' THEN
    IF p_from_semester >= 10 THEN
      RAISE EXCEPTION 'Semester 10 cannot advance further; use graduate action instead' USING ERRCODE = '22023';
    END IF;
    v_to_semester := p_from_semester + 1;
  ELSIF p_action = 'repeat' THEN
    IF p_from_semester % 2 <> 0 THEN
      RAISE EXCEPTION 'Year repeat is only allowed from even semesters (2, 4, 6, 8, 10)' USING ERRCODE = '22023';
    END IF;
    v_to_semester := p_from_semester - 1;
  ELSIF p_action = 'graduate' THEN
    IF p_from_semester <> 10 THEN
      RAISE EXCEPTION 'Only Semester 10 can be graduated' USING ERRCODE = '22023';
    END IF;
    v_to_semester := NULL;
  END IF;

  -- Repeating subset only allowed on even semesters during advance or graduate
  IF array_length(v_repeat_ids, 1) IS NOT NULL THEN
    IF p_action = 'repeat' THEN
      v_repeat_ids := ARRAY[]::text[];
    ELSIF p_from_semester % 2 <> 0 THEN
      RAISE EXCEPTION 'Repeating-year students can only be specified at the end of an academic year (even semesters)' USING ERRCODE = '22023';
    ELSE
      v_repeat_semester := p_from_semester - 1;
    END IF;
  END IF;

  SELECT count(*)::int INTO v_repeating_count
  FROM public.students
  WHERE semester = p_from_semester
    AND status = 'active'
    AND (p_entry_year IS NULL OR entry_year = p_entry_year)
    AND student_id = ANY(v_repeat_ids);

  SELECT count(*)::int INTO v_passing_count
  FROM public.students
  WHERE semester = p_from_semester
    AND status = 'active'
    AND (p_entry_year IS NULL OR entry_year = p_entry_year)
    AND NOT (student_id = ANY(v_repeat_ids));

  IF v_passing_count + v_repeating_count = 0 THEN
    RAISE EXCEPTION 'No active students found matching the selected semester criteria' USING ERRCODE = 'P0002';
  END IF;

  -- Collision check for target semester (when moving, not graduating)
  IF v_to_semester IS NOT NULL AND v_passing_count > 0 THEN
    SELECT count(*)::int INTO v_target_count
    FROM public.students
    WHERE semester = v_to_semester
      AND status = 'active';

    IF v_target_count > 0 AND NOT p_allow_merge THEN
      RAISE EXCEPTION 'Target semester % already has % active students. Enable merge to combine cohorts.', v_to_semester, v_target_count
        USING ERRCODE = '23505';
    END IF;
  END IF;

  PERFORM set_config('app.skip_student_cohort_sync', '1', true);

  -- 1. Move repeating students to (from_semester - 1)
  IF v_repeating_count > 0 THEN
    UPDATE public.students
    SET semester = v_repeat_semester,
        subgroup_id = NULL
    WHERE semester = p_from_semester
      AND status = 'active'
      AND (p_entry_year IS NULL OR entry_year = p_entry_year)
      AND student_id = ANY(v_repeat_ids);
  END IF;

  -- 2. Advance, repeat, or graduate the remaining students
  IF v_passing_count > 0 THEN
    IF p_action = 'graduate' THEN
      UPDATE public.students
      SET status = 'graduated',
          subgroup_id = NULL,
          graduated_at = now()
      WHERE semester = p_from_semester
        AND status = 'active'
        AND (p_entry_year IS NULL OR entry_year = p_entry_year)
        AND NOT (student_id = ANY(v_repeat_ids));
    ELSE
      UPDATE public.students
      SET semester = v_to_semester,
          subgroup_id = NULL
      WHERE semester = p_from_semester
        AND status = 'active'
        AND (p_entry_year IS NULL OR entry_year = p_entry_year)
        AND NOT (student_id = ANY(v_repeat_ids));
    END IF;
  END IF;

  v_synced := public.admin_sync_cohorts_from_students(p_lab_capacity);

  INSERT INTO public.timetable_audit_log (actor_user_id, action, details)
  VALUES (
    auth.uid(),
    'move_cohort_semester',
    jsonb_build_object(
      'action', p_action,
      'from_semester', p_from_semester,
      'to_semester', v_to_semester,
      'repeat_semester', v_repeat_semester,
      'entry_year', p_entry_year,
      'allow_merge', p_allow_merge,
      'moved_students', v_passing_count,
      'repeating_students', v_repeating_count,
      'previous_target_students', v_target_count,
      'cohorts_synced', v_synced
    )
  );

  RETURN jsonb_build_object(
    'action', p_action,
    'moved_students', v_passing_count,
    'repeating_students', v_repeating_count,
    'to_semester', v_to_semester,
    'repeat_semester', v_repeat_semester,
    'cohorts_synced', v_synced
  );
END;
$function$;
