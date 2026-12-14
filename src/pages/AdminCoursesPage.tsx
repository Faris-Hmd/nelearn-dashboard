import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Edit3,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { supabase } from '../lib/supabase';
import type { CourseRow, CourseTargetRow, DepartmentRow, DoctorRow } from '../lib/types';

const ADMIN_COURSES_TABLES = [
  { table: 'courses' },
  { table: 'course_targets' },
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
}

export const AdminCoursesPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [courses, setCourses] = useState<CourseWithMeta[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);

  // Filters (synced with URL)
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const deptFilter = Number(searchParams.get('dept')) || 0;
  const semFilter = Number(searchParams.get('sem')) || 0;
  const onlyUnassigned = searchParams.get('filter') === 'unassigned';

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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<CourseWithMeta | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadAll = useCallback(async () => {
    const [cRes, deptRes, tRes, dRes, cdRes] = await Promise.all([
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('departments').select('*').order('id'),
      supabase.from('course_targets').select('course_id, department_id, semester'),
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active').order('id'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
    ]);

    const targetMap = new Map<number, CourseTargetItem[]>();
    for (const row of (tRes.data ?? []) as CourseTargetRow[]) {
      const arr = targetMap.get(row.course_id) ?? [];
      arr.push({ department_id: row.department_id, semester: row.semester });
      targetMap.set(row.course_id, arr);
    }

    const docMap = new Map<number, number[]>();
    for (const row of (cdRes.data ?? []) as Array<{ course_id: number; doctor_id: number }>) {
      const arr = docMap.get(row.course_id) ?? [];
      arr.push(row.doctor_id);
      docMap.set(row.course_id, arr);
    }

    if (deptRes.data) setDepartments(deptRes.data as DepartmentRow[]);
    if (dRes.data) setDoctors(dRes.data as DoctorRow[]);
    if (cRes.data) {
      setCourses(
        (cRes.data as CourseRow[]).map((c) => ({
          ...c,
          targets: targetMap.get(c.id) ?? [],
          doctor_ids: docMap.get(c.id) ?? [],
        })),
      );
    }
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-courses-live',
    tables: ADMIN_COURSES_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses
      .filter((c) => {
        if (onlyUnassigned && c.doctor_ids.length > 0 && c.targets.length > 0) {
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
        if (q) {
          const hay = `${c.code} ${c.name} ${c.name_ar ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aUnassigned = a.doctor_ids.length === 0 || a.targets.length === 0 ? 0 : 1;
        const bUnassigned = b.doctor_ids.length === 0 || b.targets.length === 0 ? 0 : 1;
        if (aUnassigned !== bUnassigned) return aUnassigned - bUnassigned;
        return a.code.localeCompare(b.code);
      });
  }, [courses, search, deptFilter, semFilter, onlyUnassigned]);

  const stats = useMemo(() => {
    const unassigned = courses.filter(
      (c) => c.doctor_ids.length === 0 || c.targets.length === 0,
    ).length;
    return {
      shownCount: filtered.length,
      unassigned,
    };
  }, [filtered, courses]);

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
    setErr(null);
    setModalOpen(true);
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
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_save_course', {
        p_course_id: editing ? editing.id : null,
        p_code: cleanCode,
        p_name: cleanEn,
        p_name_ar: nameAr.trim() || null,
        p_description: description.trim() || null,
        p_credit_hours: parsedHours,
        p_targets: editing ? editing.targets : [],
      });
      if (error) throw error;

      setModalOpen(false);
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save course');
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

  function renderActionButtons(c: CourseWithMeta) {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <InfoPopover title={t('departmentsSemestersLabel')} badgeCount={c.targets.length}>
          <div className="space-y-2">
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

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || deleteBusy} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('coursesAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('coursesAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('addCourseBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-3">
        <StatCard
          icon={BookOpen}
          iconClassName="bg-[#E6F7EE] text-[#00A450]"
          label={t('displayedCoursesStat')}
          value={stats.shownCount}
          loading={loading}
        />
        <StatCard
          icon={AlertCircle}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={t('unassignedCoursesStat')}
          value={stats.unassigned}
          hint={onlyUnassigned ? t('clearFilterBtn') : t('clickToShowHint')}
          loading={loading}
          active={onlyUnassigned}
          onClick={() => updateFilterParam('filter', onlyUnassigned ? null : 'unassigned')}
        />
      </div>

      {onlyUnassigned && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>{t('unassignedCoursesStat')}</span>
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
        <div className="grid grid-cols-2 lg:flex gap-2.5">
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
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#E6DDD2]">
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-[#E6DDD2]">
          {loading ? (
            <div className="px-4 py-10 text-center">
              <LoadingSpinner size="md" label={t('loadingData')} />
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-[#5F5A54]/60 mx-auto" />
              <p className="text-xs font-bold text-[#5F5A54]">{t('noCoursesFound')}</p>
            </div>
          ) : (
            filtered.map((c) => (
              <div key={c.id} className="px-4 py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    {c.doctor_ids.length === 0 && (
                      <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                    )}
                    <p className="font-bold text-sm text-[#1A1A1A] truncate">
                      {isRTL ? c.name_ar || c.name : c.name}
                    </p>
                  </div>
                  {renderActionButtons(c)}
                </div>

                <div>
                  {renderDoctorBadges(c.doctor_ids)}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead className="bg-[#F3EAE0] border-b border-[#E6DDD2] text-xs font-extrabold text-[#5F5A54]">
              <tr>
                <th className="px-4 py-3 text-start first:rounded-ss-2xl">{t('courseLabel')}</th>
                <th className="px-4 py-3 text-start">{t('assignedDoctorsLabel')}</th>
                <th className="px-4 py-3 text-end last:rounded-se-2xl">{t('actionsColHeader')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD2]">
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
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        {c.doctor_ids.length === 0 && (
                          <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                        )}
                        <p className="font-bold text-[#1A1A1A]">
                          {isRTL ? c.name_ar || c.name : c.name}
                        </p>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">{renderDoctorBadges(c.doctor_ids)}</td>
                    <td className="px-4 py-3.5 text-end">{renderActionButtons(c)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Course Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveCourse}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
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

            <div className="p-5 space-y-4 overflow-y-auto">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3.5 py-2.5">
                  {err}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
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
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {t('courseDescLabel')}
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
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
    </div>
  );
};
