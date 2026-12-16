ALTER TABLE public.cohort_subgroups
  DROP CONSTRAINT IF EXISTS cohort_subgroups_student_count_check;

ALTER TABLE public.cohort_subgroups
  ADD CONSTRAINT cohort_subgroups_student_count_check CHECK (student_count >= 0);
