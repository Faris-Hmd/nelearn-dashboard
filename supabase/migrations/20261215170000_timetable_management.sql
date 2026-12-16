-- Migration: Rooms, Labs, Practice, Subgroups & Weekly Timetable Management (Phases 1-3)
-- Non-breaking: adds new tables/columns/RPCs while keeping existing admin_save_course intact.

SET search_path TO public, extensions;

-- 1. Enable btree_gist in extensions schema
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- 2. Additive extensions to existing tables
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS lecture_sessions_per_week smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS lab_sessions_per_week smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS practice_sessions_per_week smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS required_lab_type text NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_lecture_sessions_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_lecture_sessions_check CHECK (lecture_sessions_per_week BETWEEN 0 AND 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_lab_sessions_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_lab_sessions_check CHECK (lab_sessions_per_week BETWEEN 0 AND 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_practice_sessions_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_practice_sessions_check CHECK (practice_sessions_per_week BETWEEN 0 AND 5);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_required_lab_type_check') THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_required_lab_type_check CHECK (
        (lab_sessions_per_week = 0 AND required_lab_type IS NULL) OR
        (lab_sessions_per_week > 0 AND required_lab_type IS NOT NULL AND btrim(required_lab_type) <> '')
      );
  END IF;
END $$;

ALTER TABLE public.doctors
  ADD COLUMN IF NOT EXISTS staff_role text NOT NULL DEFAULT 'doctor',
  ADD COLUMN IF NOT EXISTS available_days smallint[] NOT NULL DEFAULT ARRAY[0,1,2,3,4]::smallint[],
  ADD COLUMN IF NOT EXISTS max_days_per_week smallint NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doctors_staff_role_check') THEN
    ALTER TABLE public.doctors
      ADD CONSTRAINT doctors_staff_role_check CHECK (staff_role IN ('doctor', 'teacher'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doctors_available_days_check') THEN
    ALTER TABLE public.doctors
      ADD CONSTRAINT doctors_available_days_check CHECK (
        cardinality(available_days) >= 1 AND available_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doctors_max_days_per_week_check') THEN
    ALTER TABLE public.doctors
      ADD CONSTRAINT doctors_max_days_per_week_check CHECK (
        max_days_per_week IS NULL OR (max_days_per_week BETWEEN 1 AND 7)
      );
  END IF;
END $$;

ALTER TABLE public.chapters
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'lecture';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chapters_category_check') THEN
    ALTER TABLE public.chapters
      ADD CONSTRAINT chapters_category_check CHECK (category IN ('lecture', 'lab', 'practice'));
  END IF;
END $$;

-- 3. Rooms & Weekly Availability
CREATE TABLE IF NOT EXISTS public.rooms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE,
  name_ar text NULL,
  type text NOT NULL CHECK (type IN ('lecture_hall', 'lab')),
  capacity integer NOT NULL CHECK (capacity > 0),
  lab_type text NULL,
  building text NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rooms_lab_type_check CHECK (
    (type = 'lecture_hall' AND lab_type IS NULL) OR
    (type = 'lab' AND lab_type IS NOT NULL AND btrim(lab_type) <> '')
  )
);

CREATE TABLE IF NOT EXISTS public.room_availability (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id bigint NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  avail_range int4range GENERATED ALWAYS AS (
    int4range(
      (extract(hour FROM start_time)::int * 60 + extract(minute FROM start_time)::int),
      (extract(hour FROM end_time)::int * 60 + extract(minute FROM end_time)::int),
      '[)'
    )
  ) STORED,
  CONSTRAINT room_availability_no_overlap EXCLUDE USING gist (
    room_id WITH =,
    day_of_week WITH =,
    avail_range WITH &&
  )
);
CREATE INDEX IF NOT EXISTS room_availability_room_day_idx
  ON public.room_availability (room_id, day_of_week);

-- 4. Cohorts & Subgroups
CREATE TABLE IF NOT EXISTS public.cohorts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  department_id bigint NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  semester smallint NOT NULL CHECK (semester BETWEEN 1 AND 10),
  student_count integer NOT NULL CHECK (student_count > 0),
  target_active_days smallint NULL CHECK (target_active_days BETWEEN 1 AND 7),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cohorts_dept_semester_unique UNIQUE (department_id, semester)
);
CREATE INDEX IF NOT EXISTS cohorts_semester_idx ON public.cohorts (semester);

CREATE TABLE IF NOT EXISTS public.cohort_subgroups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cohort_id bigint NOT NULL REFERENCES public.cohorts(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (btrim(code) <> ''),
  student_count integer NOT NULL CHECK (student_count > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cohort_subgroups_cohort_code_unique UNIQUE (cohort_id, code)
);
CREATE INDEX IF NOT EXISTS cohort_subgroups_cohort_idx ON public.cohort_subgroups (cohort_id);

-- Direct subgroup membership on public.students
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS subgroup_id bigint NULL REFERENCES public.cohort_subgroups(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS students_subgroup_id_idx ON public.students (subgroup_id);

CREATE OR REPLACE FUNCTION private.validate_student_subgroup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_dept_id bigint;
  v_sem smallint;
BEGIN
  -- If batch promotion changed department or semester while keeping old subgroup_id, clear safely
  IF TG_OP = 'UPDATE'
     AND (NEW.department_id IS DISTINCT FROM OLD.department_id OR NEW.semester IS DISTINCT FROM OLD.semester)
     AND NEW.subgroup_id IS NOT DISTINCT FROM OLD.subgroup_id THEN
    NEW.subgroup_id := NULL;
    RETURN NEW;
  END IF;

  IF NEW.subgroup_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT c.department_id, c.semester
  INTO v_dept_id, v_sem
  FROM public.cohort_subgroups sg
  JOIN public.cohorts c ON c.id = sg.cohort_id
  WHERE sg.id = NEW.subgroup_id;

  IF v_dept_id IS NULL THEN
    RAISE EXCEPTION 'Subgroup % does not exist', NEW.subgroup_id USING ERRCODE = '23503';
  END IF;

  IF v_dept_id <> NEW.department_id OR v_sem <> NEW.semester THEN
    RAISE EXCEPTION 'Subgroup % does not belong to student cohort (dept %, sem %)',
      NEW.subgroup_id, NEW.department_id, NEW.semester
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_students_validate_subgroup ON public.students;
CREATE TRIGGER trg_students_validate_subgroup
  BEFORE INSERT OR UPDATE OF department_id, semester, subgroup_id ON public.students
  FOR EACH ROW EXECUTE FUNCTION private.validate_student_subgroup();

-- 5. Timetable Settings (Singleton)
CREATE TABLE IF NOT EXISTS public.timetable_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  working_days smallint[] NOT NULL DEFAULT ARRAY[0,1,2,3,4]::smallint[],
  slot_duration_minutes smallint NOT NULL DEFAULT 120 CHECK (slot_duration_minutes IN (45, 60, 90, 120)),
  day_start_time time NOT NULL DEFAULT '08:00',
  day_end_time time NOT NULL DEFAULT '17:00',
  breaks jsonb NOT NULL DEFAULT '[{"start_time":"12:00","end_time":"13:00","label":"Midday Break"}]'::jsonb,
  split_mode text NOT NULL DEFAULT 'separate_sections' CHECK (split_mode IN ('in_slot', 'separate_sections')),
  max_consecutive_hours_cohort smallint NOT NULL DEFAULT 4 CHECK (max_consecutive_hours_cohort BETWEEN 2 AND 12),
  max_doctor_days_per_week smallint NOT NULL DEFAULT 2 CHECK (max_doctor_days_per_week BETWEEN 1 AND 7),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timetable_settings_hours_check CHECK (day_end_time > day_start_time),
  CONSTRAINT timetable_settings_days_check CHECK (
    cardinality(working_days) >= 1 AND working_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[]
  )
);

INSERT INTO public.timetable_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 6. Timetable Versions
CREATE TABLE IF NOT EXISTS public.timetable_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version_number integer NOT NULL UNIQUE,
  label text NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  split_mode_snapshot text NOT NULL DEFAULT 'separate_sections' CHECK (split_mode_snapshot IN ('in_slot', 'separate_sections')),
  validation_summary jsonb NULL,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  published_at timestamptz NULL,
  published_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS timetable_versions_one_draft_idx
  ON public.timetable_versions ((true)) WHERE status = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS timetable_versions_one_published_idx
  ON public.timetable_versions ((true)) WHERE status = 'published';

-- 7. Timetable Sessions + Deferrable GiST Exclusion Constraints
CREATE TABLE IF NOT EXISTS public.timetable_sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version_id bigint NOT NULL REFERENCES public.timetable_versions(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  course_id bigint NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  doctor_id bigint NOT NULL REFERENCES public.doctors(id) ON DELETE RESTRICT,
  room_id bigint NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  session_type text NOT NULL CHECK (session_type IN ('lecture', 'lab', 'practice')),
  section_label text NULL,
  student_count integer NOT NULL CHECK (student_count > 0),
  split_groups smallint NOT NULL DEFAULT 1 CHECK (split_groups BETWEEN 1 AND 3),
  per_group_students integer NOT NULL CHECK (per_group_students > 0),
  per_group_minutes smallint NULL CHECK (per_group_minutes IS NULL OR per_group_minutes >= 30),
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time),
  time_range int4range GENERATED ALWAYS AS (
    int4range(
      (extract(hour FROM start_time)::int * 60 + extract(minute FROM start_time)::int),
      (extract(hour FROM end_time)::int * 60 + extract(minute FROM end_time)::int),
      '[)'
    )
  ) STORED,
  is_manually_modified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT timetable_sessions_lecture_unsplit CHECK (session_type <> 'lecture' OR split_groups = 1),
  CONSTRAINT timetable_sessions_room_no_overlap EXCLUDE USING gist (
    version_id WITH =,
    room_id WITH =,
    day_of_week WITH =,
    time_range WITH &&
  ) DEFERRABLE INITIALLY IMMEDIATE,
  CONSTRAINT timetable_sessions_doctor_no_overlap EXCLUDE USING gist (
    version_id WITH =,
    doctor_id WITH =,
    day_of_week WITH =,
    time_range WITH &&
  ) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX IF NOT EXISTS timetable_sessions_version_status_idx ON public.timetable_sessions (version_id, status);
CREATE INDEX IF NOT EXISTS timetable_sessions_course_idx ON public.timetable_sessions (course_id);
CREATE INDEX IF NOT EXISTS timetable_sessions_doctor_idx ON public.timetable_sessions (doctor_id);
CREATE INDEX IF NOT EXISTS timetable_sessions_room_idx ON public.timetable_sessions (room_id);

-- 8. Timetable Session Cohorts (cohort-level linkage & eligibility)
CREATE TABLE IF NOT EXISTS public.timetable_session_cohorts (
  session_id bigint NOT NULL REFERENCES public.timetable_sessions(id) ON DELETE CASCADE,
  cohort_id bigint NOT NULL REFERENCES public.cohorts(id) ON DELETE CASCADE,
  assigned_students integer NOT NULL CHECK (assigned_students > 0),
  PRIMARY KEY (session_id, cohort_id)
);
CREATE INDEX IF NOT EXISTS timetable_session_cohorts_cohort_idx ON public.timetable_session_cohorts (cohort_id);

-- 9. Timetable Session Subgroups + Deferrable GiST Exclusion Constraint
-- Whole-cohort lectures attach ALL subgroups of each participating cohort.
-- Subgroup labs/practices attach ONLY the assigned subgroup(s), enabling non-overlapping subgroup concurrency!
CREATE TABLE IF NOT EXISTS public.timetable_session_subgroups (
  session_id bigint NOT NULL REFERENCES public.timetable_sessions(id) ON DELETE CASCADE,
  subgroup_id bigint NOT NULL REFERENCES public.cohort_subgroups(id) ON DELETE CASCADE,
  assigned_students integer NOT NULL CHECK (assigned_students > 0),
  version_id bigint NOT NULL,
  day_of_week smallint NOT NULL,
  time_range int4range NOT NULL,
  PRIMARY KEY (session_id, subgroup_id),
  CONSTRAINT timetable_session_subgroups_no_overlap EXCLUDE USING gist (
    version_id WITH =,
    subgroup_id WITH =,
    day_of_week WITH =,
    time_range WITH &&
  ) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX IF NOT EXISTS timetable_session_subgroups_sg_idx ON public.timetable_session_subgroups (subgroup_id);

-- 10. Timetable Session Groups (sub-windows when split_groups > 1 in 'in_slot' mode)
CREATE TABLE IF NOT EXISTS public.timetable_session_groups (
  session_id bigint NOT NULL REFERENCES public.timetable_sessions(id) ON DELETE CASCADE,
  group_index smallint NOT NULL CHECK (group_index BETWEEN 1 AND 3),
  group_label text NOT NULL,
  student_count integer NOT NULL CHECK (student_count > 0),
  sub_start_time time NOT NULL,
  sub_end_time time NOT NULL CHECK (sub_end_time > sub_start_time),
  PRIMARY KEY (session_id, group_index)
);

-- 11. Timetable Audit Log
CREATE TABLE IF NOT EXISTS public.timetable_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version_id bigint NULL REFERENCES public.timetable_versions(id) ON DELETE SET NULL,
  actor_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN (
    'generate_draft', 'clone_to_draft', 'create_session', 'update_session',
    'move_session', 'swap_sessions', 'delete_session', 'publish', 'unpublish',
    'rollback', 'discard_draft', 'update_settings', 'sync_cohorts'
  )),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS timetable_audit_log_created_idx ON public.timetable_audit_log (created_at DESC);

-- 12. updated_at Triggers (reusing private.touch_updated_at)
DROP TRIGGER IF EXISTS trg_rooms_updated_at ON public.rooms;
CREATE TRIGGER trg_rooms_updated_at BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_cohorts_updated_at ON public.cohorts;
CREATE TRIGGER trg_cohorts_updated_at BEFORE UPDATE ON public.cohorts FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_timetable_settings_updated_at ON public.timetable_settings;
CREATE TRIGGER trg_timetable_settings_updated_at BEFORE UPDATE ON public.timetable_settings FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_timetable_versions_updated_at ON public.timetable_versions;
CREATE TRIGGER trg_timetable_versions_updated_at BEFORE UPDATE ON public.timetable_versions FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_timetable_sessions_updated_at ON public.timetable_sessions;
CREATE TRIGGER trg_timetable_sessions_updated_at BEFORE UPDATE ON public.timetable_sessions FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

-- 13. Non-Exclusion Hard-Constraint Validation Triggers
CREATE OR REPLACE FUNCTION private.validate_timetable_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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
  -- Allow status-only lifecycle transitions (e.g., archiving old versions) without re-checking current room/doctor state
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

  SELECT status INTO v_ver_status FROM public.timetable_versions WHERE id = NEW.version_id;
  IF v_ver_status IS NULL THEN
    RAISE EXCEPTION 'Timetable version % not found', NEW.version_id USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.status := v_ver_status;
  END IF;

  -- Compute expected per-group students
  v_expected_per_group := ceil(NEW.student_count::numeric / NEW.split_groups)::int;
  IF NEW.per_group_students < v_expected_per_group THEN
    RAISE EXCEPTION 'per_group_students (%) cannot be less than ceil(% / %)',
      NEW.per_group_students, NEW.student_count, NEW.split_groups
      USING ERRCODE = '23514';
  END IF;

  -- Load room, doctor, course, settings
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

  SELECT id, code, required_lab_type INTO v_course
  FROM public.courses WHERE id = NEW.course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course % not found', NEW.course_id USING ERRCODE = '23503';
  END IF;

  SELECT * INTO v_settings FROM public.timetable_settings WHERE id = 1;

  -- Room capacity check
  IF v_room.capacity < NEW.per_group_students THEN
    RAISE EXCEPTION 'Room % capacity (%) is smaller than session group size (%)',
      v_room.name, v_room.capacity, NEW.per_group_students
      USING ERRCODE = '23514';
  END IF;

  -- Room type & lab_type match + staff role match
  IF NEW.session_type = 'lecture' THEN
    IF v_room.type <> 'lecture_hall' THEN
      RAISE EXCEPTION 'Lecture session must use a lecture_hall, got %', v_room.type USING ERRCODE = '23514';
    END IF;
    IF v_doc.staff_role <> 'doctor' THEN
      RAISE EXCEPTION 'Only doctors can teach lecture sessions (staff % is %)', v_doc.full_name, v_doc.staff_role
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.session_type = 'lab' THEN
    IF v_room.type <> 'lab' THEN
      RAISE EXCEPTION 'Lab session must use a lab room, got %', v_room.type USING ERRCODE = '23514';
    END IF;
    IF v_course.required_lab_type IS NOT NULL AND v_room.lab_type IS DISTINCT FROM v_course.required_lab_type THEN
      RAISE EXCEPTION 'Lab room type (%) does not match course % required lab type (%)',
        v_room.lab_type, v_course.code, v_course.required_lab_type
        USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.session_type = 'practice' THEN
    IF v_room.type <> 'lecture_hall' THEN
      RAISE EXCEPTION 'Practice session must use a lecture_hall, got %', v_room.type USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Doctor available days
  IF NOT (NEW.day_of_week = ANY(v_doc.available_days)) THEN
    RAISE EXCEPTION 'Instructor % is not available on day %', v_doc.full_name, NEW.day_of_week
      USING ERRCODE = '23514';
  END IF;

  -- Timetable settings bounds & working days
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

  -- Breaks overlap check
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

  -- Room availability containment (0 windows = unavailable)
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

DROP TRIGGER IF EXISTS trg_timetable_sessions_validate ON public.timetable_sessions;
CREATE TRIGGER trg_timetable_sessions_validate
  BEFORE INSERT OR UPDATE ON public.timetable_sessions
  FOR EACH ROW EXECUTE FUNCTION private.validate_timetable_session();

-- Propagate session slot changes down to timetable_session_subgroups (firing GiST exclusion)
CREATE OR REPLACE FUNCTION private.sync_session_subgroups_slot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.version_id IS DISTINCT FROM OLD.version_id
     OR NEW.day_of_week IS DISTINCT FROM OLD.day_of_week
     OR NEW.time_range IS DISTINCT FROM OLD.time_range THEN
    UPDATE public.timetable_session_subgroups
    SET version_id = NEW.version_id,
        day_of_week = NEW.day_of_week,
        time_range = NEW.time_range
    WHERE session_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timetable_sessions_sync_subgroups ON public.timetable_sessions;
CREATE TRIGGER trg_timetable_sessions_sync_subgroups
  AFTER UPDATE OF version_id, day_of_week, start_time, end_time ON public.timetable_sessions
  FOR EACH ROW EXECUTE FUNCTION private.sync_session_subgroups_slot();

-- Validate timetable_session_cohorts eligibility against course_targets, headcount, single-cohort labs, same-semester lectures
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

  -- Course eligibility check via course_targets
  IF NOT EXISTS (
    SELECT 1 FROM public.course_targets ct
    WHERE ct.course_id = v_sess.course_id
      AND ct.department_id = v_cohort.department_id
      AND ct.semester = v_cohort.semester
  ) THEN
    RAISE EXCEPTION 'Cohort (dept %, sem %) is not eligible for course % in course_targets',
      v_cohort.department_id, v_cohort.semester, v_sess.course_id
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

DROP TRIGGER IF EXISTS trg_timetable_session_cohorts_validate ON public.timetable_session_cohorts;
CREATE TRIGGER trg_timetable_session_cohorts_validate
  BEFORE INSERT OR UPDATE ON public.timetable_session_cohorts
  FOR EACH ROW EXECUTE FUNCTION private.validate_session_cohort();

-- Populate slot metadata & validate subgroup membership on timetable_session_subgroups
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

  SELECT sg.id, sg.cohort_id, sg.student_count, c.department_id, c.semester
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
      AND ct.department_id = v_sg.department_id
      AND ct.semester = v_sg.semester
  ) THEN
    RAISE EXCEPTION 'Subgroup % cohort is not eligible for course %', NEW.subgroup_id, v_sess.course_id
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

DROP TRIGGER IF EXISTS trg_timetable_session_subgroups_validate ON public.timetable_session_subgroups;
CREATE TRIGGER trg_timetable_session_subgroups_validate
  BEFORE INSERT OR UPDATE ON public.timetable_session_subgroups
  FOR EACH ROW EXECUTE FUNCTION private.validate_session_subgroup();

-- Validate timetable_session_groups sub-windows
CREATE OR REPLACE FUNCTION private.validate_session_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_sess record;
BEGIN
  SELECT id, session_type, split_groups, start_time, end_time INTO v_sess
  FROM public.timetable_sessions WHERE id = NEW.session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session % not found', NEW.session_id USING ERRCODE = '23503';
  END IF;

  IF v_sess.session_type = 'lecture' OR v_sess.split_groups <= 1 THEN
    RAISE EXCEPTION 'Sub-groups are only valid for split lab/practice sessions' USING ERRCODE = '23514';
  END IF;

  IF NEW.group_index > v_sess.split_groups THEN
    RAISE EXCEPTION 'group_index (%) exceeds session split_groups (%)', NEW.group_index, v_sess.split_groups
      USING ERRCODE = '23514';
  END IF;

  IF NEW.sub_start_time < v_sess.start_time OR NEW.sub_end_time > v_sess.end_time THEN
    RAISE EXCEPTION 'Sub-group window %-% must fall inside session %-%',
      NEW.sub_start_time, NEW.sub_end_time, v_sess.start_time, v_sess.end_time
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timetable_session_groups_validate ON public.timetable_session_groups;
CREATE TRIGGER trg_timetable_session_groups_validate
  BEFORE INSERT OR UPDATE ON public.timetable_session_groups
  FOR EACH ROW EXECUTE FUNCTION private.validate_session_group();

-- 14. Student Cohort & Subgroup Identity Helpers (Section 9)
CREATE OR REPLACE FUNCTION private.current_cohort_id()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT c.id
  FROM public.students s
  JOIN public.cohorts c
    ON c.department_id = s.department_id
   AND c.semester = s.semester
  WHERE s.auth_user_id = (SELECT auth.uid())
    AND s.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.current_subgroup_id()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT s.subgroup_id
  FROM public.students s
  WHERE s.auth_user_id = (SELECT auth.uid())
    AND s.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.student_can_access_timetable_session(p_session_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.timetable_sessions ts
    WHERE ts.id = p_session_id
      AND ts.status = 'published'
      AND (
        -- Primary: exact subgroup match (covers whole-cohort lectures + student's own lab/practice subgroup)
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
        -- Fallback when student has cohort but subgroup_id is not yet assigned: whole-cohort lectures only
        (
          private.current_subgroup_id() IS NULL
          AND private.current_cohort_id() IS NOT NULL
          AND ts.session_type = 'lecture'
          AND EXISTS (
            SELECT 1
            FROM public.timetable_session_cohorts tsc
            WHERE tsc.session_id = ts.id
              AND tsc.cohort_id = private.current_cohort_id()
          )
        )
      )
  );
$$;

-- 15. Row Level Security on all new tables
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cohort_subgroups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_session_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_session_subgroups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_session_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_audit_log ENABLE ROW LEVEL SECURITY;

-- rooms
DROP POLICY IF EXISTS rooms_select ON public.rooms;
CREATE POLICY rooms_select ON public.rooms FOR SELECT TO authenticated
  USING (private.is_admin() OR private.is_doctor() OR private.current_student_id() IS NOT NULL);
DROP POLICY IF EXISTS rooms_insert ON public.rooms;
CREATE POLICY rooms_insert ON public.rooms FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS rooms_update ON public.rooms;
CREATE POLICY rooms_update ON public.rooms FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS rooms_delete ON public.rooms;
CREATE POLICY rooms_delete ON public.rooms FOR DELETE TO authenticated USING (private.is_admin());

-- room_availability
DROP POLICY IF EXISTS room_availability_select ON public.room_availability;
CREATE POLICY room_availability_select ON public.room_availability FOR SELECT TO authenticated
  USING (private.is_admin() OR private.is_doctor() OR private.current_student_id() IS NOT NULL);
DROP POLICY IF EXISTS room_availability_insert ON public.room_availability;
CREATE POLICY room_availability_insert ON public.room_availability FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS room_availability_update ON public.room_availability;
CREATE POLICY room_availability_update ON public.room_availability FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS room_availability_delete ON public.room_availability;
CREATE POLICY room_availability_delete ON public.room_availability FOR DELETE TO authenticated USING (private.is_admin());

-- cohorts
DROP POLICY IF EXISTS cohorts_select ON public.cohorts;
CREATE POLICY cohorts_select ON public.cohorts FOR SELECT TO authenticated
  USING (private.is_admin() OR private.is_doctor() OR id = private.current_cohort_id());
DROP POLICY IF EXISTS cohorts_insert ON public.cohorts;
CREATE POLICY cohorts_insert ON public.cohorts FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS cohorts_update ON public.cohorts;
CREATE POLICY cohorts_update ON public.cohorts FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS cohorts_delete ON public.cohorts;
CREATE POLICY cohorts_delete ON public.cohorts FOR DELETE TO authenticated USING (private.is_admin());

-- cohort_subgroups
DROP POLICY IF EXISTS cohort_subgroups_select ON public.cohort_subgroups;
CREATE POLICY cohort_subgroups_select ON public.cohort_subgroups FOR SELECT TO authenticated
  USING (private.is_admin() OR private.is_doctor() OR cohort_id = private.current_cohort_id());
DROP POLICY IF EXISTS cohort_subgroups_insert ON public.cohort_subgroups;
CREATE POLICY cohort_subgroups_insert ON public.cohort_subgroups FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS cohort_subgroups_update ON public.cohort_subgroups;
CREATE POLICY cohort_subgroups_update ON public.cohort_subgroups FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS cohort_subgroups_delete ON public.cohort_subgroups;
CREATE POLICY cohort_subgroups_delete ON public.cohort_subgroups FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_settings
DROP POLICY IF EXISTS timetable_settings_select ON public.timetable_settings;
CREATE POLICY timetable_settings_select ON public.timetable_settings FOR SELECT TO authenticated
  USING (private.is_admin() OR private.is_doctor() OR private.current_student_id() IS NOT NULL);
DROP POLICY IF EXISTS timetable_settings_update ON public.timetable_settings;
CREATE POLICY timetable_settings_update ON public.timetable_settings FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());

-- timetable_versions
DROP POLICY IF EXISTS timetable_versions_select ON public.timetable_versions;
CREATE POLICY timetable_versions_select ON public.timetable_versions FOR SELECT TO authenticated
  USING (private.is_admin() OR (status = 'published' AND (private.is_doctor() OR private.current_student_id() IS NOT NULL)));
DROP POLICY IF EXISTS timetable_versions_insert ON public.timetable_versions;
CREATE POLICY timetable_versions_insert ON public.timetable_versions FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_versions_update ON public.timetable_versions;
CREATE POLICY timetable_versions_update ON public.timetable_versions FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_versions_delete ON public.timetable_versions;
CREATE POLICY timetable_versions_delete ON public.timetable_versions FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_sessions (doctors & students ONLY ever see published rows)
DROP POLICY IF EXISTS timetable_sessions_select ON public.timetable_sessions;
CREATE POLICY timetable_sessions_select ON public.timetable_sessions FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (status = 'published' AND private.is_doctor())
    OR private.student_can_access_timetable_session(id)
  );
DROP POLICY IF EXISTS timetable_sessions_insert ON public.timetable_sessions;
CREATE POLICY timetable_sessions_insert ON public.timetable_sessions FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_sessions_update ON public.timetable_sessions;
CREATE POLICY timetable_sessions_update ON public.timetable_sessions FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_sessions_delete ON public.timetable_sessions;
CREATE POLICY timetable_sessions_delete ON public.timetable_sessions FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_session_cohorts
DROP POLICY IF EXISTS timetable_session_cohorts_select ON public.timetable_session_cohorts;
CREATE POLICY timetable_session_cohorts_select ON public.timetable_session_cohorts FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.is_doctor() AND EXISTS (SELECT 1 FROM public.timetable_sessions ts WHERE ts.id = session_id AND ts.status = 'published'))
    OR private.student_can_access_timetable_session(session_id)
  );
