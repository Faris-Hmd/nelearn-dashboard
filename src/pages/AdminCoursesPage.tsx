import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { DelayedConfirmButton } from '../components/DelayedConfirmButton';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import type { CohortRow, CourseRow, DepartmentRow, DoctorRow } from '../lib/types';

const COURSES_CACHE_KEY = 'courses:all';

const ADMIN_COURSES_TABLES = [
  { table: 'courses' },
  { table: 'course_targets' },
  { table: 'cohorts' },
  { table: 'departments' },
  { table: 'course_doctors' },
  { table: 'doctors' },
];

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface CourseTargetItem {
  department_id: number;
  semester: number;
}

interface CourseWithMeta extends CourseRow {
  targets: CourseTargetItem[];
  doctor_ids: number[];
  lecture_doctor_ids: number[];
  lab_doctor_ids: number[];
  practice_doctor_ids: number[];
}

interface CoursesCachePayload {
  courses: CourseWithMeta[];
  departments: DepartmentRow[];
  cohorts: CohortRow[];
  doctors: DoctorRow[];
}

export const AdminCoursesPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const initialCache = useMemo(() => getCached<CoursesCachePayload>(COURSES_CACHE_KEY), []);
  const [courses, setCourses] = useState<CourseWithMeta[]>(() => initialCache?.data.courses ?? []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [cohorts, setCohorts] = useState<CohortRow[]>(() => initialCache?.data.cohorts ?? []);
  const [doctors, setDoctors] = useState<DoctorRow[]>(() => initialCache?.data.doctors ?? []);

  // Filters (synced with URL)
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const deptFilter = Number(searchParams.get('dept')) || 0;
  const semFilter = Number(searchParams.get('sem')) || 0;
  const docFilter = Number(searchParams.get('doc')) || 0;
  const filterMode = searchParams.get('filter') ?? '';
  const onlyMissingStaff = filterMode === 'missing_staff';
  const onlyNoCohorts = filterMode === 'no_cohorts' || filterMode === 'unassigned';

  function updateFilterParam(key: string, value: string | null) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!value) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CourseWithMeta | null>(null);
  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [description, setDescription] = useState('');
  const [creditHours, setCreditHours] = useState('3');
  const [hasLab, setHasLab] = useState(false);
  const [hasPractice, setHasPractice] = useState(false);
  const [selectedTargets, setSelectedTargets] = useState<CourseTargetItem[]>([]);
  const [lectureDoctorIds, setLectureDoctorIds] = useState<number[]>([]);
  const [labDoctorIds, setLabDoctorIds] = useState<number[]>([]);
  const [practiceDoctorIds, setPracticeDoctorIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<CourseWithMeta | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const cached = getCached<CoursesCachePayload>(COURSES_CACHE_KEY);
    if (cached?.fresh) {
      setCourses(cached.data.courses);
      setDepartments(cached.data.departments);
      setCohorts(cached.data.cohorts ?? []);
      setDoctors(cached.data.doctors);
      return;
    }

    const [cRes, deptRes, cohRes, tRes, dRes, cdRes] = await Promise.all([
      supabase
        .from('courses')
        .select('id, code, name, name_ar, description, credit_hours, lecture_sessions_per_week, lab_sessions_per_week, practice_sessions_per_week, required_lab_type')
        .order('code'),
      supabase.from('departments').select('*').order('id'),
      supabase.from('cohorts').select('id, department_id, semester, student_count, target_active_days').order('department_id').order('semester'),
      supabase.from('course_targets').select('course_id, cohorts(department_id, semester)'),
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active, staff_role').order('id'),
      supabase.from('course_doctors').select('course_id, doctor_id, session_type'),
    ]);

    const targetMap = new Map<number, CourseTargetItem[]>();
    for (const row of (tRes.data ?? []) as unknown as Array<{
      course_id: number;
      cohorts: { department_id: number; semester: number } | null;
    }>) {
      if (!row.cohorts) continue;
      const arr = targetMap.get(row.course_id) ?? [];
      arr.push({ department_id: row.cohorts.department_id, semester: row.cohorts.semester });
      targetMap.set(row.course_id, arr);
    }

    const nextDepts = deptRes.data ? (deptRes.data as DepartmentRow[]) : departments;
    const nextCohorts = cohRes.data ? (cohRes.data as CohortRow[]) : cohorts;
    const nextDoctors = dRes.data ? (dRes.data as DoctorRow[]) : doctors;
    const activeDocIds = new Set(nextDoctors.filter((d) => d.is_active).map((d) => d.id));

    const docMap = new Map<number, Set<number>>();
    const lecDocMap = new Map<number, number[]>();
    const labDocMap = new Map<number, number[]>();
    const pracDocMap = new Map<number, number[]>();
    for (const row of (cdRes.data ?? []) as Array<{ course_id: number; doctor_id: number; session_type?: string }>) {
      if (!activeDocIds.has(row.doctor_id)) continue;
      const set = docMap.get(row.course_id) ?? new Set<number>();
      set.add(row.doctor_id);
      docMap.set(row.course_id, set);

      const st = row.session_type ?? 'lecture';
      const targetMapForType =
        st === 'lab' ? labDocMap : st === 'practice' ? pracDocMap : lecDocMap;
      const arr = targetMapForType.get(row.course_id) ?? [];
      if (!arr.includes(row.doctor_id)) arr.push(row.doctor_id);
      targetMapForType.set(row.course_id, arr);
    }
    const nextCourses = cRes.data
      ? (cRes.data as CourseRow[]).map((c) => ({
          ...c,
          targets: targetMap.get(c.id) ?? [],
          doctor_ids: Array.from(docMap.get(c.id) ?? []),
          lecture_doctor_ids: lecDocMap.get(c.id) ?? [],
          lab_doctor_ids: labDocMap.get(c.id) ?? [],
          practice_doctor_ids: pracDocMap.get(c.id) ?? [],
        }))
      : courses;

    if (deptRes.data) setDepartments(nextDepts);
    if (cohRes.data) setCohorts(nextCohorts);
    if (dRes.data) setDoctors(nextDoctors);
    if (cRes.data) setCourses(nextCourses);

    setCached<CoursesCachePayload>(COURSES_CACHE_KEY, {
      courses: nextCourses,
      departments: nextDepts,
      cohorts: nextCohorts,
      doctors: nextDoctors,
    });
  }, [departments, cohorts, doctors, courses]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-courses-live',
    tables: ADMIN_COURSES_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('courses:'),
    enabled: roleInfo?.role === 'admin',
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const deptById = useMemo(() => {
    const m = new Map<number, DepartmentRow>();
    for (const d of departments) m.set(d.id, d);
    return m;
  }, [departments]);

  const docById = useMemo(() => {
    const m = new Map<number, DoctorRow>();
    for (const d of doctors) m.set(d.id, d);
    return m;
  }, [doctors]);

  const cohortsByDept = useMemo(() => {
    const map = new Map<number, CohortRow[]>();
    for (const ch of cohorts) {
      const arr = map.get(ch.department_id) ?? [];
      arr.push(ch);
      map.set(ch.department_id, arr);
    }
    return map;
  }, [cohorts]);

  const getMissingStaffLabels = useCallback(
    (c: CourseWithMeta) => {
      const missing: string[] = [];
      if (c.lecture_doctor_ids.length === 0) {
        missing.push(isRTL ? 'محاضر للمحاضرة' : 'Lecture doctor');
      }
      if ((c.lab_sessions_per_week ?? 0) > 0 && c.lab_doctor_ids.length === 0) {
        missing.push(isRTL ? 'معيد للمعمل' : 'Lab TA');
      }
      if ((c.practice_sessions_per_week ?? 0) > 0 && c.practice_doctor_ids.length === 0) {
        missing.push(isRTL ? 'معيد للتمارين' : 'Practice TA');
      }
      return missing;
    },
    [isRTL],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses
      .filter((c) => {
        if (onlyMissingStaff && getMissingStaffLabels(c).length === 0) {
          return false;
        }
        if (onlyNoCohorts && c.targets.length > 0) {
          return false;
        }
        if (deptFilter && semFilter) {
          if (!c.targets.some((tg) => tg.department_id === deptFilter && tg.semester === semFilter)) {
            return false;
          }
        } else {
          if (deptFilter && !c.targets.some((tg) => tg.department_id === deptFilter)) return false;
          if (semFilter && !c.targets.some((tg) => tg.semester === semFilter)) return false;
        }
        if (docFilter && !c.doctor_ids.includes(docFilter)) return false;
        if (q) {
          const hay = `${c.code} ${c.name} ${c.name_ar ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aWarn = getMissingStaffLabels(a).length > 0 || a.targets.length === 0 ? 0 : 1;
        const bWarn = getMissingStaffLabels(b).length > 0 || b.targets.length === 0 ? 0 : 1;
        if (aWarn !== bWarn) return aWarn - bWarn;
        return a.code.localeCompare(b.code);
      });
  }, [courses, search, deptFilter, semFilter, docFilter, onlyMissingStaff, onlyNoCohorts, getMissingStaffLabels]);

  const stats = useMemo(() => {
    const missingStaff = courses.filter((c) => getMissingStaffLabels(c).length > 0).length;
    const noCohorts = courses.filter((c) => c.targets.length === 0).length;
    return {
      shownCount: filtered.length,
      missingStaff,
      noCohorts,
    };
  }, [filtered, courses, getMissingStaffLabels]);

  if (roleInfo?.role !== 'admin') {
  return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function openAddModal() {
    setEditing(null);
    setCode('');
    setNameAr('');
    setNameEn('');
    setDescription('');
    setCreditHours('3');
    setHasLab(false);
    setHasPractice(false);
    setSelectedTargets([]);
    setLectureDoctorIds([]);
    setLabDoctorIds([]);
    setPracticeDoctorIds([]);
    setErr(null);
    setModalOpen(true);
  }

  function openEditModal(course: CourseWithMeta) {
    setEditing(course);
    setCode(course.code);
    setNameAr(course.name_ar ?? '');
    setNameEn(course.name);
    setDescription(course.description ?? '');
    setCreditHours(course.credit_hours != null ? String(course.credit_hours) : '3');
    setHasLab((course.lab_sessions_per_week ?? 0) > 0);
    setHasPractice((course.practice_sessions_per_week ?? 0) > 0);
    setSelectedTargets(course.targets);
    setLectureDoctorIds(course.lecture_doctor_ids ?? []);
    setLabDoctorIds(course.lab_doctor_ids ?? []);
    setPracticeDoctorIds(course.practice_doctor_ids ?? []);
    setErr(null);
    setModalOpen(true);
  }

  function toggleStaffId(
    setter: React.Dispatch<React.SetStateAction<number[]>>,
    doctorId: number,
  ) {
    setter((prev) =>
      prev.includes(doctorId) ? prev.filter((id) => id !== doctorId) : [...prev, doctorId],
    );
  }

  function setDeptTargetSemester(departmentId: number, semester: number | null) {
    setSelectedTargets((prev) => {
      const withoutDept = prev.filter((tg) => tg.department_id !== departmentId);
      if (semester === null) return withoutDept;
      return [...withoutDept, { department_id: departmentId, semester }];
    });
  }

  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const cleanCode = code.trim().toUpperCase();
    const cleanEn = nameEn.trim() || nameAr.trim();
    if (!cleanCode || !cleanEn) {
      setErr('Course code and name are required');
      return;
    }

    const parsedHours = creditHours.trim() ? Math.max(0, Number(creditHours) || 0) : 3;
    const parsedLec = Math.max(1, editing?.lecture_sessions_per_week ?? 1);
    const parsedLab = hasLab ? Math.max(1, editing?.lab_sessions_per_week ?? 1) : 0;
    const parsedPrac = hasPractice ? Math.max(1, editing?.practice_sessions_per_week ?? 1) : 0;
    setBusy(true);
    try {
      const { data: savedCourseId, error } = await supabase.rpc('admin_save_course', {
        p_course_id: editing ? editing.id : null,
        p_code: cleanCode,
        p_name: cleanEn,
        p_name_ar: nameAr.trim() || null,
        p_description: description.trim() || null,
        p_credit_hours: parsedHours,
        p_targets: selectedTargets,
        p_lecture_sessions_per_week: parsedLec,
        p_lab_sessions_per_week: parsedLab,
        p_practice_sessions_per_week: parsedPrac,
        p_required_lab_type: parsedLab > 0 ? 'computer' : null,
      });
      if (error) throw error;

      const targetCourseId = savedCourseId ?? editing?.id;
      if (targetCourseId) {
        const { error: delErr } = await supabase
          .from('course_doctors')
          .delete()
          .eq('course_id', targetCourseId);
        if (delErr) throw delErr;

        const staffRows: Array<{ course_id: number; doctor_id: number; session_type: string }> = [
          ...lectureDoctorIds.map((doctor_id) => ({
            course_id: targetCourseId,
            doctor_id,
            session_type: 'lecture',
          })),
          ...(hasLab
            ? labDoctorIds.map((doctor_id) => ({
                course_id: targetCourseId,
                doctor_id,
                session_type: 'lab',
              }))
            : []),
          ...(hasPractice
            ? practiceDoctorIds.map((doctor_id) => ({
                course_id: targetCourseId,
                doctor_id,
                session_type: 'practice',
              }))
            : []),
        ];

        if (staffRows.length > 0) {
          const { error: insErr } = await supabase.from('course_doctors').insert(staffRows);
          if (insErr) throw insErr;
        }
      }

      setModalOpen(false);
      invalidateCache('courses:');
      invalidateCache('doctors:');
      invalidateCache('overview:');
      await refreshNow();
    } catch (e2) {
      const msg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2
            ? String((e2 as { message: unknown }).message)
            : 'Failed to save course';
      setErr(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await supabase.from('courses').delete().eq('id', deleteTarget.id);
      setDeleteTarget(null);
      invalidateCache('courses:');
      invalidateCache('semesters:');
      invalidateCache('overview:');
      await refreshNow();
    } finally {
      setDeleteBusy(false);
    }
  }

  function formatCreditHours(hours: number) {
    if (!isRTL) return `${hours}h`;
    if (hours === 1) return 'ساعة واحدة';
    if (hours === 2) return 'ساعتان';
    if (hours >= 3 && hours <= 10) return `${hours} ساعات`;
    return `${hours} ساعة`;
  }

  function renderTargetBadges(targets: CourseTargetItem[]) {
    if (targets.length === 0) return <span className="text-xs text-[#5F5A54]">—</span>;
    const hasFilter = deptFilter !== 0 || semFilter !== 0;
  return (
      <div className="flex flex-wrap gap-1">
        {targets.map((tg) => {
          const dept = deptById.get(tg.department_id);
          const deptName = dept ? (isRTL ? dept.name_ar || dept.name_en : dept.name_en) : String(tg.department_id);
          const isMatched =
            hasFilter &&
            (!deptFilter || tg.department_id === deptFilter) &&
            (!semFilter || tg.semester === semFilter);
  return (
            <span
              key={`${tg.department_id}-${tg.semester}`}
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                isMatched
                  ? 'bg-[#E6F7EE] text-[#00A450] border-[#00A450]/30'
                  : 'bg-[#FDF3E4] text-[#8D5500] border-[#D08030]/20'
              }`}
            >
              {deptName} · {t('semesterLabel')} {tg.semester}
            </span>
          );
        })}
      </div>
    );
  }

  function renderDoctorBadges(doctorIds: number[]) {
    if (doctorIds.length === 0) return <span className="text-xs text-[#5F5A54]">—</span>;
  return (
      <div className="flex flex-wrap gap-1">
        {doctorIds.map((id) => {
          const doc = docById.get(id);
          if (!doc) return null;
          const label = doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name;
  return (
            <span
              key={id}
              className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]"
            >
              {label}
            </span>
          );
        })}
      </div>
    );
  }

  function renderPopoverStaffRow(label: string, ids: number[]) {
    const names = ids
      .map((id) => docById.get(id))
      .filter((d): d is DoctorRow => Boolean(d))
      .map((d) => (d.title ? `${d.title} ${d.full_name}` : d.full_name));

    return (
      <div className="flex items-start justify-between gap-2 text-[11px]">
        <span className="font-bold text-[#5F5A54] shrink-0">{label}:</span>
        {names.length > 0 ? (
          <span className="font-semibold text-[#1A1A1A] text-end">{names.join('، ')}</span>
        ) : (
          <span className="font-bold text-[#D08030]">{isRTL ? 'غير مسند' : 'Missing'}</span>
        )}
      </div>
    );
  }

  function renderActionButtons(c: CourseWithMeta) {
    const hasLabCourse = (c.lab_sessions_per_week ?? 0) > 0;
    const hasPracticeCourse = (c.practice_sessions_per_week ?? 0) > 0;
    const missingItems = [...getMissingStaffLabels(c)];
    if (c.targets.length === 0) {
      missingItems.push(isRTL ? 'فِرَق مستهدفة' : 'Target cohorts');
    }
    return (
      <div className="flex items-center justify-end gap-1.5">
        <InfoPopover title={t('departmentsSemestersLabel')} warning={missingItems.length > 0}>
          <div className="space-y-2.5">
            {missingItems.length > 0 && (
              <div className="rounded-lg bg-[#FDECEC] text-[#C62828] px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isRTL
                    ? `ينقصه: ${missingItems.join('، ')}`
                    : `Missing: ${missingItems.join(', ')}`}
                </span>
              </div>
            )}
            <p className="text-[11px] font-semibold text-[#5F5A54] flex items-center gap-1.5 flex-wrap">
              <span dir="ltr">{c.code}</span>
              {c.credit_hours != null && (
                <>
                  <span>·</span>
                  <span>{formatCreditHours(c.credit_hours)}</span>
                </>
              )}
            </p>
            {renderTargetBadges(c.targets)}
            <div className="pt-2 border-t border-[#E6DDD2] space-y-1">
              {renderPopoverStaffRow(isRTL ? 'المحاضرة' : 'Lecture', c.lecture_doctor_ids)}
              {hasLabCourse && renderPopoverStaffRow(isRTL ? 'المعمل' : 'Lab', c.lab_doctor_ids)}
              {hasPracticeCourse && renderPopoverStaffRow(isRTL ? 'التمارين' : 'Practice', c.practice_doctor_ids)}
            </div>
          </div>
        </InfoPopover>
        <ActionMenu
          items={[
            {
              label: t('editCourseBtn'),
              icon: Edit3,
              iconClassName: 'text-[#D08030]',
              onClick: () => openEditModal(c),
            },
            {
              label: t('deleteLabel'),
              icon: Trash2,
              iconClassName: 'text-[#C62828]',
              labelClassName: 'text-[#C62828]',
              onClick: () => setDeleteTarget(c),
            },
          ]}
        />
      </div>
    );
  }

  function renderStaffPicker(
    label: string,
    selectedIds: number[],
    setter: React.Dispatch<React.SetStateAction<number[]>>,
    preferRole: 'doctor' | 'teacher',
  ) {
    const activeStaff = doctors
      .filter((d) => d.is_active)
      .sort((a, b) => {
        const aMatch = (a.staff_role ?? 'doctor') === preferRole ? 0 : 1;
        const bMatch = (b.staff_role ?? 'doctor') === preferRole ? 0 : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return a.full_name.localeCompare(b.full_name);
      });

    return (
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="block text-xs font-bold text-[#5F5A54]">
            {label}
            {selectedIds.length > 0 && (
              <span className="ms-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#F6ECE4] text-[#C46339]">
                {selectedIds.length}
              </span>
            )}
          </label>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setter([])}
              className="text-[11px] font-bold text-[#C46339] hover:underline cursor-pointer"
            >
              {isRTL ? 'مسح' : 'Clear'}
            </button>
          )}
        </div>
        {activeStaff.length === 0 ? (
          <p className="text-xs text-[#5F5A54] bg-[#FAF7F2] border border-[#E6DDD2] rounded-xl px-3 py-2">
            {isRTL ? 'لا يوجد محاضرون أو معيدون نشطون.' : 'No active doctors or TAs found.'}
          </p>
        ) : (
          <div className="space-y-2">
            <select
              value=""
              disabled={activeStaff.every((d) => selectedIds.includes(d.id))}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (val) toggleStaffId(setter, val);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold text-[#1A1A1A] disabled:opacity-50"
            >
              <option value="">
                {activeStaff.every((d) => selectedIds.includes(d.id))
                  ? isRTL
                    ? 'تم اختيار جميع الأعضاء'
                    : 'All staff selected'
                  : preferRole === 'teacher'
                    ? isRTL
                      ? '+ اختر معيداً لإضافته...'
                      : '+ Select TA / instructor to add...'
                    : isRTL
                      ? '+ اختر أستاذاً لإضافته...'
                      : '+ Select doctor / instructor to add...'}
              </option>
              {activeStaff
                .filter((d) => !selectedIds.includes(d.id))
                .map((d) => {
                  const isTa = d.staff_role === 'teacher';
                  const name = d.title ? `${d.title} ${d.full_name}` : d.full_name;
                  const roleTag = isTa ? (isRTL ? 'معيد' : 'TA') : isRTL ? 'دكتور' : 'Dr';
                  return (
                    <option key={d.id} value={d.id}>
                      {name} ({roleTag})
                    </option>
                  );
                })}
            </select>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedIds.map((id) => {
                  const d = docById.get(id);
                  if (!d) return null;
                  const isTa = d.staff_role === 'teacher';
                  const name = d.title ? `${d.title} ${d.full_name}` : d.full_name;
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F6ECE4] border border-[#C46339]/30 text-xs font-bold text-[#1A1A1A]"
                    >
                      <span>{name}</span>
                      <span
                        className={`text-[10px] px-1 rounded ${
                          isTa ? 'bg-[#E3F2FD] text-[#1565C0]' : 'bg-white text-[#C46339]'
                        }`}
                      >
                        {isTa ? (isRTL ? 'معيد' : 'TA') : isRTL ? 'دكتور' : 'Dr'}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleStaffId(setter, id)}
                        className="text-[#C46339] hover:text-[#a84e28] cursor-pointer"
                        aria-label="Remove"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || deleteBusy} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('coursesAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('coursesAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {t('addCourseBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={BookOpen}
          iconClassName="bg-[#E6F7EE] text-[#00A450]"
          label={t('displayedCoursesStat')}
          value={stats.shownCount}
          loading={loading}
        />
        <StatCard
          icon={stats.missingStaff === 0 ? CheckCircle2 : AlertTriangle}
          iconClassName={
            stats.missingStaff === 0
              ? 'bg-[#E6F7EE] text-[#00A450]'
              : 'bg-[#FDF3E4] text-[#D08030]'
          }
          label={isRTL ? 'مقررات ينقصها كادر' : 'Missing Staff'}
          value={
            stats.missingStaff === 0 ? (
              <span className="text-[#00A450]">0</span>
            ) : (
              stats.missingStaff
            )
          }
          hint={
            onlyMissingStaff
              ? t('clearFilterBtn')
              : stats.missingStaff > 0
                ? t('clickToShowHint')
                : undefined
          }
          loading={loading}
          active={onlyMissingStaff}
          onClick={
            stats.missingStaff > 0 || onlyMissingStaff
              ? () => updateFilterParam('filter', onlyMissingStaff ? null : 'missing_staff')
              : undefined
          }
        />
        <StatCard
          icon={stats.noCohorts === 0 ? CheckCircle2 : AlertCircle}
          iconClassName={
            stats.noCohorts === 0
              ? 'bg-[#E6F7EE] text-[#00A450]'
              : 'bg-[#F6ECE4] text-[#C46339]'
          }
          label={t('unassignedCoursesStat')}
          value={
            stats.noCohorts === 0 ? (
              <span className="text-[#00A450]">0</span>
            ) : (
              stats.noCohorts
            )
          }
          hint={
            onlyNoCohorts
              ? t('clearFilterBtn')
              : stats.noCohorts > 0
                ? t('clickToShowHint')
                : undefined
          }
          loading={loading}
          active={onlyNoCohorts}
          className="col-span-2 sm:col-span-1"
          onClick={
            stats.noCohorts > 0 || onlyNoCohorts
              ? () => updateFilterParam('filter', onlyNoCohorts ? null : 'no_cohorts')
              : undefined
          }
        />
      </div>

      {(onlyMissingStaff || onlyNoCohorts) && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>
            {onlyMissingStaff
              ? isRTL
                ? 'مقررات ينقصها كادر (محاضرة / معمل / تمارين)'
                : 'Courses missing staff (Lecture / Lab / Practice)'
              : t('unassignedCoursesStat')}
          </span>
          <button
            type="button"
            onClick={() => updateFilterParam('filter', null)}
            className="underline cursor-pointer"
          >
            {t('clearFilterBtn')}
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-col lg:flex-row lg:items-end gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => updateFilterParam('q', e.target.value || null)}
            placeholder={t('searchCoursesPlaceholder')}
            className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
              {t('departmentLabel')}
            </label>
            <select
              value={deptFilter}
              onChange={(e) => updateFilterParam('dept', Number(e.target.value) ? e.target.value : null)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
            >
              <option value={0}>{t('allDepartments')}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {isRTL ? d.name_ar || d.name_en : d.name_en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
              {t('semesterLabel')}
            </label>
            <select
              value={semFilter}
              onChange={(e) => updateFilterParam('sem', Number(e.target.value) ? e.target.value : null)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
            >
              <option value={0}>{t('allSemesters')}</option>
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  {t('semesterLabel')} {s}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
              {isRTL ? 'الأستاذ / المعيد' : 'Doctor / TA'}
            </label>
            <select
              value={docFilter}
              onChange={(e) => updateFilterParam('doc', Number(e.target.value) ? e.target.value : null)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
            >
              <option value={0}>{isRTL ? 'الكل' : 'All Staff'}</option>
              {doctors
                .filter((d) => d.is_active)
                .sort((a, b) => a.full_name.localeCompare(b.full_name))
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title ? `${d.title} ${d.full_name}` : d.full_name}
                  </option>
                ))}
            </select>
          </div>
        </div>
      </div>

      <table className="w-full text-sm border-separate border-spacing-0">
        <thead className="bg-[#C46339] text-xs font-extrabold text-white">
          <tr>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-start">{t('courseLabel')}</th>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden md:table-cell px-4 py-3 text-start">{t('assignedDoctorsLabel')}</th>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-end">{t('actionsColHeader')}</th>
          </tr>
        </thead>
        <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
            {loading ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center">
                  <LoadingSpinner size="md" label={t('loadingData')} />
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
                  {t('noCoursesFound')}
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-[#FAF7F2]/60">
                  <td className="px-3 sm:px-4 py-3.5">
                    <p className="font-bold text-[#1A1A1A] truncate">
                      {isRTL ? c.name_ar || c.name : c.name}
                    </p>
                  </td>
                  <td className="hidden md:table-cell px-4 py-3.5">{renderDoctorBadges(c.doctor_ids)}</td>
                  <td className="px-3 sm:px-4 py-3.5 text-end">{renderActionButtons(c)}</td>
                </tr>
              ))
            )}
        </tbody>
      </table>

      {/* Add / Edit Course Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveCourse}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-2xl lg:max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editing ? t('editCourseBtn') : t('addCourseBtn')}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3.5 py-2.5">
                  {err}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-6 items-start">
                <div className="space-y-3">

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {t('courseCodeLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="IT425"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {t('creditHoursLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={12}
                    dir="ltr"
                    value={creditHours}
                    onChange={(e) => setCreditHours(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {t('courseNameArLabel')}
                  </label>
                  <input
                    type="text"
                    value={nameAr}
                    onChange={(e) => setNameAr(e.target.value)}
                    placeholder="مثال: الحوسبة السحابية"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {t('courseNameEnLabel')}
                  </label>
                  <input
                    type="text"
                    required={!nameAr.trim()}
                    dir="ltr"
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    placeholder="e.g. Cloud Computing"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1.5">
                  {isRTL ? 'نوع الحصص الإضافية' : 'Course Components'}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setHasLab((v) => !v)}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      hasLab
                        ? 'bg-[#F6ECE4] border-[#C46339] text-[#C46339]'
                        : 'bg-white border-[#E6DDD2] text-[#5F5A54] hover:border-[#C46339]/50'
                    }`}
                  >
                    <span>{isRTL ? 'يحتوي على معمل (Lab)' : 'Has Lab'}</span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-extrabold ${
                        hasLab ? 'bg-[#C46339] text-white' : 'bg-[#FAF7F2] border border-[#E6DDD2] text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasPractice((v) => !v)}
                    className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      hasPractice
                        ? 'bg-[#F6ECE4] border-[#C46339] text-[#C46339]'
                        : 'bg-white border-[#E6DDD2] text-[#5F5A54] hover:border-[#C46339]/50'
                    }`}
                  >
                    <span>{isRTL ? 'يحتوي على تمارين (Practice)' : 'Has Practice'}</span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center text-[10px] font-extrabold ${
                        hasPractice ? 'bg-[#C46339] text-white' : 'bg-[#FAF7F2] border border-[#E6DDD2] text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-[#5F5A54]">
                    {isRTL ? 'الفِرَق المستهدفة (الأقسام والفصول)' : 'Target Cohorts (Departments & Semesters)'}
                    {selectedTargets.length > 0 && (
                      <span className="ms-1.5 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#F6ECE4] text-[#C46339]">
                        {selectedTargets.length}
                      </span>
                    )}
                  </label>
                  {selectedTargets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTargets([])}
                      className="text-[11px] font-bold text-[#C46339] hover:underline cursor-pointer"
                    >
                      {isRTL ? 'مسح الكل' : 'Clear'}
                    </button>
                  )}
                </div>

                {departments.length === 0 || cohorts.length === 0 ? (
                  <p className="text-xs text-[#5F5A54] bg-[#FAF7F2] border border-[#E6DDD2] rounded-xl px-3 py-2.5">
                    {isRTL
                      ? 'لا توجد فِرَق مضافة بعد. أضف الأقسام والفِرَق أولاً.'
                      : 'No cohorts found yet. Create departments and cohorts first.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                    {departments.map((dept) => {
                      const deptCohorts = cohortsByDept.get(dept.id) ?? [];
                      const selectedSem =
                        selectedTargets.find((tg) => tg.department_id === dept.id)?.semester ?? '';
                      return (
                        <div key={dept.id} className="flex items-center gap-2 min-w-0">
                          <span
                            dir="ltr"
                            title={isRTL ? dept.name_ar || dept.name_en : dept.name_en}
                            className="text-xs font-extrabold text-[#1A1A1A] shrink-0 w-10 truncate"
                          >
                            {dept.code}
                          </span>
                          <select
                            value={selectedSem}
                            disabled={deptCohorts.length === 0}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDeptTargetSemester(dept.id, val ? Number(val) : null);
                            }}
                            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-[#E6DDD2] bg-white text-xs font-bold text-[#1A1A1A] disabled:opacity-50"
                          >
                            <option value="">
                              {deptCohorts.length === 0
                                ? isRTL
                                  ? 'لا توجد فِرَق'
                                  : 'No cohorts'
                                : isRTL
                                  ? 'غير مسند'
                                  : 'Not assigned'}
                            </option>
                            {deptCohorts.map((ch) => (
                              <option key={ch.id} value={ch.semester}>
                                {isRTL ? `الفصل ${ch.semester}` : `Semester ${ch.semester}`}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
                </div>

                <div className="space-y-4 lg:border-s lg:border-[#E6DDD2] lg:ps-6">
              {renderStaffPicker(
                isRTL ? 'أساتذة المحاضرة (اختيار متعدد)' : 'Lecture Doctor(s) (Multi-select)',
                lectureDoctorIds,
                setLectureDoctorIds,
                'doctor',
              )}

              {hasLab &&
                renderStaffPicker(
                  isRTL ? 'مشرفو / معيدو المعمل (اختيار متعدد)' : 'Lab TA / Instructor(s) (Multi-select)',
                  labDoctorIds,
                  setLabDoctorIds,
                  'teacher',
                )}

              {hasPractice &&
                renderStaffPicker(
                  isRTL ? 'معيدو التمارين (اختيار متعدد)' : 'Practice TA / Instructor(s) (Multi-select)',
                  practiceDoctorIds,
                  setPracticeDoctorIds,
                  'teacher',
                )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {busy ? t('saving') : t('saveCourseBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Course Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#C62828] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F87171]" />
                <h3 className="font-extrabold text-base">{t('deleteCourseTitle')}</h3>
              </div>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-2.5">
              <p className="text-sm font-bold text-[#1A1A1A]">{t('deleteCourseConfirm')}</p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A]">
                {isRTL ? deleteTarget.name_ar || deleteTarget.name : deleteTarget.name} ({deleteTarget.code})
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <DelayedConfirmButton
                delaySeconds={3}
                busy={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] hover:bg-[#a91f1f] text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {deleteBusy ? t('deletingLabel') : t('deleteLabel')}
              </DelayedConfirmButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
