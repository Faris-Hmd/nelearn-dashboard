-- Drop room_availability table (all rooms are private to the faculty; rooms.is_active handles maintenance).
-- Remove the room_availability check from private.validate_timetable_session().

DROP TABLE IF EXISTS public.room_availability CASCADE;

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

  RETURN NEW;
END;
$$;
