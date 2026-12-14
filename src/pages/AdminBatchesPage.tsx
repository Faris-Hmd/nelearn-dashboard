import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  ChevronDown,
  Edit3,
  Eye,
  GraduationCap,
  Layers,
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
import { fetchBatchDepartmentCounts } from '../lib/stats';
import { supabase } from '../lib/supabase';
import type { BatchRow, DepartmentRow } from '../lib/types';

const ADMIN_BATCHES_TABLES = [
  { table: 'batches' },
  { table: 'students' },
];

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const ENTRY_YEARS = Array.from({ length: 13 }, (_, i) => 2030 - i);

export const AdminBatchesPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [studentCounts, setStudentCounts] = useState<Map<number, number>>(new Map());
  const [selectedPieBatchId, setSelectedPieBatchId] = useState<number>(0);
  const [batchDeptCounts, setBatchDeptCounts] = useState<Map<number, number>>(new Map());

  // Filter from URL (?filter=empty)
  const [searchParams, setSearchParams] = useSearchParams();
  const onlyEmpty = searchParams.get('filter') === 'empty';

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

  // Add / Edit Batch Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BatchRow | null>(null);
  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [entryYear, setEntryYear] = useState('2025');
  const [currentSemester, setCurrentSemester] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // View Students Modal (read-only, loaded on demand)
  const [viewTarget, setViewTarget] = useState<BatchRow | null>(null);
  const [viewStudents, setViewStudents] = useState<
    Array<{ student_id: string; full_name: string; status: string }>
  >([]);
  const [viewLoading, setViewLoading] = useState(false);

  // Delete Modal
  const [deleteTarget, setDeleteTarget] = useState<BatchRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [bRes, dRes, cRes] = await Promise.all([
      supabase.from('batches').select('*').order('entry_year', { ascending: false }),
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.rpc('get_batch_student_counts'),
    ]);
    if (bRes.data) {
      const list = bRes.data as BatchRow[];
      setBatches(list);
      setSelectedPieBatchId((prev) => (prev && list.some((b) => b.id === prev) ? prev : list[0]?.id ?? 0));
    }
    if (dRes.data) setDepartments(dRes.data as DepartmentRow[]);
    if (cRes.data) {
      const map = new Map<number, number>();
      for (const row of cRes.data as Array<{ batch_id: number; student_count: number }>) {
        map.set(Number(row.batch_id), Number(row.student_count));
      }
      setStudentCounts(map);
    }
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-batches-live',
    tables: ADMIN_BATCHES_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
  });

  useEffect(() => {
    if (roleInfo?.role !== 'admin' || !selectedPieBatchId) return;
    let cancelled = false;
    fetchBatchDepartmentCounts(selectedPieBatchId).then((map) => {
      if (!cancelled) setBatchDeptCounts(map);
    });
    return () => {
      cancelled = true;
    };
  }, [roleInfo?.role, selectedPieBatchId, batches, studentCounts]);

  const filteredBatches = useMemo(() => {
    return batches.filter((b) => {
      if (onlyEmpty && (studentCounts.get(b.id) ?? 0) > 0) return false;
      return true;
    });
  }, [batches, onlyEmpty, studentCounts]);

  const batchPieItems = useMemo(
    () =>
      departments.map((d) => ({
        id: d.id,
        label: isRTL ? d.name_ar || d.name_en : d.name_en,
        count: batchDeptCounts.get(d.id) ?? 0,
      })),
    [departments, batchDeptCounts, isRTL],
  );

  const stats = useMemo(() => {
    let shownStudents = 0;
    let emptyCount = 0;
    for (const b of filteredBatches) {
      const c = studentCounts.get(b.id) ?? 0;
      shownStudents += c;
      if (c === 0) emptyCount += 1;
    }
    return {
      totalShown: filteredBatches.length,
      shownStudents,
      emptyCount,
    };
  }, [filteredBatches, studentCounts]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function suggestBatchName(yr: string): string {
    return isRTL ? `دفعة ${yr}`.trim() : `Batch ${yr}`.trim();
  }

  function openAddModal() {
    const defYear = '2025';
    setEditing(null);
    setEntryYear(defYear);
    setCurrentSemester(1);
    setName(suggestBatchName(defYear));
    setNameTouched(false);
    setErr(null);
    setModalOpen(true);
  }

  function openEditModal(b: BatchRow) {
    setEditing(b);
    setEntryYear(String(b.entry_year));
    setCurrentSemester(b.current_semester);
    setName(b.name);
    setNameTouched(true);
    setErr(null);
    setModalOpen(true);
  }

  async function handleSaveBatch(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const yr = Math.round(Number(entryYear));
    if (!Number.isFinite(yr) || yr < 1990 || yr > 2100) {
      setErr('Please enter a valid entry year (1990–2100)');
      return;
    }
    const cleanName = name.trim() || suggestBatchName(String(yr));

    setBusy(true);
    try {
      if (editing) {
        const { error } = await supabase
          .from('batches')
          .update({
            name: cleanName,
            entry_year: yr,
            current_semester: currentSemester,
          })
          .eq('id', editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('batches').insert({
          name: cleanName,
          entry_year: yr,
          current_semester: currentSemester,
        });
        if (error) throw error;
      }

      setModalOpen(false);
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save batch');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteErr(null);
    try {
      const { error } = await supabase.from('batches').delete().eq('id', deleteTarget.id);
      if (error) {
        setDeleteErr(
          error.code === '23503'
            ? t('cannotDeleteBatchWithStudents')
            : error.message,
        );
        return;
      }
      setDeleteTarget(null);
      await refreshNow();
    } finally {
      setDeleteBusy(false);
    }
  }

  async function openViewModal(b: BatchRow) {
    setViewTarget(b);
    setViewStudents([]);
    setViewLoading(true);
    try {
      const { data } = await supabase
        .from('students')
        .select('student_id, full_name, status')
        .eq('batch_id', b.id)
        .order('student_id');
      setViewStudents((data ?? []) as Array<{ student_id: string; full_name: string; status: string }>);
    } finally {
      setViewLoading(false);
    }
  }

  function renderActions(b: BatchRow) {
    return (
      <ActionMenu
        items={[
          {
            label: t('studentsCountLabel'),
            icon: Eye,
            iconClassName: 'text-[#2563EB]',
            onClick: () => void openViewModal(b),
          },
          {
            label: t('editBatchBtn'),
            icon: Edit3,
            iconClassName: 'text-[#D08030]',
            onClick: () => openEditModal(b),
          },
          {
            label: t('deleteLabel'),
            icon: Trash2,
            iconClassName: 'text-[#C62828]',
            labelClassName: 'text-[#C62828]',
            onClick: () => {
              setDeleteErr(null);
              setDeleteTarget(b);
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
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('batchesAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('batchesAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {t('addBatchBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={Layers}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={t('totalBatchesStat')}
          value={stats.totalShown}
          loading={loading}
        />
        <StatCard
          icon={GraduationCap}
          iconClassName="bg-[#EEF2FF] text-[#2563EB]"
          label={t('studentsInShownBatchesStat')}
          value={stats.shownStudents}
          loading={loading}
        />
        <StatCard
          icon={Calendar}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={t('emptyBatchesStat')}
          value={stats.emptyCount}
          hint={onlyEmpty ? t('clearFilterBtn') : t('clickToShowHint')}
          loading={loading}
          active={onlyEmpty}
          className="col-span-2 sm:col-span-1"
          onClick={() => updateFilterParam('filter', onlyEmpty ? null : 'empty')}
        />
      </div>

      {onlyEmpty && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>{t('emptyBatchesStat')}</span>
          <button
            type="button"
            onClick={() => updateFilterParam('filter', null)}
            className="underline cursor-pointer"
          >
            {t('clearFilterBtn')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 bg-white rounded-2xl border border-[#E6DDD2]">
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-[#E6DDD2]">
          {loading ? (
            <div className="px-4 py-10 text-center">
              <LoadingSpinner size="md" label={t('loadingData')} />
            </div>
          ) : filteredBatches.length === 0 ? (
            <div className="px-4 py-10 text-center space-y-2">
              <Layers className="w-8 h-8 text-[#5F5A54]/60 mx-auto" />
              <p className="text-xs font-bold text-[#5F5A54]">{t('noBatchesYet')}</p>
            </div>
          ) : (
            filteredBatches.map((b) => {
              const count = studentCounts.get(b.id) ?? 0;
              return (
                <div key={b.id} className="px-4 py-4 flex items-center gap-2.5">
                  <p className="flex-1 min-w-0 font-bold text-sm text-[#1A1A1A] truncate">{b.name}</p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339] shrink-0">
                      {t('semesterLabel')} {b.current_semester}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#8D5500] shrink-0">
                      {count} {t('studentsCountLabel')}
                    </span>
                  </div>
                  <div className="shrink-0">{renderActions(b)}</div>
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
                <th className="px-4 py-3 text-start first:rounded-ss-2xl">{t('batchNameLabel')}</th>
                <th className="px-4 py-3 text-start">{t('currentSemesterLabel')}</th>
                <th className="px-4 py-3 text-start">{t('studentsCountLabel')}</th>
                <th className="px-4 py-3 text-end last:rounded-se-2xl">{t('actionsColHeader')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD2]">
              {loading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center">
                    <LoadingSpinner size="md" label={t('loadingData')} />
                  </td>
                </tr>
              ) : filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
                    {t('noBatchesYet')}
                  </td>
                </tr>
              ) : (
                filteredBatches.map((b) => {
                  const count = studentCounts.get(b.id) ?? 0;
                  return (
                    <tr key={b.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-4 py-3 font-bold text-[#1A1A1A]">{b.name}</td>
                      <td className="px-4 py-3">
                        <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]">
                          {t('semesterLabel')} {b.current_semester}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-[#1A1A1A]">
                        {count} {t('studentsCountLabel')}
                      </td>
                      <td className="px-4 py-3 text-end">{renderActions(b)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </div>

        <div className="xl:col-span-5 h-full">
          <DistributionPieCard
            title={t('batchDeptsPieTitle')}
            subtitleUnit={t('studentsInBatchLabel')}
            centerLabel={t('totalStudentsStat')}
            emptyText={t('noStudentsInBatch')}
            loadingText={t('loadingData')}
            loading={loading}
            options={batches.map((b) => ({ id: b.id, label: b.name }))}
            selectedId={selectedPieBatchId}
            onSelectChange={setSelectedPieBatchId}
            items={batchPieItems}
          />
        </div>
      </div>

      {/* Add / Edit Batch Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveBatch}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editing ? t('editBatchBtn') : t('addBatchBtn')}
              </h3>
              <button type="button" disabled={busy} onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">{err}</div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('entryYearLabel')}</label>
                  <div className="relative">
                    <select
                      value={entryYear}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEntryYear(val);
                        if (!nameTouched) setName(suggestBatchName(val));
                      }}
                      className="w-full appearance-none ps-3 pe-9 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-bold"
                    >
                      {ENTRY_YEARS.map((yr) => (
                        <option key={yr} value={String(yr)}>
                          {yr}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#5F5A54] pointer-events-none absolute top-1/2 -translate-y-1/2 end-3" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('currentSemesterLabel')}</label>
                  <div className="relative">
                    <select
                      value={currentSemester}
                      onChange={(e) => setCurrentSemester(Number(e.target.value))}
                      className="w-full appearance-none ps-3 pe-9 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-bold"
                    >
                      {SEMESTERS.map((s) => (
                        <option key={s} value={s}>
                          {t('semesterLabel')} {s}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#5F5A54] pointer-events-none absolute top-1/2 -translate-y-1/2 end-3" />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('batchNameLabel')}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setNameTouched(true);
                    setName(e.target.value);
                  }}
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

      {/* View Batch Students Modal (read-only) */}
      {viewTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-extrabold text-base truncate">{viewTarget.name}</h3>
                <p className="text-[11px] text-white/70">
                  {studentCounts.get(viewTarget.id) ?? 0} {t('studentsCountLabel')} ·{' '}
                  {t('semesterLabel')} {viewTarget.current_semester}
                </p>
              </div>
              <button type="button" onClick={() => setViewTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-[#E6DDD2] flex-1">
              {viewLoading ? (
                <div className="py-8 text-center">
                  <LoadingSpinner size="md" label={t('loadingData')} />
                </div>
              ) : viewStudents.length === 0 ? (
                <p className="py-8 text-center text-xs font-bold text-[#5F5A54]">
                  {t('noStudentsFound')}
                </p>
              ) : (
                viewStudents.map((s) => (
                  <div key={s.student_id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1A1A1A] truncate">{s.full_name}</p>
                      <p className="text-[11px] text-[#5F5A54]">
                        <span dir="ltr">{s.student_id}</span>
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        s.status === 'active'
                          ? 'bg-[#E6F7EE] text-[#00A450]'
                          : 'bg-[#FDECEC] text-[#C62828]'
                      }`}
                    >
                      {s.status === 'active' ? t('activeBadge') : t('inactiveBadge')}
                    </span>
                  </div>
                ))
              )}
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
                <h3 className="font-extrabold text-base">{t('deleteBatchTitle')}</h3>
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
              <p className="text-sm font-bold text-[#1A1A1A]">{t('deleteBatchConfirm')}</p>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3.5 py-2.5 text-xs font-extrabold text-[#1A1A1A]">
                {deleteTarget.name}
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
    </div>
  );
};