DROP POLICY IF EXISTS timetable_session_cohorts_insert ON public.timetable_session_cohorts;
CREATE POLICY timetable_session_cohorts_insert ON public.timetable_session_cohorts FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_cohorts_update ON public.timetable_session_cohorts;
CREATE POLICY timetable_session_cohorts_update ON public.timetable_session_cohorts FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_cohorts_delete ON public.timetable_session_cohorts;
CREATE POLICY timetable_session_cohorts_delete ON public.timetable_session_cohorts FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_session_subgroups
DROP POLICY IF EXISTS timetable_session_subgroups_select ON public.timetable_session_subgroups;
CREATE POLICY timetable_session_subgroups_select ON public.timetable_session_subgroups FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.is_doctor() AND EXISTS (SELECT 1 FROM public.timetable_sessions ts WHERE ts.id = session_id AND ts.status = 'published'))
    OR private.student_can_access_timetable_session(session_id)
  );
DROP POLICY IF EXISTS timetable_session_subgroups_insert ON public.timetable_session_subgroups;
CREATE POLICY timetable_session_subgroups_insert ON public.timetable_session_subgroups FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_subgroups_update ON public.timetable_session_subgroups;
CREATE POLICY timetable_session_subgroups_update ON public.timetable_session_subgroups FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_subgroups_delete ON public.timetable_session_subgroups;
CREATE POLICY timetable_session_subgroups_delete ON public.timetable_session_subgroups FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_session_groups
DROP POLICY IF EXISTS timetable_session_groups_select ON public.timetable_session_groups;
CREATE POLICY timetable_session_groups_select ON public.timetable_session_groups FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.is_doctor() AND EXISTS (SELECT 1 FROM public.timetable_sessions ts WHERE ts.id = session_id AND ts.status = 'published'))
    OR private.student_can_access_timetable_session(session_id)
  );
