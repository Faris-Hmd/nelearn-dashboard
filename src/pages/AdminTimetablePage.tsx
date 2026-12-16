import React, { useCallback, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowLeftRight,
  CalendarDays,
  CheckCircle2,
  Copy,
  Download,
  GripVertical,
  Loader2,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingPanel } from '../components/LoadingIndicator';
import { NelearnLogo } from '../components/NelearnLogo';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { buildDailySlots } from '../lib/scheduler/slots';
import type { ScheduleResult, SchedulerInput } from '../lib/scheduler';
import { supabase } from '../lib/supabase';
import { getDayLabel, trimTime } from '../lib/timetableUtils';
import type {
  CohortRow,
  CohortSubgroupRow,
  CourseRow,
  CourseTargetRow,
  DepartmentRow,
  DoctorRow,
  RoomRow,
  SessionType,
  TimetableSessionRow,
  TimetableSessionSubgroupRow,
  TimetableSettingsRow,
  TimetableVersionRow,
} from '../lib/types';
import type { SchedulerWorkerError, SchedulerWorkerResponse } from '../workers/scheduler.worker';

type ViewMode = 'cohort' | 'department' | 'semester' | 'doctor' | 'room';

const TIMETABLE_TABLES = [
  { table: 'timetable_versions' },
  { table: 'timetable_sessions' },
  { table: 'timetable_settings' },
  { table: 'cohorts' },
  { table: 'cohort_subgroups' },
];

