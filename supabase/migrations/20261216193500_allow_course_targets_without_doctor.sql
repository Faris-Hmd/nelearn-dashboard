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
AS $$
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
  v_cohort_ids bigint[];
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF v_code = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Course code and English name are required' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT resolved_id), '{}') INTO v_cohort_ids
  FROM (
    SELECT COALESCE(
      t.cohort_id,
      (SELECT c.id FROM public.cohorts c WHERE c.department_id = t.department_id AND c.semester = t.semester LIMIT 1)
    ) AS resolved_id
    FROM jsonb_to_recordset(COALESCE(p_targets, '[]'::jsonb)) AS t(cohort_id bigint, department_id bigint, semester integer)
  ) sub
  WHERE resolved_id IS NOT NULL;

  IF p_course_id IS NULL THEN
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
    AND NOT (ct.cohort_id = ANY(v_cohort_ids));

  IF COALESCE(array_length(v_cohort_ids, 1), 0) > 0 THEN
    INSERT INTO public.course_targets (course_id, cohort_id)
    SELECT v_course_id, cid
    FROM unnest(v_cohort_ids) AS cid
    ON CONFLICT (course_id, cohort_id) DO NOTHING;
  END IF;

  RETURN v_course_id;
END;
$$;
