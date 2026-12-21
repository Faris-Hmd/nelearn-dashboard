export type Lang = 'ar' | 'en';

export type UserRole = 'doctor' | 'admin' | 'cohort_leader';

export interface AuthRoleInfo {
  role: UserRole;
  doctorId: number | null;
  leaderCohortId?: number | null;
  leaderDepartmentId?: number | null;
  leaderSemester?: number | null;
  fullName: string;
  title: string | null;
  email: string;
}

export interface CohortLeaderRow {
  id: number;
  cohort_id: number;
  auth_user_id: string;
  student_id: string | null;
  full_name: string;
  email: string | null;
  is_active: boolean;
  assigned_at: string;
  ended_at: string | null;
}

export interface TimetableSlotRow {
  id: number;
  department_id: number;
  semester: number;
  course_id: number | null;
  session_type: string;
  title: string;
  title_ar: string | null;
  instructor: string | null;
  instructor_ar: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room: string | null;
  is_active: boolean;
  visible_semesters: number[] | null;
}

export interface CalendarEventRow {
  id: number;
  academic_year: string;
  department_id: number | null;
  semesters: number[] | null;
  event_type: string;
  title: string;
  title_ar: string | null;
  notes: string | null;
  notes_ar: string | null;
  event_date: string;
  end_date: string | null;
  sort_order: number;
}

export interface CourseRow {
  id: number;
  code: string;
  name: string;
  name_ar: string | null;
  description: string | null;
  credit_hours: number | null;
  lecture_sessions_per_week?: number;
  lab_sessions_per_week?: number;
  practice_sessions_per_week?: number;
  required_lab_type?: string | null;
}

export type StaffRole = 'doctor' | 'teacher';

export interface DoctorRow {
  id: number;
  full_name: string;
  title: string | null;
  email: string | null;
  auth_user_id: string | null;
  is_active: boolean;
  staff_role?: StaffRole;
  available_days?: number[];
  max_days_per_week?: number | null;
  course_ids?: number[];
}

export type SubmissionMode = 'individual' | 'group';
export type GroupFormation = 'student_formed' | 'doctor_assigned';
export type GradingMode = 'check' | 'score';
export type HomeworkStatus = 'draft' | 'published' | 'closed';
export type GradeType =
  | 'homework'
  | 'quiz'
  | 'midterm'
  | 'final'
  | 'lab'
  | 'practice'
  | 'participation'
  | 'other';