DROP POLICY IF EXISTS timetable_session_groups_insert ON public.timetable_session_groups;
CREATE POLICY timetable_session_groups_insert ON public.timetable_session_groups FOR INSERT TO authenticated WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_groups_update ON public.timetable_session_groups;
CREATE POLICY timetable_session_groups_update ON public.timetable_session_groups FOR UPDATE TO authenticated USING (private.is_admin()) WITH CHECK (private.is_admin());
DROP POLICY IF EXISTS timetable_session_groups_delete ON public.timetable_session_groups;
CREATE POLICY timetable_session_groups_delete ON public.timetable_session_groups FOR DELETE TO authenticated USING (private.is_admin());

-- timetable_audit_log (admin only)
DROP POLICY IF EXISTS timetable_audit_log_select ON public.timetable_audit_log;
CREATE POLICY timetable_audit_log_select ON public.timetable_audit_log FOR SELECT TO authenticated USING (private.is_admin());
DROP POLICY IF EXISTS timetable_audit_log_insert ON public.timetable_audit_log;
CREATE POLICY timetable_audit_log_insert ON public.timetable_audit_log FOR INSERT TO authenticated WITH CHECK (private.is_admin());

-- 16. Atomic Transactional RPCs
-- Note: Existing admin_save_course is deliberately preserved untouched until Phase 5.

