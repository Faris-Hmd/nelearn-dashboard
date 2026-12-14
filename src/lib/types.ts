export type Lang = 'ar' | 'en';

export type UserRole = 'doctor' | 'admin';

export interface AuthRoleInfo {
  role: UserRole;
  doctorId: number | null;
  fullName: string;
  title: string | null;
  email: string;
}

export interface CourseRow {
  id: number;
  code: string;
  name: string;
  name_ar: string | null;
  description: string | null;
  credit_hours: number | null;
}

export interface DoctorRow {
  id: number;
  full_name: string;
  title: string | null;
  email: string | null;
  auth_user_id: string | null;
  is_active: boolean;
  course_ids?: number[];
}

export type SubmissionMode = 'individual' | 'group';
export type GroupFormation = 'student_formed' | 'doctor_assigned';
export type GradingMode = 'check' | 'score';
export type HomeworkStatus = 'draft' | 'published' | 'closed';

export interface HomeworkRow {
  id: number;
  course_id: number;
  created_by_doctor_id: number | null;
  title: string;
  title_ar: string | null;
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

export interface ChapterRow {
  id: number;
  course_id: number;
  chapter_number: number | null;
  order_index: number;
  title: string;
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
}

export interface BatchRow {
  id: number;
  name: string;
  entry_year: number;
  current_semester: number;
  created_at: string;
}

export interface StudentAdminRow {
  student_id: string;
  auth_user_id: string | null;
  full_name: string;
  department_id: number;
  semester: number;
  batch_id: number | null;
  google_email: string | null;
  status: string;
  created_at: string;
}
