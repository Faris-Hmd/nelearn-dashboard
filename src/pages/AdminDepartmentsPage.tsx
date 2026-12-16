import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Edit3,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { DelayedConfirmButton } from '../components/DelayedConfirmButton';
import { DistributionPieCard } from '../components/DistributionPieCard';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import {
  fetchDepartmentSummaryCounts,
  type DepartmentSummaryCount,
} from '../lib/stats';
import { supabase } from '../lib/supabase';
import type { CohortRow, DepartmentRow } from '../lib/types';

const DEPTS_CACHE_KEY = 'departments:all';

interface DeptsCachePayload {
  departments: DepartmentRow[];
  cohorts: CohortRow[];
  summaryMap: Map<number, DepartmentSummaryCount>;
}

const ADMIN_DEPTS_TABLES = [
  { table: 'departments' },
  { table: 'students' },
  { table: 'course_targets' },
  { table: 'cohorts' },
];

export const AdminDepartmentsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const initialCache = useMemo(() => getCached<DeptsCachePayload>(DEPTS_CACHE_KEY), []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [cohorts, setCohorts] = useState<CohortRow[]>(() => initialCache?.data.cohorts ?? []);
  const [summaryMap, setSummaryMap] = useState<Map<number, DepartmentSummaryCount>>(
    () => initialCache?.data.summaryMap ?? new Map(),
  );
  const [selectedPieDeptId, setSelectedPieDeptId] = useState<number>(
    () => initialCache?.data.departments[0]?.id ?? 0,
  );

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentRow | null>(null);
  const [code, setCode] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Delete Modal
  const [deleteTarget, setDeleteTarget] = useState<DepartmentRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const cached = getCached<DeptsCachePayload>(DEPTS_CACHE_KEY);
    if (cached?.fresh) {
      setDepartments(cached.data.departments);
      setCohorts(cached.data.cohorts);
      setSummaryMap(cached.data.summaryMap);
      setSelectedPieDeptId((prev) =>
        prev && cached.data.departments.some((d) => d.id === prev) ? prev : cached.data.departments[0]?.id ?? 0,
      );
      return;
    }
    const [dRes, cohRes, sumMap] = await Promise.all([
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.from('cohorts').select('id, department_id, semester, student_count, target_active_days').order('semester'),
      fetchDepartmentSummaryCounts(),
    ]);
    const nextDepts = dRes.data ? (dRes.data as DepartmentRow[]) : departments;
    const nextCohorts = cohRes.data ? (cohRes.data as CohortRow[]) : cohorts;
    if (dRes.data) {
      setDepartments(nextDepts);
      setSelectedPieDeptId((prev) => (prev && nextDepts.some((d) => d.id === prev) ? prev : nextDepts[0]?.id ?? 0));
    }
    if (cohRes.data) setCohorts(nextCohorts);
    setSummaryMap(sumMap);
    setCached<DeptsCachePayload>(DEPTS_CACHE_KEY, {
      departments: nextDepts,
      cohorts: nextCohorts,
      summaryMap: sumMap,
    });
  }, [departments, cohorts]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-departments-live',
    tables: ADMIN_DEPTS_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('departments:'),
    enabled: roleInfo?.role === 'admin',
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const filteredDepts = departments;

  const deptPieItems = useMemo(
    () =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((sem) => ({
        id: sem,
        label: `${t('semesterLabel')} ${sem}`,
        count: cohorts.find((c) => c.department_id === selectedPieDeptId && c.semester === sem)?.student_count ?? 0,
      })),
    [cohorts, selectedPieDeptId, t],
  );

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
    setErr(null);
    setModalOpen(true);
  }

  function openEditModal(d: DepartmentRow) {
    setEditing(d);
    setCode(d.code);
    setNameAr(d.name_ar ?? '');
    setNameEn(d.name_en);
    setErr(null);
    setModalOpen(true);
  }

  async function handleSaveDepartment(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const cleanCode = code.trim().toUpperCase();
    const cleanEn = nameEn.trim() || nameAr.trim();
    if (!cleanCode || !cleanEn) {
      setErr('Department code and name are required');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        code: cleanCode,
        name_en: cleanEn,
        name_ar: nameAr.trim() || null,
      };
      if (editing) {
        const { error } = await supabase.from('departments').update(payload).eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('departments').insert(payload);
        if (error) throw error;
      }
      setModalOpen(false);
      invalidateCache('departments:');
      invalidateCache('overview:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save department');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteErr(null);
    try {
      const { error } = await supabase.from('departments').delete().eq('id', deleteTarget.id);
      if (error) throw error;
      setDeleteTarget(null);
      invalidateCache('departments:');
      invalidateCache('overview:');
      await refreshNow();
    } catch (e2) {
      setDeleteErr(e2 instanceof Error ? e2.message : 'Failed to delete department');
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderActions(d: DepartmentRow) {
    return (
      <ActionMenu
        items={[
          {
            label: t('editDepartmentBtn'),
            icon: Edit3,
            iconClassName: 'text-[#D08030]',
            onClick: () => openEditModal(d),
          },
          {
            label: t('deleteLabel'),
            icon: Trash2,
            iconClassName: 'text-[#C62828]',
            labelClassName: 'text-[#C62828]',
            onClick: () => {
              setDeleteErr(null);
              setDeleteTarget(d);
            },
          },
        ]}
      />
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || deleteBusy} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('departmentsAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('departmentsAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {t('addDepartmentBtn')}
        </button>
      </div>

      {/* Stats Card */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          icon={Building2}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={t('totalDepartmentsStat')}
          value={departments.length}
          loading={loading}
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Departments List */}
        <div className="xl:col-span-7">
          <table className="w-full text-sm border-separate border-spacing-0">
            <thead className="bg-[#C46339] text-xs font-extrabold text-white">
              <tr>
                <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-start">{t('departmentLabel')}</th>
                <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden md:table-cell px-4 py-3 text-start">{t('deptCodeLabel')}</th>
                <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-start">{t('studentsCountLabel')}</th>
                <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap hidden sm:table-cell px-4 py-3 text-start">{t('totalCoursesStat')}</th>
                <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-end">{t('actionsColHeader')}</th>
              </tr>
            </thead>
            <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    <LoadingSpinner size="md" label={t('loadingData')} />
                  </td>
                </tr>
              ) : filteredDepts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
                    {t('noDepartmentsYet')}
                  </td>
                </tr>
              ) : (
                filteredDepts.map((d) => {
                  const s = summaryMap.get(d.id) ?? { student_count: 0, course_count: 0 };
                  return (
                    <tr key={d.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-3 sm:px-4 py-3 font-bold text-[#1A1A1A]">
                        {isRTL ? d.name_ar || d.name_en : d.name_en}
                      </td>
                      <td className="hidden md:table-cell px-4 py-3 text-xs font-bold text-[#5F5A54]">
                        <span dir="ltr">{d.code}</span>
                      </td>
                      <td className="px-3 sm:px-4 py-3">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#2563EB]">
                          {s.student_count}
                        </span>
                      </td>
                      <td className="hidden sm:table-cell px-4 py-3">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                          {s.course_count}
                        </span>
                      </td>
                      <td className="px-3 sm:px-4 py-3 text-end">{renderActions(d)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Department Student Distribution Pie Chart */}
        <div className="xl:col-span-5 h-full">
          <DistributionPieCard
            title={t('deptStudentsPieTitle')}
            subtitleUnit={t('studentsInDeptLabel')}
            centerLabel={t('totalStudentsStat')}
            emptyText={t('noStudentsInDept')}
            loadingText={t('loadingData')}
            loading={loading}
            options={departments.map((d) => ({
              id: d.id,
              label: isRTL ? d.name_ar || d.name_en : d.name_en,
            }))}
            selectedId={selectedPieDeptId}
            onSelectChange={setSelectedPieDeptId}
            items={deptPieItems}
          />
        </div>
      </div>

      {/* Add / Edit Department Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDepartment}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editing ? t('editDepartmentBtn') : t('addDepartmentBtn')}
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
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('deptCodeLabel')}</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="IT"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('deptNameArLabel')}</label>
                <input
                  type="text"
                  value={nameAr}
                  onChange={(e) => setNameAr(e.target.value)}
                  placeholder="تقنية المعلومات"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('deptNameEnLabel')}</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={nameEn}
                  onChange={(e) => setNameEn(e.target.value)}
                  placeholder="Information Technology"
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
                <h3 className="font-extrabold text-base">{t('deleteDepartmentTitle')}</h3>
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
              {deleteErr && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">
                  {deleteErr}
                </div>
              )}
              <p className="text-sm font-bold text-[#1A1A1A]">{t('deleteDepartmentConfirm')}</p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A]">
                {isRTL ? deleteTarget.name_ar || deleteTarget.name_en : deleteTarget.name_en} ({deleteTarget.code})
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
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t('deleteLabel')}
              </DelayedConfirmButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
