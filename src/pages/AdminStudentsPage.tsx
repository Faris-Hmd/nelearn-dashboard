import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  Edit3,
  GraduationCap,
  KeyRound,
  Layers,
  Loader2,
  Power,
  Search,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { CopyBadge } from '../components/CopyBadge';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { MoveCohortModal } from '../components/MoveCohortModal';
import { StatCard } from '../components/StatCard';
import { StatusDotTooltip } from '../components/StatusDotTooltip';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { DepartmentRow, StudentAdminRow } from '../lib/types';

const ADMIN_STUDENTS_TABLES = [{ table: 'students' }, { table: 'cohort_subgroups' }];
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface StudentsCachePayload {
  students: StudentAdminRow[];
  departments: DepartmentRow[];
  subgroupCodeById: Map<number, string>;
  deptBuckets: Array<{ semester: number; entry_year: number; student_count: number }>;
  overallCount: number | null;
  deptCount: number | null;
}

export const AdminStudentsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();

  // Filters (scoped to one department at a time, synced with URL)
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const semFilter = searchParams.get('sem') ?? 'all';
  const yearFilter = searchParams.get('year') ?? 'all';
  const groupFilter = searchParams.get('group') ?? 'all';
  const deptFilter = Number(searchParams.get('dept')) || 1;
  const isGlobalSearch = search.trim().length > 0;

  // Cache per department (or per global search query) so switching sem/year/group is 0ms instant
  const cacheKey = isGlobalSearch ? `students:q=${search.trim()}` : `students:dept=${deptFilter}`;
  const initialCache = useMemo(() => getCached<StudentsCachePayload>(cacheKey), []);

  const [students, setStudents] = useState<StudentAdminRow[]>(() => initialCache?.data.students ?? []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [subgroupCodeById, setSubgroupCodeById] = useState<Map<number, string>>(
    () => initialCache?.data.subgroupCodeById ?? new Map(),
  );
  const [deptBuckets, setDeptBuckets] = useState<
    Array<{ semester: number; entry_year: number; student_count: number }>
  >(() => initialCache?.data.deptBuckets ?? []);
  const [overallCount, setOverallCount] = useState<number | null>(() => initialCache?.data.overallCount ?? null);
  const [deptCount, setDeptCount] = useState<number | null>(() => initialCache?.data.deptCount ?? null);

  const [searchInput, setSearchInput] = useState(search);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    setCollapsedGroups(new Set());
  }, [deptFilter, semFilter, yearFilter, groupFilter, search]);

  const toggleGroupCollapsed = useCallback((key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const updateFilterParam = useCallback(
    (key: string, value: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!value) next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search.trim()) return;
    const timer = window.setTimeout(() => {
      updateFilterParam('q', trimmed || null);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, updateFilterParam]);

  const isDebouncingSearch = searchInput.trim() !== search.trim();

  const applyStudentCohortFilter = useCallback(
    (s: StudentAdminRow) => {
      setSearchInput('');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('q');
          next.set('dept', String(s.department_id));
          next.set('sem', String(s.semester));
          if (s.entry_year) next.set('year', String(s.entry_year));
          else next.delete('year');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Add / Edit Student Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudentAdminRow | null>(null);
  const [studentId, setStudentId] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentDeptId, setStudentDeptId] = useState<number>(1);
  const [studentSemester, setStudentSemester] = useState<number>(1);
  const [entryYear, setEntryYear] = useState<number>(new Date().getFullYear());
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Reset Password Modal
  const [pwTarget, setPwTarget] = useState<StudentAdminRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [pwErr, setPwErr] = useState<string | null>(null);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<StudentAdminRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveSuccessMsg, setMoveSuccessMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const cached = getCached<StudentsCachePayload>(cacheKey);
    if (cached?.fresh) {
      setStudents(cached.data.students);
      setDepartments(cached.data.departments);
      setSubgroupCodeById(cached.data.subgroupCodeById);
      setDeptBuckets(cached.data.deptBuckets);
      setOverallCount(cached.data.overallCount);
      setDeptCount(cached.data.deptCount);
      return;
    }

    const trimmedSearch = search.trim();
    let studentQuery = supabase
      .from('students')
      .select('student_id, auth_user_id, full_name, department_id, semester, entry_year, subgroup_id, google_email, status, created_at')
      .neq('status', 'graduated')
      .order('student_id');

    if (trimmedSearch.length > 0) {
      const safeQ = trimmedSearch.replace(/[,()%]/g, ' ').trim();
      studentQuery = studentQuery
        .or(`full_name.ilike.%${safeQ}%,student_id.ilike.%${safeQ}%,google_email.ilike.%${safeQ}%`)
        .limit(100);
    } else {
      studentQuery = studentQuery.eq('department_id', deptFilter);
    }

    const [sRes, dRes, sgRes, yearsRes, overallRes] = await Promise.all([
      studentQuery,
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.from('cohort_subgroups').select('id, code'),
      supabase.rpc('get_cohort_entry_year_counts', { p_department_id: deptFilter }),
      supabase.from('students').select('student_id', { count: 'exact', head: true }).neq('status', 'graduated'),
    ]);

    const nextStudents = (sRes.data ?? []) as StudentAdminRow[];
    const nextSgMap = new Map<number, string>();
    for (const r of (sgRes.data ?? []) as Array<{ id: number; code: string }>) {
      nextSgMap.set(r.id, r.code);
    }
    const nextBuckets = (
      (yearsRes.data ?? []) as Array<{
        semester: number;
        entry_year: number | null;
        student_count: number;
      }>
    )
      .filter((r) => typeof r.entry_year === 'number' && r.entry_year > 0 && r.student_count > 0)
      .map((r) => ({
        semester: r.semester,
        entry_year: r.entry_year as number,
        student_count: r.student_count,
      }));
    const nextOverall = overallRes.count ?? overallCount;
    const nextDeptCount =
      trimmedSearch.length === 0
        ? nextStudents.length
        : nextBuckets.reduce((sum, b) => sum + b.student_count, 0);
    const nextDepts = (dRes.data ?? []) as DepartmentRow[];

    setStudents(nextStudents);
    setSubgroupCodeById(nextSgMap);
    setDeptBuckets(nextBuckets);
    if (overallRes.count != null) setOverallCount(overallRes.count);
    setDeptCount(nextDeptCount);
    if (dRes.data) {
      setDepartments(nextDepts);
      if (nextDepts.length > 0 && !nextDepts.some((d) => d.id === deptFilter)) {
        updateFilterParam('dept', String(nextDepts[0].id));
      }
    }

    setCached<StudentsCachePayload>(cacheKey, {
      students: nextStudents,
      departments: nextDepts,
      subgroupCodeById: nextSgMap,
      deptBuckets: nextBuckets,
      overallCount: nextOverall,
      deptCount: nextDeptCount,
    });
  }, [cacheKey, deptFilter, search, overallCount, updateFilterParam]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-students-live',
    tables: ADMIN_STUDENTS_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('students:'),
    enabled: roleInfo?.role === 'admin',
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const didMountFiltersRef = useRef(false);
  useEffect(() => {
    if (!didMountFiltersRef.current) {
      didMountFiltersRef.current = true;
      return;
    }
    if (roleInfo?.role !== 'admin') return;
    const cached = getCached<StudentsCachePayload>(cacheKey);
    if (cached) {
      setStudents(cached.data.students);
      setDepartments(cached.data.departments);
      setSubgroupCodeById(cached.data.subgroupCodeById);
      setDeptBuckets(cached.data.deptBuckets);
      setOverallCount(cached.data.overallCount);
      setDeptCount(cached.data.deptCount);
      if (cached.fresh) return;
    }
    void refreshNow();
  }, [cacheKey, roleInfo?.role, refreshNow]);

  const deptById = useMemo(() => {
    const m = new Map<number, DepartmentRow>();
    for (const d of departments) m.set(d.id, d);
    return m;
  }, [departments]);

  const availableSemesters = useMemo(() => {
    const set = new Set<number>();
    for (const b of deptBuckets) {
      set.add(b.semester);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [deptBuckets]);

  const availableYears = useMemo(() => {
    if (semFilter === 'all') return [];
    const selectedSem = Number(semFilter);
    const set = new Set<number>();
    for (const b of deptBuckets) {
      if (b.semester !== selectedSem) continue;
      set.add(b.entry_year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [deptBuckets, semFilter]);

  const isFetching = loading && students.length === 0;
  const isYearAutoLocked = !isGlobalSearch && semFilter !== 'all' && availableYears.length === 1;
  const isYearDisabled = isFetching || semFilter === 'all' || availableYears.length <= 1;

  const studentsMatchingSemYear = useMemo(() => {
    if (isGlobalSearch) return students;
    const selectedSem = semFilter !== 'all' ? Number(semFilter) : null;
    const selectedYear = yearFilter !== 'all' ? Number(yearFilter) : null;
    if (!selectedSem && !selectedYear) return students;
    return students.filter((s) => {
      if (selectedSem && s.semester !== selectedSem) return false;
      if (selectedYear && s.entry_year !== selectedYear) return false;
      return true;
    });
  }, [students, isGlobalSearch, semFilter, yearFilter]);

  const availableGroups = useMemo(() => {
    const set = new Set<string>();
    for (const s of studentsMatchingSemYear) {
      const code = s.subgroup_id ? subgroupCodeById.get(s.subgroup_id) : null;
      if (code) set.add(code);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [studentsMatchingSemYear, subgroupCodeById]);

  const isGroupAutoLocked =
    !isGlobalSearch && (semFilter !== 'all' || yearFilter !== 'all') && availableGroups.length === 1;

  // Keep group URL param self-aware when dept/sem/year changes
  useEffect(() => {
    if (loading || refreshing || isGlobalSearch) return;
    if (isGroupAutoLocked) {
      const onlyGroup = availableGroups[0];
      if (groupFilter !== onlyGroup) {
        updateFilterParam('group', onlyGroup);
      }
      return;
    }
    if (groupFilter !== 'all' && availableGroups.length > 0 && !availableGroups.includes(groupFilter)) {
      updateFilterParam('group', null);
    }
  }, [loading, refreshing, isGlobalSearch, isGroupAutoLocked, availableGroups, groupFilter, updateFilterParam]);

  const filtered = useMemo(() => {
    if (isGlobalSearch || groupFilter === 'all') return studentsMatchingSemYear;
    return studentsMatchingSemYear.filter(
      (s) => (s.subgroup_id ? subgroupCodeById.get(s.subgroup_id) : null) === groupFilter,
    );
  }, [studentsMatchingSemYear, isGlobalSearch, groupFilter, subgroupCodeById]);

  const groupedStudents = useMemo(() => {
    const map = new Map<string, { departmentId: number; semester: number; items: StudentAdminRow[] }>();
    if (!isGlobalSearch && semFilter === 'all' && yearFilter === 'all' && groupFilter === 'all') {
      for (const sem of SEMESTERS) {
        map.set(`${sem}`, { departmentId: deptFilter, semester: sem, items: [] });
      }
    }
    for (const s of filtered) {
      const key = isGlobalSearch ? `${s.department_id}:${s.semester}` : `${s.semester}`;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(s);
      } else {
        map.set(key, { departmentId: s.department_id, semester: s.semester, items: [s] });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.semester !== b.semester) return a.semester - b.semester;
      return a.departmentId - b.departmentId;
    });
  }, [filtered, isGlobalSearch, semFilter, yearFilter, groupFilter, deptFilter]);

  // Keep entry year URL param synced to the selected semester (auto-locked when 1 year, cleared when all semesters)
  useEffect(() => {
    if (deptBuckets.length === 0 || isGlobalSearch) return;
    if (semFilter === 'all') {
      if (yearFilter !== 'all') updateFilterParam('year', null);
      return;
    }
    if (availableYears.length === 1) {
      const onlyYear = String(availableYears[0]);
      if (yearFilter !== onlyYear) updateFilterParam('year', onlyYear);
      return;
    }
    if (yearFilter !== 'all' && !availableYears.includes(Number(yearFilter))) {
      updateFilterParam('year', null);
    }
  }, [deptBuckets.length, isGlobalSearch, semFilter, yearFilter, availableYears, updateFilterParam]);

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
    setStudentId('');
    setFullName('');
    setStudentDeptId(deptFilter || departments[0]?.id || 1);
    setStudentSemester(semFilter !== 'all' ? Number(semFilter) : 1);
    setEntryYear(yearFilter !== 'all' ? Number(yearFilter) : new Date().getFullYear());
    setPassword('');
    setErr(null);
    setModalOpen(true);
  }

  function openEditModal(s: StudentAdminRow) {
    setEditing(s);
    setStudentId(s.student_id);
    setFullName(s.full_name);
    setStudentDeptId(s.department_id);
    setStudentSemester(s.semester);
    setEntryYear(s.entry_year);
    setPassword('');
    setErr(null);
    setModalOpen(true);
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const cleanId = studentId.trim();
    const cleanName = fullName.trim();
    if (!cleanId || !cleanName) {
      setErr('Student ID and full name are required');
      return;
    }

    setBusy(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from('students')
          .update({
            full_name: cleanName,
            department_id: studentDeptId,
            semester: studentSemester,
            entry_year: entryYear,
          })
          .eq('student_id', editing.student_id);
        if (error) throw error;
      } else {
        if (password.length < 6) {
          setErr('Password must be at least 6 characters');
          setBusy(false);
          return;
        }
        const res = await callEdgeFunction<{
          created: Array<{ student_id: string }>;
          errors: Array<{ student_id: string; error: string }>;
        }>('create-students', {
          action: 'create',
          student_id: cleanId,
          full_name: cleanName,
          department_id: studentDeptId,
          semester: studentSemester,
          entry_year: entryYear,
          password,
        });
        if (res.errors?.length) {
          throw new Error(res.errors[0].error);
        }
      }
      setModalOpen(false);
      invalidateCache('students:');
      invalidateCache('cohorts:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save student');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(s: StudentAdminRow) {
    setTogglingId(s.student_id);
    try {
      const nextStatus = s.status === 'active' ? 'inactive' : 'active';
      await supabase
        .from('students')
        .update({ status: nextStatus })
        .eq('student_id', s.student_id);
      invalidateCache('students:');
      invalidateCache('cohorts:');
      await refreshNow();
    } finally {
      setTogglingId(null);
    }
  }

  async function handleResetPw(e: React.FormEvent) {
    e.preventDefault();
    if (!pwTarget) return;
    setPwErr(null);
    setBusy(true);
    try {
      await callEdgeFunction('create-students', {
        action: 'reset_password',
        student_id: pwTarget.student_id,
        new_password: newPw,
      });
      setPwTarget(null);
      setNewPw('');
    } catch (e2) {
      setPwErr(e2 instanceof Error ? e2.message : 'Failed to reset password');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await callEdgeFunction('create-students', {
        action: 'delete',
        student_id: deleteTarget.student_id,
      });
      setDeleteTarget(null);
      invalidateCache('students:');
      invalidateCache('cohorts:');
      await refreshNow();
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderActionButtons(s: StudentAdminRow) {
    const isActive = s.status === 'active';
    const dept = deptById.get(s.department_id);
    const deptName = dept ? (isRTL ? dept.name_ar || dept.name_en : dept.name_en) : String(s.department_id);
    return (
      <div className="flex items-center justify-end gap-1.5">
        <InfoPopover title={isRTL ? 'القسم والفصل' : 'Department & Semester'}>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#5F5A54]">{t('departmentLabel')}</span>
              <span className="font-bold text-[#1A1A1A] text-end">
                {deptName}
                {dept?.code ? (
                  <span className="text-[10px] text-[#5F5A54] ms-1" dir="ltr">
                    ({dept.code})
                  </span>
                ) : null}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#5F5A54]">{t('semesterLabel')}</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#8D5500]">
                {t('semesterLabel')} {s.semester}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#5F5A54]">{t('entryYearLabel')}</span>
              <span className="font-bold text-[#1A1A1A]" dir="ltr">
                {s.entry_year}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#5F5A54]">{isRTL ? 'المجموعة' : 'Group'}</span>
              {s.subgroup_id && subgroupCodeById.get(s.subgroup_id) ? (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#E3F2FD] text-[#1565C0]">
                  {subgroupCodeById.get(s.subgroup_id)}
                </span>
              ) : (
                <span className="text-[#5F5A54]">—</span>
              )}
            </div>
            {isGlobalSearch && (
              <button
                type="button"
                onClick={() => applyStudentCohortFilter(s)}
                className="w-full mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#F6ECE4] hover:bg-[#ecd8c8] text-[#C46339] text-[11px] font-extrabold cursor-pointer transition-colors"
              >
                {isRTL ? 'تطبيق فلتر فرقة هذا الطالب' : "Filter by this student's cohort"}
              </button>
            )}
          </div>
        </InfoPopover>
        <ActionMenu
          items={[
            {
              label: t('editStudentBtn'),
              icon: Edit3,
              iconClassName: 'text-[#D08030]',
              onClick: () => openEditModal(s),
            },
            {
              label: t('resetPasswordBtn'),
              icon: KeyRound,
              iconClassName: 'text-[#5F5A54]',
              onClick: () => {
                setPwTarget(s);
                setNewPw('');
                setPwErr(null);
              },
            },
            {
              label: isActive ? t('disableAccountBtn') : t('enableAccountBtn'),
              icon: Power,
              iconClassName: isActive ? 'text-[#C62828]' : 'text-[#00A450]',
              labelClassName: isActive ? 'text-[#C62828]' : 'text-[#00A450]',
              disabled: togglingId === s.student_id,
              onClick: () => void handleToggleStatus(s),
            },
            {
              label: t('deleteLabel'),
              icon: Trash2,
              iconClassName: 'text-[#C62828]',
              labelClassName: 'text-[#C62828]',
              onClick: () => setDeleteTarget(s),
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || deleteBusy || togglingId !== null} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('studentsAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('studentsAdminSub')}</p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMoveSuccessMsg(null);
              setMoveModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white hover:bg-[#F6ECE4] hover:text-[#C46339] text-[#1A1A1A] text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap transition-colors"
          >
            <ArrowRightLeft className="w-4 h-4" />
            <span className="hidden sm:inline">{isRTL ? 'نقل فرقة' : 'Move Cohort'}</span>
          </button>
          <button
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            {t('addStudentBtn')}
          </button>
        </div>
      </div>

      {moveSuccessMsg && (
        <div className="rounded-xl bg-[#E6F7EE] border border-[#00A450]/20 text-[#00A450] text-xs font-bold px-4 py-3 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {moveSuccessMsg}
          </span>
          <button type="button" onClick={() => setMoveSuccessMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={GraduationCap}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={t('overallStudentsStat')}
          value={overallCount ?? '—'}
          loading={loading && overallCount === null}
        />
        <StatCard
          icon={Users}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={(() => {
            const d = deptById.get(deptFilter);
            return d ? (isRTL ? d.name_ar || d.code : d.name_en) : t('deptStudentsStat');
          })()}
          value={deptCount ?? '—'}
          loading={loading && deptCount === null}
        />
        <StatCard
          icon={Layers}
          iconClassName="bg-[#E6F7EE] text-[#00A450]"
          label={(() => {
            const parts: string[] = [];
            if (semFilter !== 'all') parts.push(`${t('semesterLabel')} ${semFilter}`);
            if (yearFilter !== 'all') parts.push(yearFilter);
            if (groupFilter !== 'all') parts.push(groupFilter);
            return parts.length > 0 ? parts.join(' · ') : isRTL ? 'الفصل المحدد' : 'Selected Cohort';
          })()}
          value={
            semFilter !== 'all' || yearFilter !== 'all' || groupFilter !== 'all'
              ? filtered.length
              : (deptCount ?? '—')
          }
          loading={loading && deptCount === null}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-end gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('searchStudentsPlaceholder')}
              className="w-full ps-9 pe-9 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm"
            />
            {isDebouncingSearch ? (
              <Loader2 className="w-4 h-4 text-[#C46339] animate-spin absolute top-1/2 -translate-y-1/2 end-3" />
            ) : searchInput ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  updateFilterParam('q', null);
                }}
                aria-label={isRTL ? 'مسح البحث' : 'Clear search'}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1 rounded-md text-[#5F5A54] hover:text-[#1A1A1A] hover:bg-[#E6DDD2]/50 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>
          <div className={`grid grid-cols-2 sm:grid-cols-4 lg:flex gap-2.5 transition-opacity ${isGlobalSearch ? 'opacity-60' : ''}`}>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                {t('departmentLabel')}
              </label>
              <select
                value={deptFilter}
                disabled={isFetching}
                onChange={(e) => {
                  setSearchInput('');
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.set('dept', e.target.value);
                      next.delete('sem');
                      next.delete('year');
                      next.delete('group');
                      next.delete('q');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
              >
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
                disabled={isFetching}
                onChange={(e) => {
                  const nextSem = e.target.value;
                  setSearchInput('');
                  if (nextSem === 'all') {
                    setSearchParams(
                      (prev) => {
                        const next = new URLSearchParams(prev);
                        next.delete('sem');
                        next.delete('year');
                        next.delete('group');
                        next.delete('q');
                        return next;
                      },
                      { replace: true },
                    );
                    return;
                  }
                  const yearsForSem = Array.from(
                    new Set(deptBuckets.filter((b) => b.semester === Number(nextSem)).map((b) => b.entry_year)),
                  );
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      next.set('sem', nextSem);
                      if (yearsForSem.length === 1) {
                        next.set('year', String(yearsForSem[0]));
                      } else {
                        const curYear = next.get('year');
                        if (curYear && !yearsForSem.includes(Number(curYear))) {
                          next.delete('year');
                        }
                      }
                      next.delete('q');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold disabled:opacity-60"
              >
                <option value="all">{isRTL ? 'جميع الفصول' : 'All Semesters'}</option>
                {availableSemesters.map((s) => (
                  <option key={s} value={String(s)}>
                    {t('semesterLabel')} {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                {t('entryYearLabel')}
              </label>
              <select
                value={isYearAutoLocked ? String(availableYears[0]) : semFilter === 'all' ? 'all' : yearFilter}
                disabled={isYearDisabled}
                onChange={(e) => {
                  const nextYear = e.target.value;
                  setSearchInput('');
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (nextYear === 'all') next.delete('year');
                      else next.set('year', nextYear);
                      next.delete('q');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold disabled:opacity-60"
              >
                {!isYearAutoLocked && <option value="all">{t('allYears')}</option>}
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                {isRTL ? 'المجموعة' : 'Group'}
              </label>
              <select
                value={isGroupAutoLocked ? availableGroups[0] : groupFilter}
                disabled={isFetching || isGroupAutoLocked || availableGroups.length === 0}
                onChange={(e) => {
                  const nextGroup = e.target.value;
                  setSearchInput('');
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (nextGroup === 'all') next.delete('group');
                      else next.set('group', nextGroup);
                      next.delete('q');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
              >
                {!isGroupAutoLocked && (
                  <option value="all">{isRTL ? 'جميع المجموعات' : 'All Groups'}</option>
                )}
                {availableGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {isGlobalSearch && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FDF3E4] border border-[#D08030]/25 text-xs font-bold text-[#8D5500]">
            <span>
              {isRTL
                ? `البحث بالاسم أو الرقم الجامعي يشمل جميع الأقسام والفصول (${filtered.length} نتيجة)`
                : `Searching by name or ID across all departments & semesters (${filtered.length} results)`}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                updateFilterParam('q', null);
              }}
              className="underline font-extrabold cursor-pointer"
            >
              {isRTL ? 'العودة للفلاتر' : 'Back to filters'}
            </button>
          </div>
        )}
      </div>

      <table className="w-full text-sm border-separate border-spacing-0">
        <thead className="bg-[#C46339] text-xs font-extrabold text-white">
          <tr>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-3 sm:px-4 text-start">{t('fullNameLabel')}</th>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-2 sm:px-4 text-start">{t('studentIdLabel')}</th>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-3 sm:px-4 text-end">{t('actionsColHeader')}</th>
          </tr>
        </thead>
        <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
            {loading && students.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center">
                  <LoadingSpinner size="md" label={t('loadingData')} />
                </td>
              </tr>
            ) : groupedStudents.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
                  {t('noStudentsFound')}
                </td>
              </tr>
            ) : (
              groupedStudents.map((group, groupIdx) => {
                const isMutedGroup = groupIdx % 2 === 1;
                const dept = deptById.get(group.departmentId);
                const deptLabel = dept
                  ? isRTL
                    ? dept.name_ar || dept.name_en
                    : dept.name_en
                  : String(group.departmentId);
                const groupTitle = isGlobalSearch
                  ? `${deptLabel} · ${t('semesterLabel')} ${group.semester}`
                  : `${t('semesterLabel')} ${group.semester}`;

                const groupKey = `${group.departmentId}:${group.semester}`;
                const hasItems = group.items.length > 0;
                const isCollapsed = hasItems && collapsedGroups.has(groupKey);

                const yearMap = new Map<number, StudentAdminRow[]>();
                for (const s of group.items) {
                  const y = s.entry_year ?? 0;
                  const arr = yearMap.get(y) ?? [];
                  arr.push(s);
                  yearMap.set(y, arr);
                }
                const yearSubgroups = Array.from(yearMap.entries())
                  .map(([year, items]) => ({ year, items }))
                  .sort((a, b) => b.year - a.year);
                const hasMultiYears = yearSubgroups.length > 1;

                const groupBySubgroup = (items: StudentAdminRow[]) => {
                  const sgMap = new Map<string, StudentAdminRow[]>();
                  for (const s of items) {
                    const code = (s.subgroup_id && subgroupCodeById.get(s.subgroup_id)) || '—';
                    const arr = sgMap.get(code) ?? [];
                    arr.push(s);
                    sgMap.set(code, arr);
                  }
                  return Array.from(sgMap.entries())
                    .map(([code, list]) => ({ code, items: list }))
                    .sort((a, b) => {
                      if (a.code === '—') return 1;
                      if (b.code === '—') return -1;
                      return a.code.localeCompare(b.code, undefined, { numeric: true });
                    });
                };

                const renderStudentRow = (s: StudentAdminRow) => {
                  const isGraduated = s.status === 'graduated';
                  const isInactive = !isGraduated && s.status !== 'active';
                  const isUnlinked = !isGraduated && !s.auth_user_id;
                  const isUnverified = isUnlinked || isInactive;
                  const statusTitle = isInactive
                    ? isRTL ? 'الحساب معطّل' : 'Account Disabled'
                    : isRTL ? 'حساب غير مفعّل' : 'Account Not Linked';
                  const statusMessage =
                    isInactive && isUnlinked
                      ? isRTL
                        ? 'حساب هذا الطالب معطّل ولم يتم ربطه بحساب تسجيل دخول بعد.'
                        : 'This student account is disabled and not linked to a login account yet.'
                      : isInactive
                        ? isRTL
                          ? 'حساب هذا الطالب معطّل حالياً ولا يمكنه تسجيل الدخول.'
                          : 'This student account is currently disabled and cannot sign in.'
                        : isRTL
                          ? 'لم يتم ربط هذا الطالب بحساب تسجيل دخول بعد.'
                          : 'This student does not have a linked login account yet.';
                  return (
                    <tr
                      key={s.student_id}
                      className={`${isMutedGroup ? 'bg-[#FAF7F2]/60 hover:bg-[#F6EFE6]/80' : 'bg-white hover:bg-[#FAF7F2]/60'} transition-colors`}
                    >
                      <td className="px-3 sm:px-4 py-3 font-bold text-[#1A1A1A] max-w-[180px] sm:max-w-none">
                        <div className="flex items-center gap-2 min-w-0">
                          {isUnverified && (
                            <StatusDotTooltip title={statusTitle} message={statusMessage} />
                          )}
                          <span className="truncate">{s.full_name}</span>
                          {isGraduated && (
                            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#E6F7EE] text-[#00A450] shrink-0">
                              {isRTL ? 'خريج' : 'Graduated'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 sm:px-4 py-3">
                        <CopyBadge value={s.student_id} />
                      </td>
                      <td className="px-3 sm:px-4 py-3 text-end">{renderActionButtons(s)}</td>
                    </tr>
                  );
                };

                const renderSubgroupBlocks = (items: StudentAdminRow[], parentKey: string, nestedUnderYear: boolean) => {
                  const sgBlocks = groupBySubgroup(items);
                  if (sgBlocks.length <= 1) {
                    return items.map(renderStudentRow);
                  }
                  return sgBlocks.map((sg) => {
                    const sgKey = `${parentKey}:sg:${sg.code}`;
                    const isSgCollapsed = collapsedGroups.has(sgKey);
                    return (
                      <React.Fragment key={sgKey}>
                        <tr
                          onClick={() => toggleGroupCollapsed(sgKey)}
                          className="cursor-pointer group"
                        >
                          <td
                            colSpan={3}
                            className={`sticky ${
                              nestedUnderYear
                                ? 'top-[166px]'
                                : 'top-[136px]'
                            } z-[14] h-[30px] bg-[#E8F3FC] group-hover:bg-[#DCEBFA] transition-colors ${
                              nestedUnderYear ? 'ps-11 sm:ps-14' : 'ps-7 sm:ps-9'
                            } pe-3 sm:pe-4`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#1565C0]">
                                <ChevronDown
                                  className={`w-3 h-3 text-[#1565C0] transition-transform ${
                                    isSgCollapsed ? (isRTL ? 'rotate-90' : '-rotate-90') : ''
                                  }`}
                                />
                                {isRTL ? 'المجموعة' : 'Group'} <span dir="ltr">{sg.code}</span>
                              </span>
                              <span className="text-[11px] font-bold text-[#1565C0]/80">
                                {sg.items.length} {isRTL ? 'طالب' : 'students'}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {!isSgCollapsed && sg.items.map(renderStudentRow)}
                      </React.Fragment>
                    );
                  });
                };

                const singleSemSubgroups = !hasMultiYears ? groupBySubgroup(group.items) : [];

                return (
                  <React.Fragment key={groupKey}>
                    <tr
                      onClick={() => hasItems && toggleGroupCollapsed(groupKey)}
                      className={hasItems ? 'cursor-pointer group' : ''}
                    >
                      <td
                        colSpan={3}
                        className={`sticky top-[102px] z-[18] h-[34px] px-3 sm:px-4 transition-colors ${
                          hasItems
                            ? 'bg-[#F3EAE0] group-hover:bg-[#EAE0D2]'
                            : 'bg-[#F7F2EC] text-[#5F5A54]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-[#3B332B]">
                            {hasItems && (
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-[#5F5A54] transition-transform ${
                                  isCollapsed ? (isRTL ? 'rotate-90' : '-rotate-90') : ''
                                }`}
                              />
                            )}
                            {groupTitle}
                            {yearSubgroups.length === 1 && yearSubgroups[0].year > 0 && (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white/80 text-[#5F5A54] border border-[#E6DDD2]"
                                dir="ltr"
                              >
                                {yearSubgroups[0].year}
                              </span>
                            )}
                            {!hasMultiYears &&
                              singleSemSubgroups.length === 1 &&
                              singleSemSubgroups[0].code !== '—' && (
                                <span
                                  className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E3F2FD] text-[#1565C0] border border-[#1565C0]/20"
                                  dir="ltr"
                                >
                                  {singleSemSubgroups[0].code}
                                </span>
                              )}
                            {hasMultiYears && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-[#FFF4E0] text-[#8D5500] border border-[#D08030]/30">
                                {yearSubgroups.length} {isRTL ? 'دفعات' : 'intakes'}
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] font-bold text-[#5F5A54] shrink-0">
                            {group.items.length} {isRTL ? 'طالب' : 'students'}
                          </span>
                        </div>
                      </td>
                    </tr>

                    {!isCollapsed &&
                      (hasMultiYears
                        ? yearSubgroups.map((yg) => {
                            const yearKey = `${groupKey}:y:${yg.year}`;
                            const isYearCollapsed = collapsedGroups.has(yearKey);
                            const yearSgs = groupBySubgroup(yg.items);
                            return (
                              <React.Fragment key={yearKey}>
                                <tr
                                  onClick={() => toggleGroupCollapsed(yearKey)}
                                  className="cursor-pointer group"
                                >
                                  <td
                                    colSpan={3}
                                    className="sticky top-[136px] z-[16] h-[30px] bg-[#FFF4E0] group-hover:bg-[#FDEBD0] transition-colors ps-7 pe-3 sm:ps-9 sm:pe-4"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#8D5500]">
                                        <ChevronDown
                                          className={`w-3 h-3 text-[#8D5500] transition-transform ${
                                            isYearCollapsed ? (isRTL ? 'rotate-90' : '-rotate-90') : ''
                                          }`}
                                        />
                                        {t('entryYearLabel')}: <span dir="ltr">{yg.year}</span>
                                        {yearSgs.length === 1 && yearSgs[0].code !== '—' && (
                                          <span
                                            className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E3F2FD] text-[#1565C0] border border-[#1565C0]/20"
                                            dir="ltr"
                                          >
                                            {yearSgs[0].code}
                                          </span>
                                        )}
                                      </span>
                                      <span className="text-[11px] font-bold text-[#8D5500]/80">
                                        {yg.items.length} {isRTL ? 'طالب' : 'students'}
                                      </span>
                                    </div>
                                  </td>
                                </tr>
                                {!isYearCollapsed && renderSubgroupBlocks(yg.items, yearKey, true)}
                              </React.Fragment>
                            );
                          })
                        : renderSubgroupBlocks(group.items, groupKey, false))}
                  </React.Fragment>
                );
              })
            )}
        </tbody>
      </table>

      {/* Add / Edit Student Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStudent}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editing ? t('editStudentBtn') : t('addStudentBtn')}
              </h3>
              <button type="button" disabled={busy} onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">{err}</div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('studentIdLabel')}</label>
                <input
                  type="text"
                  required
                  disabled={Boolean(editing)}
                  dir="ltr"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                  placeholder="1-19.11489179"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm disabled:bg-[#FAF7F2]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('fullNameLabel')}</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('departmentLabel')}</label>
                <select
                  required
                  value={studentDeptId}
                  onChange={(e) => setStudentDeptId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-bold"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {isRTL ? d.name_ar || d.name_en : d.name_en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('semesterLabel')}</label>
                  <select
                    required
                    value={studentSemester}
                    onChange={(e) => setStudentSemester(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-bold"
                  >
                    {SEMESTERS.map((s) => (
                      <option key={s} value={s}>
                        {t('semesterLabel')} {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('entryYearLabel')}</label>
                  <input
                    type="number"
                    required
                    min={2015}
                    max={2035}
                    value={entryYear}
                    onChange={(e) => setEntryYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>

              {!editing && (
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('password')}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min 6 chars"
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              )}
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
                {busy ? t('saving') : t('saveStudentBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {pwTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPw}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-sm overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-sm truncate">
                {t('resetPasswordBtn')}: {pwTarget.full_name}
              </h3>
              <button type="button" onClick={() => setPwTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {pwErr && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">{pwErr}</div>
              )}
              <input
                type="password"
                required
                minLength={6}
                dir="ltr"
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
                placeholder="New password (min 6 chars)"
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPwTarget(null)}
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
                {busy ? t('saving') : t('saveChanges')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#C62828] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#F87171]" />
                <h3 className="font-extrabold text-base">{t('deleteStudentTitle')}</h3>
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
              <p className="text-sm font-bold text-[#1A1A1A]">{t('deleteStudentConfirm')}</p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A]">
                {deleteTarget.full_name} ({deleteTarget.student_id})
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] hover:bg-[#a91f1f] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {deleteBusy ? t('deletingLabel') : t('deleteLabel')}
              </button>
            </div>
          </div>
        </div>
      )}
      <MoveCohortModal
        open={moveModalOpen}
        onClose={() => setMoveModalOpen(false)}
        onMoved={async ({ action, movedStudents, repeatingStudents, fromSemester, toSemester, repeatSemester, entryYear: movedYear }) => {
          const repeatNote =
            repeatingStudents > 0 && repeatSemester
              ? isRTL
                ? `، وإرجاع ${repeatingStudents} طالب (إعادة سنة) للفصل ${repeatSemester}`
                : `, and moved ${repeatingStudents} repeating student(s) to Semester ${repeatSemester}`
              : '';
          setMoveSuccessMsg(
            action === 'graduate'
              ? isRTL
                ? `تم تخريج ${movedStudents} طالب من الفصل ${fromSemester}${movedYear ? ` (دفعة ${movedYear})` : ''}${repeatNote} ومزامنة الفِرَق بنجاح.`
                : `Graduated ${movedStudents} students from Semester ${fromSemester}${movedYear ? ` (${movedYear} intake)` : ''}${repeatNote} and synced cohorts.`
              : isRTL
                ? `تم نقل ${movedStudents} طالب من الفصل ${fromSemester} إلى الفصل ${toSemester}${movedYear ? ` (دفعة ${movedYear})` : ''}${repeatNote} ومزامنة الفِرَق بنجاح.`
                : `Moved ${movedStudents} students from Semester ${fromSemester} to Semester ${toSemester}${movedYear ? ` (${movedYear} intake)` : ''}${repeatNote} and synced cohorts.`,
          );
          invalidateCache('students:');
          invalidateCache('cohorts:');
          invalidateCache('graduates:');
          await refreshNow();
        }}
        initialFromSemester={semFilter !== 'all' ? Number(semFilter) : 1}
        initialEntryYear={yearFilter !== 'all' ? Number(yearFilter) : null}
      />
    </div>
  );
};
