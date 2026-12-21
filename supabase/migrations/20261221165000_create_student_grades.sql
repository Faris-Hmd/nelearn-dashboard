CREATE TABLE IF NOT EXISTS public.student_grades (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id text NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
  course_id bigint NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  homework_id bigint NULL REFERENCES public.homeworks(id) ON DELETE SET NULL,
  grade_type text NOT NULL DEFAULT 'homework'
    CHECK (grade_type IN ('homework', 'quiz', 'midterm', 'final', 'lab', 'practice', 'participation', 'other')),
  grading_mode text NOT NULL DEFAULT 'score'
    CHECK (grading_mode IN ('score', 'check')),
  title text NOT NULL,
  title_ar text NULL,
  term_label text NULL,
  max_score numeric(6,2) NULL CHECK (max_score IS NULL OR max_score >= 0),
  weight numeric(5,2) NULL CHECK (weight IS NULL OR (weight >= 0 AND weight <= 100)),
  score numeric(6,2) NULL CHECK (score IS NULL OR score >= 0),
  is_checked boolean NULL,
  feedback text NULL,
  graded_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  graded_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_grades_homework_student_key UNIQUE (homework_id, student_id)
);

CREATE INDEX IF NOT EXISTS student_grades_student_course_idx
  ON public.student_grades (student_id, course_id);

CREATE INDEX IF NOT EXISTS student_grades_course_type_idx
  ON public.student_grades (course_id, grade_type);

CREATE INDEX IF NOT EXISTS student_grades_course_term_idx
  ON public.student_grades (course_id, term_label)
  WHERE term_label IS NOT NULL;

CREATE INDEX IF NOT EXISTS student_grades_homework_id_idx
  ON public.student_grades (homework_id)
  WHERE homework_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_student_grades_touch_updated_at ON public.student_grades;
CREATE TRIGGER trg_student_grades_touch_updated_at
  BEFORE UPDATE ON public.student_grades
  FOR EACH ROW
  EXECUTE FUNCTION private.touch_updated_at();

ALTER TABLE public.student_grades ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_grades_select ON public.student_grades;
CREATE POLICY student_grades_select
  ON public.student_grades
  FOR SELECT
  TO authenticated
  USING (
    private.is_admin()
    OR private.doctor_can_access_course(course_id)
    OR student_id = private.current_student_id()
  );

DROP POLICY IF EXISTS student_grades_insert ON public.student_grades;
CREATE POLICY student_grades_insert
  ON public.student_grades
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.is_admin()
    OR private.doctor_can_access_course(course_id)
  );

DROP POLICY IF EXISTS student_grades_update ON public.student_grades;
CREATE POLICY student_grades_update
  ON public.student_grades
  FOR UPDATE
  TO authenticated
  USING (
    private.is_admin()
    OR private.doctor_can_access_course(course_id)
  )
  WITH CHECK (
    private.is_admin()
    OR private.doctor_can_access_course(course_id)
  );

DROP POLICY IF EXISTS student_grades_delete ON public.student_grades;
CREATE POLICY student_grades_delete
  ON public.student_grades
  FOR DELETE
  TO authenticated
  USING (
    private.is_admin()
    OR private.doctor_can_access_course(course_id)
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_grades TO authenticated;
GRANT ALL ON public.student_grades TO service_role;

-- Backfill existing graded individual submissions
INSERT INTO public.student_grades (
  student_id,
  course_id,
  homework_id,
  grade_type,
  grading_mode,
  title,
  title_ar,
  term_label,
  max_score,
  score,
  is_checked,
  feedback,
  graded_by,
  graded_at
)
SELECT
  s.student_id,
  h.course_id,
  h.id,
  CASE WHEN h.category IN ('lab', 'practice') THEN h.category ELSE 'homework' END,
  h.grading_mode,
  h.title,
  h.title_ar,
  h.term_label,
  h.max_score,
  s.score,
  s.is_checked,
  s.feedback,
  s.graded_by,
  s.graded_at
FROM public.homework_submissions s
JOIN public.homeworks h ON h.id = s.homework_id
WHERE s.group_id IS NULL
  AND (s.status = 'graded' OR s.score IS NOT NULL OR s.is_checked IS NOT NULL)
ON CONFLICT (homework_id, student_id) DO NOTHING;

-- Backfill existing graded group submissions (one row per member, applying overrides)
INSERT INTO public.student_grades (
  student_id,
  course_id,
  homework_id,
  grade_type,
  grading_mode,
  title,
  title_ar,
  term_label,
  max_score,
  score,
  is_checked,
  feedback,
  graded_by,
  graded_at
)
SELECT
  m.student_id,
  h.course_id,
  h.id,
  CASE WHEN h.category IN ('lab', 'practice') THEN h.category ELSE 'homework' END,
  h.grading_mode,
  h.title,
  h.title_ar,
  h.term_label,
  h.max_score,
  COALESCE(m.score_override, s.score),
  COALESCE(m.checked_override, s.is_checked),
  COALESCE(m.feedback_override, s.feedback),
  s.graded_by,
  s.graded_at
FROM public.homework_submissions s
JOIN public.homeworks h ON h.id = s.homework_id
JOIN public.homework_group_members m ON m.group_id = s.group_id
WHERE s.group_id IS NOT NULL
  AND (
    s.status = 'graded'
    OR s.score IS NOT NULL
    OR s.is_checked IS NOT NULL
    OR m.score_override IS NOT NULL
    OR m.checked_override IS NOT NULL
  )
ON CONFLICT (homework_id, student_id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'student_grades'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.student_grades;
  END IF;
END $$;
