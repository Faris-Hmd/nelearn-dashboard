-- Schema cleanups requested after reviewing the live relationship diagram:
-- 1. Link course_targets directly to cohorts(id) via NOT NULL FK + auto-sync trigger.
-- 2. Auto-recount cohorts & cohort_subgroups whenever students change dept/semester/status or a batch promotes.
-- 3. Add session_type ('lecture' | 'lab' | 'practice') to course_doctors and auto-pick doctor_id on timetable_sessions.

-- ============================================================================
-- 1. course_targets.cohort_id -> public.cohorts(id)
-- ============================================================================
ALTER TABLE public.course_targets
  ADD COLUMN IF NOT EXISTS cohort_id bigint REFERENCES public.cohorts(id) ON DELETE CASCADE;

-- Ensure every (department_id, semester) referenced by course_targets has a cohort row
INSERT INTO public.cohorts (department_id, semester, student_count, target_active_days)
SELECT DISTINCT ct.department_id, ct.semester::smallint, 0,
  CASE
    WHEN ct.semester <= 2 THEN 5
    WHEN ct.semester <= 4 THEN 4
    ELSE 3
  END::smallint
FROM public.course_targets ct
LEFT JOIN public.cohorts c
  ON c.department_id = ct.department_id AND c.semester = ct.semester
WHERE c.id IS NULL
ON CONFLICT (department_id, semester) DO NOTHING;

UPDATE public.course_targets ct
SET cohort_id = c.id
FROM public.cohorts c
WHERE c.department_id = ct.department_id
  AND c.semester = ct.semester
  AND ct.cohort_id IS NULL;

ALTER TABLE public.course_targets
  ALTER COLUMN cohort_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_course_targets_cohort
  ON public.course_targets (cohort_id);

CREATE OR REPLACE FUNCTION private.sync_course_target_cohort()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cohort record;
BEGIN
  IF NEW.cohort_id IS NOT NULL THEN
    SELECT id, department_id, semester INTO v_cohort
    FROM public.cohorts
    WHERE id = NEW.cohort_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cohort % does not exist', NEW.cohort_id USING ERRCODE = '23503';
    END IF;
    NEW.department_id := v_cohort.department_id;
    NEW.semester := v_cohort.semester;
  ELSE
    SELECT id INTO NEW.cohort_id
    FROM public.cohorts
    WHERE department_id = NEW.department_id AND semester = NEW.semester;

    IF NEW.cohort_id IS NULL THEN
      INSERT INTO public.cohorts (department_id, semester, student_count, target_active_days)
      VALUES (
        NEW.department_id,
        NEW.semester::smallint,
        0,
        CASE WHEN NEW.semester <= 2 THEN 5 WHEN NEW.semester <= 4 THEN 4 ELSE 3 END::smallint
      )
      RETURNING id INTO NEW.cohort_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_course_targets_sync_cohort ON public.course_targets;
CREATE TRIGGER trg_course_targets_sync_cohort
  BEFORE INSERT OR UPDATE ON public.course_targets
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_course_target_cohort();

