import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  Building2,
  ChevronDown,
  GraduationCap,
  KeyRound,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { CopyBadge } from '../components/CopyBadge';
import { DelayedConfirmButton } from '../components/DelayedConfirmButton';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { DepartmentRow, StudentAdminRow } from '../lib/types';

const ADMIN_GRADUATES_TABLES = [{ table: 'students' }];

interface GraduatesCachePayload {
  graduates: StudentAdminRow[];
  departments: DepartmentRow[];
  overallCount: number | null;
}

export const AdminGraduatesPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();

  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const deptParam = searchParams.get('dept') ?? 'all';
  const yearFilter = searchParams.get('year') ?? 'all';
  const deptFilter = deptParam !== 'all' && Number(deptParam) > 0 ? Number(deptParam) : null;
  const isGlobalSearch = search.trim().length > 0;

  const cacheKey = isGlobalSearch
    ? `graduates:q=${search.trim()}`
    : deptFilter
      ? `graduates:dept=${deptFilter}`
      : 'graduates:all';
  const initialCache = useMemo(() => getCached<GraduatesCachePayload>(cacheKey), []);

  const [graduates, setGraduates] = useState<StudentAdminRow[]>(() => initialCache?.data.graduates ?? []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [overallCount, setOverallCount] = useState<number | null>(() => initialCache?.data.overallCount ?? null);

  const [searchInput, setSearchInput] = useState(search);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // Reset Password Modal
  const [pwTarget, setPwTarget] = useState<StudentAdminRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<StudentAdminRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<StudentAdminRow | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    setCollapsedGroups(new Set());
  }, [deptParam, yearFilter, search]);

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

  const applyGraduateCohortFilter = useCallback(
    (s: StudentAdminRow) => {
      setSearchInput('');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('q');
          next.set('dept', String(s.department_id));
          if (s.entry_year) next.set('year', String(s.entry_year));
          else next.delete('year');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const loadAll = useCallback(async () => {
    const cached = getCached<GraduatesCachePayload>(cacheKey);
    if (cached?.fresh) {
      setGraduates(cached.data.graduates);
      setDepartments(cached.data.departments);
      setOverallCount(cached.data.overallCount);
      return;
    }

    const trimmedSearch = search.trim();
    let gradQuery = supabase
      .from('students')
      .select('student_id, auth_user_id, full_name, department_id, semester, entry_year, subgroup_id, google_email, status, created_at, graduated_at')
      .eq('status', 'graduated')
      .order('entry_year', { ascending: false })
      .order('student_id');

    if (trimmedSearch.length > 0) {
      const safeQ = trimmedSearch.replace(/[,()%]/g, ' ').trim();
      gradQuery = gradQuery
        .or(`full_name.ilike.%${safeQ}%,student_id.ilike.%${safeQ}%,google_email.ilike.%${safeQ}%`)
        .limit(100);
    } else if (deptFilter) {
      gradQuery = gradQuery.eq('department_id', deptFilter);
    }

    const [gRes, dRes, overallRes] = await Promise.all([
      gradQuery,
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.from('students').select('student_id', { count: 'exact', head: true }).eq('status', 'graduated'),
    ]);

    const nextGrads = (gRes.data ?? []) as StudentAdminRow[];
    const nextDepts = (dRes.data ?? []) as DepartmentRow[];
    const nextOverall = overallRes.count ?? overallCount;

    setGraduates(nextGrads);
    if (dRes.data) setDepartments(nextDepts);
    if (overallRes.count != null) setOverallCount(overallRes.count);

    setCached<GraduatesCachePayload>(cacheKey, {
      graduates: nextGrads,
      departments: nextDepts,
      overallCount: nextOverall,
    });
  }, [cacheKey, deptFilter, search, overallCount]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-graduates-live',
    tables: ADMIN_GRADUATES_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('graduates:'),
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
    const cached = getCached<GraduatesCachePayload>(cacheKey);
    if (cached) {
      setGraduates(cached.data.graduates);
      setDepartments(cached.data.departments);
      setOverallCount(cached.data.overallCount);
      if (cached.fresh) return;
    }
    void refreshNow();
  }, [cacheKey, roleInfo?.role, refreshNow]);

  const deptById = useMemo(() => {
    const m = new Map<number, DepartmentRow>();
    for (const d of departments) m.set(d.id, d);
    return m;
  }, [departments]);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const g of graduates) {
      if (g.entry_year > 0) set.add(g.entry_year);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [graduates]);

  const isFetching = loading && graduates.length === 0;
  const isYearAutoLocked = !isGlobalSearch && availableYears.length === 1;
  const isYearDisabled = isFetching || availableYears.length <= 1;

  // Keep year URL param self-aware when department changes
  useEffect(() => {
    if (loading || refreshing || isGlobalSearch) return;
    if (availableYears.length === 1) {
      const onlyYear = String(availableYears[0]);
      if (yearFilter !== onlyYear) updateFilterParam('year', onlyYear);
      return;
    }
    if (yearFilter !== 'all' && !availableYears.includes(Number(yearFilter))) {
      updateFilterParam('year', null);
    }
  }, [loading, refreshing, isGlobalSearch, availableYears, yearFilter, updateFilterParam]);

  const filtered = useMemo(() => {
    if (isGlobalSearch || yearFilter === 'all') return graduates;
    const selectedYear = Number(yearFilter);
    return graduates.filter((g) => g.entry_year === selectedYear);
  }, [graduates, isGlobalSearch, yearFilter]);

  const groupedByYear = useMemo(() => {
    const map = new Map<number, StudentAdminRow[]>();
    for (const g of filtered) {
      const y = g.entry_year ?? 0;
      const arr = map.get(y) ?? [];
      arr.push(g);
      map.set(y, arr);
    }
    return Array.from(map.entries())
      .map(([year, items]) => ({ year, items }))
      .sort((a, b) => b.year - a.year);
  }, [filtered]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  async function handleRestoreToSem10(s: StudentAdminRow) {
    setRestoringId(s.student_id);
    try {
      const { error } = await supabase
        .from('students')
        .update({ status: 'active', semester: 10, graduated_at: null } as Record<string, unknown>)
        .eq('student_id', s.student_id);
      if (error) throw error;
      setRestoreTarget(null);
      invalidateCache('graduates:');
      invalidateCache('students:');
      invalidateCache('cohorts:');
      await refreshNow();
    } finally {
      setRestoringId(null);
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
      setRestoreTarget(null);
      invalidateCache('graduates:');
      invalidateCache('students:');
      invalidateCache('cohorts:');
      await refreshNow();
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderActionButtons(s: StudentAdminRow) {
    const dept = deptById.get(s.department_id);
    const deptName = dept ? (isRTL ? dept.name_ar || dept.name_en : dept.name_en) : String(s.department_id);
    return (
      <div className="flex items-center justify-end gap-1.5">
        <InfoPopover title={isRTL ? 'بيانات الخريج' : 'Graduate Info'}>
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
              <span className="font-semibold text-[#5F5A54]">{t('entryYearLabel')}</span>
              <span className="font-bold text-[#1A1A1A]" dir="ltr">
                {s.entry_year}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#5F5A54]">{isRTL ? 'تاريخ التخرج' : 'Graduation Date'}</span>
              <span className="font-bold text-[#00A450]" dir="ltr">
                {s.graduated_at
                  ? new Intl.DateTimeFormat(isRTL ? 'ar-SD' : 'en-GB', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    }).format(new Date(s.graduated_at))
                  : '—'}
              </span>
            </div>
            {s.google_email && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#5F5A54]">{isRTL ? 'البريد' : 'Email'}</span>
                <span className="font-semibold text-[#1A1A1A] truncate max-w-[160px]" dir="ltr">
                  {s.google_email}
                </span>
              </div>
            )}
            {isGlobalSearch && (
              <button
                type="button"
                onClick={() => applyGraduateCohortFilter(s)}
                className="w-full mt-1.5 px-2.5 py-1.5 rounded-lg bg-[#F6ECE4] hover:bg-[#ecd8c8] text-[#C46339] text-[11px] font-extrabold cursor-pointer transition-colors"
              >
                {isRTL ? 'تطبيق فلتر دفعة هذا الخريج' : "Filter by this graduate's intake"}
              </button>
            )}
          </div>
        </InfoPopover>
        <ActionMenu
          items={[
            {
              label: isRTL ? 'إرجاع إلى الفصل 10' : 'Restore to Sem 10',
              icon: RotateCcw,
              iconClassName: 'text-[#D08030]',
              disabled: restoringId === s.student_id,
              onClick: () => setRestoreTarget(s),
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
      <LoadingBar active={loading || refreshing || busy || deleteBusy || restoringId !== null} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">
            {t('navAdminGraduates')}
          </h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">
            {isRTL
              ? 'الطلاب الذين أتموا الفصل 10 وتم تخريجهم حسب القسم وسنة الالتحاق'
              : 'Students who completed Semester 10 and graduated, organized by department and entry year'}
          </p>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={Award}
          iconClassName="bg-[#E6F7EE] text-[#00A450]"
          label={isRTL ? 'إجمالي الخريجين' : 'Total Graduates'}
          value={overallCount ?? '—'}
          loading={loading && overallCount === null}
        />
        <StatCard
          icon={Building2}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={(() => {
            if (!deptFilter) return isRTL ? 'جميع الأقسام' : 'All Departments';
            const d = deptById.get(deptFilter);
            return d ? (isRTL ? d.name_ar || d.code : d.name_en) : t('deptStudentsStat');
          })()}
          value={isGlobalSearch ? (overallCount ?? '—') : graduates.length}
          loading={isFetching}
        />
        <StatCard
          icon={Layers}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={
            yearFilter !== 'all'
              ? `${t('entryYearLabel')}: ${yearFilter}`
              : isRTL
                ? 'عدد الدفعات'
                : 'Graduated Intakes'
          }
          value={yearFilter !== 'all' ? filtered.length : availableYears.length}
          loading={isFetching}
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
              placeholder={
                isRTL
                  ? 'ابحث عن خريج بالاسم أو الرقم الجامعي...'
                  : 'Search graduate by name or student ID...'
              }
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

          <div className={`grid grid-cols-2 lg:flex gap-2.5 transition-opacity ${isGlobalSearch ? 'opacity-60' : ''}`}>
            <div className="min-w-[180px]">
              <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                {t('departmentLabel')}
              </label>
              <select
                value={deptParam}
                disabled={isFetching}
                onChange={(e) => {
                  const nextDept = e.target.value;
                  setSearchInput('');
                  setSearchParams(
                    (prev) => {
                      const next = new URLSearchParams(prev);
                      if (nextDept === 'all') next.delete('dept');
                      else next.set('dept', nextDept);
                      next.delete('year');
                      next.delete('q');
                      return next;
                    },
                    { replace: true },
                  );
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold disabled:opacity-60"
              >
                <option value="all">{isRTL ? 'جميع الأقسام' : 'All Departments'}</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {isRTL ? d.name_ar || d.name_en : d.name_en}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[150px]">
              <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
                {t('entryYearLabel')}
              </label>
              <select
                value={isYearAutoLocked ? String(availableYears[0]) : yearFilter}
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
          </div>
        </div>

        {isGlobalSearch && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FDF3E4] border border-[#D08030]/25 text-xs font-bold text-[#8D5500]">
            <span>
              {isRTL
                ? `البحث بالاسم أو الرقم الجامعي يشمل جميع الخريجين (${filtered.length} نتيجة)`
                : `Searching by name or ID across all graduates (${filtered.length} results)`}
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

      {/* Table */}
      <table className="w-full text-sm border-separate border-spacing-0">
        <thead className="bg-[#C46339] text-xs font-extrabold text-white">
          <tr>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-3 sm:px-4 text-start">
              {t('fullNameLabel')}
            </th>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-2 sm:px-4 text-start">
              {t('studentIdLabel')}
            </th>
            <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap px-3 sm:px-4 text-end">
              {t('actionsColHeader')}
            </th>
          </tr>
        </thead>
        <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
          {loading && graduates.length === 0 ? (
            <tr>
              <td colSpan={3} className="px-4 py-10 text-center">
                <LoadingSpinner size="md" label={t('loadingData')} />
              </td>
            </tr>
          ) : groupedByYear.length === 0 ? (
            <tr>
              <td colSpan={3} className="px-4 py-12 text-center">
                <div className="inline-flex flex-col items-center gap-2 text-[#5F5A54]">
                  <GraduationCap className="w-8 h-8 text-[#D08030]/60" />
                  <p className="text-xs font-bold">
                    {isRTL ? 'لا يوجد خريجون مطابقون للبحث أو الفلتر' : 'No graduated students found'}
                  </p>
                </div>
              </td>
            </tr>
          ) : (
            groupedByYear.map((yearGroup, groupIdx) => {
              const isMutedGroup = groupIdx % 2 === 1;
              const yearKey = `y:${yearGroup.year}`;
              const isYearCollapsed = collapsedGroups.has(yearKey);

              // Group by department inside this entry year when viewing all departments
              const deptMap = new Map<number, StudentAdminRow[]>();
              for (const g of yearGroup.items) {
                const arr = deptMap.get(g.department_id) ?? [];
                arr.push(g);
                deptMap.set(g.department_id, arr);
              }
              const deptGroups = Array.from(deptMap.entries())
                .map(([departmentId, items]) => ({ departmentId, items }))
                .sort((a, b) => a.departmentId - b.departmentId);
              const showDeptSubheaders = (!deptFilter || isGlobalSearch) && deptGroups.length > 1;

              const renderGraduateRow = (s: StudentAdminRow) => (
                <tr
                  key={s.student_id}
                  className={`${isMutedGroup ? 'bg-[#FAF7F2]/60 hover:bg-[#F6EFE6]/80' : 'bg-white hover:bg-[#FAF7F2]/60'} transition-colors`}
                >
                  <td className="px-3 sm:px-4 py-3 font-bold text-[#1A1A1A] max-w-[180px] sm:max-w-none">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="truncate">{s.full_name}</span>
                    </div>
                  </td>
                  <td className="px-2 sm:px-4 py-3">
                    <CopyBadge value={s.student_id} />
                  </td>
                  <td className="px-3 sm:px-4 py-3 text-end">{renderActionButtons(s)}</td>
                </tr>
              );

              return (
                <React.Fragment key={yearKey}>
                  <tr
                    onClick={() => toggleGroupCollapsed(yearKey)}
                    className="cursor-pointer group"
                  >
                    <td
                      colSpan={3}
                      className="sticky top-[102px] z-[18] h-[34px] px-3 sm:px-4 bg-[#F3EAE0] group-hover:bg-[#EAE0D2] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#3B332B]">
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-[#5F5A54] transition-transform ${
                              isYearCollapsed ? (isRTL ? 'rotate-90' : '-rotate-90') : ''
                            }`}
                          />
                          {t('entryYearLabel')}: <span dir="ltr">{yearGroup.year || '—'}</span>
                          {!showDeptSubheaders && deptGroups.length === 1 && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 text-[#5F5A54] border border-[#E6DDD2]">
                              {(() => {
                                const d = deptById.get(deptGroups[0].departmentId);
                                return d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : deptGroups[0].departmentId;
                              })()}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] font-bold text-[#5F5A54] shrink-0">
                          {yearGroup.items.length} {isRTL ? 'خريج' : 'graduates'}
                        </span>
                      </div>
                    </td>
                  </tr>

                  {!isYearCollapsed &&
                    (showDeptSubheaders
                      ? deptGroups.map((dg) => {
                          const dKey = `${yearKey}:d:${dg.departmentId}`;
                          const isDeptCollapsed = collapsedGroups.has(dKey);
                          const d = deptById.get(dg.departmentId);
                          const dName = d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : String(dg.departmentId);
                          return (
                            <React.Fragment key={dKey}>
                              <tr
                                onClick={() => toggleGroupCollapsed(dKey)}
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
                                          isDeptCollapsed ? (isRTL ? 'rotate-90' : '-rotate-90') : ''
                                        }`}
                                      />
                                      {dName}
                                      {d?.code ? (
                                        <span className="opacity-75" dir="ltr">
                                          ({d.code})
                                        </span>
                                      ) : null}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#8D5500]/80">
                                      {dg.items.length} {isRTL ? 'خريج' : 'graduates'}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                              {!isDeptCollapsed && dg.items.map(renderGraduateRow)}
                            </React.Fragment>
                          );
                        })
                      : yearGroup.items.map(renderGraduateRow))}
                </React.Fragment>
              );
            })
          )}
        </tbody>
      </table>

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

      {/* Restore to Sem 10 Confirmation Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-[#E59F52]" />
                <h3 className="font-extrabold text-base">
                  {isRTL ? 'إرجاع الطالب إلى الفصل 10' : 'Restore Student to Semester 10'}
                </h3>
              </div>
              <button
                type="button"
                disabled={restoringId === restoreTarget.student_id}
                onClick={() => setRestoreTarget(null)}
                className="cursor-pointer disabled:opacity-40"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-2.5">
              <p className="text-sm font-bold text-[#1A1A1A]">
                {isRTL
                  ? 'هل تريد إعادة تفعيل هذا الخريج وإرجاعه إلى الفصل الدراسي 10؟'
                  : 'Reactivate this graduate and restore them to Semester 10?'}
              </p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A]">
                {restoreTarget.full_name} ({restoreTarget.student_id})
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={restoringId === restoreTarget.student_id}
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {t('cancel')}
              </button>
              <DelayedConfirmButton
                delaySeconds={3}
                busy={restoringId === restoreTarget.student_id}
                onClick={() => void handleRestoreToSem10(restoreTarget)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs font-extrabold cursor-pointer"
              >
                {restoringId === restoreTarget.student_id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {restoringId === restoreTarget.student_id
                  ? isRTL
                    ? 'جاري الإرجاع...'
                    : 'Restoring...'
                  : isRTL
                    ? 'تأكيد الإرجاع'
                    : 'Confirm Restore'}
              </DelayedConfirmButton>
            </div>
          </div>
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