CREATE OR REPLACE FUNCTION public.admin_replace_timetable(
  p_sessions jsonb,
  p_label text DEFAULT NULL,
  p_validation_summary jsonb DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'extensions'
AS $$
DECLARE
  v_version_id bigint;
  v_next_num int;
  v_split_mode text;
  v_s jsonb;
  v_sess_id bigint;
  v_c jsonb;
  v_sg jsonb;
  v_grp jsonb;
  v_sum_cohorts int;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT split_mode INTO v_split_mode FROM public.timetable_settings WHERE id = 1;

  -- Reuse existing draft version or create a new draft version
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
      (v_s->>'doctor_id')::bigint,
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

    v_sum_cohorts := 0;
    FOR v_c IN SELECT * FROM jsonb_array_elements(COALESCE(v_s->'cohorts', '[]'::jsonb)) LOOP
      INSERT INTO public.timetable_session_cohorts (session_id, cohort_id, assigned_students)
      VALUES (v_sess_id, (v_c->>'cohort_id')::bigint, (v_c->>'assigned_students')::int);
      v_sum_cohorts := v_sum_cohorts + (v_c->>'assigned_students')::int;
    END LOOP;

    IF v_sum_cohorts <> (v_s->>'student_count')::int THEN
      RAISE EXCEPTION 'Session student_count (%) does not match sum of cohorts (%)',
        (v_s->>'student_count')::int, v_sum_cohorts USING ERRCODE = '23514';
    END IF;

    FOR v_sg IN SELECT * FROM jsonb_array_elements(COALESCE(v_s->'subgroups', '[]'::jsonb)) LOOP
      INSERT INTO public.timetable_session_subgroups (session_id, subgroup_id, assigned_students)
      VALUES (v_sess_id, (v_sg->>'subgroup_id')::bigint, (v_sg->>'assigned_students')::int);
    END LOOP;

    FOR v_grp IN SELECT * FROM jsonb_array_elements(COALESCE(v_s->'groups', '[]'::jsonb)) LOOP
      INSERT INTO public.timetable_session_groups (session_id, group_index, group_label, student_count, sub_start_time, sub_end_time)
      VALUES (
        v_sess_id,
        (v_grp->>'group_index')::smallint,
        v_grp->>'group_label',
        (v_grp->>'student_count')::int,
        (v_grp->>'sub_start_time')::time,
        (v_grp->>'sub_end_time')::time
      );
    END LOOP;
  END LOOP;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_version_id, auth.uid(), 'generate_draft', jsonb_build_object('session_count', jsonb_array_length(COALESCE(p_sessions, '[]'::jsonb))));

  RETURN v_version_id;