export const AdminTimetablePage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();

  // Core data
  const [settings, setSettings] = useState<TimetableSettingsRow | null>(null);
  const [versions, setVersions] = useState<TimetableVersionRow[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<number>(0);

  const [sessions, setSessions] = useState<TimetableSessionRow[]>([]);
  const [sessionSubgroups, setSessionSubgroups] = useState<TimetableSessionSubgroupRow[]>([]);

  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [cohorts, setCohorts] = useState<CohortRow[]>([]);
  const [subgroups, setSubgroups] = useState<CohortSubgroupRow[]>([]);
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [courseTargets, setCourseTargets] = useState<Array<CourseTargetRow & { cohort_id: number }>>([]);
  const [courseDoctors, setCourseDoctors] = useState<Array<{ course_id: number; doctor_id: number; session_type?: string }>>([]);

  // View controls
  const [viewMode, setViewMode] = useState<ViewMode>('semester');
  const [selectedEntityId, setSelectedEntityId] = useState<number>(0);
  const [unscheduledDeptFilter, setUnscheduledDeptFilter] = useState<number>(0);
  const [unscheduledCollapsed, setUnscheduledCollapsed] = useState<boolean>(false);
  const [semesterEditMode, setSemesterEditMode] = useState<boolean>(true);

  // Action states
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [lastRunReport, setLastRunReport] = useState<ScheduleResult | null>(null);

  // Swap mode
  const [swapMode, setSwapMode] = useState(false);
  const [swapFirstId, setSwapFirstId] = useState<number | null>(null);

  // Edit / Move Modal
  const [editSession, setEditSession] = useState<TimetableSessionRow | null>(null);
  const [editDay, setEditDay] = useState<number>(0);
  const [editSlotStart, setEditSlotStart] = useState<string>('08:00');
  const [editRoomId, setEditRoomId] = useState<number>(0);
  const [editDoctorId, setEditDoctorId] = useState<number>(0);
  const [editErr, setEditErr] = useState<string | null>(null);

  // Drag-and-Drop state (Draft only — supports dragging existing cards AND unscheduled pills)
  const [dragItem, setDragItem] = useState<
    | { kind: 'existing'; sessionId: number }
    | {
        kind: 'new';
        cohortId: number;
        targetCohortIds?: number[];
        courseId: number;
        sessionType: SessionType;
        subgroupId: number | null;
        doctorId: number;
        studentCount: number;
        sectionLabel: string | null;
      }
    | null
  >(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  // Shared Lecture / Practice Drop Confirmation Modal (when dropping a shared course onto an empty green cell)
  const [sharedDrop, setSharedDrop] = useState<{
    day: number;
    slotStart: string;
    slotEnd: string;
    courseId: number;
    sessionType: SessionType;
    doctorId: number;
    primaryCohortId: number;
    eligibleCohorts: Array<{ cohort: CohortRow; free: boolean; alreadyScheduled: boolean }>;
    selectedCohortIds: number[];
    roomId: number;
    err: string | null;
  } | null>(null);

  // Add New Session Modal (Draft only — cell day & time are fixed by the clicked cell)
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addDay, setAddDay] = useState<number>(0);
  const [addSlotStart, setAddSlotStart] = useState<string>('08:00');
  const [addCohortId, setAddCohortId] = useState<number>(0);
  const [addSubgroupId, setAddSubgroupId] = useState<number>(0); // 0 = whole cohort
  const [addCourseId, setAddCourseId] = useState<number>(0);
  const [addSessionType, setAddSessionType] = useState<SessionType>('lecture');
  const [addRoomId, setAddRoomId] = useState<number>(0);
  const [addExtraCohortIds, setAddExtraCohortIds] = useState<number[]>([]);
  const [addErr, setAddErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [
      setRes,
      verRes,
      deptRes,
      cohRes,
      sgRes,
      roomRes,
      docRes,
      crsRes,
      ctRes,
      cdRes,
    ] = await Promise.all([
      supabase.from('timetable_settings').select('*').eq('id', 1).single(),
      supabase.from('timetable_versions').select('*').order('version_number', { ascending: false }),
      supabase.from('departments').select('*').order('id'),
      supabase.from('cohorts').select('*').order('semester').order('department_id'),
      supabase.from('cohort_subgroups').select('*').order('cohort_id').order('code'),
      supabase.from('rooms').select('*').order('type').order('capacity', { ascending: false }),
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active, staff_role, available_days, max_days_per_week').order('id'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours, lecture_sessions_per_week, lab_sessions_per_week, practice_sessions_per_week, required_lab_type').order('code'),
      supabase.from('course_targets').select('course_id, cohort_id, cohorts(department_id, semester)'),
      supabase.from('course_doctors').select('course_id, doctor_id, session_type'),
    ]);

    if (setRes.data) setSettings(setRes.data as TimetableSettingsRow);
    const verList = (verRes.data ?? []) as TimetableVersionRow[];
    setVersions(verList);

    const deptList = (deptRes.data ?? []) as DepartmentRow[];
    const cohList = (cohRes.data ?? []) as CohortRow[];
    setDepartments(deptList);
    setCohorts(cohList);
    if (sgRes.data) setSubgroups(sgRes.data as CohortSubgroupRow[]);
    if (roomRes.data) setRooms(roomRes.data as RoomRow[]);
    if (docRes.data) setDoctors(docRes.data as DoctorRow[]);
    if (crsRes.data) setCourses(crsRes.data as CourseRow[]);
    if (ctRes.data) {
      const normalized = (
        ctRes.data as unknown as Array<{
          course_id: number;
          cohort_id: number;
          cohorts: { department_id: number; semester: number } | null;
        }>
      )
        .filter((r) => r.cohorts !== null)
        .map((r) => ({
          course_id: r.course_id,
          cohort_id: r.cohort_id,
          department_id: r.cohorts!.department_id,
          semester: r.cohorts!.semester,
        }));
      setCourseTargets(normalized);
    }
    if (cdRes.data) {
      setCourseDoctors(
        cdRes.data as Array<{ course_id: number; doctor_id: number; session_type?: string }>,
      );
    }

    const activeVer =
      (selectedVersionId && verList.find((v) => v.id === selectedVersionId)) ||
      verList.find((v) => v.status === 'draft') ||
      verList.find((v) => v.status === 'published') ||
      verList[0] ||
      null;

    if (activeVer) {
      if (activeVer.id !== selectedVersionId) setSelectedVersionId(activeVer.id);
      const { data: sData } = await supabase
        .from('timetable_sessions')
        .select('*')
        .eq('version_id', activeVer.id)
        .order('day_of_week')
        .order('start_time');
      const sList = (sData ?? []) as TimetableSessionRow[];
      setSessions(sList);

      if (sList.length > 0) {
        const { data: ssgData } = await supabase
          .from('timetable_session_subgroups')
          .select('session_id, subgroup_id, assigned_students')
          .eq('version_id', activeVer.id);
        setSessionSubgroups((ssgData ?? []) as TimetableSessionSubgroupRow[]);
      } else {
        setSessionSubgroups([]);
      }
    } else {
      setSessions([]);
      setSessionSubgroups([]);
    }
  }, [selectedVersionId]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: `admin-timetable-v-${selectedVersionId || 'auto'}`,
    tables: TIMETABLE_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
    debounceMs: 300,
  });

  // Lookup maps
  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const cohortById = useMemo(() => new Map(cohorts.map((c) => [c.id, c])), [cohorts]);
  const subgroupById = useMemo(() => new Map(subgroups.map((sg) => [sg.id, sg])), [subgroups]);
  const roomById = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);
  const doctorById = useMemo(() => new Map(doctors.map((d) => [d.id, d])), [doctors]);
  const courseById = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  // Derive participating cohort IDs per session from timetable_session_subgroups -> cohort_subgroups
  const cohortsBySession = useMemo(() => {
    const m = new Map<number, number[]>();
    for (const ss of sessionSubgroups) {
      const sg = subgroupById.get(ss.subgroup_id);
      if (!sg) continue;
      const arr = m.get(ss.session_id) ?? [];
      if (!arr.includes(sg.cohort_id)) arr.push(sg.cohort_id);
      m.set(ss.session_id, arr);
    }
    return m;
  }, [sessionSubgroups, subgroupById]);

  const selectedVersion = useMemo(
    () => versions.find((v) => v.id === selectedVersionId) ?? null,
    [versions, selectedVersionId],
  );
  const isDraft = selectedVersion?.status === 'draft';

  const dailySlots = useMemo(() => {
    if (!settings) return [];
    return buildDailySlots({
      working_days: settings.working_days,
      slot_duration_minutes: settings.slot_duration_minutes,
      day_start_time: trimTime(settings.day_start_time),
      day_end_time: trimTime(settings.day_end_time),
      breaks: (settings.breaks ?? []).map((b) => ({
        start_time: (b as { start_time?: string; start?: string }).start_time ?? (b as { start?: string }).start ?? '12:00',
        end_time: (b as { end_time?: string; end?: string }).end_time ?? (b as { end?: string }).end ?? '13:00',
        label: b.label,
      })),
      max_doctor_days_per_week: settings.max_doctor_days_per_week,
      max_consecutive_hours_cohort: settings.max_consecutive_hours_cohort ?? 4,
      split_mode: settings.split_mode,
    });
  }, [settings]);

  // Entity options for current viewMode (hide 0-student cohorts & empty semesters)
  const entityOptions = useMemo(() => {
    if (viewMode === 'cohort') {
      const activeCohorts = cohorts.filter((c) => c.student_count > 0);
      const list = activeCohorts.length > 0 ? activeCohorts : cohorts;
      return list.map((c) => {
        const d = deptById.get(c.department_id);
        const dn = d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : String(c.department_id);
        return { id: c.id, label: `${dn} — ${t('semesterLabel')} ${c.semester} (${c.student_count})` };
      });
    }
    if (viewMode === 'department') {
      return departments.map((d) => ({
        id: d.id,
        label: `${isRTL ? d.name_ar || d.name_en : d.name_en} (${d.code})`,
      }));
    }
    if (viewMode === 'semester') {
      const allSems = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const activeSems = allSems.filter((s) =>
        cohorts.some((c) => c.semester === s && c.student_count > 0),
      );
      const list = activeSems.length > 0 ? activeSems : allSems;
      return list.map((s) => ({
        id: s,
        label: `${t('semesterLabel')} ${s}`,
      }));
    }
    if (viewMode === 'doctor') {
      return doctors.map((d) => ({
        id: d.id,
        label: `${d.title ? `${d.title} ` : ''}${d.full_name} (${d.staff_role === 'teacher' ? (isRTL ? 'معيد' : 'TA') : (isRTL ? 'دكتور' : 'Dr')})`,
      }));
    }
    return rooms.map((r) => ({
      id: r.id,
      label: `${isRTL ? r.name_ar || r.name : r.name} (${r.capacity})`,
    }));
  }, [viewMode, cohorts, departments, doctors, rooms, deptById, isRTL, t]);

  const activeEntityId = useMemo(() => {
    if (selectedEntityId && entityOptions.some((o) => o.id === selectedEntityId)) {
      return selectedEntityId;
    }
    return entityOptions[0]?.id ?? 0;
  }, [selectedEntityId, entityOptions]);

  const visibleSessions = useMemo(() => {
    if (!activeEntityId) return [];
    return sessions.filter((s) => {
      if (viewMode === 'doctor') return s.doctor_id === activeEntityId;
      if (viewMode === 'room') return s.room_id === activeEntityId;
      const cohIds = cohortsBySession.get(s.id) ?? [];
      if (viewMode === 'cohort') return cohIds.includes(activeEntityId);
      if (viewMode === 'department') {
        return cohIds.some((cid) => cohortById.get(cid)?.department_id === activeEntityId);
      }
      if (viewMode === 'semester') {
        return cohIds.some((cid) => cohortById.get(cid)?.semester === activeEntityId);
      }
      return false;
    });
  }, [sessions, viewMode, activeEntityId, cohortsBySession, cohortById]);

  // All 6 departments paired with their cohort for the active semester (Semester view)
  const semesterDeptColumns = useMemo(() => {
    if (viewMode !== 'semester' || !activeEntityId) return [];
    return departments.map((dept) => {
      const cohort =
        cohorts.find((c) => c.semester === activeEntityId && c.department_id === dept.id) ?? null;
      return { dept, cohort };
    });
  }, [viewMode, activeEntityId, departments, cohorts]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  // Generate Schedule via Web Worker
  async function handleGenerateSchedule() {
    if (!settings) return;
    setGenerating(true);
    setBanner(null);
    try {
      const startStr = trimTime(settings.day_start_time);
      const endStr = trimTime(settings.day_end_time);
      const sgByCohort = new Map<number, Array<{ id: number; cohort_id: number; code: string; student_count: number }>>();
      for (const sg of subgroups) {
        const arr = sgByCohort.get(sg.cohort_id) ?? [];
        arr.push({ id: sg.id, cohort_id: sg.cohort_id, code: sg.code, student_count: sg.student_count });
        sgByCohort.set(sg.cohort_id, arr);
      }

      const input: SchedulerInput = {
        settings: {
          working_days: settings.working_days,
          slot_duration_minutes: settings.slot_duration_minutes,
          day_start_time: startStr,
          day_end_time: endStr,
          breaks: (settings.breaks ?? []).map((b) => ({
            start_time: (b as { start_time?: string; start?: string }).start_time ?? (b as { start?: string }).start ?? '12:00',
            end_time: (b as { end_time?: string; end?: string }).end_time ?? (b as { end?: string }).end ?? '13:00',
            label: b.label,
          })),
          max_doctor_days_per_week: settings.max_doctor_days_per_week,
          max_consecutive_hours_cohort: settings.max_consecutive_hours_cohort ?? 4,
          split_mode: settings.split_mode,
        },
        rooms: rooms.map((r) => ({
          id: r.id,
          name: r.name,
          name_ar: r.name_ar,
          type: r.type,
          capacity: r.capacity,
          lab_type: r.lab_type,
          building: r.building,
          is_active: r.is_active,
          availability: settings.working_days.map((day) => ({
            room_id: r.id,
            day_of_week: day,
            start_time: startStr,
            end_time: endStr,
          })),
        })),
        staff: doctors.map((d) => ({
          id: d.id,
          full_name: d.full_name,
          title: d.title,
          staff_role: d.staff_role ?? 'doctor',
          is_active: d.is_active,
          available_days: d.available_days ?? [0, 1, 2, 3, 4],
          max_days_per_week: d.max_days_per_week ?? null,
        })),
        courses: courses.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          name_ar: c.name_ar,
          credit_hours: c.credit_hours ?? 3,
          lecture_sessions_per_week: c.lecture_sessions_per_week ?? 1,
          lab_sessions_per_week: c.lab_sessions_per_week ?? 0,
          practice_sessions_per_week: c.practice_sessions_per_week ?? 0,
          required_lab_type: c.required_lab_type ?? null,
        })),
        courseTargets,
        courseDoctors,
        cohorts: cohorts.map((c) => {
          const cSgs = sgByCohort.get(c.id) ?? [];
          const sgSum = cSgs.reduce((sum, sg) => sum + sg.student_count, 0);
          return {
            id: c.id,
            department_id: c.department_id,
            department_code: deptById.get(c.department_id)?.code ?? String(c.department_id),
            semester: c.semester,
            student_count: cSgs.length > 0 ? sgSum : c.student_count,
            target_active_days: c.target_active_days,
            subgroups: cSgs,
          };
        }),
      };

      const worker = new Worker(new URL('../workers/scheduler.worker.ts', import.meta.url), {
        type: 'module',
      });

      const result = await new Promise<ScheduleResult>((resolve, reject) => {
        worker.onmessage = (ev: MessageEvent<SchedulerWorkerResponse | SchedulerWorkerError>) => {
          worker.terminate();
          if (ev.data.ok) resolve(ev.data.result);
          else reject(new Error(ev.data.error));
        };
        worker.onerror = (ev) => {
          worker.terminate();
          reject(new Error(ev.message || 'Scheduler worker failed'));
        };
        worker.postMessage({ input, options: { budgetMs: 3000, restarts: 8 } });
      });

      setLastRunReport(result);

      const summary = {
        status: result.status,
        total_sessions: result.sessions.length,
        hard_violations: result.validation.hard_violations.length,
        split_mode: settings.split_mode,
        lab_utilization_pct: result.validation.lab_utilization.utilization_pct,
        doctor_capacity_pct: result.validation.doctor_capacity.utilization_pct,
        doctors_over_limit: result.validation.soft.doctors_over_limit.length,
        total_ms: result.total_duration_ms,
      };

      const { data: newVerId, error } = await supabase.rpc('admin_replace_timetable', {
        p_sessions: result.sessions,
        p_label: `Auto-Generated (${settings.split_mode})`,
        p_validation_summary: summary,
        p_target_version_id: isDraft && selectedVersion ? selectedVersion.id : null,
      });
      if (error) throw error;

      if (typeof newVerId === 'number') setSelectedVersionId(newVerId);
      setBanner({
        kind: result.validation.hard_violations.length === 0 ? 'ok' : 'err',
        text: isRTL
          ? `تم توليد المسودة (${result.sessions.length} جلسة في ${result.total_duration_ms}ms · تعارضات: ${result.validation.hard_violations.length} · استخدام المعامل: ${result.validation.lab_utilization.utilization_pct}%).`
          : `Draft generated (${result.sessions.length} sessions in ${result.total_duration_ms}ms · Clashes: ${result.validation.hard_violations.length} · Lab util: ${result.validation.lab_utilization.utilization_pct}%).`,
      });
      await refreshNow();
    } catch (e2) {
      const msg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2
            ? String((e2 as { message: unknown }).message)
            : 'Generation failed';
      setBanner({ kind: 'err', text: msg || 'Generation failed' });
    } finally {
      setGenerating(false);
    }
  }

  async function handlePublish() {
    if (!selectedVersion || selectedVersion.status !== 'draft') return;
    setPublishing(true);
    setBanner(null);
    try {
      const { error } = await supabase.rpc('admin_publish_timetable', {
        p_version_id: selectedVersion.id,
        p_expected_updated_at: selectedVersion.updated_at,
      });
      if (error) throw error;
      setBanner({
        kind: 'ok',
        text: isRTL
          ? `تم نشر الإصدار #${selectedVersion.version_number} بنجاح وأصبح متاحاً للطلاب والمحاضرين.`
          : `Version #${selectedVersion.version_number} published atomically.`,
      });
      await refreshNow();
    } catch (e2) {
      setBanner({ kind: 'err', text: e2 instanceof Error ? e2.message : 'Publish failed' });
    } finally {
      setPublishing(false);
    }
  }

  async function handleCloneToDraft() {
    if (!selectedVersion) return;
    setActionBusy(true);
    setBanner(null);
    try {
      const { data: draftId, error } = await supabase.rpc('admin_clone_version_to_draft', {
        p_source_version_id: selectedVersion.id,
        p_label: `Draft from v${selectedVersion.version_number}`,
      });
      if (error) throw error;
      if (typeof draftId === 'number') setSelectedVersionId(draftId);
      setBanner({
        kind: 'ok',
        text: isRTL ? 'تم إنشاء مسودة قابلة للتعديل من الإصدار المحدد.' : 'Cloned to an editable draft version.',
      });
      await refreshNow();
    } catch (e2) {
      const msg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2
            ? String((e2 as { message: unknown }).message)
            : 'Clone failed';
      setBanner({ kind: 'err', text: msg || 'Clone failed' });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSessionClick(sess: TimetableSessionRow) {
    if (!isDraft) return;
    if (swapMode) {
      if (swapFirstId === null) {
        setSwapFirstId(sess.id);
        return;
      }
      if (swapFirstId === sess.id) {
        setSwapFirstId(null);
        return;
      }
      setActionBusy(true);
      setBanner(null);
      try {
        const { error } = await supabase.rpc('admin_swap_timetable_sessions', {
          p_session_a_id: swapFirstId,
          p_session_b_id: sess.id,
        });
        if (error) throw error;
        setSwapFirstId(null);
        setSwapMode(false);
        setBanner({
          kind: 'ok',
          text: isRTL ? 'تم تبديل موعد الجلستين بنجاح بدون أي تعارض.' : 'Swapped both sessions atomically with 0 conflicts.',
        });
        await refreshNow();
      } catch (e2) {
        setBanner({ kind: 'err', text: e2 instanceof Error ? e2.message : 'Swap conflict' });
        setSwapFirstId(null);
      } finally {
        setActionBusy(false);
      }
      return;
    }

    setEditSession(sess);
    setEditDay(sess.day_of_week);
    setEditSlotStart(trimTime(sess.start_time));
    setEditRoomId(sess.room_id);
    setEditDoctorId(sess.doctor_id);
    setEditErr(null);
  }

  async function handleSaveMove(e: React.FormEvent) {
    e.preventDefault();
    if (!editSession) return;
    const slot = dailySlots.find((s) => s.start_time === editSlotStart);
    if (!slot) return;
    setActionBusy(true);
    setEditErr(null);
    try {
      const { error } = await supabase.rpc('admin_move_timetable_session', {
        p_session_id: editSession.id,
        p_day_of_week: editDay,
        p_start_time: slot.start_time,
        p_end_time: slot.end_time,
        p_room_id: editRoomId,
        p_doctor_id: editDoctorId,
      });
      if (error) throw error;
      setEditSession(null);
      await refreshNow();
    } catch (e2) {
      setEditErr(e2 instanceof Error ? e2.message : 'Conflict detected');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteSession() {
    if (!editSession) return;
    setActionBusy(true);
    setEditErr(null);
    try {
      const { error } = await supabase.from('timetable_sessions').delete().eq('id', editSession.id);
      if (error) throw error;
      setEditSession(null);
      await refreshNow();
    } catch (e2) {
      setEditErr(e2 instanceof Error ? e2.message : 'Delete failed');
    } finally {
      setActionBusy(false);
    }
  }

  // Unscheduled sessions tray for active cohort in Draft mode (draggable straight into green cells)
  const unscheduledCohortItems = useMemo(() => {
    if (!isDraft || viewMode !== 'cohort' || !activeEntityId) return [];
    const cohort = cohortById.get(activeEntityId);
    if (!cohort) return [];
    const cohortSgs = subgroups.filter((sg) => sg.cohort_id === cohort.id);
    const cohortSgIdSet = new Set(cohortSgs.map((sg) => sg.id));
    const wholeStudentCount = cohortSgs.reduce((s, sg) => s + sg.student_count, 0);

    const eligibleCourses = courses.filter((c) =>
      courseTargets.some(
        (ct) =>
          ct.course_id === c.id &&
          (ct.cohort_id === cohort.id ||
            (ct.department_id === cohort.department_id && ct.semester === cohort.semester)),
      ),
    );

    const placedByCourseType = new Map<string, number>();
    const placedLabByCourseSg = new Map<string, number>();
    const ssgBySess = new Map<number, number[]>();
    for (const ss of sessionSubgroups) {
      if (!cohortSgIdSet.has(ss.subgroup_id)) continue;
      const arr = ssgBySess.get(ss.session_id) ?? [];
      arr.push(ss.subgroup_id);
      ssgBySess.set(ss.session_id, arr);
    }
    for (const s of sessions) {
      const matched = ssgBySess.get(s.id);
      if (!matched || matched.length === 0) continue;
      if (s.session_type === 'lab') {
        for (const sgId of matched) {
          const k = `${s.course_id}-${sgId}`;
          placedLabByCourseSg.set(k, (placedLabByCourseSg.get(k) ?? 0) + 1);
        }
      } else {
        const k = `${s.course_id}-${s.session_type}`;
        placedByCourseType.set(k, (placedByCourseType.get(k) ?? 0) + 1);
      }
    }

    const items: Array<{
      key: string;
      course: CourseRow;
      sessionType: SessionType;
      doctor: DoctorRow;
      subgroup: CohortSubgroupRow | null;
      studentCount: number;
      sectionLabel: string | null;
    }> = [];

    const resolveStaff = (courseId: number, st: SessionType): DoctorRow | null => {
      const link =
        courseDoctors.find((cd) => {
          if (cd.course_id !== courseId) return false;
          const d = doctorById.get(cd.doctor_id);
          if (!d || !d.is_active) return false;
          if (cd.session_type) return cd.session_type === st;
          return st === 'lecture' ? d.staff_role !== 'teacher' : d.staff_role === 'teacher';
        }) ??
        courseDoctors.find((cd) => {
          if (cd.course_id !== courseId) return false;
          const d = doctorById.get(cd.doctor_id);
          if (!d || !d.is_active) return false;
          return st === 'lecture' ? d.staff_role !== 'teacher' : d.staff_role === 'teacher';
        });
      return link ? doctorById.get(link.doctor_id) ?? null : null;
    };

    for (const course of eligibleCourses) {
      const reqLec = course.lecture_sessions_per_week ?? 1;
      const reqLab = course.lab_sessions_per_week ?? 0;
      const reqPrac = course.practice_sessions_per_week ?? 0;

      const missingLec = Math.max(0, reqLec - (placedByCourseType.get(`${course.id}-lecture`) ?? 0));
      if (missingLec > 0) {
        const doc = resolveStaff(course.id, 'lecture');
        if (doc) {
          items.push({
            key: `lec-${course.id}`,
            course,
            sessionType: 'lecture',
            doctor: doc,
            subgroup: null,
            studentCount: wholeStudentCount,
            sectionLabel: null,
          });
        }
      }

      const missingPrac = Math.max(0, reqPrac - (placedByCourseType.get(`${course.id}-practice`) ?? 0));
      if (missingPrac > 0) {
        const doc = resolveStaff(course.id, 'practice');
        if (doc) {
          items.push({
            key: `prac-${course.id}`,
            course,
            sessionType: 'practice',
            doctor: doc,
            subgroup: null,
            studentCount: wholeStudentCount,
            sectionLabel: null,
          });
        }
      }

      if (reqLab > 0) {
        const doc = resolveStaff(course.id, 'lab');
        if (doc) {
          for (const sg of cohortSgs) {
            const placed = placedLabByCourseSg.get(`${course.id}-${sg.id}`) ?? 0;
            if (placed < reqLab) {
              items.push({
                key: `lab-${course.id}-${sg.id}`,
                course,
                sessionType: 'lab',
                doctor: doc,
                subgroup: sg,
                studentCount: sg.student_count,
                sectionLabel: cohortSgs.length > 1 ? sg.code : null,
              });
            }
          }
        }
      }
    }

    return items;
  }, [
    isDraft,
    viewMode,
    activeEntityId,
    cohortById,
    subgroups,
    courses,
    courseTargets,
    sessionSubgroups,
    sessions,
    courseDoctors,
    doctorById,
  ]);

  // Unscheduled sessions tray for active semester in Draft mode (all 6 departments in that semester)
  const unscheduledSemesterItems = useMemo(() => {
    if (!isDraft || viewMode !== 'semester' || !activeEntityId) return [];
    const semCohorts = semesterDeptColumns
      .map((col) => col.cohort)
      .filter((c): c is CohortRow => Boolean(c) && c!.student_count > 0);
    if (semCohorts.length === 0) return [];

    const sgsByCohort = new Map<number, CohortSubgroupRow[]>();
    for (const sg of subgroups) {
      const arr = sgsByCohort.get(sg.cohort_id) ?? [];
      arr.push(sg);
      sgsByCohort.set(sg.cohort_id, arr);
    }

    const placedByCourseCohortType = new Map<string, number>();
    const placedLabByCourseSg = new Map<string, number>();
    const ssgBySess = new Map<number, number[]>();
    for (const ss of sessionSubgroups) {
      const arr = ssgBySess.get(ss.session_id) ?? [];
      arr.push(ss.subgroup_id);
      ssgBySess.set(ss.session_id, arr);
    }

    for (const s of sessions) {
      const cohIds = cohortsBySession.get(s.id) ?? [];
      if (s.session_type === 'lab') {
        for (const sgId of ssgBySess.get(s.id) ?? []) {
          const k = `${s.course_id}-${sgId}`;
          placedLabByCourseSg.set(k, (placedLabByCourseSg.get(k) ?? 0) + 1);
        }
      } else {
        for (const cid of cohIds) {
          const k = `${s.course_id}-${cid}-${s.session_type}`;
          placedByCourseCohortType.set(k, (placedByCourseCohortType.get(k) ?? 0) + 1);
        }
      }
    }

    const resolveStaff = (courseId: number, st: SessionType): DoctorRow | null => {
      const link =
        courseDoctors.find((cd) => {
          if (cd.course_id !== courseId) return false;
          const d = doctorById.get(cd.doctor_id);
          if (!d || !d.is_active) return false;
          if (cd.session_type) return cd.session_type === st;
          return st === 'lecture' ? d.staff_role !== 'teacher' : d.staff_role === 'teacher';
        }) ??
        courseDoctors.find((cd) => {
          if (cd.course_id !== courseId) return false;
          const d = doctorById.get(cd.doctor_id);
          if (!d || !d.is_active) return false;
          return st === 'lecture' ? d.staff_role !== 'teacher' : d.staff_role === 'teacher';
        });
      return link ? doctorById.get(link.doctor_id) ?? null : null;
    };

    const items: Array<{
      key: string;
      course: CourseRow;
      sessionType: SessionType;
      doctor: DoctorRow;
      targetCohorts: CohortRow[];
      primaryCohortId: number;
      subgroup: CohortSubgroupRow | null;
      studentCount: number;
      sectionLabel: string | null;
    }> = [];

    for (const course of courses) {
      const targetedCohorts = semCohorts.filter((c) =>
        courseTargets.some(
          (ct) =>
            ct.course_id === course.id &&
            (ct.cohort_id === c.id ||
              (ct.department_id === c.department_id && ct.semester === c.semester)),
        ),
      );
      if (targetedCohorts.length === 0) continue;

      const reqLec = course.lecture_sessions_per_week ?? 1;
      const reqPrac = course.practice_sessions_per_week ?? 0;
      const reqLab = course.lab_sessions_per_week ?? 0;

      const missingLecCohorts = targetedCohorts.filter(
        (c) => (placedByCourseCohortType.get(`${course.id}-${c.id}-lecture`) ?? 0) < reqLec,
      );
      if (missingLecCohorts.length > 0) {
        const doc = resolveStaff(course.id, 'lecture');
        if (doc) {
          const totalStudents = missingLecCohorts.reduce((sum, c) => {
            const sgs = sgsByCohort.get(c.id) ?? [];
            return sum + sgs.reduce((s, sg) => s + sg.student_count, 0);
          }, 0);
          items.push({
            key: `sem-lec-${course.id}`,
            course,
            sessionType: 'lecture',
            doctor: doc,
            targetCohorts: missingLecCohorts,
            primaryCohortId: missingLecCohorts[0].id,
            subgroup: null,
            studentCount: totalStudents,
            sectionLabel: null,
          });
        }
      }

      const missingPracCohorts = targetedCohorts.filter(
        (c) => (placedByCourseCohortType.get(`${course.id}-${c.id}-practice`) ?? 0) < reqPrac,
      );
      if (missingPracCohorts.length > 0) {
        const doc = resolveStaff(course.id, 'practice');
        if (doc) {
          const totalStudents = missingPracCohorts.reduce((sum, c) => {
            const sgs = sgsByCohort.get(c.id) ?? [];
            return sum + sgs.reduce((s, sg) => s + sg.student_count, 0);
          }, 0);
          items.push({
            key: `sem-prac-${course.id}`,
            course,
            sessionType: 'practice',
            doctor: doc,
            targetCohorts: missingPracCohorts,
            primaryCohortId: missingPracCohorts[0].id,
            subgroup: null,
            studentCount: totalStudents,
            sectionLabel: null,
          });
        }
      }

      if (reqLab > 0) {
        const doc = resolveStaff(course.id, 'lab');
        if (doc) {
          for (const c of targetedCohorts) {
            const cSgs = sgsByCohort.get(c.id) ?? [];
            for (const sg of cSgs) {
              if ((placedLabByCourseSg.get(`${course.id}-${sg.id}`) ?? 0) < reqLab) {
                items.push({
                  key: `sem-lab-${course.id}-${sg.id}`,
                  course,
                  sessionType: 'lab',
                  doctor: doc,
                  targetCohorts: [c],
                  primaryCohortId: c.id,
                  subgroup: sg,
                  studentCount: sg.student_count,
                  sectionLabel: cSgs.length > 1 ? sg.code : null,
                });
              }
            }
          }
        }
      }
    }

    return items;
  }, [
    isDraft,
    viewMode,
    activeEntityId,
    semesterDeptColumns,
    subgroups,
    sessions,
    sessionSubgroups,
    cohortsBySession,
    courses,
    courseTargets,
    courseDoctors,
    doctorById,
  ]);

  // Find existing shared lectures from sibling cohorts that the opened cohort is missing & can join in-place
  const joinableSharedByCell = useMemo(() => {
    const map = new Map<
      string,
      Array<{ session: TimetableSessionRow; roomId: number; newTotal: number }>
    >();
    if (!isDraft || viewMode !== 'cohort' || !activeEntityId) return map;
    const cohort = cohortById.get(activeEntityId);
    if (!cohort) return map;
    const cohortSgs = subgroups.filter((sg) => sg.cohort_id === cohort.id);
    if (cohortSgs.length === 0) return map;
    const cohortSgIds = new Set(cohortSgs.map((sg) => sg.id));
    const cohortStudents = cohortSgs.reduce((s, sg) => s + sg.student_count, 0);

    const missingLectureCourseIds = new Set(
      unscheduledCohortItems
        .filter((i) => i.sessionType === 'lecture')
        .map((i) => i.course.id),
    );
    if (missingLectureCourseIds.size === 0) return map;

    for (const sess of sessions) {
      if (sess.session_type !== 'lecture') continue;
      if (!missingLectureCourseIds.has(sess.course_id)) continue;

      const startStr = trimTime(sess.start_time);
      const cellKey = `${sess.day_of_week}-${startStr}`;

      // Check if opened cohort is completely free in this cell
      const slotSessions = sessions.filter(
        (s) => s.day_of_week === sess.day_of_week && trimTime(s.start_time) === startStr,
      );
      const slotSessIds = new Set(slotSessions.map((s) => s.id));
      const cohortBusy = sessionSubgroups.some(
        (ss) => slotSessIds.has(ss.session_id) && cohortSgIds.has(ss.subgroup_id),
      );
      if (cohortBusy) continue;

      // Check if existing room or another free lecture hall fits the combined total
      const newTotal = sess.student_count + cohortStudents;
      const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
      const curRoom = roomById.get(sess.room_id);
      let fitRoomId: number | null = null;
      if (curRoom && curRoom.is_active && curRoom.capacity >= newTotal) {
        fitRoomId = curRoom.id;
      } else {
        const bigger = rooms
          .filter(
            (r) =>
              r.is_active &&
              r.type === 'lecture_hall' &&
              (!busyRoomIds.has(r.id) || r.id === sess.room_id) &&
              r.capacity >= newTotal,
          )
          .sort((a, b) => a.capacity - b.capacity)[0];
        fitRoomId = bigger?.id ?? null;
      }
      if (fitRoomId === null) continue;

      const arr = map.get(cellKey) ?? [];
      arr.push({ session: sess, roomId: fitRoomId, newTotal });
      map.set(cellKey, arr);
    }
    return map;
  }, [
    isDraft,
    viewMode,
    activeEntityId,
    cohortById,
    subgroups,
    unscheduledCohortItems,
    sessions,
    sessionSubgroups,
    roomById,
    rooms,
  ]);

  async function handleQuickJoinShared(
    existing: TimetableSessionRow,
    targetRoomId: number,
    newTotal: number,
  ) {
    if (!isDraft || !activeEntityId) return;
    const cohortSgs = subgroups.filter((sg) => sg.cohort_id === activeEntityId);
    if (cohortSgs.length === 0) return;

    setActionBusy(true);
    setBanner(null);
    try {
      const { error: uErr } = await supabase
        .from('timetable_sessions')
        .update({
          room_id: targetRoomId,
          student_count: newTotal,
          per_group_students: newTotal,
          is_manually_modified: true,
        })
        .eq('id', existing.id);
      if (uErr) throw uErr;

      const { error: sgErr } = await supabase.from('timetable_session_subgroups').insert(
        cohortSgs.map((sg) => ({
          session_id: existing.id,
          subgroup_id: sg.id,
          assigned_students: sg.student_count,
        })),
      );
      if (sgErr) {
        await supabase
          .from('timetable_sessions')
          .update({
            room_id: existing.room_id,
            student_count: existing.student_count,
            per_group_students: existing.per_group_students,
          })
          .eq('id', existing.id);
        throw sgErr;
      }

      setBanner({
        kind: 'ok',
        text: isRTL
          ? `تم ضم الفرقة إلى المحاضرة المشتركة (${newTotal} طالب).`
          : `Joined shared lecture (${newTotal} students).`,
      });
      await refreshNow();
    } catch (e2) {
      setBanner({
        kind: 'err',
        text: e2 instanceof Error ? e2.message : 'Failed to join shared lecture',
      });
    } finally {
      setActionBusy(false);
    }
  }

  // Compute valid (green) vs conflicting (muted red) cells while dragging any item,
  // including shared-lecture merge detection AND exact human-readable block reasons.
  const dragCellStatus = useMemo(() => {
    const map = new Map<
      string,
      {
        ok: boolean;
        isSource: boolean;
        roomId: number | null;
        mergeSessionId: number | null;
        reason: string;
      }
    >();
    if (!isDraft || !dragItem) return map;

    const days = settings?.working_days ?? [0, 1, 2, 3, 4];
    let ignoreSessionId = -1;
    let sourceKey = '';
    let doctorId = 0;
    let courseId = 0;
    let sessionType: SessionType = 'lecture';
    let studentCount = 0;
    let preferredRoomId: number | null = null;
    let targetSgIds: number[] = [];

    if (dragItem.kind === 'existing') {
      const sess = sessions.find((s) => s.id === dragItem.sessionId);
      if (!sess) return map;
      ignoreSessionId = sess.id;
      sourceKey = `${sess.day_of_week}-${trimTime(sess.start_time)}`;
      doctorId = sess.doctor_id;
      courseId = sess.course_id;
      sessionType = sess.session_type;
      studentCount = sess.student_count;
      preferredRoomId = sess.room_id;
      targetSgIds = sessionSubgroups
        .filter((ss) => ss.session_id === sess.id)
        .map((ss) => ss.subgroup_id);
    } else {
      doctorId = dragItem.doctorId;
      courseId = dragItem.courseId;
      sessionType = dragItem.sessionType;
      studentCount = dragItem.studentCount;
      targetSgIds =
        dragItem.subgroupId !== null
          ? [dragItem.subgroupId]
          : subgroups.filter((sg) => sg.cohort_id === dragItem.cohortId).map((sg) => sg.id);
    }

    const doc = doctorById.get(doctorId);
    const docLabel = doc ? `${doc.title ? `${doc.title} ` : ''}${doc.full_name}` : '';
    const docAvailDays = doc?.available_days ?? [0, 1, 2, 3, 4];
    const targetSgSet = new Set(targetSgIds);

    for (const day of days) {
      for (const slot of dailySlots) {
        const key = `${day}-${slot.start_time}`;
        if (key === sourceKey) {
          map.set(key, {
            ok: true,
            isSource: true,
            roomId: preferredRoomId,
            mergeSessionId: null,
            reason: isRTL ? 'الموعد الحالي' : 'Current slot',
          });
          continue;
        }
        if (!doc || !doc.is_active || !docAvailDays.includes(day)) {
          map.set(key, {
            ok: false,
            isSource: false,
            roomId: null,
            mergeSessionId: null,
            reason: isRTL
              ? `${docLabel} غير متاح يوم ${getDayLabel(day, true)}`
              : `${docLabel} is not available on ${getDayLabel(day, false)}`,
          });
          continue;
        }
        const slotSessions = sessions.filter(
          (s) =>
            s.id !== ignoreSessionId &&
            s.day_of_week === day &&
            trimTime(s.start_time) === slot.start_time,
        );
        const slotSessionIds = new Set(slotSessions.map((s) => s.id));
        const sgClash = sessionSubgroups.some(
          (ss) => slotSessionIds.has(ss.session_id) && targetSgSet.has(ss.subgroup_id),
        );
        if (sgClash) {
          map.set(key, {
            ok: false,
            isSource: false,
            roomId: null,
            mergeSessionId: null,
            reason: isRTL
              ? 'الفرقة / المجموعة لديها جلسة أخرى في هذه الفترة'
              : 'Cohort / subgroup already has a session in this slot',
          });
          continue;
        }

        const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
        const docBusySession = slotSessions.find((s) => s.doctor_id === doctorId);

        if (docBusySession) {
          // Check if this is the EXACT SAME shared lecture course so this cohort can JOIN it!
          const canJoinSharedLecture =
            dragItem.kind === 'new' &&
            sessionType === 'lecture' &&
            docBusySession.session_type === 'lecture' &&
            docBusySession.course_id === courseId;

          if (canJoinSharedLecture) {
            const combinedCount = docBusySession.student_count + studentCount;
            const currentRoom = roomById.get(docBusySession.room_id);
            let mergeRoomId: number | null = null;
            if (currentRoom && currentRoom.is_active && currentRoom.capacity >= combinedCount) {
              mergeRoomId = currentRoom.id;
            } else {
              const biggerRoom = rooms
                .filter(
                  (r) =>
                    r.is_active &&
                    r.type === 'lecture_hall' &&
                    (!busyRoomIds.has(r.id) || r.id === docBusySession.room_id) &&
                    r.capacity >= combinedCount,
                )
                .sort((a, b) => a.capacity - b.capacity)[0];
              mergeRoomId = biggerRoom?.id ?? null;
            }

            if (mergeRoomId !== null) {
              const mergeRoom = roomById.get(mergeRoomId);
              map.set(key, {
                ok: true,
                isSource: false,
                roomId: mergeRoomId,
                mergeSessionId: docBusySession.id,
                reason: isRTL
                  ? `انضمام للمحاضرة المشتركة (${combinedCount} طالب · ${mergeRoom?.name_ar || mergeRoom?.name || ''})`
                  : `Join shared lecture (${combinedCount} students · ${mergeRoom?.name || ''})`,
              });
            } else {
              map.set(key, {
                ok: false,
                isSource: false,
                roomId: null,
                mergeSessionId: null,
                reason: isRTL
                  ? `لا توجد قاعة تسع العدد المشترك (${combinedCount} طالب)`
                  : `No lecture hall fits combined total (${combinedCount} students)`,
              });
            }
            continue;
          }

          const busyCourse = courseById.get(docBusySession.course_id);
          map.set(key, {
            ok: false,
            isSource: false,
            roomId: null,
            mergeSessionId: null,
            reason: isRTL
              ? `${docLabel} مشغول بمقرر ${busyCourse?.code ?? ''} في هذه الفترة`
              : `${docLabel} is busy with ${busyCourse?.code ?? 'another course'} in this slot`,
          });
          continue;
        }

        let chosenRoomId: number | null = null;
        if (preferredRoomId && !busyRoomIds.has(preferredRoomId)) {
          chosenRoomId = preferredRoomId;
        } else {
          const freeRoom = rooms
            .filter(
              (r) =>
                r.is_active &&
                !busyRoomIds.has(r.id) &&
                (sessionType === 'lab' ? r.type === 'lab' : r.type === 'lecture_hall') &&
                r.capacity >= studentCount,
            )
            .sort((a, b) => a.capacity - b.capacity)[0];
          chosenRoomId = freeRoom?.id ?? null;
        }
        if (chosenRoomId !== null) {
          const rObj = roomById.get(chosenRoomId);
          map.set(key, {
            ok: true,
            isSource: false,
            roomId: chosenRoomId,
            mergeSessionId: null,
            reason: isRTL
              ? `متاح · ${rObj?.name_ar || rObj?.name || ''}`
              : `Available · ${rObj?.name || ''}`,
          });
        } else {
          map.set(key, {
            ok: false,
            isSource: false,
            roomId: null,
            mergeSessionId: null,
            reason: isRTL
              ? `لا توجد ${sessionType === 'lab' ? 'معامل' : 'قاعات'} متاحة بسعة ≥ ${studentCount}`
              : `No free ${sessionType === 'lab' ? 'lab' : 'lecture hall'} with capacity ≥ ${studentCount}`,
          });
        }
      }
    }
    return map;
  }, [
    isDraft,
    dragItem,
    settings,
    dailySlots,
    sessions,
    sessionSubgroups,
    subgroups,
    doctorById,
    rooms,
    roomById,
    courseById,
    isRTL,
  ]);

  // Drag-and-drop cell status for Semester view (keyed by `${day}-${slotStart}-${cohortId}`)
  const semesterDragCellStatus = useMemo(() => {
    const map = new Map<
      string,
      {
        ok: boolean;
        isSource: boolean;
        roomId: number | null;
        mergeSessionId: number | null;
        reason: string;
      }
    >();
    if (!isDraft || viewMode !== 'semester' || !dragItem) return map;

    const days = settings?.working_days ?? [0, 1, 2, 3, 4];
    const semCohorts = semesterDeptColumns
      .map((col) => col.cohort)
      .filter((c): c is CohortRow => Boolean(c) && c!.student_count > 0);

    let ignoreSessionId = -1;
    let sourceKey = '';
    let doctorId = 0;
    let courseId = 0;
    let sessionType: SessionType = 'lecture';
    let preferredRoomId: number | null = null;
    let allowedCohortSet = new Set<number>();
    let existingSessCohortIds: number[] = [];
    let existingSessSgIds: number[] = [];
    let existingStudentCount = 0;

    if (dragItem.kind === 'existing') {
      const sess = sessions.find((s) => s.id === dragItem.sessionId);
      if (!sess) return map;
      ignoreSessionId = sess.id;
      sourceKey = `${sess.day_of_week}-${trimTime(sess.start_time)}`;
      doctorId = sess.doctor_id;
      courseId = sess.course_id;
      sessionType = sess.session_type;
      preferredRoomId = sess.room_id;
      existingStudentCount = sess.student_count;
      existingSessCohortIds = cohortsBySession.get(sess.id) ?? [];
      allowedCohortSet = new Set(existingSessCohortIds);
      existingSessSgIds = sessionSubgroups
        .filter((ss) => ss.session_id === sess.id)
        .map((ss) => ss.subgroup_id);
    } else {
      doctorId = dragItem.doctorId;
      courseId = dragItem.courseId;
      sessionType = dragItem.sessionType;
      const targets = dragItem.targetCohortIds ?? [dragItem.cohortId];
      allowedCohortSet = new Set(targets);
    }

    const doc = doctorById.get(doctorId);
    const docLabel = doc ? `${doc.title ? `${doc.title} ` : ''}${doc.full_name}` : '';
    const docAvailDays = doc?.available_days ?? [0, 1, 2, 3, 4];

    for (const day of days) {
      for (const slot of dailySlots) {
        const slotSessions = sessions.filter(
          (s) =>
            s.id !== ignoreSessionId &&
            s.day_of_week === day &&
            trimTime(s.start_time) === slot.start_time,
        );
        const slotSessionIds = new Set(slotSessions.map((s) => s.id));
        const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
        const docBusySession = slotSessions.find((s) => s.doctor_id === doctorId);

        for (const cohort of semCohorts) {
          const cellKey = `${day}-${slot.start_time}-${cohort.id}`;

          if (dragItem.kind === 'existing' && `${day}-${slot.start_time}` === sourceKey && allowedCohortSet.has(cohort.id)) {
            map.set(cellKey, {
              ok: true,
              isSource: true,
              roomId: preferredRoomId,
              mergeSessionId: null,
              reason: isRTL ? 'الموعد الحالي' : 'Current slot',
            });
            continue;
          }

          if (!allowedCohortSet.has(cohort.id)) {
            map.set(cellKey, {
              ok: false,
              isSource: false,
              roomId: null,
              mergeSessionId: null,
              reason: isRTL
                ? 'هذا القسم غير مستهدف لهذا المقرر'
                : 'Department is not targeted by this course',
            });
            continue;
          }

          if (!doc || !doc.is_active || !docAvailDays.includes(day)) {
            map.set(cellKey, {
              ok: false,
              isSource: false,
              roomId: null,
              mergeSessionId: null,
              reason: isRTL
                ? `${docLabel} غير متاح يوم ${getDayLabel(day, true)}`
                : `${docLabel} is not available on ${getDayLabel(day, false)}`,
            });
            continue;
          }

          const targetSgIds =
            dragItem.kind === 'existing'
              ? existingSessSgIds
              : dragItem.subgroupId !== null
                ? [dragItem.subgroupId]
                : subgroups.filter((sg) => sg.cohort_id === cohort.id).map((sg) => sg.id);
          const targetSgSet = new Set(targetSgIds);

          const sgClash = sessionSubgroups.some(
            (ss) => slotSessionIds.has(ss.session_id) && targetSgSet.has(ss.subgroup_id),
          );
          if (sgClash) {
            map.set(cellKey, {
              ok: false,
              isSource: false,
              roomId: null,
              mergeSessionId: null,
              reason: isRTL
                ? 'القسم لديه جلسة أخرى في هذه الفترة'
                : 'Department already has a session in this slot',
            });
            continue;
          }

          const cohortStudentCount =
            dragItem.kind === 'existing'
              ? existingStudentCount
              : dragItem.subgroupId !== null
                ? dragItem.studentCount
                : subgroups
                    .filter((sg) => sg.cohort_id === cohort.id)
                    .reduce((sum, sg) => sum + sg.student_count, 0);

          if (docBusySession) {
            const canJoinShared =
              dragItem.kind === 'new' &&
              (sessionType === 'lecture' || sessionType === 'practice') &&
              docBusySession.session_type === sessionType &&
              docBusySession.course_id === courseId;

            if (canJoinShared) {
              const combinedCount = docBusySession.student_count + cohortStudentCount;
              const currentRoom = roomById.get(docBusySession.room_id);
              let mergeRoomId: number | null = null;
              if (currentRoom && currentRoom.is_active && currentRoom.capacity >= combinedCount) {
                mergeRoomId = currentRoom.id;
              } else {
                const biggerRoom = rooms
                  .filter(
                    (r) =>
                      r.is_active &&
                      r.type === 'lecture_hall' &&
                      (!busyRoomIds.has(r.id) || r.id === docBusySession.room_id) &&
                      r.capacity >= combinedCount,
                  )
                  .sort((a, b) => a.capacity - b.capacity)[0];
                mergeRoomId = biggerRoom?.id ?? null;
              }

              if (mergeRoomId !== null) {
                const mergeRoom = roomById.get(mergeRoomId);
                map.set(cellKey, {
                  ok: true,
                  isSource: false,
                  roomId: mergeRoomId,
                  mergeSessionId: docBusySession.id,
                  reason: isRTL
                    ? `انضمام للجلسة المشتركة (${combinedCount} طالب · ${mergeRoom?.name_ar || mergeRoom?.name || ''})`
                    : `Join shared session (${combinedCount} students · ${mergeRoom?.name || ''})`,
                });
              } else {
                map.set(cellKey, {
                  ok: false,
                  isSource: false,
                  roomId: null,
                  mergeSessionId: null,
                  reason: isRTL
                    ? `لا توجد قاعة تسع العدد المشترك (${combinedCount} طالب)`
                    : `No hall fits combined total (${combinedCount} students)`,
                });
              }
              continue;
            }

            const busyCourse = courseById.get(docBusySession.course_id);
            map.set(cellKey, {
              ok: false,
              isSource: false,
              roomId: null,
              mergeSessionId: null,
              reason: isRTL
                ? `${docLabel} مشغول بمقرر ${busyCourse?.code ?? ''} في هذه الفترة`
                : `${docLabel} is busy with ${busyCourse?.code ?? 'another course'} in this slot`,
            });
            continue;
          }

          let chosenRoomId: number | null = null;
          if (preferredRoomId && !busyRoomIds.has(preferredRoomId)) {
            chosenRoomId = preferredRoomId;
          } else {
            const freeRoom = rooms
              .filter(
                (r) =>
                  r.is_active &&
                  !busyRoomIds.has(r.id) &&
                  (sessionType === 'lab' ? r.type === 'lab' : r.type === 'lecture_hall') &&
                  r.capacity >= cohortStudentCount,
              )
              .sort((a, b) => a.capacity - b.capacity)[0];
            chosenRoomId = freeRoom?.id ?? null;
          }

          if (chosenRoomId !== null) {
            const rObj = roomById.get(chosenRoomId);
            map.set(cellKey, {
              ok: true,
              isSource: false,
              roomId: chosenRoomId,
              mergeSessionId: null,
              reason: isRTL
                ? `متاح · ${rObj?.name_ar || rObj?.name || ''}`
                : `Available · ${rObj?.name || ''}`,
            });
          } else {
            map.set(cellKey, {
              ok: false,
              isSource: false,
              roomId: null,
              mergeSessionId: null,
              reason: isRTL
                ? `لا توجد ${sessionType === 'lab' ? 'معامل' : 'قاعات'} متاحة بسعة ≥ ${cohortStudentCount}`
                : `No free ${sessionType === 'lab' ? 'lab' : 'lecture hall'} with capacity ≥ ${cohortStudentCount}`,
            });
          }
        }
      }
    }
    return map;
  }, [
    isDraft,
    viewMode,
    dragItem,
    settings,
    semesterDeptColumns,
    dailySlots,
    sessions,
    sessionSubgroups,
    cohortsBySession,
    subgroups,
    doctorById,
    rooms,
    roomById,
    courseById,
    isRTL,
  ]);

  async function handleDropOnCell(
    day: number,
    slotStart: string,
    slotEnd: string,
    targetCohortId?: number,
  ) {
    setDragOverKey(null);
    const currentDrag = dragItem;
    setDragItem(null);
    if (!isDraft || !currentDrag || !selectedVersion) return;

    const cellKey =
      targetCohortId !== undefined ? `${day}-${slotStart}-${targetCohortId}` : `${day}-${slotStart}`;
    const status =
      targetCohortId !== undefined
        ? semesterDragCellStatus.get(cellKey)
        : dragCellStatus.get(cellKey);
    if (!status || !status.ok || status.isSource || !status.roomId) return;

    const resolvedDrag =
      currentDrag.kind === 'new' && targetCohortId !== undefined
        ? {
            ...currentDrag,
            cohortId: targetCohortId,
            studentCount:
              currentDrag.subgroupId !== null
                ? currentDrag.studentCount
                : subgroups
                    .filter((sg) => sg.cohort_id === targetCohortId)
                    .reduce((sum, sg) => sum + sg.student_count, 0),
          }
        : currentDrag;

    // Case 1: Moving an existing session card
    if (currentDrag.kind === 'existing') {
      setActionBusy(true);
      setBanner(null);
      try {
        const sess = sessions.find((s) => s.id === currentDrag.sessionId);
        if (!sess) return;
        const { error } = await supabase.rpc('admin_move_timetable_session', {
          p_session_id: sess.id,
          p_day_of_week: day,
          p_start_time: slotStart,
          p_end_time: slotEnd,
          p_room_id: status.roomId,
          p_doctor_id: sess.doctor_id,
        });
        if (error) throw error;
        setBanner({
          kind: 'ok',
          text: isRTL
            ? `تم نقل الجلسة إلى ${getDayLabel(day, true)} (${slotStart}–${slotEnd}).`
            : `Moved session to ${getDayLabel(day, false)} (${slotStart}–${slotEnd}).`,
        });
        await refreshNow();
      } catch (e2) {
        setBanner({
          kind: 'err',
          text: e2 instanceof Error ? e2.message : 'Conflict detected on drop',
        });
      } finally {
        setActionBusy(false);
      }
      return;
    }

    // Case 2: Joining an existing shared lecture in this exact cell
    if (status.mergeSessionId && resolvedDrag.kind === 'new') {
      setActionBusy(true);
      setBanner(null);
      try {
        const existing = sessions.find((s) => s.id === status.mergeSessionId);
        if (!existing) return;
        const cohortSgs = subgroups.filter((sg) => sg.cohort_id === resolvedDrag.cohortId);
        const newTotal = existing.student_count + resolvedDrag.studentCount;

        const { error: uErr } = await supabase
          .from('timetable_sessions')
          .update({
            room_id: status.roomId,
            student_count: newTotal,
            per_group_students: newTotal,
            is_manually_modified: true,
          })
          .eq('id', existing.id);
        if (uErr) throw uErr;

        const { error: sgErr } = await supabase.from('timetable_session_subgroups').insert(
          cohortSgs.map((sg) => ({
            session_id: existing.id,
            subgroup_id: sg.id,
            assigned_students: sg.student_count,
          })),
        );
        if (sgErr) {
          // Revert room/count if subgroup insert fails
          await supabase
            .from('timetable_sessions')
            .update({
              room_id: existing.room_id,
              student_count: existing.student_count,
              per_group_students: existing.per_group_students,
            })
            .eq('id', existing.id);
          throw sgErr;
        }

        setBanner({
          kind: 'ok',
          text: isRTL
            ? `تم ضم الفرقة إلى المحاضرة المشتركة (${newTotal} طالب).`
            : `Merged cohort into shared lecture (${newTotal} students).`,
        });
        await refreshNow();
      } catch (e2) {
        setBanner({
          kind: 'err',
          text: e2 instanceof Error ? e2.message : 'Failed to join shared lecture',
        });
      } finally {
        setActionBusy(false);
      }
      return;
    }

    // Case 3: Dropping a NEW shared lecture/practice onto an empty green cell -> offer multi-cohort selection!
    if (resolvedDrag.kind === 'new' && (resolvedDrag.sessionType === 'lecture' || resolvedDrag.sessionType === 'practice')) {
      const targetCohortIds = Array.from(
        new Set(
          courseTargets
            .filter((ct) => ct.course_id === resolvedDrag.courseId)
            .map((ct) => ct.cohort_id),
        ),
      );
      if (targetCohortIds.length > 1) {
        const slotSessions = sessions.filter(
          (s) => s.day_of_week === day && trimTime(s.start_time) === slotStart,
        );
        const slotSessIds = new Set(slotSessions.map((s) => s.id));
        const busySgIds = new Set(
          sessionSubgroups.filter((ss) => slotSessIds.has(ss.session_id)).map((ss) => ss.subgroup_id),
        );
        const sameTypeSessIds = new Set(
          sessions
            .filter((s) => s.course_id === resolvedDrag.courseId && s.session_type === resolvedDrag.sessionType)
            .map((s) => s.id),
        );
        const scheduledSgIds = new Set(
          sessionSubgroups
            .filter((ss) => sameTypeSessIds.has(ss.session_id))
            .map((ss) => ss.subgroup_id),
        );

        const eligibleCohorts = targetCohortIds
          .map((cid) => cohortById.get(cid))
          .filter((c): c is CohortRow => Boolean(c))
          .map((c) => {
            const cSgs = subgroups.filter((sg) => sg.cohort_id === c.id);
            const free = cSgs.length > 0 && cSgs.every((sg) => !busySgIds.has(sg.id));
            const alreadyScheduled = cSgs.some((sg) => scheduledSgIds.has(sg.id));
            return { cohort: c, free, alreadyScheduled };
          });

        const otherUnscheduled = eligibleCohorts.filter(
          (e) => e.cohort.id !== resolvedDrag.cohortId && !e.alreadyScheduled,
        );

        if (otherUnscheduled.length > 0) {
          const preSelected = eligibleCohorts
            .filter((e) => e.cohort.id === resolvedDrag.cohortId || (e.free && !e.alreadyScheduled))
            .map((e) => e.cohort.id);
          const totalStudents = preSelected.reduce(
            (sum, cid) => sum + (cohortById.get(cid)?.student_count ?? 0),
            0,
          );
          const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
          const bestHall = rooms
            .filter(
              (r) =>
                r.is_active &&
                r.type === 'lecture_hall' &&
                !busyRoomIds.has(r.id) &&
                r.capacity >= totalStudents,
            )
            .sort((a, b) => a.capacity - b.capacity)[0];

          setSharedDrop({
            day,
            slotStart,
            slotEnd,
            courseId: resolvedDrag.courseId,
            sessionType: resolvedDrag.sessionType,
            doctorId: resolvedDrag.doctorId,
            primaryCohortId: resolvedDrag.cohortId,
            eligibleCohorts,
            selectedCohortIds: bestHall ? preSelected : [resolvedDrag.cohortId],
            roomId: bestHall?.id ?? status.roomId,
            err: null,
          });
          return;
        }
      }
    }

    // Case 4: Single-cohort lecture / lab / practice -> schedule immediately in 1 drop!
    if (resolvedDrag.kind !== 'new') return;
    setActionBusy(true);
    setBanner(null);
    try {
      const cohortSgs = subgroups.filter((sg) => sg.cohort_id === resolvedDrag.cohortId);
      const chosenSgs =
        resolvedDrag.subgroupId !== null
          ? cohortSgs.filter((sg) => sg.id === resolvedDrag.subgroupId)
          : cohortSgs;

      const { data: inserted, error: sErr } = await supabase
        .from('timetable_sessions')
        .insert({
          version_id: selectedVersion.id,
          status: 'draft',
          course_id: resolvedDrag.courseId,
          doctor_id: resolvedDrag.doctorId,
          room_id: status.roomId,
          session_type: resolvedDrag.sessionType,
          section_label: resolvedDrag.sectionLabel,
          student_count: resolvedDrag.studentCount,
          split_groups: 1,
          per_group_students: resolvedDrag.studentCount,
          per_group_minutes: null,
          day_of_week: day,
          start_time: slotStart,
          end_time: slotEnd,
          is_manually_modified: true,
        })
        .select('id')
        .single();
      if (sErr) throw sErr;

      const { error: sgErr } = await supabase.from('timetable_session_subgroups').insert(
        chosenSgs.map((sg) => ({
          session_id: inserted.id,
          subgroup_id: sg.id,
          assigned_students: sg.student_count,
        })),
      );
      if (sgErr) {
        await supabase.from('timetable_sessions').delete().eq('id', inserted.id);
        throw sgErr;
      }

      setBanner({
        kind: 'ok',
        text: isRTL
          ? `تمت جدولة الجلسة في ${getDayLabel(day, true)} (${slotStart}–${slotEnd}).`
          : `Scheduled session on ${getDayLabel(day, false)} (${slotStart}–${slotEnd}).`,
      });
      await refreshNow();
    } catch (e2) {
      setBanner({
        kind: 'err',
        text: e2 instanceof Error ? e2.message : 'Conflict detected on drop',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmSharedDrop(e: React.FormEvent) {
    e.preventDefault();
    if (!sharedDrop || !selectedVersion || !isDraft) return;
    if (sharedDrop.selectedCohortIds.length === 0) return;

    const chosenSgs = subgroups.filter((sg) => sharedDrop.selectedCohortIds.includes(sg.cohort_id));
    const totalStudents = chosenSgs.reduce((sum, sg) => sum + sg.student_count, 0);

    setActionBusy(true);
    setSharedDrop((prev) => (prev ? { ...prev, err: null } : null));
    let insertedId: number | null = null;
    try {
      const { data: inserted, error: sErr } = await supabase
        .from('timetable_sessions')
        .insert({
          version_id: selectedVersion.id,
          status: 'draft',
          course_id: sharedDrop.courseId,
          doctor_id: sharedDrop.doctorId,
          room_id: sharedDrop.roomId,
          session_type: sharedDrop.sessionType,
          section_label: null,
          student_count: totalStudents,
          split_groups: 1,
          per_group_students: totalStudents,
          per_group_minutes: null,
          day_of_week: sharedDrop.day,
          start_time: sharedDrop.slotStart,
          end_time: sharedDrop.slotEnd,
          is_manually_modified: true,
        })
        .select('id')
        .single();
      if (sErr) throw sErr;
      insertedId = inserted.id;

      const { error: sgErr } = await supabase.from('timetable_session_subgroups').insert(
        chosenSgs.map((sg) => ({
          session_id: inserted.id,
          subgroup_id: sg.id,
          assigned_students: sg.student_count,
        })),
      );
      if (sgErr) {
        await supabase.from('timetable_sessions').delete().eq('id', inserted.id);
        throw sgErr;
      }

      const countCohorts = sharedDrop.selectedCohortIds.length;
      setSharedDrop(null);
      setBanner({
        kind: 'ok',
        text: isRTL
          ? `تمت جدولة المحاضرة لـ ${countCohorts} ${countCohorts > 1 ? 'فرق' : 'فرقة'} (${totalStudents} طالب).`
          : `Scheduled lecture for ${countCohorts} cohort${countCohorts > 1 ? 's' : ''} (${totalStudents} students).`,
      });
      await refreshNow();
    } catch (e2) {
      if (insertedId) {
        await supabase.from('timetable_sessions').delete().eq('id', insertedId);
      }
      setSharedDrop((prev) =>
        prev ? { ...prev, err: e2 instanceof Error ? e2.message : 'Conflict detected' } : null,
      );
    } finally {
      setActionBusy(false);
    }
  }

  // Helper: compute valid conflict-free options for a specific (day, slotStart, cohortId)
  const getCellOptions = useCallback(
    (day: number, slotStart: string, cohortId: number) => {
      const slotSessions = sessions.filter(
        (s) => s.day_of_week === day && trimTime(s.start_time) === slotStart,
      );
      const slotSessionIds = new Set(slotSessions.map((s) => s.id));
      const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
      const busyDoctorIds = new Set(slotSessions.map((s) => s.doctor_id));
      const busySubgroupIds = new Set(
        sessionSubgroups
          .filter((ss) => slotSessionIds.has(ss.session_id))
          .map((ss) => ss.subgroup_id),
      );

      const cohort = cohortById.get(cohortId);
      const cohortSgs = subgroups.filter((sg) => sg.cohort_id === cohortId);
      const freeCohortSgs = cohortSgs.filter((sg) => !busySubgroupIds.has(sg.id));
      const wholeCohortFree = cohortSgs.length > 0 && freeCohortSgs.length === cohortSgs.length;
      const wholeStudentCount = cohortSgs.reduce((s, sg) => s + sg.student_count, 0);

      const eligibleCourses = cohort
        ? courses.filter((c) =>
            courseTargets.some(
              (ct) =>
                ct.course_id === c.id &&
                (ct.cohort_id === cohort.id ||
                  (ct.department_id === cohort.department_id && ct.semester === cohort.semester)),
            ),
          )
        : [];

      // Count already-scheduled sessions in this draft version for this cohort / its subgroups
      const cohortSgIdSet = new Set(cohortSgs.map((sg) => sg.id));
      const placedByCohortCourseType = new Map<string, number>(); // `${courseId}-${type}` -> count
      const placedLabByCourseSubgroup = new Map<string, number>(); // `${courseId}-${sgId}` -> count

      const sessionSubgroupsBySession = new Map<number, number[]>();
      for (const ss of sessionSubgroups) {
        if (!cohortSgIdSet.has(ss.subgroup_id)) continue;
        const arr = sessionSubgroupsBySession.get(ss.session_id) ?? [];
        arr.push(ss.subgroup_id);
        sessionSubgroupsBySession.set(ss.session_id, arr);
      }

      for (const s of sessions) {
        const matchedSgs = sessionSubgroupsBySession.get(s.id);
        if (!matchedSgs || matchedSgs.length === 0) continue;
        if (s.session_type === 'lab') {
          for (const sgId of matchedSgs) {
            const k = `${s.course_id}-${sgId}`;
            placedLabByCourseSubgroup.set(k, (placedLabByCourseSubgroup.get(k) ?? 0) + 1);
          }
        } else {
          const k = `${s.course_id}-${s.session_type}`;
          placedByCohortCourseType.set(k, (placedByCohortCourseType.get(k) ?? 0) + 1);
        }
      }

      const validEntries: Array<{
        course: CourseRow;
        validTypes: Array<{
          type: SessionType;
          doctor: DoctorRow;
          availableSubgroups: CohortSubgroupRow[]; // empty for whole-cohort; 1+ for lab subgroups
          freeRoomsForCount: (count: number) => RoomRow[];
        }>;
      }> = [];

      for (const course of eligibleCourses) {
        const reqLec = course.lecture_sessions_per_week ?? 1;
        const reqLab = course.lab_sessions_per_week ?? 0;
        const reqPrac = course.practice_sessions_per_week ?? 0;

        const courseTypes: SessionType[] = [];
        if (reqLec > (placedByCohortCourseType.get(`${course.id}-lecture`) ?? 0)) {
          courseTypes.push('lecture');
        }
        if (
          reqLab > 0 &&
          cohortSgs.some((sg) => (placedLabByCourseSubgroup.get(`${course.id}-${sg.id}`) ?? 0) < reqLab)
        ) {
          courseTypes.push('lab');
        }
        if (reqPrac > (placedByCohortCourseType.get(`${course.id}-practice`) ?? 0)) {
          courseTypes.push('practice');
        }

        const validTypes: (typeof validEntries)[number]['validTypes'] = [];
        for (const st of courseTypes) {
          // Auto-assign doctor (for lecture) or TA (for lab/practice) from course_doctors
          const assignedLink =
            courseDoctors.find((cd) => {
              if (cd.course_id !== course.id) return false;
              const doc = doctorById.get(cd.doctor_id);
              if (!doc || !doc.is_active) return false;
              if (cd.session_type) return cd.session_type === st;
              return st === 'lecture' ? doc.staff_role !== 'teacher' : doc.staff_role === 'teacher';
            }) ??
            courseDoctors.find((cd) => {
              if (cd.course_id !== course.id) return false;
              const doc = doctorById.get(cd.doctor_id);
              if (!doc || !doc.is_active) return false;
              return st === 'lecture' ? doc.staff_role !== 'teacher' : doc.staff_role === 'teacher';
            }) ??
            (st !== 'lecture'
              ? courseDoctors.find((cd) => {
                  if (cd.course_id !== course.id) return false;
                  const doc = doctorById.get(cd.doctor_id);
                  return Boolean(doc && doc.is_active);
                })
              : undefined);

          if (!assignedLink) continue;
          const doc = doctorById.get(assignedLink.doctor_id)!;
          if (busyDoctorIds.has(doc.id)) continue;
          if (!(doc.available_days ?? [0, 1, 2, 3, 4]).includes(day)) continue;

          const freeRoomsForCount = (count: number) =>
            rooms
              .filter(
                (r) =>
                  r.is_active &&
                  !busyRoomIds.has(r.id) &&
                  (st === 'lab' ? r.type === 'lab' : r.type === 'lecture_hall') &&
                  r.capacity >= count,
              )
              .sort((a, b) => a.capacity - b.capacity);

          if (st === 'lab') {
            // Lab can schedule any free subgroup that still needs a lab AND fits a free lab
            const fittingSgs = freeCohortSgs.filter(
              (sg) =>
                (placedLabByCourseSubgroup.get(`${course.id}-${sg.id}`) ?? 0) < reqLab &&
                freeRoomsForCount(sg.student_count).length > 0,
            );
            if (fittingSgs.length === 0) continue;
            validTypes.push({
              type: st,
              doctor: doc,
              availableSubgroups: fittingSgs,
              freeRoomsForCount,
            });
          } else {
            if (!wholeCohortFree) continue;
            if (freeRoomsForCount(wholeStudentCount).length === 0) continue;
            validTypes.push({
              type: st,
              doctor: doc,
              availableSubgroups: [],
              freeRoomsForCount,
            });
          }
        }

        if (validTypes.length > 0) {
          validEntries.push({ course, validTypes });
        }
      }

      return { validEntries, wholeStudentCount };
    },
    [sessions, sessionSubgroups, cohortById, subgroups, courses, courseTargets, courseDoctors, doctorById, rooms],
  );

  const cellOptionCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (!isDraft || viewMode !== 'cohort' || !activeEntityId) return m;
    const days = settings?.working_days ?? [0, 1, 2, 3, 4];
    for (const day of days) {
      for (const slot of dailySlots) {
        const opts = getCellOptions(day, slot.start_time, activeEntityId);
        const total = opts.validEntries.reduce((sum, e) => sum + e.validTypes.length, 0);
        m.set(`${day}-${slot.start_time}`, total);
      }
    }
    return m;
  }, [isDraft, viewMode, activeEntityId, settings, dailySlots, getCellOptions]);

  const semesterCellOptionCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (!isDraft || viewMode !== 'semester' || !activeEntityId) return m;
    const days = settings?.working_days ?? [0, 1, 2, 3, 4];
    for (const col of semesterDeptColumns) {
      if (!col.cohort || col.cohort.student_count <= 0) continue;
      for (const day of days) {
        for (const slot of dailySlots) {
          const opts = getCellOptions(day, slot.start_time, col.cohort.id);
          const total = opts.validEntries.reduce((sum, e) => sum + e.validTypes.length, 0);
          m.set(`${day}-${slot.start_time}-${col.cohort.id}`, total);
        }
      }
    }
    return m;
  }, [isDraft, viewMode, activeEntityId, semesterDeptColumns, settings, dailySlots, getCellOptions]);

  const activeCellOptions = useMemo(() => {
    if (!addModalOpen || !addCohortId) return { validEntries: [], wholeStudentCount: 0 };
    return getCellOptions(addDay, addSlotStart, addCohortId);
  }, [addModalOpen, addDay, addSlotStart, addCohortId, getCellOptions]);

  const selectedCourseEntry = useMemo(
    () => activeCellOptions.validEntries.find((e) => e.course.id === addCourseId) ?? activeCellOptions.validEntries[0] ?? null,
    [activeCellOptions, addCourseId],
  );

  const selectedTypeEntry = useMemo(
    () => selectedCourseEntry?.validTypes.find((vt) => vt.type === addSessionType) ?? selectedCourseEntry?.validTypes[0] ?? null,
    [selectedCourseEntry, addSessionType],
  );

  const selectedLabSubgroup = useMemo(() => {
    if (!selectedTypeEntry || selectedTypeEntry.type !== 'lab') return null;
    return (
      selectedTypeEntry.availableSubgroups.find((sg) => sg.id === addSubgroupId) ??
      selectedTypeEntry.availableSubgroups[0] ??
      null
    );
  }, [selectedTypeEntry, addSubgroupId]);

  // Other cohorts in the same semester that also target the selected lecture/practice and are free in this slot
  const otherEligibleSemCohorts = useMemo(() => {
    if (!addModalOpen || !addCohortId || !selectedCourseEntry || !selectedTypeEntry) return [];
    if (selectedTypeEntry.type === 'lab') return [];
    const primaryCohort = cohortById.get(addCohortId);
    if (!primaryCohort) return [];

    const course = selectedCourseEntry.course;
    const st = selectedTypeEntry.type;
    const reqCount = st === 'lecture' ? (course.lecture_sessions_per_week ?? 1) : (course.practice_sessions_per_week ?? 0);

    const slotSessIds = new Set(
      sessions
        .filter((s) => s.day_of_week === addDay && trimTime(s.start_time) === addSlotStart)
        .map((s) => s.id),
    );
    const busySgIds = new Set(
      sessionSubgroups.filter((ss) => slotSessIds.has(ss.session_id)).map((ss) => ss.subgroup_id),
    );

    return cohorts.filter((c) => {
      if (c.id === addCohortId || c.semester !== primaryCohort.semester) return false;
      const targets = courseTargets.some(
        (ct) =>
          ct.course_id === course.id &&
          (ct.cohort_id === c.id || (ct.department_id === c.department_id && ct.semester === c.semester)),
      );
      if (!targets) return false;
      const cSgs = subgroups.filter((sg) => sg.cohort_id === c.id);
      if (cSgs.length === 0 || !cSgs.every((sg) => !busySgIds.has(sg.id))) return false;
      const placed = sessions.filter(
        (s) =>
          s.course_id === course.id &&
          s.session_type === st &&
          (cohortsBySession.get(s.id) ?? []).includes(c.id),
      ).length;
      return placed < reqCount;
    });
  }, [
    addModalOpen,
    addCohortId,
    addDay,
    addSlotStart,
    selectedCourseEntry,
    selectedTypeEntry,
    cohortById,
    cohorts,
    courseTargets,
    subgroups,
    sessions,
    sessionSubgroups,
    cohortsBySession,
  ]);

  const activeExtraCohortIds = useMemo(() => {
    const validSet = new Set(otherEligibleSemCohorts.map((c) => c.id));
    return addExtraCohortIds.filter((cid) => validSet.has(cid));
  }, [otherEligibleSemCohorts, addExtraCohortIds]);

  const resolvedFreeRooms = useMemo(() => {
    if (!selectedTypeEntry) return [];
    const extraStudents = activeExtraCohortIds.reduce((sum, cid) => {
      const sgs = subgroups.filter((sg) => sg.cohort_id === cid);
      return sum + sgs.reduce((s, sg) => s + sg.student_count, 0);
    }, 0);
    const count =
      selectedTypeEntry.type === 'lab'
        ? selectedLabSubgroup?.student_count ?? 0
        : activeCellOptions.wholeStudentCount + extraStudents;
    return selectedTypeEntry.freeRoomsForCount(count);
  }, [selectedTypeEntry, selectedLabSubgroup, activeCellOptions.wholeStudentCount, activeExtraCohortIds, subgroups]);

  function openAddSessionModal(day: number, slotStart: string, forcedCohortId?: number) {
    if (!isDraft) return;
    const defaultCohortId =
      forcedCohortId ??
      (viewMode === 'cohort' && activeEntityId ? activeEntityId : cohorts[0]?.id ?? 0);

    const opts = getCellOptions(day, slotStart, defaultCohortId);
    const firstEntry = opts.validEntries[0] ?? null;
    const firstType = firstEntry?.validTypes[0] ?? null;
    const firstSg = firstType?.type === 'lab' ? firstType.availableSubgroups[0] ?? null : null;
    const count = firstType?.type === 'lab' ? firstSg?.student_count ?? 0 : opts.wholeStudentCount;
    const firstRoom = firstType ? firstType.freeRoomsForCount(count)[0] ?? null : null;

    setAddDay(day);
    setAddSlotStart(slotStart);
    setAddCohortId(defaultCohortId);
    setAddCourseId(firstEntry?.course.id ?? 0);
    setAddSessionType(firstType?.type ?? 'lecture');
    setAddSubgroupId(firstSg?.id ?? 0);
    setAddRoomId(firstRoom?.id ?? 0);
    setAddExtraCohortIds([]);
    setAddErr(null);
    setAddModalOpen(true);
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVersion || !isDraft || !selectedCourseEntry || !selectedTypeEntry) return;
    const slot = dailySlots.find((s) => s.start_time === addSlotStart);
    const chosenRoom = resolvedFreeRooms.find((r) => r.id === addRoomId) ?? resolvedFreeRooms[0];
    if (!slot || !chosenRoom) {
      setAddErr(isRTL ? 'لا توجد قاعة متاحة لهذه الجلسة' : 'No available room for this session');
      return;
    }

    const cohortSgs = subgroups.filter((sg) => sg.cohort_id === addCohortId);
    const extraSgs =
      selectedTypeEntry.type === 'lab'
        ? []
        : subgroups.filter((sg) => activeExtraCohortIds.includes(sg.cohort_id));
    const chosenSgs =
      selectedTypeEntry.type === 'lab' && selectedLabSubgroup
        ? [selectedLabSubgroup]
        : [...cohortSgs, ...extraSgs];

    const studentCount = chosenSgs.reduce((sum, sg) => sum + sg.student_count, 0);
    const sectionLabel =
      selectedTypeEntry.type === 'lab' && chosenSgs.length === 1 && cohortSgs.length > 1
        ? chosenSgs[0].code
        : null;

    setActionBusy(true);
    setAddErr(null);
    let insertedSessionId: number | null = null;
    try {
      const { data: inserted, error: sErr } = await supabase
        .from('timetable_sessions')
        .insert({
          version_id: selectedVersion.id,
          status: 'draft',
          course_id: selectedCourseEntry.course.id,
          doctor_id: selectedTypeEntry.doctor.id,
          room_id: chosenRoom.id,
          session_type: selectedTypeEntry.type,
          section_label: sectionLabel,
          student_count: studentCount,
          split_groups: 1,
          per_group_students: studentCount,
          per_group_minutes: null,
          day_of_week: addDay,
          start_time: slot.start_time,
          end_time: slot.end_time,
          is_manually_modified: true,
        })
        .select('id')
        .single();
      if (sErr) throw sErr;
      insertedSessionId = inserted.id;

      const { error: sgErr } = await supabase.from('timetable_session_subgroups').insert(
        chosenSgs.map((sg) => ({
          session_id: inserted.id,
          subgroup_id: sg.id,
          assigned_students: sg.student_count,
        })),
      );
      if (sgErr) {
        await supabase.from('timetable_sessions').delete().eq('id', inserted.id);
        throw sgErr;
      }

      setAddModalOpen(false);
      setBanner({
        kind: 'ok',
        text: isRTL ? 'تمت إضافة الجلسة الجديدة إلى المسودة بنجاح.' : 'New session added to draft.',
      });
      await refreshNow();
    } catch (e2) {
      if (insertedSessionId) {
        await supabase.from('timetable_sessions').delete().eq('id', insertedSessionId);
      }
      setAddErr(e2 instanceof Error ? e2.message : 'Conflict detected');
    } finally {
      setActionBusy(false);
    }
  }

  function handleExportExcel() {
    const rows = visibleSessions.map((s) => {
      const c = courseById.get(s.course_id);
      const r = roomById.get(s.room_id);
      const d = doctorById.get(s.doctor_id);
      const cohIds = cohortsBySession.get(s.id) ?? [];
      const cohLabels = cohIds
        .map((cid) => {
          const coh = cohortById.get(cid);
          const dept = coh ? deptById.get(coh.department_id) : null;
          return coh && dept ? `${dept.code}-S${coh.semester}` : String(cid);
        })
        .join(', ');
      return {
        Day: getDayLabel(s.day_of_week, isRTL),
        Time: `${trimTime(s.start_time)} - ${trimTime(s.end_time)}`,
        Course: c ? `${c.code} - ${isRTL ? c.name_ar || c.name : c.name}` : s.course_id,
        Type: s.session_type,
        Section: s.section_label ?? '',
        Room: r ? (isRTL ? r.name_ar || r.name : r.name) : s.room_id,
        Staff: d ? `${d.title ? `${d.title} ` : ''}${d.full_name}` : s.doctor_id,
        Cohorts: cohLabels,
        Students: s.student_count,
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Timetable');
    XLSX.writeFile(wb, `timetable-${viewMode}-${activeEntityId}.xlsx`);
  }

  function renderCohortPills(cohortIds: number[]) {
    if (cohortIds.length === 0) {
      return <span className="text-[11px] text-[#5F5A54]">—</span>;
    }
    return (
      <div className="flex flex-wrap gap-1">
        {cohortIds.map((cid) => {
          const coh = cohortById.get(cid);
          if (!coh) return null;
          const dept = deptById.get(coh.department_id);
          const deptName = dept
            ? isRTL
              ? dept.name_ar || dept.name_en
              : dept.name_en
            : String(coh.department_id);
          return (
            <span
              key={cid}
              className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#8D5500] border border-[#D08030]/25"
            >
              {deptName} · {t('semesterLabel')} {coh.semester} ({coh.student_count})
            </span>
          );
        })}
      </div>
    );
  }

  const summary = (selectedVersion?.validation_summary ?? {}) as Record<string, unknown>;
  const workingDays = settings?.working_days ?? [0, 1, 2, 3, 4];

  return (
    <div className="space-y-3">
      <LoadingBar active={!loading && (refreshing || generating || publishing || actionBusy)} />

      {/* Header & Main Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A] flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-[#C46339]" />
            {t('timetableTitle')}
          </h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('timetableSub')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            disabled={generating}
            onClick={() => void handleGenerateSchedule()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#C46339] hover:bg-[#b0552f] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {generating
              ? isRTL ? 'جاري تعبئة الجلسات...' : 'Auto-filling...'
              : isDraft
                ? isRTL ? 'تعبئة الجلسات تلقائياً' : 'Auto-Fill Sessions'
                : t('generateScheduleBtn')}
          </button>

          {isDraft && (
            <button
              disabled={publishing || sessions.length === 0}
              onClick={() => void handlePublish()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00A450] hover:bg-[#008d44] text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-60"
            >
              {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {publishing ? t('publishingSchedule') : t('publishScheduleBtn')}
            </button>
          )}
          {selectedVersion && (
            <button
              disabled={actionBusy}
              onClick={() => void handleCloneToDraft()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FDF3E4] hover:bg-[#f8e6c8] text-[#8D5500] border border-[#D08030]/30 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Copy className="w-3.5 h-3.5" />
              {isRTL ? 'نسخ إلى مسودة جديدة' : 'Copy to New Draft'}
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#E6DDD2] hover:bg-[#FAF7F2] text-xs font-bold text-[#1A1A1A] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#00A450]" />
            {t('exportTimetableExcel')}
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#E6DDD2] hover:bg-[#FAF7F2] text-xs font-bold text-[#1A1A1A] cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-[#5F5A54]" />
            {t('printTimetableBtn')}
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 no-print ${
            banner.kind === 'ok'
              ? 'bg-[#E6F7EE] border-[#00A450]/30 text-[#00A450]'
              : 'bg-red-50 border-red-200 text-[#C62828]'
          }`}
        >
          {banner.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Version & Validation Summary Bar */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-extrabold text-[#5F5A54]">{t('versionHistoryLabel')}:</span>
          <select
            value={selectedVersionId}
            onChange={(e) => {
              setSelectedVersionId(Number(e.target.value));
              setSwapMode(false);
              setSwapFirstId(null);
            }}
            className="px-3 py-1.5 rounded-xl border border-[#E6DDD2] text-xs font-bold bg-white"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                v{v.version_number} ({v.status === 'published' ? t('publishedBadge') : v.status === 'draft' ? t('draftBadge') : t('archivedBadge')})
                {v.label ? ` — ${v.label}` : ''}
              </option>
            ))}
          </select>

          {selectedVersion && (
            <span
              className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                selectedVersion.status === 'published'
                  ? 'bg-[#E6F7EE] text-[#00A450]'
                  : selectedVersion.status === 'draft'
                    ? 'bg-[#FDF3E4] text-[#D08030]'
                    : 'bg-[#F0E9DF] text-[#5F5A54]'
              }`}
            >
              {selectedVersion.status === 'published'
                ? t('publishedBadge')
                : selectedVersion.status === 'draft'
                  ? t('draftBadge')
                  : t('archivedBadge')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-[#5F5A54]">
          <span>
            {isRTL ? 'الجلسات:' : 'Sessions:'} <strong className="text-[#1A1A1A]">{sessions.length}</strong>
          </span>
          {summary.hard_violations !== undefined && (
            <span>
              {t('hardViolationsLabel')}:{' '}
              <strong className={Number(summary.hard_violations) === 0 ? 'text-[#00A450]' : 'text-[#C62828]'}>
                {String(summary.hard_violations)}
              </strong>
            </span>
          )}
          {summary.lab_utilization_pct !== undefined && (
            <span>
              {t('labUtilizationLabel')}: <strong className="text-[#1565C0]">{String(summary.lab_utilization_pct)}%</strong>
            </span>
          )}
          {(lastRunReport || summary.doctors_over_limit !== undefined) && (
            <span>
              {t('doctorsOverLimitLabel')}:{' '}
              <strong className="text-[#1A1A1A]">
                {lastRunReport
                  ? lastRunReport.validation.soft.doctors_over_limit.length
                  : String(summary.doctors_over_limit)}
              </strong>
            </span>
          )}
        </div>
      </div>

      {/* View Mode Tabs + Entity Selector + Swap Mode */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['semester', t('viewModeSemester')],
              ['cohort', t('viewModeCohort')],
              ['department', t('viewModeDepartment')],
              ['doctor', t('viewModeDoctor')],
              ['room', t('viewModeRoom')],
            ] as Array<[ViewMode, string]>
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => {
                setViewMode(mode);
                setSelectedEntityId(0);
                setUnscheduledDeptFilter(0);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                viewMode === mode
                  ? 'bg-[#1B1B1B] text-white'
                  : 'bg-[#FAF7F2] text-[#5F5A54] hover:bg-[#EFE7DC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeEntityId}
            onChange={(e) => setSelectedEntityId(Number(e.target.value))}
            className="px-3 py-1.5 rounded-xl border border-[#E6DDD2] text-xs font-bold bg-white min-w-[220px]"
          >
            {entityOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>

          {isDraft && viewMode === 'semester' && (
            <div className="inline-flex rounded-xl border border-[#E6DDD2] bg-[#FAF7F2] p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSemesterEditMode(true)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                  semesterEditMode ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54] hover:text-[#1A1A1A]'
                }`}
              >
                {isRTL ? 'وضع التعديل' : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => setSemesterEditMode(false)}
                className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                  !semesterEditMode ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54] hover:text-[#1A1A1A]'
                }`}
              >
                {isRTL ? 'وضع العرض' : 'View'}
              </button>
            </div>
          )}

          {isDraft && (
            <button
              onClick={() => {
                setSwapMode((v) => !v);
                setSwapFirstId(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                swapMode
                  ? 'bg-[#C46339] text-white border-[#C46339]'
                  : 'bg-[#FAF7F2] text-[#1A1A1A] border-[#E6DDD2] hover:border-[#C46339]'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              {t('swapModeBtn')}
            </button>
          )}
        </div>
      </div>

      {swapMode && (
        <div className="p-2.5 rounded-xl bg-[#FDF3E4] border border-[#D08030]/40 text-xs font-bold text-[#8D5500] no-print">
          {swapFirstId === null
            ? isRTL
              ? 'وضع التبديل نشط: اضغط على الجلسة الأولى، ثم الجلسة الثانية لتبديل موعديهما.'
              : 'Swap mode active: click the first session, then click the second session to swap slots.'
            : t('swapSelectSecondHint')}
        </div>
      )}

      {/* Floating Drag Feedback Toast (fixed bottom — zero layout shift on the table!) */}
      {dragItem && dragOverKey && (() => {
        const st =
          viewMode === 'semester'
            ? semesterDragCellStatus.get(dragOverKey)
            : dragCellStatus.get(dragOverKey);
        if (!st) return null;
        return (
          <div
            className={`fixed bottom-5 start-1/2 -translate-x-1/2 z-50 max-w-md px-4 py-2.5 rounded-2xl border shadow-xl text-xs font-extrabold flex items-center gap-2 pointer-events-none no-print ${
              st.ok
                ? 'bg-[#00A450] border-[#008A42] text-white'
                : 'bg-[#C62828] border-[#A51E1E] text-white'
            }`}
          >
            {st.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{st.reason}</span>
          </div>
        );
      })()}

      {/* Main Content: Unscheduled Sidebar (when Draft + Cohort or Semester view) + Weekly Timetable Grid */}
      {loading ? (
        <LoadingPanel className="min-h-[360px]" />
      ) : (
        (() => {
          const showCohortSidebar = isDraft && viewMode === 'cohort' && unscheduledCohortItems.length > 0;
          const filteredSemItems =
            unscheduledDeptFilter === 0
              ? unscheduledSemesterItems
              : unscheduledSemesterItems.filter((item) =>
                  item.targetCohorts.some((c) => c.department_id === unscheduledDeptFilter),
                );
          const showSemesterSidebar =
            isDraft && viewMode === 'semester' && semesterEditMode && unscheduledSemesterItems.length > 0;
          const hasSidebar = showCohortSidebar || showSemesterSidebar;
          const totalUnscheduled = showSemesterSidebar
            ? unscheduledSemesterItems.length
            : unscheduledCohortItems.length;
          return (
        <div
          className={
            hasSidebar && !unscheduledCollapsed
              ? 'grid grid-cols-1 xl:grid-cols-[230px_1fr] gap-2.5 items-start'
              : 'space-y-2'
          }
        >
          {hasSidebar && unscheduledCollapsed && (
            <div className="flex justify-start no-print">
              <button
                type="button"
                onClick={() => setUnscheduledCollapsed(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-[#C46339]/40 text-xs font-extrabold text-[#C46339] hover:bg-[#FDF3E4] cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {isRTL ? `الجلسات غير المجدولة (${totalUnscheduled})` : `Show Unscheduled (${totalUnscheduled})`}
                </span>
              </button>
            </div>
          )}
          {showSemesterSidebar && !unscheduledCollapsed && (
            <aside className="bg-white rounded-xl border border-[#C46339]/35 p-2.5 space-y-1.5 xl:sticky xl:top-2 no-print">
              <div className="flex items-start justify-between gap-1">
                <div>
                  <h3 className="text-[11px] font-extrabold text-[#C46339]">
                    {isRTL
                      ? `جلسات الفصل ${activeEntityId} غير المجدولة (${filteredSemItems.length})`
                      : `Sem ${activeEntityId} Unscheduled (${filteredSemItems.length})`}
                  </h3>
                  <p className="text-[10px] text-[#5F5A54]">
                    {isRTL
                      ? 'اسحب البطاقة وأفلتها في خلية القسم المستهدف'
                      : 'Drag into a targeted green cell'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUnscheduledCollapsed(true)}
                  className="p-0.5 rounded hover:bg-[#FAF7F2] text-[#8A7F73] hover:text-[#1A1A1A] cursor-pointer shrink-0"
                  title={isRTL ? 'إخفاء القائمة' : 'Collapse'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setUnscheduledDeptFilter(0)}
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border ${
                    unscheduledDeptFilter === 0
                      ? 'bg-[#1B1B1B] text-white border-[#1B1B1B]'
                      : 'bg-[#FAF7F2] text-[#5F5A54] border-[#E6DDD2]'
                  }`}
                >
                  {isRTL ? 'الكل' : 'All'}
                </button>
                {semesterDeptColumns.map(({ dept }) => (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => setUnscheduledDeptFilter(dept.id)}
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer border ${
                      unscheduledDeptFilter === dept.id
                        ? 'bg-[#C46339] text-white border-[#C46339]'
                        : 'bg-[#FAF7F2] text-[#5F5A54] border-[#E6DDD2]'
                    }`}
                  >
                    {dept.code}
                  </button>
                ))}
              </div>
              <div className="space-y-1.5 max-h-[72vh] overflow-y-auto pe-0.5">
                {filteredSemItems.map((item) => {
                  const pillColors =
                    item.sessionType === 'lab'
                      ? 'bg-[#E3F2FD] border-[#1565C0]/35 text-[#0D47A1]'
                      : item.sessionType === 'practice'
                        ? 'bg-[#E8F5E9] border-[#2E7D32]/35 text-[#1B5E20]'
                        : 'bg-[#FDF3E4] border-[#D08030]/40 text-[#7A4400]';
                  const targetIds = item.targetCohorts.map((c) => c.id);
                  const deptCodes = item.targetCohorts
                    .map((c) => deptById.get(c.department_id)?.code ?? '')
                    .filter(Boolean);
                  return (
                    <div
                      key={item.key}
                      draggable
                      onDragStart={(e) => {
                        setDragItem({
                          kind: 'new',
                          cohortId: item.primaryCohortId,
                          targetCohortIds: targetIds,
                          courseId: item.course.id,
                          sessionType: item.sessionType,
                          subgroupId: item.subgroup?.id ?? null,
                          doctorId: item.doctor.id,
                          studentCount: item.studentCount,
                          sectionLabel: item.sectionLabel,
                        });
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => {
                        setDragItem(null);
                        setDragOverKey(null);
                      }}
                      className={`rounded-lg border p-1.5 text-[10px] leading-tight cursor-grab active:cursor-grabbing hover:shadow-sm select-none transition-all ${pillColors}`}
                    >
                      <div className="flex items-center justify-between gap-1 font-extrabold">
                        <span className="inline-flex items-center gap-0.5" dir="ltr">
                          <GripVertical className="w-3 h-3 opacity-60" />
                          {item.course.code}
                        </span>
                        <span className="px-1 py-0.5 rounded bg-white/80 text-[9px]">
                          {item.sessionType === 'lab'
                            ? t('sessionTypeLab')
                            : item.sessionType === 'practice'
                              ? t('sessionTypePractice')
                              : t('sessionTypeLecture')}
                          {item.sectionLabel ? ` · ${item.sectionLabel}` : ''}
                        </span>
                      </div>
                      <div className="font-bold text-[#1A1A1A] mt-0.5 truncate">
                        {isRTL ? item.course.name_ar || item.course.name : item.course.name}
                      </div>
                      <div className="text-[9px] opacity-85 mt-0.5 space-y-0.5">
                        <div className="truncate">
                          {item.doctor.title ? `${item.doctor.title} ` : ''}
                          {item.doctor.full_name}
                        </div>
                        <div className="flex flex-wrap items-center gap-0.5">
                          {deptCodes.map((code) => (
                            <span
                              key={code}
                              className="px-1 rounded bg-white/90 border border-black/10 text-[8px] font-extrabold text-[#1A1A1A]"
                            >
                              {code}
                            </span>
                          ))}
                          <span className="ms-auto text-[9px] font-bold">
                            {item.studentCount} {isRTL ? 'طالب' : 'std'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          )}
          {showCohortSidebar && !unscheduledCollapsed && (
            <aside className="bg-white rounded-xl border border-[#C46339]/35 p-2.5 space-y-1.5 xl:sticky xl:top-2 no-print">
              <div className="flex items-start justify-between gap-1">
                <div>
                  <h3 className="text-xs font-extrabold text-[#C46339]">
                    {isRTL
                      ? `جلسات غير مجدولة (${unscheduledCohortItems.length})`
                      : `Unscheduled Sessions (${unscheduledCohortItems.length})`}
                  </h3>
                  <p className="text-[11px] text-[#5F5A54] mt-0.5">
                    {isRTL
                      ? 'اسحب أي بطاقة وأفلتها في خلية خضراء'
                      : 'Drag any card into a green cell'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUnscheduledCollapsed(true)}
                  className="p-0.5 rounded hover:bg-[#FAF7F2] text-[#8A7F73] hover:text-[#1A1A1A] cursor-pointer shrink-0"
                  title={isRTL ? 'إخفاء القائمة' : 'Collapse'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="space-y-2 max-h-[65vh] overflow-y-auto pe-0.5">
                {unscheduledCohortItems.map((item) => {
                  const pillColors =
                    item.sessionType === 'lab'
                      ? 'bg-[#E3F2FD] border-[#1565C0]/35 text-[#0D47A1]'
                      : item.sessionType === 'practice'
                        ? 'bg-[#E8F5E9] border-[#2E7D32]/35 text-[#1B5E20]'
                        : 'bg-[#FDF3E4] border-[#D08030]/40 text-[#7A4400]';
                  const targetCohortIds = Array.from(
                    new Set(
                      courseTargets
                        .filter((ct) => ct.course_id === item.course.id)
                        .map((ct) => ct.cohort_id),
                    ),
                  );
                  const sharedCount = item.sessionType === 'lecture' ? targetCohortIds.length : 1;
                  return (
                    <div
                      key={item.key}
                      draggable
                      onDragStart={(e) => {
                        setDragItem({
                          kind: 'new',
                          cohortId: activeEntityId,
                          courseId: item.course.id,
                          sessionType: item.sessionType,
                          subgroupId: item.subgroup?.id ?? null,
                          doctorId: item.doctor.id,
                          studentCount: item.studentCount,
                          sectionLabel: item.sectionLabel,
                        });
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={() => {
                        setDragItem(null);
                        setDragOverKey(null);
                      }}
                      className={`rounded-xl border p-2.5 text-[11px] cursor-grab active:cursor-grabbing hover:shadow-md select-none transition-all ${pillColors}`}
                    >
                      <div className="flex items-center justify-between gap-1 font-extrabold">
                        <span className="inline-flex items-center gap-1" dir="ltr">
                          <GripVertical className="w-3.5 h-3.5 opacity-60" />
                          {item.course.code}
                        </span>
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <span className="px-1.5 py-0.5 rounded bg-white/80 text-[10px]">
                            {item.sessionType === 'lab'
                              ? t('sessionTypeLab')
                              : item.sessionType === 'practice'
                                ? t('sessionTypePractice')
                                : t('sessionTypeLecture')}
                            {item.sectionLabel ? ` · ${item.sectionLabel}` : ''}
                          </span>
                          <InfoPopover
                            title={isRTL ? 'الفِرَق المستفيدة من المقرر' : 'Course Cohorts'}
                            badgeCount={targetCohortIds.length > 1 ? targetCohortIds.length : undefined}
                          >
                            {renderCohortPills(targetCohortIds)}
                          </InfoPopover>
                        </div>
                      </div>
                      <div className="font-bold text-[#1A1A1A] mt-0.5 leading-snug">
                        {isRTL ? item.course.name_ar || item.course.name : item.course.name}
                      </div>
                      <div className="text-[10px] opacity-85 mt-1 space-y-0.5">
                        <div>
                          {item.doctor.title ? `${item.doctor.title} ` : ''}
                          {item.doctor.full_name}
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span>
                            {item.studentCount} {isRTL ? 'طالب' : 'std'}
                          </span>
                          {sharedCount > 1 && (
                            <span className="font-extrabold text-[#C46339]">
                              {isRTL ? `مشتركة (${sharedCount} فرق)` : `Shared (${sharedCount})`}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </aside>
          )}

          <div className="bg-white rounded-xl border border-[#E6DDD2] overflow-hidden min-w-0 print:hidden">
            <div className="overflow-x-auto">
              {viewMode === 'semester' ? (
                <table className="w-full min-w-[760px] lg:min-w-0 border-collapse table-fixed">
                  <thead>
                    <tr className="bg-[#FAF7F2] border-b border-[#E6DDD2]">
                      <th className="w-12 px-1 py-1.5 text-[11px] font-extrabold text-[#5F5A54] text-center border-e border-[#E6DDD2] sticky start-0 z-10 bg-[#FAF7F2]">
                        {isRTL ? 'اليوم' : 'Day'}
                      </th>
                      {dailySlots.map((slot) => (
                        <th
                          key={slot.start_time}
                          dir="ltr"
                          className="px-1 py-1.5 text-[11px] font-extrabold text-[#1A1A1A] text-center border-e last:border-e-0 border-[#E6DDD2]"
                        >
                          {slot.start_time}–{slot.end_time}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6DDD2]">
                    {workingDays.map((day) => (
                      <tr key={day}>
                        <td className="px-1 py-1 text-[11px] font-extrabold text-[#1A1A1A] bg-[#FAF7F2] border-e border-[#E6DDD2] align-middle whitespace-nowrap text-center sticky start-0 z-10">
                          {getDayLabel(day, isRTL, true)}
                        </td>
                        {dailySlots.map((slot) => {
                          const slotSemSessions = visibleSessions.filter(
                            (s) =>
                              s.day_of_week === day &&
                              trimTime(s.start_time) === slot.start_time,
                          );

                          // Keep every department in its fixed 3x2 grid position;
                          // merge only consecutive departments in the same row that share the exact same single session.
                          const rows: Array<typeof semesterDeptColumns> = [];
                          for (let rIdx = 0; rIdx < semesterDeptColumns.length; rIdx += 3) {
                            rows.push(semesterDeptColumns.slice(rIdx, rIdx + 3));
                          }

                          const renderSessionCard = (
                            s: TimetableSessionRow,
                            deptLabel: string,
                            spanClass: string,
                            keySuffix: string,
                          ) => {
                            const c = courseById.get(s.course_id);
                            const r = roomById.get(s.room_id);
                            const isSelectedSwap = swapFirstId === s.id;
                            const cardColors =
                              s.session_type === 'lab'
                                ? 'bg-[#E3F2FD] border-[#1565C0]/30 text-[#0D47A1]'
                                : s.session_type === 'practice'
                                  ? 'bg-[#E8F5E9] border-[#2E7D32]/30 text-[#1B5E20]'
                                  : 'bg-[#FDF3E4] border-[#D08030]/35 text-[#7A4400]';
                            const typeTag =
                              s.session_type === 'lab'
                                ? isRTL ? 'م' : 'L'
                                : s.session_type === 'practice'
                                  ? isRTL ? 'ت' : 'P'
                                  : '';
                            return (
                              <div
                                key={`${s.id}-${keySuffix}`}
                                draggable={isDraft && !swapMode}
                                onDragStart={(e) => {
                                  setDragItem({ kind: 'existing', sessionId: s.id });
                                  e.dataTransfer.effectAllowed = 'move';
                                }}
                                onDragEnd={() => {
                                  setDragItem(null);
                                  setDragOverKey(null);
                                }}
                                onClick={() => void handleSessionClick(s)}
                                title={`${deptLabel} — ${c ? (isRTL ? c.name_ar || c.name : c.name) : ''} · ${r ? (isRTL ? r.name_ar || r.name : r.name) : ''}`}
                                className={`${spanClass} h-full w-full flex flex-col justify-between rounded border px-1 py-0.5 text-[10px] leading-tight transition-all ${cardColors} ${
                                  isDraft ? 'cursor-grab active:cursor-grabbing hover:shadow-sm' : ''
                                } ${isSelectedSwap ? 'ring-2 ring-[#C46339]' : ''} ${
                                  dragItem?.kind === 'existing' && dragItem.sessionId === s.id ? 'opacity-45' : ''
                                }`}
                              >
                                <div className="flex items-center justify-between gap-0.5 text-[9px] font-extrabold opacity-80">
                                  <span className="truncate">{deptLabel}</span>
                                  {(typeTag || s.section_label) && (
                                    <span className="px-1 rounded bg-white/75 text-[8px] shrink-0">
                                      {typeTag}
                                      {s.section_label ? `·${s.section_label}` : ''}
                                    </span>
                                  )}
                                </div>
                                <div className="font-bold text-[#1A1A1A] truncate mt-0.5">
                                  {c ? (isRTL ? c.name_ar || c.name : c.name) : ''}
                                </div>
                                <div className="text-[9px] opacity-75 truncate">
                                  {r ? (isRTL ? r.name_ar || r.name : r.name) : ''}
                                </div>
                              </div>
                            );
                          };

                          const isSemEdit = isDraft && semesterEditMode;
                          if (!isSemEdit) {
                            const count = slotSemSessions.length;
                            const gridClass =
                              count <= 2
                                ? 'grid-cols-1'
                                : count <= 4
                                  ? 'grid-cols-2'
                                  : 'grid-cols-3';
                            return (
                              <td
                                key={slot.start_time}
                                className="p-0.5 align-top border-e last:border-e-0 border-[#E6DDD2] h-px"
                              >
                                {count === 0 ? (
                                  <div className="h-full w-full min-h-[44px] bg-[#FAF7F2]/35 rounded" />
                                ) : (
                                  <div className={`grid ${gridClass} gap-0.5 h-full w-full auto-rows-fr`}>
                                    {slotSemSessions.map((s, idx) => {
                                      const matchedDepts = semesterDeptColumns.filter(
                                        ({ cohort }) =>
                                          cohort && (cohortsBySession.get(s.id) ?? []).includes(cohort.id),
                                      );
                                      const deptLabel = matchedDepts.map((m) => m.dept.code).join(' · ');
                                      const spanClass =
                                        count === 3 && idx === 2
                                          ? 'col-span-2'
                                          : count === 5 && idx === 4
                                            ? 'col-span-2'
                                            : 'col-span-1';
                                      return renderSessionCard(s, deptLabel, spanClass, `view-${idx}`);
                                    })}
                                  </div>
                                )}
                              </td>
                            );
                          }

                          const cells: React.ReactNode[] = [];
                          const allSixSharedSess = (() => {
                            if (semesterDeptColumns.length === 0) return null;
                            const firstCohort = semesterDeptColumns[0].cohort;
                            if (!firstCohort) return null;
                            const firstList = slotSemSessions.filter((s) =>
                              (cohortsBySession.get(s.id) ?? []).includes(firstCohort.id),
                            );
                            if (firstList.length !== 1) return null;
                            const targetId = firstList[0].id;
                            const allMatch = semesterDeptColumns.every(({ cohort }) => {
                              if (!cohort) return false;
                              const list = slotSemSessions.filter((s) =>
                                (cohortsBySession.get(s.id) ?? []).includes(cohort.id),
                              );
                              return list.length === 1 && list[0].id === targetId;
                            });
                            return allMatch ? firstList[0] : null;
                          })();

                          if (allSixSharedSess) {
                            const allLabel = semesterDeptColumns.map((x) => x.dept.code).join(' · ');
                            cells.push(renderSessionCard(allSixSharedSess, allLabel, 'col-span-3 row-span-2', 'all6'));
                          } else {
                          for (let rIdx = 0; rIdx < rows.length; rIdx++) {
                            const rowCols = rows[rIdx];
                            let i = 0;
                            while (i < rowCols.length) {
                              const { dept, cohort } = rowCols[i];
                              const colSessions = cohort
                                ? slotSemSessions.filter((s) =>
                                    (cohortsBySession.get(s.id) ?? []).includes(cohort.id),
                                  )
                                : [];

                              if (colSessions.length === 1) {
                                const s = colSessions[0];
                                let span = 1;
                                while (i + span < rowCols.length) {
                                  const nextCohort = rowCols[i + span].cohort;
                                  if (!nextCohort) break;
                                  const nextSessions = slotSemSessions.filter((ns) =>
                                    (cohortsBySession.get(ns.id) ?? []).includes(nextCohort.id),
                                  );
                                  if (nextSessions.length === 1 && nextSessions[0].id === s.id) {
                                    span++;
                                  } else {
                                    break;
                                  }
                                }
                                const spanClass =
                                  span === 3 ? 'col-span-3' : span === 2 ? 'col-span-2' : 'col-span-1';
                                const deptLabel = rowCols
                                  .slice(i, i + span)
                                  .map((x) => x.dept.code)
                                  .join(' · ');
                                cells.push(renderSessionCard(s, deptLabel, spanClass, `${rIdx}-${i}`));
                                i += span;
                              } else if (colSessions.length > 1) {
                                cells.push(
                                  <div key={`multi-${dept.id}`} className="col-span-1 h-full w-full flex flex-col gap-0.5">
                                    {colSessions.map((s) =>
                                      renderSessionCard(s, dept.code, 'flex-1', String(dept.id)),
                                    )}
                                  </div>,
                                );
                                i += 1;
                              } else {
                                const cohortId = cohort?.id ?? 0;
                                const cellKey = `${day}-${slot.start_time}-${cohortId}`;
                                const isDragOver = dragOverKey === cellKey;
                                const dragStatus =
                                  dragItem && cohort ? semesterDragCellStatus.get(cellKey) : undefined;
                                const isDisabledDept = !cohort || cohort.student_count <= 0;
                                const optCount =
                                  !isDisabledDept ? (semesterCellOptionCounts.get(cellKey) ?? 0) : 0;
                                const cellDragClass = dragStatus
                                  ? dragStatus.isSource
                                    ? 'bg-[#FAF7F2]/80'
                                    : dragStatus.ok
                                      ? isDragOver
                                        ? 'bg-[#C8F2DC] ring-2 ring-[#00A450]'
                                        : 'bg-[#E6F7EE] ring-1 ring-[#00A450]/50'
                                      : 'bg-[#FDECEC]/45 opacity-45'
                                  : '';

                                cells.push(
                                  <div
                                    key={dept.id}
                                    onDragOver={(e) => {
                                      if (!isDraft || !dragItem || !cohort) return;
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (dragOverKey !== cellKey) setDragOverKey(cellKey);
                                      e.dataTransfer.dropEffect =
                                        dragStatus?.ok && !dragStatus.isSource ? 'move' : 'none';
                                    }}
                                    onDragLeave={() => {
                                      if (dragOverKey === cellKey) setDragOverKey(null);
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (cohort && dragStatus?.ok && !dragStatus.isSource) {
                                        void handleDropOnCell(day, slot.start_time, slot.end_time, cohort.id);
                                      } else {
                                        setDragOverKey(null);
                                        setDragItem(null);
                                      }
                                    }}
                                    className={`h-full w-full rounded bg-[#FAF7F2]/80 min-h-[28px] px-1 py-0.5 flex flex-col justify-between transition-colors ${isDisabledDept ? 'opacity-40' : ''} ${cellDragClass}`}
                                  >
                                    <button
                                      type="button"
                                      disabled={!isDraft || isDisabledDept || optCount === 0}
                                      onClick={() => {
                                        if (isDraft && cohort && !isDisabledDept && optCount > 0) {
                                          openAddSessionModal(day, slot.start_time, cohort.id);
                                        }
                                      }}
                                      className={`w-full h-full flex flex-col justify-between text-start p-0.5 rounded transition-colors ${
                                        isDraft && !isDisabledDept && optCount > 0
                                          ? 'cursor-pointer hover:bg-[#FDF3E4]/60 group/cell'
                                          : 'cursor-default'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between w-full">
                                        <span className="text-[9px] font-bold text-[#A89E91]">
                                          {dept.code}
                                        </span>
                                        {isDraft && !isDisabledDept && optCount > 0 && (
                                          <span className="px-1 rounded bg-[#FDF3E4] text-[#C46339] text-[8px] font-extrabold leading-tight opacity-75 group-hover/cell:opacity-100 no-print">
                                            +{optCount}
                                          </span>
                                        )}
                                      </div>
                                    </button>
                                  </div>,
                                );
                                i += 1;
                              }
                            }
                          }
                          }

                          return (
                            <td
                              key={slot.start_time}
                              className="p-0.5 align-top border-e last:border-e-0 border-[#E6DDD2] h-px"
                            >
                              <div className="grid grid-cols-3 gap-0.5 h-full w-full auto-rows-fr">
                                {cells}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
              <table className="w-full border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#E6DDD2]">
                  <th className="w-28 px-3 py-3 text-xs font-extrabold text-[#5F5A54] text-start border-e border-[#E6DDD2]">
                    {isRTL ? 'اليوم' : 'Day'}
                  </th>
                  {dailySlots.map((slot) => (
                    <th
                      key={slot.start_time}
                      dir="ltr"
                      className="px-3 py-3 text-xs font-extrabold text-[#1A1A1A] text-center border-e last:border-e-0 border-[#E6DDD2]"
                    >
                      {slot.start_time} – {slot.end_time}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DDD2]">
                {workingDays.map((day) => (
                  <tr key={day}>
                    <td className="px-3 py-3 text-xs font-extrabold text-[#1A1A1A] bg-[#FAF7F2]/60 border-e border-[#E6DDD2] align-middle whitespace-nowrap">
                      {getDayLabel(day, isRTL)}
                    </td>
                    {dailySlots.map((slot) => {
                      const cellKey = `${day}-${slot.start_time}`;
                      const isDragOver = dragOverKey === cellKey;
                      const dragStatus = dragItem ? dragCellStatus.get(cellKey) : undefined;
                      const cellSessions = visibleSessions.filter(
                        (s) => s.day_of_week === day && trimTime(s.start_time) === slot.start_time,
                      );
                      const cellDragClass = dragStatus
                        ? dragStatus.isSource
                          ? 'bg-[#FAF7F2]/80'
                          : dragStatus.ok
                            ? isDragOver
                              ? 'bg-[#C8F2DC] ring-2 ring-inset ring-[#00A450]'
                              : 'bg-[#E6F7EE]/85 ring-1 ring-inset ring-[#00A450]/40'
                            : 'bg-[#FDECEC]/65 opacity-60'
                        : '';
                      return (
                        <td
                          key={slot.start_time}
                          onDragOver={(e) => {
                            if (!isDraft || !dragItem) return;
                            e.preventDefault();
                            if (dragOverKey !== cellKey) setDragOverKey(cellKey);
                            e.dataTransfer.dropEffect =
                              dragStatus?.ok && !dragStatus.isSource ? 'move' : 'none';
                          }}
                          onDragLeave={() => {
                            if (dragOverKey === cellKey) setDragOverKey(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragStatus?.ok && !dragStatus.isSource) {
                              void handleDropOnCell(day, slot.start_time, slot.end_time);
                            } else {
                              setDragOverKey(null);
                              setDragItem(null);
                            }
                          }}
                          className={`group p-2 align-top border-e last:border-e-0 border-[#E6DDD2] min-w-[160px] transition-colors ${cellDragClass}`}
                        >
                          <div className="space-y-1.5">
                            {cellSessions.map((s) => {
                              const c = courseById.get(s.course_id);
                              const r = roomById.get(s.room_id);
                              const d = doctorById.get(s.doctor_id);
                              const cohIds = cohortsBySession.get(s.id) ?? [];
                              const isSelectedSwap = swapFirstId === s.id;

                              const cardColors =
                                s.session_type === 'lab'
                                  ? 'bg-[#E3F2FD] border-[#1565C0]/30 text-[#0D47A1]'
                                  : s.session_type === 'practice'
                                    ? 'bg-[#E8F5E9] border-[#2E7D32]/30 text-[#1B5E20]'
                                    : 'bg-[#FDF3E4] border-[#D08030]/35 text-[#7A4400]';

                              return (
                                <div
                                  key={s.id}
                                  draggable={isDraft && !swapMode}
                                  onDragStart={(e) => {
                                    setDragItem({ kind: 'existing', sessionId: s.id });
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragEnd={() => {
                                    setDragItem(null);
                                    setDragOverKey(null);
                                  }}
                                  onClick={() => void handleSessionClick(s)}
                                  className={`rounded-xl border p-2 text-[11px] transition-all ${cardColors} ${
                                    isDraft ? 'cursor-grab active:cursor-grabbing hover:shadow-md' : ''
                                  } ${isSelectedSwap ? 'ring-2 ring-[#C46339] scale-[1.02]' : ''} ${
                                    dragItem?.kind === 'existing' && dragItem.sessionId === s.id ? 'opacity-45' : ''
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 font-extrabold">
                                    <span className="inline-flex items-center gap-1" dir="ltr">
                                      {isDraft && !swapMode && <GripVertical className="w-3 h-3 opacity-50" />}
                                      {c?.code ?? `#${s.course_id}`}
                                    </span>
                                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                      <span className="px-1.5 py-0.5 rounded bg-white/75 text-[10px]">
                                        {s.session_type === 'lab'
                                          ? t('sessionTypeLab')
                                          : s.session_type === 'practice'
                                            ? t('sessionTypePractice')
                                            : t('sessionTypeLecture')}
                                        {s.section_label ? ` · ${s.section_label}` : ''}
                                      </span>
                                      <InfoPopover
                                        title={isRTL ? 'الفِرَق المشاركة في الجلسة' : 'Session Cohorts'}
                                        badgeCount={cohIds.length > 1 ? cohIds.length : undefined}
                                      >
                                        {renderCohortPills(cohIds)}
                                      </InfoPopover>
                                    </div>
                                  </div>
                                  <div className="font-bold text-[#1A1A1A] truncate mt-0.5">
                                    {c ? (isRTL ? c.name_ar || c.name : c.name) : ''}
                                  </div>
                                  <div className="text-[10px] opacity-85 mt-1 space-y-0.5">
                                    <div>
                                      {r ? (isRTL ? r.name_ar || r.name : r.name) : ''} · {s.student_count}{' '}
                                      {isRTL ? 'طالب' : 'std'}
                                    </div>
                                    <div className="truncate">
                                      {d ? `${d.title ? `${d.title} ` : ''}${d.full_name}` : ''}
                                    </div>
                                    {cohIds.length > 1 && (
                                      <div className="font-bold text-[#C46339]">
                                        {isRTL ? `مشتركة (${cohIds.length} فرق)` : `Shared (${cohIds.length} cohorts)`}
                                      </div>
                                    )}
                                    {s.split_groups > 1 && (
                                      <div className="px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950 font-extrabold inline-block mt-0.5">
                                        {isRTL
                                          ? `مقسّم ${s.split_groups} مجموعات × ${s.per_group_minutes ?? 60}د`
                                          : `Split ${s.split_groups}×${s.per_group_minutes ?? 60}m`}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                            {/* Muted suggestion cards for existing shared lectures this cohort can join here */}
                            {isDraft &&
                              viewMode === 'cohort' &&
                              (joinableSharedByCell.get(cellKey) ?? []).map(({ session: sh, roomId: fitRoomId, newTotal }) => {
                                const c = courseById.get(sh.course_id);
                                const d = doctorById.get(sh.doctor_id);
                                const r = roomById.get(fitRoomId);
                                const shCohIds = cohortsBySession.get(sh.id) ?? [];
                                return (
                                  <div
                                    key={`join-${sh.id}`}
                                    className="rounded-xl border border-dashed border-[#D08030]/55 bg-[#FDF3E4]/45 p-2 text-[11px] text-[#7A4400]/85 opacity-80 hover:opacity-100 transition-opacity no-print"
                                  >
                                    <div className="flex items-center justify-between gap-1 font-extrabold">
                                      <span dir="ltr">{c?.code ?? `#${sh.course_id}`}</span>
                                      <InfoPopover
                                        title={isRTL ? 'محاضرة مشتركة قائمة مع:' : 'Existing shared lecture with:'}
                                        badgeCount={shCohIds.length}
                                      >
                                        {renderCohortPills(shCohIds)}
                                      </InfoPopover>
                                    </div>
                                    <div className="font-bold text-[#1A1A1A]/80 truncate mt-0.5">
                                      {c ? (isRTL ? c.name_ar || c.name : c.name) : ''}
                                    </div>
                                    <div className="text-[10px] opacity-80 mt-0.5 truncate">
                                      {d ? `${d.title ? `${d.title} ` : ''}${d.full_name}` : ''} ·{' '}
                                      {r ? (isRTL ? r.name_ar || r.name : r.name) : ''}
                                    </div>
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => void handleQuickJoinShared(sh, fitRoomId, newTotal)}
                                      className="mt-1.5 w-full py-1 px-2 rounded-lg bg-[#00A450]/15 hover:bg-[#00A450] text-[#007A3D] hover:text-white text-[10px] font-extrabold transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      {isRTL
                                        ? `+ انضمام هنا (${newTotal} طالب)`
                                        : `+ Join here (${newTotal} std)`}
                                    </button>
                                  </div>
                                );
                              })}

                            {isDraft && (() => {
                              const optCount =
                                viewMode === 'cohort' ? (cellOptionCounts.get(cellKey) ?? 0) : null;
                              if (optCount === 0) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() => openAddSessionModal(day, slot.start_time)}
                                  className={`w-full py-1.5 px-2 rounded-xl border border-dashed border-[#D5C9B9] text-[#8A7F73] hover:border-[#C46339] hover:text-[#C46339] hover:bg-[#FAF7F2] text-[11px] font-bold flex items-center justify-center gap-1.5 transition-opacity cursor-pointer no-print ${
                                    cellSessions.length > 0 ? 'opacity-70 group-hover:opacity-100' : 'opacity-80 hover:opacity-100'
                                  }`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{isRTL ? 'إضافة' : 'Add'}</span>
                                  {optCount !== null && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#C46339] border border-[#C46339]/25 text-[10px] font-extrabold leading-none">
                                      {optCount}
                                    </span>
                                  )}
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
              )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 px-3 py-2 bg-[#FAF7F2] border-t border-[#E6DDD2] text-[11px] font-bold text-[#5F5A54]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#FDF3E4] border border-[#D08030]/50" />
              <span>{t('sessionTypeLecture')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#E3F2FD] border border-[#1565C0]/50" />
              <span>{t('sessionTypeLab')}</span>
              <span className="px-1 rounded bg-white border border-[#1565C0]/30 text-[#0D47A1] text-[9px] font-extrabold">
                {isRTL ? 'م' : 'L'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded bg-[#E8F5E9] border border-[#2E7D32]/50" />
              <span>{t('sessionTypePractice')}</span>
              <span className="px-1 rounded bg-white border border-[#2E7D32]/30 text-[#1B5E20] text-[9px] font-extrabold">
                {isRTL ? 'ت' : 'P'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span dir="ltr" className="px-1 rounded bg-white border border-[#D5C9B9] text-[#1A1A1A] text-[9px] font-extrabold">
                2x60m
              </span>
              <span>{isRTL ? 'مقسّم لمجموعتين × 60د' : 'Split 2 groups × 60m'}</span>
            </span>
            {viewMode === 'semester' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-[#FAF7F2] border border-[#D5C9B9]" />
                <span>{isRTL ? 'فارغ / غير مستهدف' : 'Empty / Untargeted'}</span>
              </span>
            )}
          </div>
          </div>
        </div>
          );
        })()
      )}

      {/* Dedicated Print / PDF Export: All Active Semesters in View Mode with Page Header & Description */}
      {!loading && (() => {
        const activePrintSemesters = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((sem) =>
          cohorts.some((c) => c.semester === sem && c.student_count > 0),
        );
        const semsToPrint = activePrintSemesters.length > 0 ? activePrintSemesters : [1];
        return (
          <div className="hidden print:block">
            {semsToPrint.map((sem, sIdx) => {
              const semDeptCols = departments.map((dept) => ({
                dept,
                cohort: cohorts.find((c) => c.semester === sem && c.department_id === dept.id) ?? null,
              }));
              const activeSemDepts = semDeptCols.filter((x) => x.cohort && x.cohort.student_count > 0);
              const semTotalStudents = activeSemDepts.reduce(
                (sum, x) => sum + (x.cohort?.student_count ?? 0),
                0,
              );
              const semSessions = sessions.filter((s) =>
                (cohortsBySession.get(s.id) ?? []).some(
                  (cid) => cohortById.get(cid)?.semester === sem,
                ),
              );

              return (
                <React.Fragment key={`print-sem-group-${sem}`}>
                <section
                  className="break-after-page py-1"
                >
                  {/* Dark & Gold Branded Page Header & Description */}
                  <div className="flex items-center justify-between gap-4 bg-[#1B1B1B] text-white rounded-xl px-4 py-2.5 border-b-[3px] border-[#D08030] mb-2">
                    <div className="flex items-center gap-4 min-w-0">
                      <NelearnLogo size="sm" variant="dark" />
                      <span className="h-8 w-px bg-white/15 shrink-0" />
                      <div className="min-w-0">
                        <h2 className="text-base font-extrabold text-white leading-tight truncate">
                          {isRTL ? 'الجدول الدراسي الأسبوعي — ' : 'Weekly Academic Timetable — '}
                          <span className="text-[#E59F52]">
                            {t('semesterLabel')} {sem}
                          </span>
                          {selectedVersion ? (
                            <span className="text-[11px] font-bold text-white/70 ms-2">
                              (v{selectedVersion.version_number}
                              {selectedVersion.label ? ` · ${selectedVersion.label}` : ''})
                            </span>
                          ) : null}
                        </h2>
                        <p className="text-[10px] text-white/75 mt-0.5 truncate">
                          {isRTL
                            ? `الأقسام النشطة: ${activeSemDepts.map((x) => x.dept.code).join(' · ')} — إجمالي الطلاب: ${semTotalStudents} — الجلسات: ${semSessions.length}`
                            : `Active Departments: ${activeSemDepts.map((x) => x.dept.code).join(' · ')} — Students: ${semTotalStudents} — Sessions: ${semSessions.length}`}
                        </p>
                      </div>
                    </div>
                    <div className="text-end text-[10px] text-[#E59F52] font-bold shrink-0">
                      <div>
                        {selectedVersion?.status === 'published'
                          ? isRTL ? 'نسخة منشورة رسمياً' : 'Official Published'
                          : isRTL ? 'مسودة جدول' : 'Draft Schedule'}
                      </div>
                      <div className="text-white/70 font-normal" dir="ltr">
                        {new Date().toLocaleDateString()}
                      </div>
                    </div>
                  </div>

                  {/* Semester View-Mode Table */}
                  <table className="w-full border-collapse table-fixed border border-[#E6DDD2]">
                    <thead>
                      <tr className="bg-[#FAF7F2] border-b border-[#E6DDD2]">
                        <th className="w-14 px-1.5 py-1.5 text-[11px] font-extrabold text-[#5F5A54] text-center border-e border-[#E6DDD2]">
                          {isRTL ? 'اليوم' : 'Day'}
                        </th>
                        {dailySlots.map((slot) => (
                          <th
                            key={slot.start_time}
                            dir="ltr"
                            className="px-1.5 py-1.5 text-[11px] font-extrabold text-[#1A1A1A] text-center border-e last:border-e-0 border-[#E6DDD2]"
                          >
                            {slot.start_time}–{slot.end_time}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6DDD2]">
                      {workingDays.map((day) => (
                        <tr key={`p-${sem}-${day}`}>
                          <td className="px-1.5 py-1.5 text-[11px] font-extrabold text-[#1A1A1A] bg-[#FAF7F2] border-e border-[#E6DDD2] align-middle text-center whitespace-nowrap">
                            {getDayLabel(day, isRTL, true)}
                          </td>
                          {dailySlots.map((slot) => {
                            const slotSemSessions = semSessions.filter(
                              (s) =>
                                s.day_of_week === day &&
                                trimTime(s.start_time) === slot.start_time,
                            );
                            const count = slotSemSessions.length;
                            const gridClass =
                              count <= 2 ? 'grid-cols-1' : count <= 4 ? 'grid-cols-2' : 'grid-cols-3';
                            return (
                              <td
                                key={slot.start_time}
                                className="p-0.5 align-top border-e last:border-e-0 border-[#E6DDD2] h-px"
                              >
                                {count === 0 ? (
                                  <div className="h-full w-full min-h-[38px] bg-[#FAF7F2]/35 rounded" />
                                ) : (
                                  <div className={`grid ${gridClass} gap-0.5 h-full w-full auto-rows-fr`}>
                                    {slotSemSessions.map((s, idx) => {
                                      const matchedDepts = semDeptCols.filter(
                                        ({ cohort }) =>
                                          cohort && (cohortsBySession.get(s.id) ?? []).includes(cohort.id),
                                      );
                                      const deptLabel = matchedDepts.map((m) => m.dept.code).join(' · ');
                                      const c = courseById.get(s.course_id);
                                      const r = roomById.get(s.room_id);
                                      const cardColors =
                                        s.session_type === 'lab'
                                          ? 'bg-[#E3F2FD] border-[#1565C0]/35 text-[#0D47A1]'
                                          : s.session_type === 'practice'
                                            ? 'bg-[#E8F5E9] border-[#2E7D32]/35 text-[#1B5E20]'
                                            : 'bg-[#FDF3E4] border-[#D08030]/40 text-[#7A4400]';
                                      const typeTag =
                                        s.session_type === 'lab'
                                          ? isRTL ? 'م' : 'L'
                                          : s.session_type === 'practice'
                                            ? isRTL ? 'ت' : 'P'
                                            : '';
                                      const spanClass =
                                        count === 3 && idx === 2
                                          ? 'col-span-2'
                                          : count === 5 && idx === 4
                                            ? 'col-span-2'
                                            : 'col-span-1';
                                      return (
                                        <div
                                          key={`ps-${s.id}-${idx}`}
                                          className={`${spanClass} h-full w-full flex flex-col justify-between rounded border px-1 py-0.5 text-[10px] leading-tight ${cardColors}`}
                                        >
                                          <div className="flex items-center justify-between gap-0.5 text-[9px] font-extrabold opacity-80">
                                            <span className="truncate">{deptLabel}</span>
                                            {(typeTag || s.section_label) && (
                                              <span className="px-1 rounded bg-white/75 text-[8px] shrink-0">
                                                {typeTag}
                                                {s.section_label ? `·${s.section_label}` : ''}
                                              </span>
                                            )}
                                          </div>
                                          <div className="font-bold text-[#1A1A1A] truncate mt-0.5">
                                            {c ? (isRTL ? c.name_ar || c.name : c.name) : ''}
                                          </div>
                                          <div className="text-[9px] opacity-75 truncate">
                                            {r ? (isRTL ? r.name_ar || r.name : r.name) : ''}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Footer Color Legend */}
                  <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-[10px] font-bold text-[#5F5A54]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded bg-[#FDF3E4] border border-[#D08030]/50" />
                      <span>{t('sessionTypeLecture')}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded bg-[#E3F2FD] border border-[#1565C0]/50" />
                      <span>{t('sessionTypeLab')} ({isRTL ? 'م' : 'L'})</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded bg-[#E8F5E9] border border-[#2E7D32]/50" />
                      <span>{t('sessionTypePractice')} ({isRTL ? 'ت' : 'P'})</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span dir="ltr" className="px-1 rounded bg-white border border-[#D5C9B9] text-[#1A1A1A] text-[9px] font-extrabold">
                        2x60m
                      </span>
                      <span>{isRTL ? 'مقسّم لمجموعتين × 60د' : 'Split 2 groups × 60m'}</span>
                    </span>
                  </div>
                </section>

                {/* Per-Department Pages for this Semester */}
                {activeSemDepts.map(({ dept, cohort }, dIdx) => {
                  if (!cohort) return null;
                  const deptSessions = semSessions.filter((s) =>
                    (cohortsBySession.get(s.id) ?? []).includes(cohort.id),
                  );
                  const isVeryLastPage =
                    sIdx === semsToPrint.length - 1 && dIdx === activeSemDepts.length - 1;
                  return (
                    <section
                      key={`print-dept-${sem}-${dept.id}`}
                      className={isVeryLastPage ? 'py-1' : 'break-after-page py-1'}
                    >
                      <div className="flex items-center justify-between gap-4 bg-[#1B1B1B] text-white rounded-xl px-4 py-2.5 border-b-[3px] border-[#D08030] mb-2">
                        <div className="flex items-center gap-4 min-w-0">
                          <NelearnLogo size="sm" variant="dark" />
                          <span className="h-8 w-px bg-white/15 shrink-0" />
                          <div className="min-w-0">
                            <h2 className="text-base font-extrabold text-white leading-tight truncate">
                              {isRTL ? dept.name_ar || dept.name_en : dept.name_en} ({dept.code}) —{' '}
                              <span className="text-[#E59F52]">
                                {t('semesterLabel')} {sem}
                              </span>
                              {selectedVersion ? (
                                <span className="text-[11px] font-bold text-white/70 ms-2">
                                  (v{selectedVersion.version_number})
                                </span>
                              ) : null}
                            </h2>
                            <p className="text-[10px] text-white/75 mt-0.5 truncate">
                              {isRTL
                                ? `جدول القسم الدراسي — عدد الطلاب: ${cohort.student_count} — الجلسات الأسبوعية: ${deptSessions.length}`
                                : `Department Timetable — Students: ${cohort.student_count} — Weekly Sessions: ${deptSessions.length}`}
                            </p>
                          </div>
                        </div>
                        <div className="text-end text-[10px] text-[#E59F52] font-bold shrink-0">
                          <div>
                            {selectedVersion?.status === 'published'
                              ? isRTL ? 'نسخة منشورة رسمياً' : 'Official Published'
                              : isRTL ? 'مسودة جدول' : 'Draft Schedule'}
                          </div>
                          <div className="text-white/70 font-normal" dir="ltr">
                            {new Date().toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      <table className="w-full border-collapse table-fixed border border-[#E6DDD2]">
                        <thead>
                          <tr className="bg-[#FAF7F2] border-b border-[#E6DDD2]">
                            <th className="w-20 px-2 py-2 text-xs font-extrabold text-[#5F5A54] text-center border-e border-[#E6DDD2]">
                              {isRTL ? 'اليوم' : 'Day'}
                            </th>
                            {dailySlots.map((slot) => (
                              <th
                                key={slot.start_time}
                                dir="ltr"
                                className="px-2 py-2 text-xs font-extrabold text-[#1A1A1A] text-center border-e last:border-e-0 border-[#E6DDD2]"
                              >
                                {slot.start_time}–{slot.end_time}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E6DDD2]">
                          {workingDays.map((day) => (
                            <tr key={`pd-${sem}-${dept.id}-${day}`}>
                              <td className="px-2 py-2 text-xs font-extrabold text-[#1A1A1A] bg-[#FAF7F2] border-e border-[#E6DDD2] align-middle text-center whitespace-nowrap">
                                {getDayLabel(day, isRTL)}
                              </td>
                              {dailySlots.map((slot) => {
                                const cellSess = deptSessions.filter(
                                  (s) =>
                                    s.day_of_week === day &&
                                    trimTime(s.start_time) === slot.start_time,
                                );
                                return (
                                  <td
                                    key={slot.start_time}
                                    className="p-1 align-top border-e last:border-e-0 border-[#E6DDD2] min-h-[54px]"
                                  >
                                    {cellSess.length === 0 ? (
                                      <div className="h-10 w-full bg-[#FAF7F2]/35 rounded" />
                                    ) : (
                                      <div className="space-y-1">
                                        {cellSess.map((s) => {
                                          const c = courseById.get(s.course_id);
                                          const r = roomById.get(s.room_id);
                                          const d = doctorById.get(s.doctor_id);
                                          const cohIds = cohortsBySession.get(s.id) ?? [];
                                          const sharedCodes = cohIds
                                            .map((cid) => {
                                              const co = cohortById.get(cid);
                                              return co ? deptById.get(co.department_id)?.code : null;
                                            })
                                            .filter(Boolean);
                                          const cardColors =
                                            s.session_type === 'lab'
                                              ? 'bg-[#E3F2FD] border-[#1565C0]/35 text-[#0D47A1]'
                                              : s.session_type === 'practice'
                                                ? 'bg-[#E8F5E9] border-[#2E7D32]/35 text-[#1B5E20]'
                                                : 'bg-[#FDF3E4] border-[#D08030]/40 text-[#7A4400]';
                                          return (
                                            <div
                                              key={`pds-${s.id}`}
                                              className={`rounded-lg border p-1.5 text-[10px] leading-snug ${cardColors}`}
                                            >
                                              <div className="flex items-center justify-between gap-1 font-extrabold">
                                                <span className="text-[#1A1A1A] truncate">
                                                  {c ? (isRTL ? c.name_ar || c.name : c.name) : ''}
                                                </span>
                                                <span className="px-1 py-0.5 rounded bg-white/80 text-[8px] shrink-0">
                                                  {s.session_type === 'lab'
                                                    ? t('sessionTypeLab')
                                                    : s.session_type === 'practice'
                                                      ? t('sessionTypePractice')
                                                      : t('sessionTypeLecture')}
                                                  {s.section_label ? ` · ${s.section_label}` : ''}
                                                </span>
                                              </div>
                                              <div className="text-[9px] opacity-85 mt-0.5 truncate">
                                                {r ? (isRTL ? r.name_ar || r.name : r.name) : ''}
                                                {d ? ` · ${d.title ? `${d.title} ` : ''}${d.full_name}` : ''}
                                              </div>
                                              {sharedCodes.length > 1 && (
                                                <div className="text-[8px] font-extrabold text-[#C46339] mt-0.5 truncate">
                                                  {isRTL ? `مشتركة: ${sharedCodes.join(' · ')}` : `Shared: ${sharedCodes.join(' · ')}`}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      <div className="flex flex-wrap items-center justify-center gap-4 pt-2 text-[10px] font-bold text-[#5F5A54]">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded bg-[#FDF3E4] border border-[#D08030]/50" />
                          <span>{t('sessionTypeLecture')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded bg-[#E3F2FD] border border-[#1565C0]/50" />
                          <span>{t('sessionTypeLab')}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2.5 h-2.5 rounded bg-[#E8F5E9] border border-[#2E7D32]/50" />
                          <span>{t('sessionTypePractice')}</span>
                        </span>
                      </div>
                    </section>
                  );
                })}
                </React.Fragment>
              );
            })}
          </div>
        );
      })()}

      {/* Shared Lecture Multi-Cohort Confirmation Modal */}
      {sharedDrop && (() => {
        const course = courseById.get(sharedDrop.courseId);
        const doc = doctorById.get(sharedDrop.doctorId);
        const totalStudents = sharedDrop.selectedCohortIds.reduce(
          (sum, cid) => sum + (cohortById.get(cid)?.student_count ?? 0),
          0,
        );
        const slotSessions = sessions.filter(
          (s) => s.day_of_week === sharedDrop.day && trimTime(s.start_time) === sharedDrop.slotStart,
        );
        const busyRoomIds = new Set(slotSessions.map((s) => s.room_id));
        const fittingHalls = rooms
          .filter(
            (r) =>
              r.is_active &&
              r.type === 'lecture_hall' &&
              !busyRoomIds.has(r.id) &&
              r.capacity >= totalStudents,
          )
          .sort((a, b) => a.capacity - b.capacity);

        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print">
            <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md shadow-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6DDD2] bg-[#FAF7F2] flex items-center justify-between">
                <div>
                  <h2 className="font-extrabold text-[#1A1A1A]">
                    {isRTL ? 'محاضرة مشتركة — اختر الفِرَق المشاركة' : 'Shared Lecture — Select Cohorts'}
                  </h2>
                  <p className="text-xs font-bold text-[#C46339] mt-0.5">
                    {course?.code} · {getDayLabel(sharedDrop.day, isRTL)} ·{' '}
                    <span dir="ltr">{sharedDrop.slotStart} – {sharedDrop.slotEnd}</span>
                  </p>
                </div>
                <button onClick={() => setSharedDrop(null)} className="p-1 rounded-lg hover:bg-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleConfirmSharedDrop} className="p-5 space-y-3.5">
                {sharedDrop.err && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828]">
                    {sharedDrop.err}
                  </div>
                )}

                <div className="px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] text-xs flex items-center justify-between">
                  <span className="font-bold text-[#5F5A54]">
                    {isRTL ? 'المحاضر:' : 'Doctor:'}{' '}
                    <strong className="text-[#1A1A1A]">
                      {doc?.title ? `${doc.title} ` : ''}{doc?.full_name}
                    </strong>
                  </span>
                  <span className="font-extrabold text-[#C46339]">
                    {totalStudents} {isRTL ? 'طالب' : 'students'}
                  </span>
                </div>

                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {sharedDrop.eligibleCohorts.map(({ cohort, free, alreadyScheduled }) => {
                    const d = deptById.get(cohort.department_id);
                    const dn = d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : String(cohort.department_id);
                    const isPrimary = cohort.id === sharedDrop.primaryCohortId;
                    const disabled = isPrimary || !free || alreadyScheduled;
                    const checked = sharedDrop.selectedCohortIds.includes(cohort.id);
                    return (
                      <label
                        key={cohort.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs ${
                          disabled && !isPrimary
                            ? 'bg-[#FAF7F2] border-[#E6DDD2] opacity-60 cursor-not-allowed'
                            : checked
                              ? 'bg-[#E6F7EE]/70 border-[#00A450]/40 cursor-pointer'
                              : 'bg-white border-[#E6DDD2] cursor-pointer hover:bg-[#FAF7F2]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => {
                              setSharedDrop((prev) => {
                                if (!prev) return null;
                                const nextIds = prev.selectedCohortIds.includes(cohort.id)
                                  ? prev.selectedCohortIds.filter((id) => id !== cohort.id)
                                  : [...prev.selectedCohortIds, cohort.id];
                                const nextTotal = nextIds.reduce(
                                  (sum, cid) => sum + (cohortById.get(cid)?.student_count ?? 0),
                                  0,
                                );
                                const nextHall = rooms
                                  .filter(
                                    (r) =>
                                      r.is_active &&
                                      r.type === 'lecture_hall' &&
                                      !busyRoomIds.has(r.id) &&
                                      r.capacity >= nextTotal,
                                  )
                                  .sort((a, b) => a.capacity - b.capacity)[0];
                                return {
                                  ...prev,
                                  selectedCohortIds: nextIds,
                                  roomId: nextHall?.id ?? prev.roomId,
                                };
                              });
                            }}
                            className="accent-[#00A450]"
                          />
                          <span className="font-bold text-[#1A1A1A]">
                            {dn} — {t('semesterLabel')} {cohort.semester}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#5F5A54]">
                          {alreadyScheduled
                            ? isRTL ? 'مجدولة مسبقاً' : 'Already scheduled'
                            : !free
                              ? isRTL ? 'مشغولة في هذه الفترة' : 'Busy in this slot'
                              : `${cohort.student_count} ${isRTL ? 'طالب' : 'std'}`}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'القاعة المتاحة للعدد المختار' : 'Available Lecture Hall'}
                  </label>
                  {fittingHalls.length === 0 ? (
                    <p className="text-xs font-bold text-[#C62828]">
                      {isRTL
                        ? `لا توجد قاعة متاحة تسع ${totalStudents} طالب — قلّل عدد الفِرَق المختارة.`
                        : `No free hall fits ${totalStudents} students — deselect some cohorts.`}
                    </p>
                  ) : (
                    <select
                      value={fittingHalls.some((r) => r.id === sharedDrop.roomId) ? sharedDrop.roomId : fittingHalls[0].id}
                      onChange={(e) =>
                        setSharedDrop((prev) => (prev ? { ...prev, roomId: Number(e.target.value) } : null))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                    >
                      {fittingHalls.map((r) => (
                        <option key={r.id} value={r.id}>
                          {isRTL ? r.name_ar || r.name : r.name} ({r.capacity})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSharedDrop(null)}
                    className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-sm font-bold text-[#5F5A54] cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy || fittingHalls.length === 0}
                    className="px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isRTL
                      ? `تأكيد الجدولة (${sharedDrop.selectedCohortIds.length})`
                      : `Confirm (${sharedDrop.selectedCohortIds.length})`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Add New Session Modal (Draft Only — Conflict-Free, Cell Day & Time Fixed, Auto-Assigned Staff) */}
      {addModalOpen && (() => {
        const activeSlot = dailySlots.find((s) => s.start_time === addSlotStart);
        const activeCohort = cohortById.get(addCohortId);
        const activeDept = activeCohort ? deptById.get(activeCohort.department_id) : null;
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print">
            <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md shadow-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E6DDD2] flex items-center justify-between bg-[#FAF7F2]">
                <div>
                  <h2 className="font-extrabold text-[#1A1A1A]">{t('addSessionBtn')}</h2>
                  <p className="text-xs font-bold text-[#C46339] mt-0.5">
                    {getDayLabel(addDay, isRTL)} ·{' '}
                    <span dir="ltr">
                      {activeSlot ? `${activeSlot.start_time} – ${activeSlot.end_time}` : addSlotStart}
                    </span>
                    {(viewMode === 'cohort' || viewMode === 'semester') && activeCohort && activeDept && (
                      <>
                        {' · '}
                        {isRTL ? activeDept.name_ar || activeDept.name_en : activeDept.name_en}{' '}
                        ({t('semesterLabel')} {activeCohort.semester})
                      </>
                    )}
                  </p>
                </div>
                <button onClick={() => setAddModalOpen(false)} className="p-1 rounded-lg hover:bg-white">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleCreateSession} className="p-5 space-y-3.5">
                {addErr && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828] flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{addErr}</span>
                  </div>
                )}

                {/* Cohort picker only when NOT already in Cohort or Semester view */}
                {viewMode !== 'cohort' && viewMode !== 'semester' && (
                  <div>
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                      {isRTL ? 'الفرقة الدراسية' : 'Cohort'}
                    </label>
                    <select
                      value={addCohortId}
                      onChange={(e) => {
                        const cid = Number(e.target.value);
                        setAddCohortId(cid);
                        const opts = getCellOptions(addDay, addSlotStart, cid);
                        const fe = opts.validEntries[0] ?? null;
                        const ft = fe?.validTypes[0] ?? null;
                        const fsg = ft?.type === 'lab' ? ft.availableSubgroups[0] ?? null : null;
                        const cnt = ft?.type === 'lab' ? fsg?.student_count ?? 0 : opts.wholeStudentCount;
                        const fr = ft ? ft.freeRoomsForCount(cnt)[0] ?? null : null;
                        setAddCourseId(fe?.course.id ?? 0);
                        setAddSessionType(ft?.type ?? 'lecture');
                        setAddSubgroupId(fsg?.id ?? 0);
                        setAddRoomId(fr?.id ?? 0);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                    >
                      {cohorts.filter((c) => c.student_count > 0).map((c) => {
                        const d = deptById.get(c.department_id);
                        const dn = d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : String(c.department_id);
                        return (
                          <option key={c.id} value={c.id}>
                            {dn} — {t('semesterLabel')} {c.semester} ({c.student_count})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {activeCellOptions.validEntries.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] text-xs font-bold text-[#5F5A54] text-center">
                    {isRTL
                      ? 'لا توجد مقررات متاحة بدون تعارض في هذه الفترة (الفرقة أو المحاضرون أو القاعات مشغولة).'
                      : 'No conflict-free courses available in this cell (cohort, staff, or rooms are already busy).'}
                  </div>
                ) : (
                  <>
                    {/* Conflict-free Courses */}
                    <div>
                      <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                        {t('courseLabel')}
                      </label>
                      <select
                        value={selectedCourseEntry?.course.id ?? 0}
                        onChange={(e) => {
                          const cid = Number(e.target.value);
                          setAddCourseId(cid);
                          const entry = activeCellOptions.validEntries.find((x) => x.course.id === cid);
                          const ft = entry?.validTypes[0] ?? null;
                          const fsg = ft?.type === 'lab' ? ft.availableSubgroups[0] ?? null : null;
                          const cnt = ft?.type === 'lab' ? fsg?.student_count ?? 0 : activeCellOptions.wholeStudentCount;
                          const fr = ft ? ft.freeRoomsForCount(cnt)[0] ?? null : null;
                          if (ft) setAddSessionType(ft.type);
                          setAddSubgroupId(fsg?.id ?? 0);
                          setAddRoomId(fr?.id ?? 0);
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white font-semibold"
                      >
                        {activeCellOptions.validEntries.map((entry) => (
                          <option key={entry.course.id} value={entry.course.id}>
                            {entry.course.code} — {isRTL ? entry.course.name_ar || entry.course.name : entry.course.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Session Type — ONLY shown when the selected course has > 1 valid type in this cell */}
                    {selectedCourseEntry && selectedCourseEntry.validTypes.length > 1 && (
                      <div>
                        <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                          {isRTL ? 'نوع الجلسة' : 'Session Type'}
                        </label>
                        <div className="flex gap-2">
                          {selectedCourseEntry.validTypes.map((vt) => {
                            const active = selectedTypeEntry?.type === vt.type;
                            return (
                              <button
                                key={vt.type}
                                type="button"
                                onClick={() => {
                                  setAddSessionType(vt.type);
                                  const fsg = vt.type === 'lab' ? vt.availableSubgroups[0] ?? null : null;
                                  const cnt = vt.type === 'lab' ? fsg?.student_count ?? 0 : activeCellOptions.wholeStudentCount;
                                  const fr = vt.freeRoomsForCount(cnt)[0] ?? null;
                                  setAddSubgroupId(fsg?.id ?? 0);
                                  setAddRoomId(fr?.id ?? 0);
                                }}
                                className={`flex-1 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                                  active
                                    ? 'bg-[#C46339] text-white border-[#C46339]'
                                    : 'bg-[#FAF7F2] text-[#5F5A54] border-[#E6DDD2]'
                                }`}
                              >
                                {vt.type === 'lab'
                                  ? t('sessionTypeLab')
                                  : vt.type === 'practice'
                                    ? t('sessionTypePractice')
                                    : t('sessionTypeLecture')}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Lab Subgroup — ONLY shown when Lab AND > 1 free subgroup */}
                    {selectedTypeEntry?.type === 'lab' && selectedTypeEntry.availableSubgroups.length > 1 && (
                      <div>
                        <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                          {t('subgroupsLabel')}
                        </label>
                        <select
                          value={selectedLabSubgroup?.id ?? 0}
                          onChange={(e) => {
                            const sgId = Number(e.target.value);
                            setAddSubgroupId(sgId);
                            const sg = selectedTypeEntry.availableSubgroups.find((x) => x.id === sgId);
                            const fr = sg ? selectedTypeEntry.freeRoomsForCount(sg.student_count)[0] : null;
                            if (fr) setAddRoomId(fr.id);
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                        >
                          {selectedTypeEntry.availableSubgroups.map((sg) => (
                            <option key={sg.id} value={sg.id}>
                              {sg.code} ({sg.student_count} {isRTL ? 'طالب' : 'students'})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Auto-Assigned Doctor / TA (read-only) */}
                    {selectedTypeEntry && (
                      <div className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] flex items-center justify-between text-xs">
                        <span className="font-bold text-[#5F5A54]">
                          {selectedTypeEntry.type === 'lecture'
                            ? isRTL ? 'المحاضر (تلقائي)' : 'Doctor (Auto)'
                            : isRTL ? 'المعيد (تلقائي)' : 'TA (Auto)'}
                        </span>
                        <span className="font-extrabold text-[#1A1A1A]">
                          {selectedTypeEntry.doctor.title ? `${selectedTypeEntry.doctor.title} ` : ''}
                          {selectedTypeEntry.doctor.full_name}
                        </span>
                      </div>
                    )}

                    {/* Multi-cohort shared fill option (Lecture / Practice targeted by other depts in same semester) */}
                    {otherEligibleSemCohorts.length > 0 && (
                      <div className="p-3 rounded-xl bg-[#FDF3E4]/60 border border-[#D08030]/35 space-y-1.5">
                        <div className="text-xs font-extrabold text-[#7A4400]">
                          {isRTL
                            ? 'تعبئة الأقسام الأخرى المستهدفة في نفس الجلسة:'
                            : 'Also fill targeted departments in this session:'}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {otherEligibleSemCohorts.map((c) => {
                            const d = deptById.get(c.department_id);
                            const checked = activeExtraCohortIds.includes(c.id);
                            return (
                              <label
                                key={c.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer select-none ${
                                  checked
                                    ? 'bg-[#C46339] text-white border-[#C46339]'
                                    : 'bg-white text-[#5F5A54] border-[#E6DDD2]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="sr-only"
                                  checked={checked}
                                  onChange={() =>
                                    setAddExtraCohortIds((prev) =>
                                      prev.includes(c.id)
                                        ? prev.filter((id) => id !== c.id)
                                        : [...prev, c.id],
                                    )
                                  }
                                />
                                <span>{d?.code ?? c.id}</span>
                                <span className="opacity-80 text-[10px]">({c.student_count})</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Free Rooms matching type & capacity */}
                    <div>
                      <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                        {isRTL ? 'القاعة / المعمل المتاح' : 'Available Room / Lab'}
                      </label>
                      <select
                        value={resolvedFreeRooms.some((r) => r.id === addRoomId) ? addRoomId : (resolvedFreeRooms[0]?.id ?? 0)}
                        onChange={(e) => setAddRoomId(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                      >
                        {resolvedFreeRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {isRTL ? r.name_ar || r.name : r.name} ({r.capacity})
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setAddModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-sm font-bold text-[#5F5A54] cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  {activeCellOptions.validEntries.length > 0 && (
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                    >
                      {t('addSessionBtn')}
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Move / Edit / Delete Modal (Draft Only) */}
      {editSession && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6DDD2] flex items-center justify-between">
              <div>
                <h2 className="font-extrabold text-[#1A1A1A]">{t('moveSessionTitle')}</h2>
                <p className="text-xs text-[#5F5A54]">
                  {courseById.get(editSession.course_id)?.code} · {editSession.session_type}
                  {editSession.section_label ? ` (${editSession.section_label})` : ''}
                </p>
              </div>
              <button onClick={() => setEditSession(null)} className="p-1 rounded-lg hover:bg-[#FAF7F2]">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMove} className="p-5 space-y-3.5">
              {editErr && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editErr}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'اليوم' : 'Day'}
                  </label>
                  <select
                    value={editDay}
                    onChange={(e) => setEditDay(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    {workingDays.map((d) => (
                      <option key={d} value={d}>{getDayLabel(d, isRTL)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'الفترة' : 'Slot'}
                  </label>
                  <select
                    value={editSlotStart}
                    onChange={(e) => setEditSlotStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    {dailySlots.map((sl) => (
                      <option key={sl.start_time} value={sl.start_time}>
                        {sl.start_time} – {sl.end_time}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'القاعة / المعمل' : 'Room / Lab'}
                </label>
                <select
                  value={editRoomId}
                  onChange={(e) => setEditRoomId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                >
                  {rooms
                    .filter((r) => r.is_active && (editSession.session_type === 'lab' ? r.type === 'lab' : r.type === 'lecture_hall'))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {isRTL ? r.name_ar || r.name : r.name} ({r.capacity})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'المحاضر / المعيد' : 'Doctor / TA'}
                </label>
                <select
                  value={editDoctorId}
                  onChange={(e) => setEditDoctorId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                >
                  {doctors
                    .filter((d) => d.is_active && (editSession.session_type === 'lecture' ? d.staff_role !== 'teacher' : true))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title ? `${d.title} ` : ''}{d.full_name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleDeleteSession()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-[#C62828] hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  {t('deleteSessionBtn')}
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditSession(null)}
                    className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-sm font-bold text-[#5F5A54] cursor-pointer"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
                  >
                    {t('saveChanges')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
