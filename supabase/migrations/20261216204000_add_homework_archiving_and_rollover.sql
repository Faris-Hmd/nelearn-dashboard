ALTER TABLE public.homeworks
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS term_label text NULL;

CREATE OR REPLACE FUNCTION public.admin_academic_rollover(
  p_term_label text DEFAULT NULL,
  p_repeat_student_ids text[] DEFAULT NULL,
  p_archive_homeworks boolean DEFAULT true,
  p_archive_timetable boolean DEFAULT true,
  p_unpublish_chapters boolean DEFAULT false,
  p_clear_old_calendar boolean DEFAULT false,
  p_lab_capacity integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'public', 'private'
AS $function$
DECLARE
  v_repeat_ids text[] := COALESCE(p_repeat_student_ids, ARRAY[]::text[]);
  v_term text := NULLIF(btrim(COALESCE(p_term_label, '')), '');
  v_sem integer;
  v_rep_cnt integer := 0;
  v_mov_cnt integer := 0;
  v_total_graduated integer := 0;
  v_total_advanced integer := 0;
  v_total_repeating integer := 0;
  v_archived_hw integer := 0;
  v_archived_tt integer := 0;
  v_unpublished_ch integer := 0;
  v_deleted_cal integer := 0;
  v_synced integer := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.skip_student_cohort_sync', '1', true);

  FOR v_sem IN REVERSE 10..1 LOOP
    v_rep_cnt := 0;
    v_mov_cnt := 0;

    IF v_sem % 2 = 0 AND array_length(v_repeat_ids, 1) IS NOT NULL THEN
      UPDATE public.students
      SET semester = v_sem - 1,
          subgroup_id = NULL
      WHERE semester = v_sem
        AND status = 'active'
        AND student_id = ANY(v_repeat_ids);
      GET DIAGNOSTICS v_rep_cnt = ROW_COUNT;
      v_total_repeating := v_total_repeating + v_rep_cnt;
    END IF;

    IF v_sem = 10 THEN
      UPDATE public.students
      SET status = 'graduated',
          subgroup_id = NULL,
          graduated_at = now()
      WHERE semester = 10
        AND status = 'active'
        AND NOT (student_id = ANY(v_repeat_ids));
      GET DIAGNOSTICS v_mov_cnt = ROW_COUNT;
      v_total_graduated := v_total_graduated + v_mov_cnt;
    ELSE
      UPDATE public.students
      SET semester = v_sem + 1,
          subgroup_id = NULL
      WHERE semester = v_sem
        AND status = 'active'
        AND NOT (student_id = ANY(v_repeat_ids));
      GET DIAGNOSTICS v_mov_cnt = ROW_COUNT;
      v_total_advanced := v_total_advanced + v_mov_cnt;
    END IF;
  END LOOP;

  v_synced := public.admin_sync_cohorts_from_students(p_lab_capacity);

  IF p_archive_homeworks THEN
    UPDATE public.homeworks
    SET status = 'closed',
        is_archived = true,
        term_label = COALESCE(term_label, v_term)
    WHERE is_archived = false;
    GET DIAGNOSTICS v_archived_hw = ROW_COUNT;
  END IF;

  IF p_archive_timetable THEN
    UPDATE public.timetable_versions
    SET status = 'archived'
    WHERE status IN ('published', 'draft');
    GET DIAGNOSTICS v_archived_tt = ROW_COUNT;
  END IF;

  IF p_unpublish_chapters THEN
    UPDATE public.chapters
    SET published_at = NULL
    WHERE published_at IS NOT NULL;
    GET DIAGNOSTICS v_unpublished_ch = ROW_COUNT;
  END IF;

  IF p_clear_old_calendar THEN
    DELETE FROM public.academic_calendar_events
    WHERE COALESCE(end_date, event_date) < CURRENT_DATE;
    GET DIAGNOSTICS v_deleted_cal = ROW_COUNT;
  END IF;

  INSERT INTO public.timetable_audit_log (actor_user_id, action, details)
  VALUES (
    auth.uid(),
    'academic_rollover',
    jsonb_build_object(
      'term_label', v_term,
      'graduated_students', v_total_graduated,
      'advanced_students', v_total_advanced,
      'repeating_students', v_total_repeating,
      'cohorts_synced', v_synced,
      'archived_homeworks', v_archived_hw,
      'archived_timetables', v_archived_tt,
      'unpublished_chapters', v_unpublished_ch,
      'cleared_calendar_events', v_deleted_cal
    )
  );

  RETURN jsonb_build_object(
    'term_label', v_term,
    'graduated_students', v_total_graduated,
    'advanced_students', v_total_advanced,
    'repeating_students', v_total_repeating,
    'cohorts_synced', v_synced,
    'archived_homeworks', v_archived_hw,
    'archived_timetables', v_archived_tt,
    'unpublished_chapters', v_unpublished_ch,
    'cleared_calendar_events', v_deleted_cal
  );
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_academic_rollover(text, text[], boolean, boolean, boolean, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_academic_rollover(text, text[], boolean, boolean, boolean, boolean, integer) TO authenticated, service_role;
