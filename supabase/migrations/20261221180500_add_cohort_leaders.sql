CREATE TABLE IF NOT EXISTS public.cohort_leaders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cohort_id bigint NOT NULL REFERENCES public.cohorts(id) ON DELETE CASCADE,
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_id text NULL REFERENCES public.students(student_id) ON DELETE SET NULL,
  full_name text NOT NULL,
  email text NULL,
  is_active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz NULL,
  assigned_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS cohort_leaders_one_active_per_cohort_uidx
  ON public.cohort_leaders (cohort_id)
  WHERE is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS cohort_leaders_one_active_per_user_uidx
  ON public.cohort_leaders (auth_user_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS cohort_leaders_cohort_id_idx
  ON public.cohort_leaders (cohort_id);

CREATE INDEX IF NOT EXISTS cohort_leaders_auth_user_id_idx
  ON public.cohort_leaders (auth_user_id);

ALTER TABLE public.cohort_leaders ENABLE ROW LEVEL SECURITY;

-- Private helper functions
CREATE OR REPLACE FUNCTION private.leader_cohort_id()
RETURNS bigint
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT cl.cohort_id
  FROM public.cohort_leaders cl
  WHERE cl.auth_user_id = (SELECT auth.uid())
    AND cl.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.is_cohort_leader()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.cohort_leaders cl
    WHERE cl.auth_user_id = (SELECT auth.uid())
      AND cl.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.leader_department_id()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT c.department_id::integer
  FROM public.cohort_leaders cl
  JOIN public.cohorts c ON c.id = cl.cohort_id
  WHERE cl.auth_user_id = (SELECT auth.uid())
    AND cl.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.leader_semester()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT c.semester::integer
  FROM public.cohort_leaders cl
  JOIN public.cohorts c ON c.id = cl.cohort_id
  WHERE cl.auth_user_id = (SELECT auth.uid())
    AND cl.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.leader_can_access_course(p_course_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.course_targets ct
    WHERE ct.course_id = p_course_id
      AND ct.cohort_id = private.leader_cohort_id()
  );
$$;

CREATE OR REPLACE FUNCTION private.leader_can_access_homework(p_homework_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.homeworks h
    WHERE h.id = p_homework_id
      AND private.leader_can_access_course(h.course_id)
  );
$$;

CREATE OR REPLACE FUNCTION private.leader_can_manage_cohort(p_department_id integer, p_semester integer)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT
    p_department_id IS NOT NULL
    AND p_semester IS NOT NULL
    AND p_department_id = private.leader_department_id()
    AND p_semester = private.leader_semester();
$$;

CREATE OR REPLACE FUNCTION private.leader_can_manage_calendar(p_department_id integer, p_semesters integer[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'private'
AS $$
  SELECT
    p_department_id IS NOT NULL
    AND p_semesters IS NOT NULL
    AND p_department_id = private.leader_department_id()
    AND p_semesters = ARRAY[private.leader_semester()]::integer[];
$$;

-- RLS for cohort_leaders
DROP POLICY IF EXISTS cohort_leaders_select ON public.cohort_leaders;
CREATE POLICY cohort_leaders_select
  ON public.cohort_leaders
  FOR SELECT
  TO authenticated
  USING (
    private.is_admin()
    OR auth_user_id = (SELECT auth.uid())
  );

DROP POLICY IF EXISTS cohort_leaders_insert ON public.cohort_leaders;
CREATE POLICY cohort_leaders_insert
  ON public.cohort_leaders
  FOR INSERT
  TO authenticated
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS cohort_leaders_update ON public.cohort_leaders;
CREATE POLICY cohort_leaders_update
  ON public.cohort_leaders
  FOR UPDATE
  TO authenticated
  USING (private.is_admin())
  WITH CHECK (private.is_admin());

DROP POLICY IF EXISTS cohort_leaders_delete ON public.cohort_leaders;
CREATE POLICY cohort_leaders_delete
  ON public.cohort_leaders
  FOR DELETE
  TO authenticated
  USING (private.is_admin());

-- Leader read access to own cohort & subgroups
DROP POLICY IF EXISTS cohorts_select_leader ON public.cohorts;
CREATE POLICY cohorts_select_leader
  ON public.cohorts
  FOR SELECT
  TO authenticated
  USING (id = private.leader_cohort_id());

DROP POLICY IF EXISTS cohort_subgroups_select_leader ON public.cohort_subgroups;
CREATE POLICY cohort_subgroups_select_leader
  ON public.cohort_subgroups
  FOR SELECT
  TO authenticated
  USING (cohort_id = private.leader_cohort_id());

-- Leader access to students in own cohort (select/insert/update, no delete)
DROP POLICY IF EXISTS students_select_leader ON public.students;
CREATE POLICY students_select_leader
  ON public.students
  FOR SELECT
  TO authenticated
  USING (private.leader_can_manage_cohort(department_id::integer, semester::integer));

DROP POLICY IF EXISTS students_insert_leader ON public.students;
CREATE POLICY students_insert_leader
  ON public.students
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_manage_cohort(department_id::integer, semester::integer));

DROP POLICY IF EXISTS students_update_leader ON public.students;
CREATE POLICY students_update_leader
  ON public.students
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_manage_cohort(department_id::integer, semester::integer))
  WITH CHECK (private.leader_can_manage_cohort(department_id::integer, semester::integer));

-- Leader access to manual timetable_slots in own cohort
DROP POLICY IF EXISTS timetable_slots_select_leader ON public.timetable_slots;
CREATE POLICY timetable_slots_select_leader
  ON public.timetable_slots
  FOR SELECT
  TO authenticated
  USING (private.leader_can_manage_cohort(department_id::integer, semester::integer));

DROP POLICY IF EXISTS timetable_slots_insert_leader ON public.timetable_slots;
CREATE POLICY timetable_slots_insert_leader
  ON public.timetable_slots
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_manage_cohort(department_id::integer, semester::integer));

