DROP POLICY IF EXISTS departments_select_leader ON public.departments;
CREATE POLICY departments_select_leader
  ON public.departments
  FOR SELECT
  TO authenticated
  USING (private.is_cohort_leader());