END;
$$;

-- Atomic Swap of Two Sessions using Deferrable GiST Constraints (Section 6)
CREATE OR REPLACE FUNCTION public.admin_swap_timetable_sessions(
  p_session_a_id bigint,
  p_session_b_id bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'extensions'
AS $$
DECLARE
  v_a record;
  v_b record;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  IF p_session_a_id = p_session_b_id THEN
    RAISE EXCEPTION 'Cannot swap a session with itself' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT * INTO v_a FROM public.timetable_sessions WHERE id = p_session_a_id FOR UPDATE;
  SELECT * INTO v_b FROM public.timetable_sessions WHERE id = p_session_b_id FOR UPDATE;

  IF v_a.id IS NULL OR v_b.id IS NULL THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_a.version_id <> v_b.version_id OR v_a.status <> 'draft' THEN
    RAISE EXCEPTION 'Swap is only allowed between two sessions in the active draft version' USING ERRCODE = '22023';
  END IF;

  -- Defer GiST exclusion constraints until end of transaction
  SET CONSTRAINTS
    public.timetable_sessions_room_no_overlap,
    public.timetable_sessions_doctor_no_overlap,
    public.timetable_session_subgroups_no_overlap
    DEFERRED;

  UPDATE public.timetable_sessions
  SET day_of_week = v_b.day_of_week,
      start_time = v_b.start_time,
      end_time = v_b.end_time,
      is_manually_modified = true
  WHERE id = p_session_a_id;

  UPDATE public.timetable_sessions
  SET day_of_week = v_a.day_of_week,
      start_time = v_a.start_time,
      end_time = v_a.end_time,
      is_manually_modified = true
  WHERE id = p_session_b_id;

  -- Force immediate constraint verification before returning so errors raise cleanly here
  SET CONSTRAINTS
    public.timetable_sessions_room_no_overlap,
    public.timetable_sessions_doctor_no_overlap,
    public.timetable_session_subgroups_no_overlap
    IMMEDIATE;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_a.version_id, auth.uid(), 'swap_sessions', jsonb_build_object('session_a', p_session_a_id, 'session_b', p_session_b_id));
