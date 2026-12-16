/**
 * Deterministic, idempotent University Seed Script for Nelearn Dashboard.
 *
 * Safety guard:
 *   Refuses to emit or run the destructive wipe unless CONFIRM_WIPE=yes is set.
 *   Preserves public.admins, public.app_releases, public.academic_calendar_events,
 *   and never touches Cloudflare R2 objects.
 *
 * Modes:
 *   CONFIRM_WIPE=yes node scripts/seed-university.ts --emit-sql=/tmp/nelearn_seed
 *     Writes deterministic SQL chunks (01_wipe.sql, 02_catalog.sql, 03_students.sql)
 *     for execution via Supabase MCP or psql.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildUniversityDataset, COHORT_COUNTS } from './university-dataset.ts';

function sqlStr(v: string | null | undefined): string {
  if (v === null || v === undefined) return 'NULL';
  return `'${v.replace(/'/g, "''")}'`;
}

function sqlIntArray(arr: number[]): string {
  return `ARRAY[${arr.join(',')}]::smallint[]`;
}

const args = process.argv.slice(2);
const emitArg = args.find((a) => a.startsWith('--emit-sql='));
const emitDir = emitArg ? emitArg.split('=')[1] : null;

if (process.env.CONFIRM_WIPE !== 'yes') {
  console.error('REFUSED: Set CONFIRM_WIPE=yes to confirm wiping old test data (admins, app_releases, calendar events, and R2 files are preserved).');
  process.exit(1);
}

const ds = buildUniversityDataset('separate_sections');

const wipeSql = `-- 01_wipe.sql — Preserves public.admins, public.app_releases, public.academic_calendar_events, and all Cloudflare R2 files
BEGIN;
DELETE FROM public.timetable_audit_log;
DELETE FROM public.timetable_session_groups;
DELETE FROM public.timetable_session_subgroups;
DELETE FROM public.timetable_session_cohorts;
DELETE FROM public.timetable_sessions;
DELETE FROM public.timetable_versions;
DELETE FROM public.room_availability;
DELETE FROM public.rooms;
DELETE FROM public.homework_upload_attempts;
DELETE FROM public.homework_submissions;
DELETE FROM public.homework_group_members;
DELETE FROM public.homework_groups;
DELETE FROM public.homeworks;
DELETE FROM public.progress;
DELETE FROM public.notification_reads;
DELETE FROM public.notifications;
DELETE FROM public.push_tokens;
DELETE FROM public.timetable_slots;
DELETE FROM public.materials;
DELETE FROM public.chapters;
DELETE FROM public.course_targets;
DELETE FROM public.course_doctors;
DELETE FROM public.courses;
DELETE FROM public.students;
DELETE FROM public.cohort_subgroups;
DELETE FROM public.cohorts;
DELETE FROM public.batches;
DELETE FROM public.doctors;
DELETE FROM public.departments;
DELETE FROM auth.users WHERE id NOT IN (SELECT auth_user_id FROM public.admins);
COMMIT;
`;

const catalogLines: string[] = [];
catalogLines.push('-- 02_catalog.sql — Deterministic, idempotent catalog + rooms + staff + courses + cohorts');
catalogLines.push('BEGIN;');

// Timetable settings
catalogLines.push(`
UPDATE public.timetable_settings
SET working_days = ${sqlIntArray(ds.settings.working_days)},
    slot_duration_minutes = ${ds.settings.slot_duration_minutes},
    day_start_time = ${sqlStr(ds.settings.day_start_time)},
    day_end_time = ${sqlStr(ds.settings.day_end_time)},
    breaks = ${sqlStr(JSON.stringify(ds.settings.breaks))}::jsonb,
    split_mode = ${sqlStr(ds.settings.split_mode)},
    max_consecutive_hours_cohort = ${ds.settings.max_consecutive_hours_cohort},
    max_doctor_days_per_week = ${ds.settings.max_doctor_days_per_week}
WHERE id = 1;
`);

// Departments
const deptVals = ds.departments
  .map((d) => `(${sqlStr(d.code)}, ${sqlStr(d.name_en)}, ${sqlStr(d.name_ar)})`)
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.departments (code, name_en, name_ar)
VALUES
  ${deptVals}
ON CONFLICT (code) DO UPDATE SET name_en = EXCLUDED.name_en, name_ar = EXCLUDED.name_ar;
`);

// Batches
const batchVals = ds.batches
  .map((b) => `(${sqlStr(b.name)}, ${b.entry_year}, ${b.current_semester})`)
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.batches (name, entry_year, current_semester)
VALUES
  ${batchVals}
ON CONFLICT (entry_year) DO UPDATE SET name = EXCLUDED.name, current_semester = EXCLUDED.current_semester;
`);

// Rooms
const roomVals = ds.rooms
  .map(
    (r) =>
      `(${sqlStr(r.name)}, ${sqlStr(r.name_ar)}, ${sqlStr(r.type)}, ${r.capacity}, ${sqlStr(r.lab_type)}, ${sqlStr(r.building)}, ${r.is_active})`,
  )
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.rooms (name, name_ar, type, capacity, lab_type, building, is_active)
VALUES
  ${roomVals}
ON CONFLICT (name) DO UPDATE SET
  name_ar = EXCLUDED.name_ar,
  type = EXCLUDED.type,
  capacity = EXCLUDED.capacity,
  lab_type = EXCLUDED.lab_type,
  building = EXCLUDED.building,
  is_active = EXCLUDED.is_active;
`);

// Room availability
catalogLines.push('DELETE FROM public.room_availability;');
const availVals: string[] = [];
for (const r of ds.rooms) {
  for (const w of r.availability) {
    availVals.push(
      `((SELECT id FROM public.rooms WHERE name = ${sqlStr(r.name)}), ${w.day_of_week}, ${sqlStr(w.start_time)}::time, ${sqlStr(w.end_time)}::time)`,
    );
  }
}
catalogLines.push(`
INSERT INTO public.room_availability (room_id, day_of_week, start_time, end_time)
VALUES
  ${availVals.join(',\n  ')};
`);

// Staff (36 doctors + 16 teachers)
const staffVals = ds.staff
  .map(
    (s) =>
      `(${sqlStr(s.full_name)}, ${sqlStr(s.title)}, ${sqlStr(s.email)}, ${sqlStr(s.staff_role)}, ${sqlIntArray(s.available_days)}, ${s.max_days_per_week === null ? 'NULL' : s.max_days_per_week}, ${s.is_active})`,
  )
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.doctors (full_name, title, email, staff_role, available_days, max_days_per_week, is_active)
VALUES
  ${staffVals};
`);

// Courses
const courseVals = ds.courses
  .map(
    (c) =>
      `(${sqlStr(c.code)}, ${sqlStr(c.name)}, ${sqlStr(c.name_ar)}, ${c.credit_hours ?? 3}, ${c.lecture_sessions_per_week}, ${c.lab_sessions_per_week}, ${c.practice_sessions_per_week}, ${sqlStr(c.required_lab_type)})`,
  )
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.courses (code, name, name_ar, credit_hours, lecture_sessions_per_week, lab_sessions_per_week, practice_sessions_per_week, required_lab_type)
VALUES
  ${courseVals}
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  name_ar = EXCLUDED.name_ar,
  credit_hours = EXCLUDED.credit_hours,
  lecture_sessions_per_week = EXCLUDED.lecture_sessions_per_week,
  lab_sessions_per_week = EXCLUDED.lab_sessions_per_week,
  practice_sessions_per_week = EXCLUDED.practice_sessions_per_week,
  required_lab_type = EXCLUDED.required_lab_type;
`);

// Course targets
const courseById = new Map(ds.courses.map((c) => [c.id, c]));
const deptById = new Map(ds.departments.map((d) => [d.id, d]));
const staffById = new Map(ds.staff.map((s) => [s.id, s]));

const ctVals = ds.courseTargets
  .map((ct) => {
    const c = courseById.get(ct.course_id)!;
    const d = deptById.get(ct.department_id)!;
    return `((SELECT id FROM public.courses WHERE code = ${sqlStr(c.code)}), (SELECT id FROM public.departments WHERE code = ${sqlStr(d.code)}), ${ct.semester})`;
  })
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.course_targets (course_id, department_id, semester)
VALUES
  ${ctVals}
ON CONFLICT (course_id, department_id) DO UPDATE SET semester = EXCLUDED.semester;
`);

// Course doctors
const cdVals = ds.courseDoctors
  .map((cd) => {
    const c = courseById.get(cd.course_id)!;
    const s = staffById.get(cd.doctor_id)!;
    return `((SELECT id FROM public.courses WHERE code = ${sqlStr(c.code)}), (SELECT id FROM public.doctors WHERE email = ${sqlStr(s.email)}))`;
  })
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.course_doctors (course_id, doctor_id)
VALUES
  ${cdVals}
ON CONFLICT (course_id, doctor_id) DO NOTHING;
`);

// Cohorts & Subgroups
const cohortVals = ds.cohorts
  .map(
    (ch) =>
      `((SELECT id FROM public.departments WHERE code = ${sqlStr(ch.department_code)}), ${ch.semester}, ${ch.student_count}, ${ch.target_active_days ?? 'NULL'})`,
  )
  .join(',\n  ');
catalogLines.push(`
INSERT INTO public.cohorts (department_id, semester, student_count, target_active_days)
VALUES
  ${cohortVals}
ON CONFLICT (department_id, semester) DO UPDATE SET
  student_count = EXCLUDED.student_count,
  target_active_days = EXCLUDED.target_active_days;
`);

const sgVals: string[] = [];
for (const ch of ds.cohorts) {
  for (const sg of ch.subgroups) {
    sgVals.push(
      `((SELECT c.id FROM public.cohorts c JOIN public.departments d ON d.id = c.department_id WHERE d.code = ${sqlStr(ch.department_code)} AND c.semester = ${ch.semester}), ${sqlStr(sg.code)}, ${sg.student_count})`,
    );
  }
}
catalogLines.push(`
INSERT INTO public.cohort_subgroups (cohort_id, code, student_count)
VALUES
  ${sgVals.join(',\n  ')}
ON CONFLICT (cohort_id, code) DO UPDATE SET student_count = EXCLUDED.student_count;
`);
catalogLines.push('COMMIT;');

// 03_students.sql — Deterministic 2,278 students across 60 cohorts + balanced subgroup assignment
const firstNames = [
  'محمد', 'أحمد', 'عمر', 'يوسف', 'علي', 'خالد', 'طارق', 'مصطفى', 'إبراهيم', 'عبدالله',
  'سارة', 'مريم', 'فاطمة', 'نور', 'آية', 'دعاء', 'شهد', 'رغد', 'تسنيم', 'مآب',
];
const lastNames = [
  'الأمين', 'الطاهر', 'حسن', 'إبراهيم', 'عثمان', 'بشير', 'الفاتح', 'ميرغني', 'الصادق', 'موسى',
  'أحمد', 'سليمان', 'خليل', 'آدم', 'عوض', 'صالح', 'حمد', 'يوسف', 'كامل', 'نور',
];

const studentRows: string[] = [];
let totalStudents = 0;
for (let sem = 1; sem <= 10; sem++) {
  const entryYear = 2026 - (sem - 1);
  for (const dept of ds.departments) {
    const count = COHORT_COUNTS[dept.code][sem - 1];
    for (let i = 1; i <= count; i++) {
      totalStudents++;
      const sid = `${entryYear}-${dept.code}-${String(i).padStart(3, '0')}`;
      const fn = firstNames[(totalStudents * 7 + i) % firstNames.length];
      const ln = lastNames[(totalStudents * 13 + sem) % lastNames.length];
      const fullName = `${fn} ${ln}`;
      studentRows.push(
        `(${sqlStr(sid)}, ${sqlStr(fullName)}, (SELECT id FROM public.departments WHERE code = ${sqlStr(dept.code)}), ${sem}, (SELECT id FROM public.batches WHERE entry_year = ${entryYear}), 'active')`,
      );
    }
  }
}

const studentsSql = `-- 03_students.sql — ${totalStudents} deterministic students across 10 batches / 60 cohorts + subgroup assignment
BEGIN;
INSERT INTO public.students (student_id, full_name, department_id, semester, batch_id, status)
VALUES
  ${studentRows.join(',\n  ')}
ON CONFLICT (student_id) DO UPDATE SET
  full_name = EXCLUDED.full_name,
  department_id = EXCLUDED.department_id,
  semester = EXCLUDED.semester,
  batch_id = EXCLUDED.batch_id,
  status = EXCLUDED.status;

-- Sync & assign deterministic G1/G2 subgroups on students.subgroup_id
SELECT public.admin_sync_cohorts_from_students(40);
COMMIT;
`;

if (emitDir) {
  fs.mkdirSync(emitDir, { recursive: true });
  fs.writeFileSync(path.join(emitDir, '01_wipe.sql'), wipeSql, 'utf8');
  fs.writeFileSync(path.join(emitDir, '02_catalog.sql'), catalogLines.join('\n'), 'utf8');
  fs.writeFileSync(path.join(emitDir, '03_students.sql'), studentsSql, 'utf8');
  console.log(`Emitted deterministic seed SQL to ${emitDir}:`);
  console.log(`  - Departments: ${ds.departments.length}`);
  console.log(`  - Batches: ${ds.batches.length}`);
  console.log(`  - Rooms: ${ds.rooms.length} (active=${ds.rooms.filter((r) => r.is_active).length}, labs=${ds.rooms.filter((r) => r.type === 'lab').length})`);
  console.log(`  - Staff: ${ds.staff.length} (doctors=${ds.staff.filter((s) => s.staff_role === 'doctor').length}, teachers=${ds.staff.filter((s) => s.staff_role === 'teacher').length})`);
  console.log(`  - Courses: ${ds.courses.length}, Targets: ${ds.courseTargets.length}, CourseDoctors: ${ds.courseDoctors.length}`);
  console.log(`  - Cohorts: ${ds.cohorts.length}, Subgroups: ${ds.cohorts.reduce((a, c) => a + c.subgroups.length, 0)}, Students: ${totalStudents}`);
} else {
  console.log('Pass --emit-sql=<dir> to generate SQL chunks.');
}
