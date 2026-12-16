-- Enforce weekly session quota per (version_id, course_id, session_type, subgroup_id) at the DB level.
-- Prevents scheduling more than courses.{lecture,lab,practice}_sessions_per_week for any subgroup.

CREATE OR REPLACE FUNCTION private.enforce_weekly_session_quota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, private
AS $$
DECLARE
  v_session record;
  v_limit integer;
  v_placed integer;
  v_code text;
BEGIN
  SELECT s.version_id, s.course_id, s.session_type
  INTO v_session
  FROM public.timetable_sessions s
  WHERE s.id = NEW.session_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT
    c.code,
    CASE v_session.session_type
      WHEN 'lecture' THEN c.lecture_sessions_per_week
      WHEN 'lab' THEN c.lab_sessions_per_week
      WHEN 'practice' THEN c.practice_sessions_per_week
      ELSE 0
    END
  INTO v_code, v_limit
  FROM public.courses c
  WHERE c.id = v_session.course_id;

  SELECT count(*)
  INTO v_placed
  FROM public.timetable_session_subgroups ss
  JOIN public.timetable_sessions s ON s.id = ss.session_id
  WHERE ss.version_id = v_session.version_id
    AND ss.subgroup_id = NEW.subgroup_id
    AND s.course_id = v_session.course_id
    AND s.session_type = v_session.session_type;

  IF v_placed > COALESCE(v_limit, 0) THEN
    RAISE EXCEPTION 'Weekly % quota exceeded for course % (subgroup %): % placed, max allowed is %',
      v_session.session_type, v_code, NEW.subgroup_id, v_placed, COALESCE(v_limit, 0)
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_weekly_session_quota ON public.timetable_session_subgroups;
CREATE TRIGGER trg_enforce_weekly_session_quota
  AFTER INSERT OR UPDATE OF session_id, subgroup_id ON public.timetable_session_subgroups
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_weekly_session_quota();