END;
$$;

-- Atomic Move of a Single Draft Session (supports changing day/time/room/doctor)
CREATE OR REPLACE FUNCTION public.admin_move_timetable_session(
  p_session_id bigint,
  p_day_of_week smallint,
  p_start_time time,
  p_end_time time,
  p_room_id bigint DEFAULT NULL,
  p_doctor_id bigint DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private', 'extensions'
AS $$
DECLARE
  v_sess record;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT * INTO v_sess FROM public.timetable_sessions WHERE id = p_session_id FOR UPDATE;
  IF v_sess.id IS NULL THEN
    RAISE EXCEPTION 'Session not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_sess.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft sessions can be moved' USING ERRCODE = '22023';
  END IF;

  SET CONSTRAINTS
    public.timetable_sessions_room_no_overlap,
    public.timetable_sessions_doctor_no_overlap,
    public.timetable_session_subgroups_no_overlap
    DEFERRED;

  UPDATE public.timetable_sessions
  SET day_of_week = p_day_of_week,
      start_time = p_start_time,
      end_time = p_end_time,
      room_id = COALESCE(p_room_id, room_id),
      doctor_id = COALESCE(p_doctor_id, doctor_id),
      is_manually_modified = true
  WHERE id = p_session_id;

  SET CONSTRAINTS
    public.timetable_sessions_room_no_overlap,
    public.timetable_sessions_doctor_no_overlap,
    public.timetable_session_subgroups_no_overlap
    IMMEDIATE;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_sess.version_id, auth.uid(), 'move_session', jsonb_build_object(
    'session_id', p_session_id,
    'day_of_week', p_day_of_week,
    'start_time', p_start_time,
    'end_time', p_end_time,
    'room_id', COALESCE(p_room_id, v_sess.room_id),
    'doctor_id', COALESCE(p_doctor_id, v_sess.doctor_id)
  ));
