-- Simplify schema per user refinement:
-- 1. Replace public.batches + students.batch_id with immutable students.entry_year.
-- 2. Drop redundant department_id and semester from public.course_targets -> pure (course_id, cohort_id).
-- 3. Update all dependent SQL functions to use course_targets.cohort_id.

-- ============================================================================
-- 1. Replace batches with students.entry_year
-- ============================================================================
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS entry_year integer;

UPDATE public.students s
SET entry_year = COALESCE(b.entry_year, 2026)
FROM public.batches b
WHERE s.batch_id = b.id
  AND s.entry_year IS NULL;

UPDATE public.students
SET entry_year = EXTRACT(YEAR FROM now())::int
WHERE entry_year IS NULL;

ALTER TABLE public.students
  ALTER COLUMN entry_year SET NOT NULL,
  ALTER COLUMN entry_year SET DEFAULT EXTRACT(YEAR FROM now())::int;

DROP TRIGGER IF EXISTS trg_batches_propagate_students ON public.batches;
DROP TRIGGER IF EXISTS trg_students_sync_from_batch ON public.students;
DROP FUNCTION IF EXISTS public.propagate_batch_to_students();
DROP FUNCTION IF EXISTS public.sync_student_from_batch();
DROP FUNCTION IF EXISTS public.get_batch_student_counts();
DROP FUNCTION IF EXISTS public.get_department_batch_student_counts(bigint);
DROP FUNCTION IF EXISTS public.get_batch_department_student_counts(bigint);

ALTER TABLE public.students DROP COLUMN IF EXISTS batch_id;
DROP TABLE IF EXISTS public.batches CASCADE;

CREATE INDEX IF NOT EXISTS idx_students_entry_year ON public.students (entry_year);

-- ============================================================================
-- 2. Simplify course_targets to ONLY (course_id, cohort_id)
-- ============================================================================
DROP TRIGGER IF EXISTS trg_course_targets_sync_cohort ON public.course_targets;
DROP FUNCTION IF EXISTS private.sync_course_target_cohort();

DO $$
DECLARE
  v_pk_name text;
BEGIN
  SELECT conname INTO v_pk_name
  FROM pg_constraint
  WHERE conrelid = 'public.course_targets'::regclass AND contype = 'p';
  IF v_pk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.course_targets DROP CONSTRAINT %I', v_pk_name);
  END IF;
END $$;

ALTER TABLE public.course_targets
  DROP CONSTRAINT IF EXISTS course_targets_course_dept_unique,
  DROP COLUMN IF EXISTS department_id,
  DROP COLUMN IF EXISTS semester;

ALTER TABLE public.course_targets
  ADD CONSTRAINT course_targets_pkey PRIMARY KEY (course_id, cohort_id);

-- ============================================================================
-- 3. Update dependent functions to join course_targets -> cohorts via cohort_id
-- ============================================================================
CREATE OR REPLACE FUNCTION private.student_can_access_course(p_course_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.cohorts c
      ON c.department_id = s.department_id
     AND c.semester = s.semester
    JOIN public.course_targets ct
      ON ct.cohort_id = c.id
    WHERE s.auth_user_id = (SELECT auth.uid())
      AND s.status = 'active'
      AND ct.course_id = p_course_id
  );
$$;

CREATE OR REPLACE FUNCTION private.doctor_can_view_student(p_student_id text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.cohorts c
      ON c.department_id = s.department_id
     AND c.semester = s.semester
    JOIN public.course_targets ct
      ON ct.cohort_id = c.id
    JOIN public.course_doctors cd
      ON cd.course_id = ct.course_id
    WHERE s.student_id = p_student_id
      AND cd.doctor_id = private.current_doctor_id()
  );
$$;

CREATE OR REPLACE FUNCTION private.validate_session_cohort()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_sess record;
  v_cohort record;
  v_other_count int;
  v_other_sem smallint;
