-- Phase 5: Upgrade admin_save_course to accept weekly session counts & required_lab_type
-- Drops old 7-arg overload and creates 11-arg function with defaults so both old and new callers work seamlessly.

DROP FUNCTION IF EXISTS public.admin_save_course(bigint, text, text, text, text, integer, jsonb);

CREATE OR REPLACE FUNCTION public.admin_save_course(
  p_course_id bigint DEFAULT NULL::bigint,
  p_code text DEFAULT ''::text,
  p_name text DEFAULT ''::text,
  p_name_ar text DEFAULT NULL::text,
  p_description text DEFAULT NULL::text,
  p_credit_hours integer DEFAULT 3,
  p_targets jsonb DEFAULT '[]'::jsonb,
  p_lecture_sessions_per_week integer DEFAULT 1,
  p_lab_sessions_per_week integer DEFAULT 0,
  p_practice_sessions_per_week integer DEFAULT 0,
  p_required_lab_type text DEFAULT NULL::text
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_course_id bigint;
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text := btrim(coalesce(p_name, ''));
  v_name_ar text := nullif(btrim(coalesce(p_name_ar, '')), '');
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_lec integer := GREATEST(0, COALESCE(p_lecture_sessions_per_week, 1));
  v_lab integer := GREATEST(0, COALESCE(p_lab_sessions_per_week, 0));
  v_prac integer := GREATEST(0, COALESCE(p_practice_sessions_per_week, 0));
  v_lab_type text := CASE WHEN v_lab > 0 THEN COALESCE(nullif(btrim(coalesce(p_required_lab_type, '')), ''), 'computer') ELSE NULL END;
  v_target_count integer;
  v_dup_dept boolean;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF v_code = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Course code and English name are required' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(COALESCE(p_targets, '[]'::jsonb)) AS t(department_id bigint, semester integer)
    WHERE t.department_id IS NOT NULL AND t.semester IS NOT NULL
    GROUP BY t.department_id
    HAVING COUNT(*) > 1
  ) INTO v_dup_dept;

  IF v_dup_dept THEN
    RAISE EXCEPTION 'A course can only be assigned to one semester per department'
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*) INTO v_target_count
  FROM jsonb_to_recordset(COALESCE(p_targets, '[]'::jsonb)) AS t(department_id bigint, semester integer)
  WHERE t.department_id IS NOT NULL AND t.semester IS NOT NULL;

  IF p_course_id IS NULL THEN
    IF v_target_count > 0 THEN
      RAISE EXCEPTION 'Assign at least one doctor to the course before assigning it to a semester'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.courses (
      code, name, name_ar, description, credit_hours,
      lecture_sessions_per_week, lab_sessions_per_week, practice_sessions_per_week, required_lab_type
    )
    VALUES (
      v_code, v_name, v_name_ar, v_description, COALESCE(p_credit_hours, 3),
      v_lec, v_lab, v_prac, v_lab_type
    )
    RETURNING id INTO v_course_id;
  ELSE
    IF v_target_count > 0
       AND NOT EXISTS (SELECT 1 FROM public.course_doctors cd WHERE cd.course_id = p_course_id) THEN
      RAISE EXCEPTION 'Assign at least one doctor to the course before assigning it to a semester'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.courses
    SET code = v_code,
        name = v_name,
        name_ar = v_name_ar,
        description = v_description,
        credit_hours = COALESCE(p_credit_hours, 3),
        lecture_sessions_per_week = v_lec,
        lab_sessions_per_week = v_lab,
        practice_sessions_per_week = v_prac,
        required_lab_type = v_lab_type
    WHERE id = p_course_id
    RETURNING id INTO v_course_id;

    IF v_course_id IS NULL THEN
      RAISE EXCEPTION 'Course not found' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  DELETE FROM public.course_targets ct
  WHERE ct.course_id = v_course_id
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_to_recordset(COALESCE(p_targets, '[]'::jsonb)) AS t(department_id bigint, semester integer)
      WHERE t.department_id = ct.department_id
        AND t.semester = ct.semester
    );

  INSERT INTO public.course_targets (course_id, department_id, semester)
  SELECT DISTINCT v_course_id, t.department_id, t.semester
  FROM jsonb_to_recordset(COALESCE(p_targets, '[]'::jsonb)) AS t(department_id bigint, semester integer)
  WHERE t.department_id IS NOT NULL
    AND t.semester IS NOT NULL
  ON CONFLICT (course_id, department_id) DO UPDATE SET semester = EXCLUDED.semester;

  RETURN v_course_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_save_course(bigint, text, text, text, text, integer, jsonb, integer, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_course(bigint, text, text, text, text, integer, jsonb, integer, integer, integer, text) TO authenticated, service_role;