export interface StudentGradeRow {
  id: number;
  student_id: string;
  course_id: number;
  homework_id: number | null;
  grade_type: GradeType;
  grading_mode: GradingMode;
  title: string;
  title_ar: string | null;
  term_label: string | null;
  max_score: number | null;
  weight: number | null;
  score: number | null;
  is_checked: boolean | null;
  feedback: string | null;
  graded_by: string | null;
  graded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HomeworkRow {
  id: number;
  course_id: number;
  created_by_doctor_id: number | null;
  title: string;
  title_ar: string | null;
  category?: 'lecture' | 'lab' | 'practice';
  description: string | null;
  attachment_r2_key: string | null;
  attachment_filename: string | null;
  attachment_size_bytes: number | null;
  submission_mode: SubmissionMode;
  min_group_size: number;
  max_group_size: number;
  group_formation: GroupFormation;
  allowed_extensions: string[];
  max_size_mb: number;
  grading_mode: GradingMode;
  max_score: number | null;
  due_at: string;
  allow_late: boolean;
  status: HomeworkStatus;
  is_archived?: boolean;
  term_label?: string | null;
  created_at: string;
  updated_at: string;
  courses?: {
    id: number;
    code: string;
    name: string;
    name_ar: string | null;
  } | null;
}

export interface HomeworkGroupRow {
  id: number;
  homework_id: number;
  name: string;
  join_code: string;
  leader_student_id: string | null;
  is_locked: boolean;
  created_at: string;
}

export interface HomeworkGroupMemberRow {
  group_id: number;
  homework_id: number;
  student_id: string;
  role: 'leader' | 'member';
  score_override: number | null;
  checked_override: boolean | null;
  feedback_override: string | null;
  joined_at: string;
}

export interface HomeworkSubmissionRow {
  id: number;
  homework_id: number;
  student_id: string;
  group_id: number | null;
  r2_key: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  submitted_at: string;
  is_late: boolean;
  status: 'submitted' | 'graded' | 'returned';
  is_checked: boolean | null;
  score: number | null;
  feedback: string | null;
  graded_by: string | null;
  graded_at: string | null;
  file_expires_at: string;
}

export interface EnrolledStudentRow {
  student_id: string;
  full_name: string;
  department_id: number;
  semester: number;
  status: string;
}

export type MaterialType =
  | 'pdf'
  | 'video'
  | 'audio'
  | 'image'
  | 'slides'
  | 'doc'
  | 'archive'
  | 'link'
  | 'file';

export type ChapterContentType = 'lecture' | 'lab' | 'practice';

export interface ChapterRow {
  id: number;
  course_id: number;
  chapter_number: number | null;
  order_index: number;
  title: string;
  category?: ChapterContentType;
  published_at: string | null;
  created_at: string;
}

export interface MaterialRow {
  id: number;
  chapter_id: number;
  type: MaterialType;
  title: string;
  r2_key: string | null;
  url: string | null;
  original_filename: string | null;
  size_bytes: number | null;
  duration_sec: number | null;
  page_count: number | null;
  version: number;
  order_index: number;
  updated_at: string;
}

export interface DepartmentRow {
  id: number;
  code: string;
  name_en: string;
  name_ar: string | null;
}

export interface CourseTargetRow {
  course_id: number;
  department_id: number;
  semester: number;
  cohort_id?: number;
}

export interface CourseDoctorRow {
  course_id: number;
  doctor_id: number;
  session_type?: SessionType;
}

export interface StudentAdminRow {
  student_id: string;
  auth_user_id: string | null;
  full_name: string;
  department_id: number;
  semester: number;
  entry_year: number;
  subgroup_id?: number | null;
  google_email: string | null;
  status: string;
  created_at: string;
  graduated_at?: string | null;
}

export type RoomType = 'lecture_hall' | 'lab';
export type SplitMode = 'separate_sections' | 'in_slot';
export type SessionType = 'lecture' | 'lab' | 'practice';
export type TimetableStatus = 'draft' | 'published' | 'archived';

export interface RoomRow {
  id: number;
  name: string;
  name_ar: string | null;
  type: RoomType;
  capacity: number;
  lab_type: string | null;
  building: string | null;
  is_active: boolean;
}

export interface CohortRow {
  id: number;
  department_id: number;
  semester: number;
  student_count: number;
  target_active_days: number | null;
}

export interface CohortSubgroupRow {
  id: number;
  cohort_id: number;
  code: string;
  student_count: number;
}

export interface TimetableBreakWindow {
  start_time: string;
  end_time: string;
  label?: string;
}

export interface TimetableSettingsRow {
  id: number;
  working_days: number[];
  slot_duration_minutes: number;
  day_start_time: string;
  day_end_time: string;
  breaks: TimetableBreakWindow[];
  max_doctor_days_per_week: number;
  max_consecutive_hours_cohort?: number;
  split_mode: SplitMode;
  updated_at?: string;
}

export interface TimetableVersionRow {
  id: number;
  version_number: number;
  label: string | null;
  status: TimetableStatus;
  split_mode_snapshot?: SplitMode | null;
  validation_summary: Record<string, unknown> | null;
  created_at: string;
  published_at: string | null;
  updated_at: string;
}

export interface TimetableSessionRow {
  id: number;
  version_id: number;
  status: TimetableStatus;
  course_id: number;
  doctor_id: number;
  room_id: number;
  session_type: SessionType;
  section_label: string | null;
  student_count: number;
  split_groups: number;
  per_group_students: number;
  per_group_minutes: number | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  is_manually_modified?: boolean;
}

export interface TimetableSessionSubgroupRow {
  session_id: number;
  subgroup_id: number;
  assigned_students: number;
}