DROP POLICY IF EXISTS timetable_slots_update_leader ON public.timetable_slots;
CREATE POLICY timetable_slots_update_leader
  ON public.timetable_slots
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_manage_cohort(department_id::integer, semester::integer))
  WITH CHECK (private.leader_can_manage_cohort(department_id::integer, semester::integer));

DROP POLICY IF EXISTS timetable_slots_delete_leader ON public.timetable_slots;
CREATE POLICY timetable_slots_delete_leader
  ON public.timetable_slots
  FOR DELETE
  TO authenticated
  USING (private.leader_can_manage_cohort(department_id::integer, semester::integer));

-- Leader access to academic_calendar_events:
-- read main (NULL/NULL) + own cohort; write ONLY own cohort events
DROP POLICY IF EXISTS academic_calendar_events_select_leader ON public.academic_calendar_events;
CREATE POLICY academic_calendar_events_select_leader
  ON public.academic_calendar_events
  FOR SELECT
  TO authenticated
  USING (
    private.is_cohort_leader()
    AND (
      (department_id IS NULL AND semesters IS NULL)
      OR private.leader_can_manage_calendar(department_id::integer, semesters)
    )
  );

DROP POLICY IF EXISTS academic_calendar_events_insert_leader ON public.academic_calendar_events;
CREATE POLICY academic_calendar_events_insert_leader
  ON public.academic_calendar_events
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_manage_calendar(department_id::integer, semesters));

DROP POLICY IF EXISTS academic_calendar_events_update_leader ON public.academic_calendar_events;
CREATE POLICY academic_calendar_events_update_leader
  ON public.academic_calendar_events
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_manage_calendar(department_id::integer, semesters))
  WITH CHECK (private.leader_can_manage_calendar(department_id::integer, semesters));

DROP POLICY IF EXISTS academic_calendar_events_delete_leader ON public.academic_calendar_events;
CREATE POLICY academic_calendar_events_delete_leader
  ON public.academic_calendar_events
  FOR DELETE
  TO authenticated
  USING (private.leader_can_manage_calendar(department_id::integer, semesters));

-- Leader access to courses, chapters, materials scoped to own cohort
DROP POLICY IF EXISTS courses_select_leader ON public.courses;
CREATE POLICY courses_select_leader
  ON public.courses
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_course(id));

DROP POLICY IF EXISTS course_targets_select_leader ON public.course_targets;
CREATE POLICY course_targets_select_leader
  ON public.course_targets
  FOR SELECT
  TO authenticated
  USING (cohort_id = private.leader_cohort_id());

DROP POLICY IF EXISTS chapters_select_leader ON public.chapters;
CREATE POLICY chapters_select_leader
  ON public.chapters
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS chapters_insert_leader ON public.chapters;
CREATE POLICY chapters_insert_leader
  ON public.chapters
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS chapters_update_leader ON public.chapters;
CREATE POLICY chapters_update_leader
  ON public.chapters
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_course(course_id))
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS chapters_delete_leader ON public.chapters;
CREATE POLICY chapters_delete_leader
  ON public.chapters
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS materials_select_leader ON public.materials;
CREATE POLICY materials_select_leader
  ON public.materials
  FOR SELECT
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.chapters ch
    WHERE ch.id = materials.chapter_id
      AND private.leader_can_access_course(ch.course_id)
  ));