BEGIN
  SELECT id, course_id, session_type INTO v_sess
  FROM public.timetable_sessions WHERE id = NEW.session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session % not found', NEW.session_id USING ERRCODE = '23503';
  END IF;

  SELECT id, department_id, semester, student_count INTO v_cohort
  FROM public.cohorts WHERE id = NEW.cohort_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cohort % not found', NEW.cohort_id USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.course_targets ct
    WHERE ct.course_id = v_sess.course_id
      AND ct.cohort_id = NEW.cohort_id
  ) THEN
    RAISE EXCEPTION 'Cohort % (dept %, sem %) is not eligible for course % in course_targets',
      NEW.cohort_id, v_cohort.department_id, v_cohort.semester, v_sess.course_id
      USING ERRCODE = '23514';
  END IF;

  IF NEW.assigned_students > v_cohort.student_count THEN
    RAISE EXCEPTION 'assigned_students (%) exceeds cohort student_count (%)',
      NEW.assigned_students, v_cohort.student_count
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*), min(c.semester)
  INTO v_other_count, v_other_sem
  FROM public.timetable_session_cohorts tsc
  JOIN public.cohorts c ON c.id = tsc.cohort_id
  WHERE tsc.session_id = NEW.session_id
    AND tsc.cohort_id <> NEW.cohort_id;

  IF v_sess.session_type IN ('lab', 'practice') AND v_other_count > 0 THEN
    RAISE EXCEPTION 'Lab and practice sessions can only be assigned to one cohort'
      USING ERRCODE = '23514';
  END IF;

  IF v_sess.session_type = 'lecture' AND v_other_sem IS NOT NULL AND v_other_sem <> v_cohort.semester THEN
    RAISE EXCEPTION 'Shared lecture cohorts must belong to the same semester (% vs %)',
      v_other_sem, v_cohort.semester
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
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
BEGIN
  SELECT id, version_id, course_id, day_of_week, time_range INTO v_sess
  FROM public.timetable_sessions WHERE id = NEW.session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session % not found', NEW.session_id USING ERRCODE = '23503';
  END IF;

  SELECT sg.id, sg.cohort_id, sg.student_count
  INTO v_sg
  FROM public.cohort_subgroups sg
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

  NEW.version_id := v_sess.version_id;
  NEW.day_of_week := v_sess.day_of_week;
  NEW.time_range := v_sess.time_range;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_group_homework_students(p_homework_id bigint)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_hw public.homeworks;
  v_unassigned text[];
  v_total int;
  v_idx int := 1;
  v_group_size int;
  v_group_id bigint;
  v_code text;
  v_created int := 0;
  v_member text;
  v_i int;