END;
$$;

-- Atomic Publish RPC (updates timetable_versions.status AND timetable_sessions.status in one transaction)
CREATE OR REPLACE FUNCTION public.admin_publish_timetable(
  p_version_id bigint,
  p_expected_updated_at timestamptz DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
DECLARE
  v_draft record;
  v_prev_pub_id bigint;
  v_session_count int;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('nelearn_timetable_lifecycle'));

  SELECT * INTO v_draft FROM public.timetable_versions WHERE id = p_version_id FOR UPDATE;
  IF v_draft.id IS NULL THEN
    RAISE EXCEPTION 'Timetable version % not found', p_version_id USING ERRCODE = 'P0002';
  END IF;
  IF v_draft.status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft timetable can be published (current status: %)', v_draft.status USING ERRCODE = '22023';
  END IF;
  IF p_expected_updated_at IS NOT NULL AND v_draft.updated_at <> p_expected_updated_at THEN
    RAISE EXCEPTION 'Draft was modified concurrently; refresh before publishing' USING ERRCODE = '40001';
  END IF;

  SELECT count(*) INTO v_session_count FROM public.timetable_sessions WHERE version_id = p_version_id;
  IF v_session_count = 0 THEN
    RAISE EXCEPTION 'Cannot publish an empty draft timetable' USING ERRCODE = '22023';
  END IF;

  -- Archive previous published version + its sessions atomically
  SELECT id INTO v_prev_pub_id FROM public.timetable_versions WHERE status = 'published' FOR UPDATE;
  IF v_prev_pub_id IS NOT NULL THEN
    UPDATE public.timetable_versions SET status = 'archived', updated_at = now() WHERE id = v_prev_pub_id;
    UPDATE public.timetable_sessions SET status = 'archived' WHERE version_id = v_prev_pub_id;
  END IF;

  -- Promote draft -> published atomically
  UPDATE public.timetable_versions
  SET status = 'published', published_at = now(), published_by = auth.uid(), updated_at = now()
  WHERE id = p_version_id;

  UPDATE public.timetable_sessions
  SET status = 'published'
  WHERE version_id = p_version_id;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (p_version_id, auth.uid(), 'publish', jsonb_build_object(
    'session_count', v_session_count,
    'archived_version_id', v_prev_pub_id
  ));
