export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      academic_calendar_events: {
        Row: {
          academic_year: string
          created_at: string
          department_id: number | null
          end_date: string | null
          event_date: string
          event_type: string
          id: number
          notes: string | null
          notes_ar: string | null
          semesters: number[] | null
          sort_order: number
          title: string
          title_ar: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          academic_year: string
          created_at?: string
          department_id?: number | null
          end_date?: string | null
          event_date: string
          event_type: string
          id?: number
          notes?: string | null
          notes_ar?: string | null
          semesters?: number[] | null
          sort_order?: number
          title: string
          title_ar?: string | null
          updated_at?: string
        }
        Update: {
          academic_year?: string
          created_at?: string
          department_id?: number | null
          end_date?: string | null
          event_date?: string
          event_type?: string
          id?: number
          notes?: string | null
          notes_ar?: string | null
          semesters?: number[] | null
          sort_order?: number
          title?: string
          title_ar?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "academic_calendar_events_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      admins: {
        Row: {
          auth_user_id: string
          created_at: string
          department_id: number | null
          full_name: string
          role: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_at?: string
          department_id?: number | null
          full_name: string
          role?: string
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          department_id?: number | null
          full_name?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "admins_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      app_releases: {
        Row: {
          apk_url: string
          created_at: string
          force_update: boolean
          notes_ar: string | null
          version_code: number
          version_name: string
        }
        ComputedFields: never
        Insert: {
          apk_url: string
          created_at?: string
          force_update?: boolean
          notes_ar?: string | null
          version_code: number
          version_name: string
        }
        Update: {
          apk_url?: string
          created_at?: string
          force_update?: boolean
          notes_ar?: string | null
          version_code?: number
          version_name?: string
        }
        Relationships: []
      }
      chapters: {
        Row: {
          category: string
          chapter_number: number | null
          course_id: number
          created_at: string
          id: number
          order_index: number
          published_at: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          chapter_number?: number | null
          course_id: number
          created_at?: string
          id?: never
          order_index?: number
          published_at?: string | null
          title: string
        }
        Update: {
          category?: string
          chapter_number?: number | null
          course_id?: number
          created_at?: string
          id?: never
          order_index?: number
          published_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "chapters_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      cohort_subgroups: {
        Row: {
          code: string
          cohort_id: number
          created_at: string
          id: number
          student_count: number
        }
        ComputedFields: never
        Insert: {
          code: string
          cohort_id: number
          created_at?: string
          id?: never
          student_count: number
        }
        Update: {
          code?: string
          cohort_id?: number
          created_at?: string
          id?: never
          student_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "cohort_subgroups_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      cohorts: {
        Row: {
          created_at: string
          department_id: number
          id: number
          semester: number
          student_count: number
          target_active_days: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          department_id: number
          id?: never
          semester: number
          student_count: number
          target_active_days?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          department_id?: number
          id?: never
          semester?: number
          student_count?: number
          target_active_days?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cohorts_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      course_doctors: {
        Row: {
          course_id: number
          doctor_id: number
          session_type: string
        }
        ComputedFields: never
        Insert: {
          course_id: number
          doctor_id: number
          session_type?: string
        }
        Update: {
          course_id?: number
          doctor_id?: number
          session_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "course_doctors_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_doctors_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      course_targets: {
        Row: {
          cohort_id: number
          course_id: number
        }
        ComputedFields: never
        Insert: {
          cohort_id: number
          course_id: number
        }
        Update: {
          cohort_id?: number
          course_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "course_targets_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "course_targets_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          code: string
          cover_key: string | null
          created_at: string
          credit_hours: number | null
          description: string | null
          id: number
          lab_sessions_per_week: number
          lecture_sessions_per_week: number
          name: string
          name_ar: string | null
          practice_sessions_per_week: number
          required_lab_type: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          cover_key?: string | null
          created_at?: string
          credit_hours?: number | null
          description?: string | null
          id?: never
          lab_sessions_per_week?: number
          lecture_sessions_per_week?: number
          name: string
          name_ar?: string | null
          practice_sessions_per_week?: number
          required_lab_type?: string | null
        }
        Update: {
          code?: string
          cover_key?: string | null
          created_at?: string
          credit_hours?: number | null
          description?: string | null
          id?: never
          lab_sessions_per_week?: number
          lecture_sessions_per_week?: number
          name?: string
          name_ar?: string | null
          practice_sessions_per_week?: number
          required_lab_type?: string | null
        }
        Relationships: []
      }
      departments: {
        Row: {
          code: string
          id: number
          name_ar: string | null
          name_en: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: never
          name_ar?: string | null
          name_en: string
        }
        Update: {
          code?: string
          id?: never
          name_ar?: string | null
          name_en?: string
        }
        Relationships: []
      }
      doctors: {
        Row: {
          auth_user_id: string | null
          available_days: number[]
          email: string | null
          full_name: string
          id: number
          is_active: boolean
          max_days_per_week: number | null
          staff_role: string
          title: string | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          available_days?: number[]
          email?: string | null
          full_name: string
          id?: never
          is_active?: boolean
          max_days_per_week?: number | null
          staff_role?: string
          title?: string | null
        }
        Update: {
          auth_user_id?: string | null
          available_days?: number[]
          email?: string | null
          full_name?: string
          id?: never
          is_active?: boolean
          max_days_per_week?: number | null
          staff_role?: string
          title?: string | null
        }
        Relationships: []
      }
      homework_group_members: {
        Row: {
          checked_override: boolean | null
          feedback_override: string | null
          group_id: number
          homework_id: number
          joined_at: string
          role: string
          score_override: number | null
          student_id: string
        }
        ComputedFields: never
        Insert: {
          checked_override?: boolean | null
          feedback_override?: string | null
          group_id: number
          homework_id: number
          joined_at?: string
          role?: string
          score_override?: number | null
          student_id: string
        }
        Update: {
          checked_override?: boolean | null
          feedback_override?: string | null
          group_id?: number
          homework_id?: number
          joined_at?: string
          role?: string
          score_override?: number | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "homework_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_group_members_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homeworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_group_members_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      homework_groups: {
        Row: {
          created_at: string
          homework_id: number
          id: number
          is_locked: boolean
          join_code: string
          leader_student_id: string | null
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          homework_id: number
          id?: never
          is_locked?: boolean
          join_code: string
          leader_student_id?: string | null
          name: string
        }
        Update: {
          created_at?: string
          homework_id?: number
          id?: never
          is_locked?: boolean
          join_code?: string
          leader_student_id?: string | null
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_groups_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homeworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_groups_leader_student_id_fkey"
            columns: ["leader_student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      homework_submissions: {
        Row: {
          feedback: string | null
          file_expires_at: string
          graded_at: string | null
          graded_by: string | null
          group_id: number | null
          homework_id: number
          id: number
          is_checked: boolean | null
          is_late: boolean
          mime_type: string
          original_filename: string
          r2_key: string
          score: number | null
          sha256: string | null
          size_bytes: number
          status: string
          student_id: string
          submitted_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          feedback?: string | null
          file_expires_at?: string
          graded_at?: string | null
          graded_by?: string | null
          group_id?: number | null
          homework_id: number
          id?: never
          is_checked?: boolean | null
          is_late?: boolean
          mime_type: string
          original_filename: string
          r2_key: string
          score?: number | null
          sha256?: string | null
          size_bytes: number
          status?: string
          student_id: string
          submitted_at?: string
          updated_at?: string
        }
        Update: {
          feedback?: string | null
          file_expires_at?: string
          graded_at?: string | null
          graded_by?: string | null
          group_id?: number | null
          homework_id?: number
          id?: never
          is_checked?: boolean | null
          is_late?: boolean
          mime_type?: string
          original_filename?: string
          r2_key?: string
          score?: number | null
          sha256?: string | null
          size_bytes?: number
          status?: string
          student_id?: string
          submitted_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_submissions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "homework_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_submissions_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homeworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_submissions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      homework_upload_attempts: {
        Row: {
          created_at: string
          homework_id: number
          id: number
          student_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          homework_id: number
          id?: never
          student_id: string
        }
        Update: {
          created_at?: string
          homework_id?: number
          id?: never
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "homework_upload_attempts_homework_id_fkey"
            columns: ["homework_id"]
            isOneToOne: false
            referencedRelation: "homeworks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homework_upload_attempts_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      homeworks: {
        Row: {
          allow_late: boolean
          allowed_extensions: string[]
          attachment_filename: string | null
          attachment_r2_key: string | null
          attachment_size_bytes: number | null
          course_id: number
          created_at: string
          created_by_doctor_id: number | null
          description: string | null
          due_at: string
          grading_mode: string
          group_formation: string
          id: number
          max_group_size: number
          max_score: number | null
          max_size_mb: number
          min_group_size: number
          status: string
          submission_mode: string
          title: string
          title_ar: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_late?: boolean
          allowed_extensions?: string[]
          attachment_filename?: string | null
          attachment_r2_key?: string | null
          attachment_size_bytes?: number | null
          course_id: number
          created_at?: string
          created_by_doctor_id?: number | null
          description?: string | null
          due_at: string
          grading_mode?: string
          group_formation?: string
          id?: never
          max_group_size?: number
          max_score?: number | null
          max_size_mb?: number
          min_group_size?: number
          status?: string
          submission_mode?: string
          title: string
          title_ar?: string | null
          updated_at?: string
        }
        Update: {
          allow_late?: boolean
          allowed_extensions?: string[]
          attachment_filename?: string | null
          attachment_r2_key?: string | null
          attachment_size_bytes?: number | null
          course_id?: number
          created_at?: string
          created_by_doctor_id?: number | null
          description?: string | null
          due_at?: string
          grading_mode?: string
          group_formation?: string
          id?: never
          max_group_size?: number
          max_score?: number | null
          max_size_mb?: number
          min_group_size?: number
          status?: string
          submission_mode?: string
          title?: string
          title_ar?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "homeworks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "homeworks_created_by_doctor_id_fkey"
            columns: ["created_by_doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      materials: {
        Row: {
          chapter_id: number
          duration_sec: number | null
          id: number
          order_index: number
          original_filename: string | null
          page_count: number | null
          r2_key: string | null
          size_bytes: number | null
          title: string
          type: string
          updated_at: string
          url: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          chapter_id: number
          duration_sec?: number | null
          id?: never
          order_index?: number
          original_filename?: string | null
          page_count?: number | null
          r2_key?: string | null
          size_bytes?: number | null
          title: string
          type: string
          updated_at?: string
          url?: string | null
          version?: number
        }
        Update: {
          chapter_id?: number
          duration_sec?: number | null
          id?: never
          order_index?: number
          original_filename?: string | null
          page_count?: number | null
          r2_key?: string | null
          size_bytes?: number | null
          title?: string
          type?: string
          updated_at?: string
          url?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "materials_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          notification_id: number
          read_at: string
          student_id: string
        }
        ComputedFields: never
        Insert: {
          notification_id: number
          read_at?: string
          student_id: string
        }
        Update: {
          notification_id?: number
          read_at?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_reads_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          course_id: number | null
          created_at: string
          id: number
          ref_id: number | null
          target_student_ids: string[] | null
          title: string
          type: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          course_id?: number | null
          created_at?: string
          id?: never
          ref_id?: number | null
          target_student_ids?: string[] | null
          title: string
          type: string
        }
        Update: {
          body?: string | null
          course_id?: number | null
          created_at?: string
          id?: never
          ref_id?: number | null
          target_student_ids?: string[] | null
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
        ]
      }
      progress: {
        Row: {
          completed: boolean
          material_id: number
          percent: number
          position: number
          student_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          material_id: number
          percent?: number
          position?: number
          student_id: string
          updated_at?: string
        }
        Update: {
          completed?: boolean
          material_id?: number
          percent?: number
          position?: number
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "progress_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "materials"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "progress_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      push_tokens: {
        Row: {
          platform: string
          student_id: string
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          platform?: string
          student_id: string
          token: string
          updated_at?: string
        }
        Update: {
          platform?: string
          student_id?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_tokens_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      rooms: {
        Row: {
          building: string | null
          capacity: number
          created_at: string
          id: number
          is_active: boolean
          lab_type: string | null
          name: string
          name_ar: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          building?: string | null
          capacity: number
          created_at?: string
          id?: never
          is_active?: boolean
          lab_type?: string | null
          name: string
          name_ar?: string | null
          type: string
          updated_at?: string
        }
        Update: {
          building?: string | null
          capacity?: number
          created_at?: string
          id?: never
          is_active?: boolean
          lab_type?: string | null
          name?: string
          name_ar?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: []
      }
      students: {
        Row: {
          auth_user_id: string | null
          created_at: string
          department_id: number
          entry_year: number
          full_name: string
          google_email: string | null
          semester: number
          status: string
          student_id: string
          subgroup_id: number | null
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          department_id: number
          entry_year?: number
          full_name: string
          google_email?: string | null
          semester: number
          status?: string
          student_id: string
          subgroup_id?: number | null
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          department_id?: number
          entry_year?: number
          full_name?: string
          google_email?: string | null
          semester?: number
          status?: string
          student_id?: string
          subgroup_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "students_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_subgroup_id_fkey"
            columns: ["subgroup_id"]
            isOneToOne: false
            referencedRelation: "cohort_subgroups"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: number
          version_id: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          version_id?: number | null
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          version_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "timetable_audit_log_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "timetable_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_session_subgroups: {
        Row: {
          assigned_students: number
          day_of_week: number
          session_id: number
          subgroup_id: number
          time_range: unknown
          version_id: number
        }
        ComputedFields: never
        Insert: {
          assigned_students: number
          day_of_week: number
          session_id: number
          subgroup_id: number
          time_range: unknown
          version_id: number
        }
        Update: {
          assigned_students?: number
          day_of_week?: number
          session_id?: number
          subgroup_id?: number
          time_range?: unknown
          version_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_session_subgroups_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "timetable_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_session_subgroups_subgroup_id_fkey"
            columns: ["subgroup_id"]
            isOneToOne: false
            referencedRelation: "cohort_subgroups"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_sessions: {
        Row: {
          course_id: number
          created_at: string
          day_of_week: number
          doctor_id: number
          end_time: string
          id: number
          is_manually_modified: boolean
          per_group_minutes: number | null
          per_group_students: number
          room_id: number
          section_label: string | null
          session_type: string
          split_groups: number
          start_time: string
          status: string
          student_count: number
          time_range: unknown
          updated_at: string
          version_id: number
        }
        ComputedFields: never
        Insert: {
          course_id: number
          created_at?: string
          day_of_week: number
          doctor_id: number
          end_time: string
          id?: never
          is_manually_modified?: boolean
          per_group_minutes?: number | null
          per_group_students: number
          room_id: number
          section_label?: string | null
          session_type: string
          split_groups?: number
          start_time: string
          status?: string
          student_count: number
          time_range?: never
          updated_at?: string
          version_id: number
        }
        Update: {
          course_id?: number
          created_at?: string
          day_of_week?: number
          doctor_id?: number
          end_time?: string
          id?: never
          is_manually_modified?: boolean
          per_group_minutes?: number | null
          per_group_students?: number
          room_id?: number
          section_label?: string | null
          session_type?: string
          split_groups?: number
          start_time?: string
          status?: string
          student_count?: number
          time_range?: never
          updated_at?: string
          version_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "timetable_sessions_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_sessions_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_sessions_room_id_fkey"
            columns: ["room_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_sessions_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "timetable_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_settings: {
        Row: {
          breaks: NonNullable<Json>
          day_end_time: string
          day_start_time: string
          id: number
          max_consecutive_hours_cohort: number
          max_doctor_days_per_week: number
          slot_duration_minutes: number
          split_mode: string
          updated_at: string
          working_days: number[]
        }
        ComputedFields: never
        Insert: {
          breaks?: NonNullable<Json>
          day_end_time?: string
          day_start_time?: string
          id?: number
          max_consecutive_hours_cohort?: number
          max_doctor_days_per_week?: number
          slot_duration_minutes?: number
          split_mode?: string
          updated_at?: string
          working_days?: number[]
        }
        Update: {
          breaks?: NonNullable<Json>
          day_end_time?: string
          day_start_time?: string
          id?: number
          max_consecutive_hours_cohort?: number
          max_doctor_days_per_week?: number
          slot_duration_minutes?: number
          split_mode?: string
          updated_at?: string
          working_days?: number[]
        }
        Relationships: []
      }
      timetable_slots: {
        Row: {
          course_id: number | null
          created_at: string
          day_of_week: number
          department_id: number
          end_time: string
          id: number
          instructor: string | null
          instructor_ar: string | null
          is_active: boolean
          room: string | null
          semester: number
          session_type: string
          start_time: string
          title: string
          title_ar: string | null
          updated_at: string
          visible_semesters: number[] | null
        }
        ComputedFields: never
        Insert: {
          course_id?: number | null
          created_at?: string
          day_of_week: number
          department_id: number
          end_time: string
          id?: number
          instructor?: string | null
          instructor_ar?: string | null
          is_active?: boolean
          room?: string | null
          semester: number
          session_type: string
          start_time: string
          title: string
          title_ar?: string | null
          updated_at?: string
          visible_semesters?: number[] | null
        }
        Update: {
          course_id?: number | null
          created_at?: string
          day_of_week?: number
          department_id?: number
          end_time?: string
          id?: number
          instructor?: string | null
          instructor_ar?: string | null
          is_active?: boolean
          room?: string | null
          semester?: number
          session_type?: string
          start_time?: string
          title?: string
          title_ar?: string | null
          updated_at?: string
          visible_semesters?: number[] | null
        }
        Relationships: [
          {
            foreignKeyName: "timetable_slots_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timetable_slots_department_id_fkey"
            columns: ["department_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["id"]
          },
        ]
      }
      timetable_versions: {
        Row: {
          created_at: string
          created_by: string | null
          id: number
          label: string | null
          published_at: string | null
          published_by: string | null
          split_mode_snapshot: string
          status: string
          updated_at: string
          validation_summary: Json | null
          version_number: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: never
          label?: string | null
          published_at?: string | null
          published_by?: string | null
          split_mode_snapshot?: string
          status?: string
          updated_at?: string
          validation_summary?: Json | null
          version_number: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: never
          label?: string | null
          published_at?: string | null
          published_by?: string | null
          split_mode_snapshot?: string
          status?: string
          updated_at?: string
          validation_summary?: Json | null
          version_number?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_advance_semester_cohort: {
        Args: {
          p_action?: string
          p_allow_merge?: boolean
          p_entry_year?: number | null
          p_from_semester: number
          p_lab_capacity?: number
          p_repeat_student_ids?: string[] | null
        }
        Returns: Json
      }
      admin_assign_doctor_courses: {
        Args: { p_course_ids?: number[]; p_doctor_id: number }
        Returns: undefined
      }
      admin_assign_semester_courses: {
        Args: {
          p_course_ids?: number[]
          p_department_id: number
          p_semester: number
        }
        Returns: undefined
      }
      admin_clone_version_to_draft: {
        Args: { p_label?: string; p_source_version_id: number }
        Returns: number
      }
      admin_move_cohort_semester: {
        Args: {
          p_allow_merge?: boolean
          p_department_id: number
          p_entry_year?: number | null
          p_from_semester: number
          p_lab_capacity?: number
          p_to_semester: number
        }
        Returns: Json
      }
      admin_move_timetable_session: {
        Args: {
          p_day_of_week: number
          p_doctor_id?: number
          p_end_time: string
          p_room_id?: number
          p_session_id: number
          p_start_time: string
        }
        Returns: undefined
      }
      admin_publish_timetable: {
        Args: { p_expected_updated_at?: string; p_version_id: number }
        Returns: undefined
      }
      admin_replace_timetable: {
        Args: {
          p_label?: string
          p_sessions: Json
          p_validation_summary?: Json
        }
        Returns: number
      }
      admin_save_course: {
        Args: {
          p_code?: string
          p_course_id?: number
          p_credit_hours?: number
          p_description?: string
          p_lab_sessions_per_week?: number
          p_lecture_sessions_per_week?: number
          p_name?: string
          p_name_ar?: string
          p_practice_sessions_per_week?: number
          p_required_lab_type?: string
          p_targets?: Json
        }
        Returns: number
      }
      admin_swap_timetable_sessions: {
        Args: { p_session_a_id: number; p_session_b_id: number }
        Returns: undefined
      }
      admin_sync_cohorts_from_students: {
        Args: { p_lab_capacity?: number }
        Returns: number
      }
      auto_group_homework_students: {
        Args: { p_homework_id: number }
        Returns: number
      }
      create_homework_group: {
        Args: { p_homework_id: number; p_name: string }
        Returns: {
          created_at: string
          homework_id: number
          id: number
          is_locked: boolean
          join_code: string
          leader_student_id: string | null
          name: string
        }
        SetofOptions: {
          from: "*"
          to: "homework_groups"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_cohort_entry_year_counts: {
        Args: { p_department_id?: number | null }
        Returns: {
          department_id: number
          entry_year: number | null
          semester: number
          student_count: number
        }[]
      }
      get_department_summary_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          course_count: number
          department_id: number
          student_count: number
        }[]
      }
      get_group_members_info: {
        Args: { p_group_id: number }
        Returns: {
          full_name: string
          joined_at: string
          role: string
          student_id: string
        }[]
      }
      join_homework_group: {
        Args: { p_join_code: string }
        Returns: {
          created_at: string
          homework_id: number
          id: number
          is_locked: boolean
          join_code: string
          leader_student_id: string | null
          name: string
        }
        SetofOptions: {
          from: "*"
          to: "homework_groups"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      leave_homework_group: { Args: { p_group_id: number }; Returns: boolean }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