BEGIN
  IF NOT (private.is_admin() OR private.doctor_can_access_homework(p_homework_id)) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT * INTO v_hw FROM public.homeworks WHERE id = p_homework_id;
  IF NOT FOUND OR v_hw.submission_mode <> 'group' THEN
    RAISE EXCEPTION 'Group homework not found';
  END IF;

  SELECT array_agg(s.student_id ORDER BY s.full_name, s.student_id)
  INTO v_unassigned
  FROM public.students s
  JOIN public.cohorts c
    ON c.department_id = s.department_id
   AND c.semester = s.semester
  JOIN public.course_targets ct
    ON ct.cohort_id = c.id
  WHERE ct.course_id = v_hw.course_id
    AND s.status = 'active'
    AND NOT EXISTS (
      SELECT 1 FROM public.homework_group_members m
      WHERE m.homework_id = p_homework_id AND m.student_id = s.student_id
    );

  v_total := COALESCE(array_length(v_unassigned, 1), 0);
  IF v_total = 0 THEN
    RETURN 0;
  END IF;

  v_group_size := GREATEST(v_hw.min_group_size, LEAST(v_hw.max_group_size, v_hw.max_group_size));

  WHILE v_idx <= v_total LOOP
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    v_member := v_unassigned[v_idx];

    INSERT INTO public.homework_groups (homework_id, name, join_code, leader_student_id)
    VALUES (p_homework_id, 'Team ' || v_code, v_code, v_member)
    RETURNING id INTO v_group_id;

    FOR v_i IN 0..(v_group_size - 1) LOOP
      EXIT WHEN (v_idx + v_i) > v_total;
      INSERT INTO public.homework_group_members (group_id, homework_id, student_id, role)
      VALUES (
        v_group_id,
        p_homework_id,
        v_unassigned[v_idx + v_i],
        CASE WHEN v_i = 0 THEN 'leader' ELSE 'member' END
      );
    END LOOP;

    v_created := v_created + 1;
    v_idx := v_idx + v_group_size;
  END LOOP;

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_department_summary_counts()
RETURNS TABLE(department_id bigint, student_count bigint, course_count bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT d.id AS department_id,
         (SELECT COUNT(*) FROM public.students s WHERE s.department_id = d.id)::bigint AS student_count,
         (SELECT COUNT(DISTINCT ct.course_id)
          FROM public.course_targets ct
          JOIN public.cohorts c ON c.id = ct.cohort_id
          WHERE c.department_id = d.id)::bigint AS course_count
  FROM public.departments d;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_semester_courses(
  p_department_id bigint,
  p_semester integer,
  p_course_ids bigint[] DEFAULT '{}'::bigint[]
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public', 'private'
AS $$
DECLARE
  v_cohort_id bigint;
  v_course_ids bigint[];
  v_no_doc_code text;
  v_conflict_code text;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_department_id) THEN
    RAISE EXCEPTION 'Department not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_semester IS NULL OR p_semester < 1 OR p_semester > 10 THEN
    RAISE EXCEPTION 'Semester must be between 1 and 10' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_cohort_id
  FROM public.cohorts
  WHERE department_id = p_department_id AND semester = p_semester;

  IF v_cohort_id IS NULL THEN
    INSERT INTO public.cohorts (department_id, semester, student_count, target_active_days)
    VALUES (
      p_department_id,
      p_semester::smallint,
      0,
      CASE WHEN p_semester <= 2 THEN 5 WHEN p_semester <= 4 THEN 4 ELSE 3 END::smallint
    )
    RETURNING id INTO v_cohort_id;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT x), '{}') INTO v_course_ids
  FROM unnest(COALESCE(p_course_ids, '{}')) AS x
  WHERE x IS NOT NULL;

  SELECT c.code INTO v_no_doc_code
  FROM unnest(v_course_ids) AS cid
  JOIN public.courses c ON c.id = cid
  WHERE NOT EXISTS (SELECT 1 FROM public.course_doctors cd WHERE cd.course_id = cid)
  LIMIT 1;

  IF v_no_doc_code IS NOT NULL THEN
    RAISE EXCEPTION 'Course % must have at least one assigned doctor before assigning it to a semester', v_no_doc_code
      USING ERRCODE = '22023';
  END IF;

  SELECT crs.code INTO v_conflict_code
  FROM unnest(v_course_ids) AS cid
  JOIN public.course_targets ct ON ct.course_id = cid
  JOIN public.cohorts coh ON coh.id = ct.cohort_id
  JOIN public.courses crs ON crs.id = cid
  WHERE coh.department_id = p_department_id
    AND coh.semester <> p_semester
  LIMIT 1;

  IF v_conflict_code IS NOT NULL THEN
    RAISE EXCEPTION 'Course % is already assigned to another semester in this department', v_conflict_code
      USING ERRCODE = '23505';
  END IF;

  DELETE FROM public.course_targets
  WHERE cohort_id = v_cohort_id
    AND NOT (course_id = ANY(v_course_ids));

  IF COALESCE(array_length(v_course_ids, 1), 0) > 0 THEN
    INSERT INTO public.course_targets (course_id, cohort_id)
    SELECT cid, v_cohort_id
    FROM unnest(v_course_ids) AS cid
    ON CONFLICT (course_id, cohort_id) DO NOTHING;
  END IF;
END;
$$;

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

  -- Resolve target cohort_ids (accepts either cohort_id or department_id+semester in JSON)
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
    IF COALESCE(array_length(v_cohort_ids, 1), 0) > 0 THEN
      RAISE EXCEPTION 'Assign at least one doctor to the course before assigning it to a cohort'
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
    IF COALESCE(array_length(v_cohort_ids, 1), 0) > 0
       AND NOT EXISTS (SELECT 1 FROM public.course_doctors cd WHERE cd.course_id = p_course_id) THEN
      RAISE EXCEPTION 'Assign at least one doctor to the course before assigning it to a cohort'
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