END;
$$;

-- Clone any version (published or archived) into a fresh draft (supports editing published or rollback)
CREATE OR REPLACE FUNCTION public.admin_clone_version_to_draft(
  p_source_version_id bigint,
  p_label text DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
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

    INSERT INTO public.timetable_session_cohorts (session_id, cohort_id, assigned_students)
    SELECT v_new_sess_id, cohort_id, assigned_students
    FROM public.timetable_session_cohorts WHERE session_id = v_s.id;

    INSERT INTO public.timetable_session_subgroups (session_id, subgroup_id, assigned_students)
    SELECT v_new_sess_id, subgroup_id, assigned_students
    FROM public.timetable_session_subgroups WHERE session_id = v_s.id;

    INSERT INTO public.timetable_session_groups (session_id, group_index, group_label, student_count, sub_start_time, sub_end_time)
    SELECT v_new_sess_id, group_index, group_label, student_count, sub_start_time, sub_end_time
    FROM public.timetable_session_groups WHERE session_id = v_s.id;
  END LOOP;

  INSERT INTO public.timetable_audit_log (version_id, actor_user_id, action, details)
  VALUES (v_draft_id, auth.uid(), 'clone_to_draft', jsonb_build_object('source_version_id', p_source_version_id));

  RETURN v_draft_id;
END;
$$;

-- Year-over-year helper: sync cohorts & balanced G1/G2 subgroups from enrolled students
CREATE OR REPLACE FUNCTION public.admin_sync_cohorts_from_students(p_lab_capacity int DEFAULT 40)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
DECLARE
  v_row record;
  v_cohort_id bigint;
  v_groups int;
  v_base int;
  v_rem int;
  v_i int;
  v_sg_ids bigint[];
  v_sg_id bigint;
  v_synced int := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  FOR v_row IN
    SELECT department_id, semester, count(*)::int AS cnt
    FROM public.students
    WHERE status = 'active'
    GROUP BY department_id, semester
  LOOP
    INSERT INTO public.cohorts (department_id, semester, student_count)
    VALUES (v_row.department_id, v_row.semester, v_row.cnt)
    ON CONFLICT (department_id, semester) DO UPDATE SET student_count = EXCLUDED.student_count
    RETURNING id INTO v_cohort_id;

    v_groups := GREATEST(1, ceil(v_row.cnt::numeric / GREATEST(1, p_lab_capacity))::int);
    v_base := v_row.cnt / v_groups;
    v_rem := v_row.cnt % v_groups;
    v_sg_ids := ARRAY[]::bigint[];

    FOR v_i IN 1..v_groups LOOP
      INSERT INTO public.cohort_subgroups (cohort_id, code, student_count)
      VALUES (v_cohort_id, 'G' || v_i, v_base + CASE WHEN v_i <= v_rem THEN 1 ELSE 0 END)
      ON CONFLICT (cohort_id, code) DO UPDATE SET student_count = EXCLUDED.student_count
      RETURNING id INTO v_sg_id;
      v_sg_ids := array_append(v_sg_ids, v_sg_id);
    END LOOP;

    DELETE FROM public.cohort_subgroups
    WHERE cohort_id = v_cohort_id AND NOT (id = ANY(v_sg_ids));

    -- Deterministically assign students sorted by student_id across G1..Gk
    WITH ranked AS (
      SELECT student_id,
             ((row_number() OVER (ORDER BY student_id) - 1) % v_groups) + 1 AS g_idx
      FROM public.students
      WHERE status = 'active'
        AND department_id = v_row.department_id
        AND semester = v_row.semester
    )
    UPDATE public.students s
    SET subgroup_id = v_sg_ids[r.g_idx]
    FROM ranked r
    WHERE s.student_id = r.student_id;

    v_synced := v_synced + 1;
  END LOOP;

  INSERT INTO public.timetable_audit_log (actor_user_id, action, details)
  VALUES (auth.uid(), 'sync_cohorts', jsonb_build_object('cohorts_synced', v_synced, 'lab_capacity', p_lab_capacity));

  RETURN v_synced;
END;
$$;

-- 17. Add new tables to Supabase Realtime publication
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'rooms', 'room_availability', 'cohorts', 'cohort_subgroups',
    'timetable_settings', 'timetable_versions', 'timetable_sessions',
    'timetable_session_cohorts', 'timetable_session_subgroups'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;