-- ============================================================================
-- 2. Auto-sync cohorts & cohort_subgroups counts on student & batch changes
-- ============================================================================
CREATE OR REPLACE FUNCTION private.refresh_cohort_counts(p_dept_id bigint, p_sem integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cohort_id bigint;
  v_total int;
BEGIN
  IF p_dept_id IS NULL OR p_sem IS NULL THEN
    RETURN;
  END IF;

  SELECT count(*)::int INTO v_total
  FROM public.students
  WHERE department_id = p_dept_id
    AND semester = p_sem
    AND COALESCE(status, 'active') = 'active';

  SELECT id INTO v_cohort_id
  FROM public.cohorts
  WHERE department_id = p_dept_id AND semester = p_sem;

  IF v_cohort_id IS NULL THEN
    IF v_total > 0 THEN
      INSERT INTO public.cohorts (department_id, semester, student_count, target_active_days)
      VALUES (
        p_dept_id,
        p_sem::smallint,
        v_total,
        CASE WHEN p_sem <= 2 THEN 5 WHEN p_sem <= 4 THEN 4 ELSE 3 END::smallint
      )
      RETURNING id INTO v_cohort_id;
    ELSE
      RETURN;
    END IF;
  ELSE
    UPDATE public.cohorts
    SET student_count = v_total, updated_at = now()
    WHERE id = v_cohort_id;
  END IF;

  -- Update subgroup counts for this cohort
  UPDATE public.cohort_subgroups sg
  SET student_count = COALESCE((
    SELECT count(*)::int
    FROM public.students st
    WHERE st.subgroup_id = sg.id
      AND COALESCE(st.status, 'active') = 'active'
  ), 0)
  WHERE sg.cohort_id = v_cohort_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.sync_student_cohort_counts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('app.skip_student_cohort_sync', true) = '1' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    PERFORM private.refresh_cohort_counts(OLD.department_id, OLD.semester);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM private.refresh_cohort_counts(NEW.department_id, NEW.semester);
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.department_id IS DISTINCT FROM NEW.department_id
       OR OLD.semester IS DISTINCT FROM NEW.semester THEN
      PERFORM private.refresh_cohort_counts(OLD.department_id, OLD.semester);
    END IF;
    PERFORM private.refresh_cohort_counts(NEW.department_id, NEW.semester);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_sync_cohort_counts ON public.students;
CREATE TRIGGER trg_students_sync_cohort_counts
  AFTER INSERT OR UPDATE OF department_id, semester, status, subgroup_id OR DELETE
  ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION private.sync_student_cohort_counts();

-- Also guard bulk sync inside admin_sync_cohorts_from_students & enhance batch promotion
CREATE OR REPLACE FUNCTION public.propagate_batch_to_students()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'private'
AS $$
BEGIN
  IF NEW.current_semester IS DISTINCT FROM OLD.current_semester THEN
    UPDATE public.students
    SET semester = NEW.current_semester
    WHERE batch_id = NEW.id
      AND semester IS DISTINCT FROM NEW.current_semester;
  END IF;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. course_doctors.session_type + auto-pick doctor_id on timetable_sessions
-- ============================================================================
ALTER TABLE public.course_doctors
  ADD COLUMN IF NOT EXISTS session_type text NOT NULL DEFAULT 'lecture'
  CHECK (session_type IN ('lecture', 'lab', 'practice'));

-- Update PK to (course_id, doctor_id, session_type) so a TA can be assigned both lab & practice
DO $$
DECLARE
  v_pk_name text;
BEGIN
  SELECT conname INTO v_pk_name
  FROM pg_constraint
  WHERE conrelid = 'public.course_doctors'::regclass AND contype = 'p';
  IF v_pk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.course_doctors DROP CONSTRAINT %I', v_pk_name);
  END IF;
  ALTER TABLE public.course_doctors
    ADD CONSTRAINT course_doctors_pkey PRIMARY KEY (course_id, doctor_id, session_type);
END $$;

-- Backfill existing teacher rows: lab if course has labs, else practice
UPDATE public.course_doctors cd
SET session_type = CASE
  WHEN c.lab_sessions_per_week > 0 THEN 'lab'
  WHEN c.practice_sessions_per_week > 0 THEN 'practice'
  ELSE 'lab'
END
FROM public.doctors d, public.courses c
WHERE cd.doctor_id = d.id
  AND cd.course_id = c.id
  AND d.staff_role = 'teacher'
  AND cd.session_type = 'lecture';

-- For courses that have BOTH lab and practice, also assign the course's teacher(s) to 'practice'
INSERT INTO public.course_doctors (course_id, doctor_id, session_type)
SELECT cd.course_id, cd.doctor_id, 'practice'
FROM public.course_doctors cd
JOIN public.doctors d ON d.id = cd.doctor_id
JOIN public.courses c ON c.id = cd.course_id
WHERE d.staff_role = 'teacher'
  AND cd.session_type = 'lab'
  AND c.practice_sessions_per_week > 0
ON CONFLICT (course_id, doctor_id, session_type) DO NOTHING;

-- Enhance validate_timetable_session:
--   (a) Auto-pick NEW.doctor_id from course_doctors if NULL
--   (b) Block lab sessions when course.lab_sessions_per_week = 0, and practice when practice_sessions_per_week = 0
CREATE OR REPLACE FUNCTION private.validate_timetable_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver_status text;
  v_room record;
  v_doc record;
  v_course record;
  v_settings record;
  v_brk jsonb;
  v_brk_start int;
  v_brk_end int;
  v_sess_range int4range;
  v_expected_per_group int;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.version_id = OLD.version_id
     AND NEW.course_id = OLD.course_id
     AND NEW.doctor_id = OLD.doctor_id
     AND NEW.room_id = OLD.room_id
     AND NEW.session_type = OLD.session_type
     AND NEW.student_count = OLD.student_count
     AND NEW.split_groups = OLD.split_groups
     AND NEW.per_group_students = OLD.per_group_students
     AND NEW.day_of_week = OLD.day_of_week
     AND NEW.start_time = OLD.start_time
     AND NEW.end_time = OLD.end_time THEN
    RETURN NEW;
  END IF;

  -- Auto-pick assigned doctor / lab TA from course_doctors when doctor_id is omitted
  IF NEW.doctor_id IS NULL THEN
    SELECT cd.doctor_id INTO NEW.doctor_id
    FROM public.course_doctors cd
    JOIN public.doctors d ON d.id = cd.doctor_id AND d.is_active
    WHERE cd.course_id = NEW.course_id
      AND cd.session_type = NEW.session_type
    ORDER BY cd.doctor_id
    LIMIT 1;

    IF NEW.doctor_id IS NULL THEN
      RAISE EXCEPTION 'No active % instructor assigned in course_doctors for course %',
        NEW.session_type, NEW.course_id
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT status INTO v_ver_status FROM public.timetable_versions WHERE id = NEW.version_id;
  IF v_ver_status IS NULL THEN
    RAISE EXCEPTION 'Timetable version % not found', NEW.version_id USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.status := v_ver_status;
  END IF;

  v_expected_per_group := ceil(NEW.student_count::numeric / NEW.split_groups)::int;
  IF NEW.per_group_students < v_expected_per_group THEN
    RAISE EXCEPTION 'per_group_students (%) cannot be less than ceil(% / %)',
      NEW.per_group_students, NEW.student_count, NEW.split_groups
      USING ERRCODE = '23514';
  END IF;

  SELECT id, name, type, capacity, lab_type, is_active INTO v_room
  FROM public.rooms WHERE id = NEW.room_id;
  IF NOT FOUND OR NOT v_room.is_active THEN
    RAISE EXCEPTION 'Room % is inactive or not found', NEW.room_id USING ERRCODE = '23514';
  END IF;

  SELECT id, full_name, staff_role, available_days, is_active INTO v_doc
  FROM public.doctors WHERE id = NEW.doctor_id;
  IF NOT FOUND OR NOT v_doc.is_active THEN
    RAISE EXCEPTION 'Instructor % is inactive or not found', NEW.doctor_id USING ERRCODE = '23514';
  END IF;

  SELECT id, code, required_lab_type, lecture_sessions_per_week, lab_sessions_per_week, practice_sessions_per_week
  INTO v_course
  FROM public.courses WHERE id = NEW.course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course % not found', NEW.course_id USING ERRCODE = '23503';
  END IF;

  SELECT * INTO v_settings FROM public.timetable_settings WHERE id = 1;

  IF v_room.capacity < NEW.per_group_students THEN
    RAISE EXCEPTION 'Room % capacity (%) is smaller than session group size (%)',
      v_room.name, v_room.capacity, NEW.per_group_students
      USING ERRCODE = '23514';
  END IF;

  IF NEW.session_type = 'lecture' THEN
    IF v_course.lecture_sessions_per_week <= 0 THEN
      RAISE EXCEPTION 'Course % has no lecture sessions configured', v_course.code USING ERRCODE = '23514';
    END IF;
    IF v_room.type <> 'lecture_hall' THEN
      RAISE EXCEPTION 'Lecture session must use a lecture_hall, got %', v_room.type USING ERRCODE = '23514';
    END IF;
    IF v_doc.staff_role <> 'doctor' THEN
      RAISE EXCEPTION 'Only doctors can teach lecture sessions (staff % is %)', v_doc.full_name, v_doc.staff_role
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.session_type = 'lab' THEN
    IF v_course.lab_sessions_per_week <= 0 THEN
      RAISE EXCEPTION 'Course % has no lab sessions configured', v_course.code USING ERRCODE = '23514';
    END IF;
    IF v_room.type <> 'lab' THEN
      RAISE EXCEPTION 'Lab session must use a lab room, got %', v_room.type USING ERRCODE = '23514';
    END IF;
    IF v_course.required_lab_type IS NOT NULL AND v_room.lab_type IS DISTINCT FROM v_course.required_lab_type THEN
      RAISE EXCEPTION 'Lab room type (%) does not match course % required lab type (%)',
        v_room.lab_type, v_course.code, v_course.required_lab_type
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.session_type = 'practice' THEN
    IF v_course.practice_sessions_per_week <= 0 THEN
      RAISE EXCEPTION 'Course % has no practice sessions configured', v_course.code USING ERRCODE = '23514';
    END IF;
    IF v_room.type <> 'lecture_hall' THEN
      RAISE EXCEPTION 'Practice session must use a lecture_hall, got %', v_room.type USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NOT (NEW.day_of_week = ANY(v_doc.available_days)) THEN
    RAISE EXCEPTION 'Instructor % is not available on day %', v_doc.full_name, NEW.day_of_week
      USING ERRCODE = '23514';
  END IF;

  IF NOT (NEW.day_of_week = ANY(v_settings.working_days)) THEN
    RAISE EXCEPTION 'Day % is not a configured working day', NEW.day_of_week USING ERRCODE = '23514';
  END IF;

  IF NEW.start_time < v_settings.day_start_time OR NEW.end_time > v_settings.day_end_time THEN
    RAISE EXCEPTION 'Session %-% falls outside working hours %-%',
      NEW.start_time, NEW.end_time, v_settings.day_start_time, v_settings.day_end_time
      USING ERRCODE = '23514';
  END IF;

  v_sess_range := int4range(
    (extract(hour FROM NEW.start_time)::int * 60 + extract(minute FROM NEW.start_time)::int),
    (extract(hour FROM NEW.end_time)::int * 60 + extract(minute FROM NEW.end_time)::int),
    '[)'
  );

  FOR v_brk IN SELECT * FROM jsonb_array_elements(COALESCE(v_settings.breaks, '[]'::jsonb)) LOOP
    v_brk_start := extract(hour FROM (v_brk->>'start_time')::time)::int * 60
                 + extract(minute FROM (v_brk->>'start_time')::time)::int;
    v_brk_end   := extract(hour FROM (v_brk->>'end_time')::time)::int * 60
                 + extract(minute FROM (v_brk->>'end_time')::time)::int;
    IF v_sess_range && int4range(v_brk_start, v_brk_end, '[)') THEN
      RAISE EXCEPTION 'Session %-% overlaps break window %-%',
        NEW.start_time, NEW.end_time, v_brk->>'start_time', v_brk->>'end_time'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM public.room_availability ra
    WHERE ra.room_id = NEW.room_id
      AND ra.day_of_week = NEW.day_of_week
      AND ra.avail_range @> v_sess_range
  ) THEN
    RAISE EXCEPTION 'Room % is not available on day % during %-%',
      v_room.name, NEW.day_of_week, NEW.start_time, NEW.end_time
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