DROP POLICY IF EXISTS materials_insert_leader ON public.materials;
CREATE POLICY materials_insert_leader
  ON public.materials
  FOR INSERT
  TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.chapters ch
    WHERE ch.id = materials.chapter_id
      AND private.leader_can_access_course(ch.course_id)
  ));

DROP POLICY IF EXISTS materials_update_leader ON public.materials;
CREATE POLICY materials_update_leader
  ON public.materials
  FOR UPDATE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.chapters ch
    WHERE ch.id = materials.chapter_id
      AND private.leader_can_access_course(ch.course_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.chapters ch
    WHERE ch.id = materials.chapter_id
      AND private.leader_can_access_course(ch.course_id)
  ));

DROP POLICY IF EXISTS materials_delete_leader ON public.materials;
CREATE POLICY materials_delete_leader
  ON public.materials
  FOR DELETE
  TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.chapters ch
    WHERE ch.id = materials.chapter_id
      AND private.leader_can_access_course(ch.course_id)
  ));

-- Leader access to homeworks, groups, submissions, and student_grades scoped to own cohort
DROP POLICY IF EXISTS homeworks_select_leader ON public.homeworks;
CREATE POLICY homeworks_select_leader
  ON public.homeworks
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS homeworks_insert_leader ON public.homeworks;
CREATE POLICY homeworks_insert_leader
  ON public.homeworks
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS homeworks_update_leader ON public.homeworks;
CREATE POLICY homeworks_update_leader
  ON public.homeworks
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_course(course_id))
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS homeworks_delete_leader ON public.homeworks;
CREATE POLICY homeworks_delete_leader
  ON public.homeworks
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS homework_groups_select_leader ON public.homework_groups;
CREATE POLICY homework_groups_select_leader
  ON public.homework_groups
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_groups_insert_leader ON public.homework_groups;
CREATE POLICY homework_groups_insert_leader
  ON public.homework_groups
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_groups_update_leader ON public.homework_groups;
CREATE POLICY homework_groups_update_leader
  ON public.homework_groups
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id))
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_groups_delete_leader ON public.homework_groups;
CREATE POLICY homework_groups_delete_leader
  ON public.homework_groups
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_group_members_select_leader ON public.homework_group_members;
CREATE POLICY homework_group_members_select_leader
  ON public.homework_group_members
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_group_members_insert_leader ON public.homework_group_members;
CREATE POLICY homework_group_members_insert_leader
  ON public.homework_group_members
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_group_members_update_leader ON public.homework_group_members;
CREATE POLICY homework_group_members_update_leader
  ON public.homework_group_members
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id))
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_group_members_delete_leader ON public.homework_group_members;
CREATE POLICY homework_group_members_delete_leader
  ON public.homework_group_members
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_submissions_select_leader ON public.homework_submissions;
CREATE POLICY homework_submissions_select_leader
  ON public.homework_submissions
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_submissions_insert_leader ON public.homework_submissions;
CREATE POLICY homework_submissions_insert_leader
  ON public.homework_submissions
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_submissions_update_leader ON public.homework_submissions;
CREATE POLICY homework_submissions_update_leader
  ON public.homework_submissions
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id))
  WITH CHECK (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS homework_submissions_delete_leader ON public.homework_submissions;
CREATE POLICY homework_submissions_delete_leader
  ON public.homework_submissions
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_homework(homework_id));

DROP POLICY IF EXISTS student_grades_select_leader ON public.student_grades;
CREATE POLICY student_grades_select_leader
  ON public.student_grades
  FOR SELECT
  TO authenticated
  USING (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS student_grades_insert_leader ON public.student_grades;
CREATE POLICY student_grades_insert_leader
  ON public.student_grades
  FOR INSERT
  TO authenticated
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS student_grades_update_leader ON public.student_grades;
CREATE POLICY student_grades_update_leader
  ON public.student_grades
  FOR UPDATE
  TO authenticated
  USING (private.leader_can_access_course(course_id))
  WITH CHECK (private.leader_can_access_course(course_id));

DROP POLICY IF EXISTS student_grades_delete_leader ON public.student_grades;
CREATE POLICY student_grades_delete_leader
  ON public.student_grades
  FOR DELETE
  TO authenticated
  USING (private.leader_can_access_course(course_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cohort_leaders TO authenticated;
GRANT ALL ON public.cohort_leaders TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'cohort_leaders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.cohort_leaders;
  END IF;
END $$;
