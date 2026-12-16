export type SplitMode = 'separate_sections' | 'in_slot';
export type SessionType = 'lecture' | 'lab' | 'practice';
export type RoomType = 'lecture_hall' | 'lab';
export type StaffRole = 'doctor' | 'teacher';
export type SchedulerStatus =
  | 'VALID_SCHEDULE'
  | 'PARTIAL_SCHEDULE'
  | 'UNSATISFIABLE'
  | 'SEARCH_LIMIT_REACHED';

export interface BreakWindow {
  start_time: string; // "HH:MM"
  end_time: string;   // "HH:MM"
  label?: string;
}

export interface TimetableSettingsInput {
  working_days: number[]; // 0=Sun..6=Sat
  slot_duration_minutes: number; // default 120
  day_start_time: string; // "08:00"
  day_end_time: string;   // "17:00"
  breaks: BreakWindow[];
  split_mode: SplitMode;
  max_consecutive_hours_cohort: number; // default 4
  max_doctor_days_per_week: number;     // default 2
}

export interface RoomAvailabilityWindow {
  room_id: number;
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export interface RoomInput {
  id: number;
  name: string;
  name_ar?: string | null;
  type: RoomType;
  capacity: number;
  lab_type: string | null;
  building?: string | null;
  is_active: boolean;
  availability: RoomAvailabilityWindow[];
}

export interface StaffInput {
  id: number;
  full_name: string;
  title?: string | null;
  staff_role: StaffRole;
  available_days: number[];
  max_days_per_week: number | null; // NULL => inherit settings.max_doctor_days_per_week
  is_active: boolean;
}

export interface SubgroupInput {
  id: number;
  cohort_id: number;
  code: string; // "G1", "G2"
  student_count: number;
}

export interface CohortInput {
  id: number;
  department_id: number;
  department_code: string;
  semester: number;
  student_count: number;
  target_active_days: number | null;
  subgroups: SubgroupInput[];
}

export interface CourseInput {
  id: number;
  code: string;
  name: string;
  name_ar?: string | null;
  credit_hours: number | null;
  lecture_sessions_per_week: number;
  lab_sessions_per_week: number;
  practice_sessions_per_week: number;
  required_lab_type: string | null;
}

export interface CourseTargetInput {
  course_id: number;
  department_id: number;
  semester: number;
}

export interface CourseDoctorInput {
  course_id: number;
  doctor_id: number;
}

export interface SchedulerInput {
  settings: TimetableSettingsInput;
  rooms: RoomInput[];
  staff: StaffInput[];
  cohorts: CohortInput[];
  courses: CourseInput[];
  courseTargets: CourseTargetInput[];
  courseDoctors: CourseDoctorInput[];
}

export interface TimeSlot {
  day_of_week: number;
  slot_index: number; // 0-based index within the day
  start_min: number;
  end_min: number;
  start_time: string; // "HH:MM"
  end_time: string;   // "HH:MM"
}

export interface SessionCohortLink {
  cohort_id: number;
  assigned_students: number;
}

export interface SessionSubgroupLink {
  subgroup_id: number;
  cohort_id: number;
  assigned_students: number;
}

export interface SessionGroupWindow {
  group_index: number; // 1..3
  group_label: string; // "G1", "G2", "G3"
  student_count: number;
  sub_start_time: string;
  sub_end_time: string;
}

export interface SessionDemand {
  demand_id: string;
  course_id: number;
  course_code: string;
  semester: number;
  session_type: SessionType;
  occurrence_index: number; // 1..N when sessions_per_week > 1
  doctor_id: number;
  eligible_staff_ids: number[];
  required_lab_type: string | null;
  section_label: string | null;
  student_count: number;
  split_groups: number;
  per_group_students: number;
  per_group_minutes: number | null;
  cohorts: SessionCohortLink[];
  subgroups: SessionSubgroupLink[];
  is_shared_lecture: boolean;
  was_capacity_split: boolean;
  capacity_split_reason?: string;
}

export interface ScheduledSession {
  demand_id: string;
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
  cohorts: SessionCohortLink[];
  subgroups: SessionSubgroupLink[];
  groups: SessionGroupWindow[];
}

export interface UnscheduledDemand {
  demand_id: string;
  course_code: string;
  session_type: SessionType;
  doctor_id: number;
  student_count: number;
  reason: 'NO_ROOM_CAPACITY' | 'ROOM_TYPE_SATURATED' | 'DOCTOR_UNAVAILABLE' | 'COHORT_SATURATED' | 'SEARCH_BUDGET';
  detail: string;
}

export type HardViolationType =
  | 'ROOM_CLASH'
  | 'DOCTOR_CLASH'
  | 'SUBGROUP_CLASH'
  | 'CAPACITY_OVERFLOW'
  | 'ROOM_TYPE_MISMATCH'
  | 'STAFF_ROLE_MISMATCH'
  | 'AVAILABILITY_OR_BOUNDS'
  | 'ELIGIBILITY_ERROR'
  | 'UNSCHEDULED_SESSION';

export interface HardViolation {
  type: HardViolationType;
  message: string;
  session_index?: number;
  demand_id?: string;
}

export interface DoctorCapacityReport {
  doctor_count: number;
  slots_per_day: number;
  effective_max_days_avg: number;
  lecture_demand: number;
  doctor_lab_demand: number;
  doctor_practice_demand: number;
  total_doctor_demand: number;
  total_doctor_capacity: number;
  utilization_pct: number;
  warning_over_80: boolean;
}

export interface LabUtilizationReport {
  split_mode: SplitMode;
  active_lab_rooms: number;
  total_available_lab_slots: number;
  used_lab_slots: number;
  unused_lab_slots: number;
  utilization_pct: number;
  within_75_target: boolean;
  per_day_used: Record<number, number>;
  capacity_violations: number;
  avg_student_lab_contact_hours: number;
}

export interface SoftMetricsReport {
  doctors_over_limit: Array<{
    doctor_id: number;
    full_name: string;
    days_used: number;
    effective_limit: number;
    days: number[];
  }>;
  doctor_idle_gap_slots: number;
  teacher_idle_gap_slots: number;
  unmerged_shared_lectures: Array<{
    course_code: string;
    semester: number;
    sections: number;
    reason: string;
  }>;
  cohorts_over_consecutive_hours: Array<{
    cohort_id: number;
    label: string;
    day_of_week: number;
    max_consecutive_hours: number;
  }>;
  lab_practice_same_day_paired: number;
  lab_practice_same_day_total: number;
  lab_practice_pairing_pct: number;
  split_group_summary: {
    unsplit_labs: number;
    in_slot_2x1h_labs: number;
    in_slot_3x40m_labs: number;
    separate_section_lab_groups: number;
    split_practices: number;
  };
  ta_load: {
    teacher_count: number;
    min_sessions: number;
    avg_sessions: number;
    max_sessions: number;
    per_teacher: Array<{ doctor_id: number; full_name: string; sessions: number; days: number }>;
  };
}

export interface ValidationReport {
  hard_violation_counts: Record<HardViolationType, number>;
  total_hard_violations: number;
  hard_violations: HardViolation[];
  doctor_capacity: DoctorCapacityReport;
  lab_utilization: LabUtilizationReport;
  soft: SoftMetricsReport;
  contact_hours_formula: string;
  total_required_sessions: number;
  total_placed_sessions: number;
}

export interface RestartResult {
  restart_index: number;
  seed: number;
  duration_ms: number;
  placed_count: number;
  unscheduled_count: number;
  hard_violations: number;
  soft_penalty: number;
  doctors_over_limit: number;
}

export interface ScheduleOptions {
  baseSeed?: number;
  restarts?: number; // default 8
  budgetMs?: number; // default 3000 (Web Worker) or 30000 (CLI)
}

export interface ScheduleResult {
  status: SchedulerStatus;
  sessions: ScheduledSession[];
  unscheduled: UnscheduledDemand[];
  validation: ValidationReport;
  restarts: RestartResult[];
  best_restart_index: number;
  total_duration_ms: number;
  budget_ms: number;
  impossibility_proof?: string;
}
