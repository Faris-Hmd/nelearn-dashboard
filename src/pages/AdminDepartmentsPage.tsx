import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Edit3,
  GraduationCap,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { DistributionPieCard } from '../components/DistributionPieCard';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import {
  fetchDepartmentBatchCounts,
  fetchDepartmentSummaryCounts,
  type DepartmentSummaryCount,
} from '../lib/stats';
import { supabase } from '../lib/supabase';
import type { BatchRow, DepartmentRow } from '../lib/types';

const ADMIN_DEPTS_TABLES = [
  { table: 'departments' },
  { table: 'students' },
  { table: 'course_targets' },
  { table: 'batches' },
];

export const AdminDepartmentsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [summaryMap, setSummaryMap] = useState<Map<number, DepartmentSummaryCount>>(new Map());
  const [selectedPieDeptId, setSelectedPieDeptId] = useState<number>(0);
  const [deptBatchCounts, setDeptBatchCounts] = useState<Map<number, number>>(new Map());

  const [searchParams, setSearchParams] = useSearchParams();
  const onlyEmpty = searchParams.get('filter') === 'empty';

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
    const [dRes, bRes, sumMap] = await Promise.all([
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.from('batches').select('*').order('entry_year', { ascending: false }),
      fetchDepartmentSummaryCounts(),
    ]);
    if (dRes.data) {
      const list = dRes.data as DepartmentRow[];
      setDepartments(list);
      setSelectedPieDeptId((prev) => (prev && list.some((d) => d.id === prev) ? prev : list[0]?.id ?? 0));
    }
    if (bRes.data) setBatches(bRes.data as BatchRow[]);
    setSummaryMap(sumMap);
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-departments-live',
    tables: ADMIN_DEPTS_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
  });

  useEffect(() => {
    if (roleInfo?.role !== 'admin' || !selectedPieDeptId) return;
    let cancelled = false;
    fetchDepartmentBatchCounts(selectedPieDeptId).then((map) => {
      if (!cancelled) setDeptBatchCounts(map);
    });
    return () => {
      cancelled = true;
    };
  }, [roleInfo?.role, selectedPieDeptId, departments, summaryMap]);

  const stats = useMemo(() => {
    let totalStudents = 0;
    let emptyCount = 0;
    for (const d of departments) {
      const sc = summaryMap.get(d.id)?.student_count ?? 0;
      totalStudents += sc;
      if (sc === 0) emptyCount += 1;
    }
    return {
      totalDepts: departments.length,
      totalStudents,
      emptyCount,
    };
  }, [departments, summaryMap]);

  const filteredDepts = useMemo(() => {
    if (!onlyEmpty) return departments;
    return departments.filter((d) => (summaryMap.get(d.id)?.student_count ?? 0) === 0);
  }, [departments, summaryMap, onlyEmpty]);

  const deptPieItems = useMemo(
    () =>
      batches.map((b) => ({
        id: b.id,
        label: b.name,
        count: deptBatchCounts.get(b.id) ?? 0,
      })),
    [batches, deptBatchCounts],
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

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('departmentsAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('departmentsAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('addDepartmentBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={Building2}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={t('totalDepartmentsStat')}
          value={stats.totalDepts}
          loading={loading}
          onClick={() => setSearchParams({}, { replace: true })}
        />
        <StatCard
          icon={GraduationCap}
          iconClassName="bg-[#EEF2FF] text-[#2563EB]"
          label={t('totalStudentsStat')}
          value={stats.totalStudents}
          loading={loading}
        />
        <StatCard
          icon={AlertCircle}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={t('emptyDepartmentsStat')}
          value={stats.emptyCount}
          hint={onlyEmpty ? t('clearFilterBtn') : t('clickToShowHint')}
          loading={loading}
          active={onlyEmpty}
          className="col-span-2 sm:col-span-1"
          onClick={() => setSearchParams(onlyEmpty ? {} : { filter: 'empty' }, { replace: true })}
        />
      </div>

      {onlyEmpty && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>{t('emptyDepartmentsStat')}</span>
          <button
            type="button"
            onClick={() => setSearchParams({}, { replace: true })}
            className="underline cursor-pointer"
          >
            {t('clearFilterBtn')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Departments List */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-[#E6DDD2]">
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-[#E6DDD2]">
          {loading ? (
            <div className="px-4 py-10 text-center">
              <LoadingSpinner size="md" label={t('loadingData')} />
            </div>
          ) : filteredDepts.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <Building2 className="w-8 h-8 text-[#5F5A54]/60 mx-auto" />
              <p className="text-xs font-bold text-[#5F5A54]">{t('noDepartmentsYet')}</p>
            </div>
          ) : (
            filteredDepts.map((d) => {
              const s = summaryMap.get(d.id) ?? { student_count: 0, course_count: 0 };
              return (
                <div key={d.id} className="px-4 py-4 flex items-center gap-2.5">
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm text-[#1A1A1A] truncate">
                      {isRTL ? d.name_ar || d.name_en : d.name_en}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EEF2FF] text-[#2563EB] shrink-0">
                      {s.student_count} {t('studentsCountLabel')}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030] shrink-0">
                      {s.course_count} {t('totalCoursesStat')}
                    </span>
                  </div>
                  <div className="shrink-0">{renderActions(d)}</div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block">
          <table className="w-full text-sm">
            <thead className="bg-[#F3EAE0] border-b border-[#E6DDD2] text-xs font-extrabold text-[#5F5A54]">
              <tr>
                <th className="px-4 py-3 text-start first:rounded-ss-2xl">{t('departmentLabel')}</th>
                <th className="px-4 py-3 text-start">{t('deptCodeLabel')}</th>
                <th className="px-4 py-3 text-start">{t('studentsCountLabel')}</th>
                <th className="px-4 py-3 text-start">{t('totalCoursesStat')}</th>
                <th className="px-4 py-3 text-end last:rounded-se-2xl">{t('actionsColHeader')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD2]">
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
                      <td className="px-4 py-3 font-bold text-[#1A1A1A]">
                        {isRTL ? d.name_ar || d.name_en : d.name_en}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-[#5F5A54]">
                        <span dir="ltr">{d.code}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#EEF2FF] text-[#2563EB]">
                          {s.student_count}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                          {s.course_count}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-end">{renderActions(d)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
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
              <button
                type="button"
                disabled={deleteBusy}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C62828] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t('deleteLabel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
