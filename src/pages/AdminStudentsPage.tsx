import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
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
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { BatchRow, DepartmentRow, StudentAdminRow } from '../lib/types';

const ADMIN_STUDENTS_TABLES = [
  { table: 'students' },
  { table: 'batches' },
];

export const AdminStudentsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [students, setStudents] = useState<StudentAdminRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [overallCount, setOverallCount] = useState<number | null>(null);
  const [deptCount, setDeptCount] = useState<number | null>(null);
  const [batchCount, setBatchCount] = useState<number | null>(null);

  // Filters (scoped to one department at a time, synced with URL)
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') ?? '';
  const batchFilter = searchParams.get('batch') ?? 'all';
  const deptFilter = Number(searchParams.get('dept')) || 1;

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

  // Add / Edit Student Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudentAdminRow | null>(null);
  const [studentId, setStudentId] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentDeptId, setStudentDeptId] = useState<number>(1);
  const [batchId, setBatchId] = useState<number>(0);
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

  const loadAll = useCallback(async () => {
    const selectedBatchId = batchFilter !== 'all' ? Number(batchFilter) : null;
    let studentQuery = supabase
      .from('students')
      .select('student_id, auth_user_id, full_name, department_id, semester, batch_id, google_email, status, created_at')
      .eq('department_id', deptFilter)
      .order('student_id');
    if (selectedBatchId) {
      studentQuery = studentQuery.eq('batch_id', selectedBatchId);
    }

    const [sRes, bRes, dRes, overallRes, deptCountRes, batchCountRes] = await Promise.all([
      studentQuery,
      supabase.from('batches').select('*').order('entry_year', { ascending: false }),
      supabase.from('departments').select('id, code, name_en, name_ar').order('id'),
      supabase.from('students').select('student_id', { count: 'exact', head: true }),
      supabase.from('students').select('student_id', { count: 'exact', head: true }).eq('department_id', deptFilter),
      selectedBatchId
        ? supabase.from('students').select('student_id', { count: 'exact', head: true }).eq('batch_id', selectedBatchId)
        : Promise.resolve({ count: null }),
    ]);
    if (sRes.data) setStudents(sRes.data as StudentAdminRow[]);
    if (bRes.data) setBatches(bRes.data as BatchRow[]);
    if (overallRes.count != null) setOverallCount(overallRes.count);
    if (deptCountRes.count != null) setDeptCount(deptCountRes.count);
    setBatchCount(selectedBatchId ? (batchCountRes.count ?? 0) : null);

    if (dRes.data) {
      const depts = dRes.data as DepartmentRow[];
      setDepartments(depts);
      if (depts.length > 0 && !depts.some((d) => d.id === deptFilter)) {
        updateFilterParam('dept', String(depts[0].id));
      }
    }
  }, [deptFilter, batchFilter, updateFilterParam]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: `admin-students-dept-${deptFilter}-batch-${batchFilter}`,
    tables: ADMIN_STUDENTS_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
  });

  const deptById = useMemo(() => {
    const m = new Map<number, DepartmentRow>();
    for (const d of departments) m.set(d.id, d);
    return m;
  }, [departments]);

  const batchById = useMemo(() => {
    const m = new Map<number, BatchRow>();
    for (const b of batches) m.set(b.id, b);
    return m;
  }, [batches]);

  const deptBatches = batches;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (q) {
        const hay = `${s.student_id} ${s.full_name} ${s.google_email ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, search]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function openAddModal() {
    const preferredBatch =
      batchFilter !== 'all'
        ? batchById.get(Number(batchFilter))
        : batches[0];
    setEditing(null);
    setStudentId('');
    setFullName('');
    setStudentDeptId(deptFilter || departments[0]?.id || 1);
    setBatchId(preferredBatch?.id ?? 0);
    setPassword('');
    setErr(null);
    setModalOpen(true);
  }

  function openEditModal(s: StudentAdminRow) {
    setEditing(s);
    setStudentId(s.student_id);
    setFullName(s.full_name);
    setStudentDeptId(s.department_id);
    setBatchId(s.batch_id ?? 0);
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
    const targetBatch = batchId ? batchById.get(batchId) : null;
    if (!targetBatch) {
      setErr('Please select a batch');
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
            semester: targetBatch.current_semester,
            batch_id: targetBatch.id,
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
          batch_id: targetBatch.id,
          password,
        });
        if (res.errors?.length) {
          throw new Error(res.errors[0].error);
        }
      }
      setModalOpen(false);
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
      await refreshNow();
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderActionButtons(s: StudentAdminRow) {
    const isActive = s.status === 'active';
    return (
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
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || deleteBusy || togglingId !== null} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('studentsAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('studentsAdminSub')}</p>
        </div>
        <button
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          {t('addStudentBtn')}
        </button>
      </div>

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
            const b = batchFilter !== 'all' ? batchById.get(Number(batchFilter)) : null;
            return b ? `${b.name} · ${t('semesterLabel')} ${b.current_semester}` : t('selectedBatchStat');
          })()}
          value={batchFilter !== 'all' ? (batchCount ?? '—') : (deptCount ?? '—')}
          loading={loading && deptCount === null}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 flex flex-col lg:flex-row lg:items-end gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => updateFilterParam('q', e.target.value || null)}
            placeholder={t('searchStudentsPlaceholder')}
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
              onChange={(e) => {
                setSearchParams(
                  (prev) => {
                    const next = new URLSearchParams(prev);
                    next.set('dept', e.target.value);
                    next.delete('batch');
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
              {t('batchLabel')}
            </label>
            <select
              value={batchFilter}
              onChange={(e) => updateFilterParam('batch', e.target.value === 'all' ? null : e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-xs sm:text-sm font-bold"
            >
              <option value="all">{t('allBatches')}</option>
              {deptBatches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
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
              <Users className="w-8 h-8 text-[#5F5A54]/60 mx-auto" />
              <p className="text-xs font-bold text-[#5F5A54]">{t('noStudentsFound')}</p>
            </div>
          ) : (
            filtered.map((s) => {
              const dept = deptById.get(s.department_id);
              const batch = s.batch_id ? batchById.get(s.batch_id) : null;
              const isUnverified = !s.auth_user_id || s.status !== 'active';
              return (
                <div key={s.student_id} className="px-4 py-4 flex items-center gap-2.5">
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    {isUnverified && (
                      <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                    )}
                    <p className="font-bold text-sm text-[#1A1A1A] truncate">{s.full_name}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <CopyBadge value={s.student_id} />
                    {batch ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339] shrink-0">
                        {batch.name}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#8D5500] shrink-0">
                        {dept ? (isRTL ? dept.name_ar || dept.code : dept.code) : s.department_id} ·{' '}
                        {isRTL ? `ف${s.semester}` : `S${s.semester}`}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0">{renderActionButtons(s)}</div>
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
                <th className="px-4 py-3 text-start first:rounded-ss-2xl">{t('fullNameLabel')}</th>
                <th className="px-4 py-3 text-start">{t('studentIdLabel')}</th>
                <th className="px-4 py-3 text-start">{t('batchLabel')}</th>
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
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
                    {t('noStudentsFound')}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const dept = deptById.get(s.department_id);
                  const batch = s.batch_id ? batchById.get(s.batch_id) : null;
                  const isUnverified = !s.auth_user_id || s.status !== 'active';
                  return (
                    <tr key={s.student_id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-4 py-3.5 font-bold text-[#1A1A1A]">
                        <div className="flex items-center gap-2">
                          {isUnverified && (
                            <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                          )}
                          <span>{s.full_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <CopyBadge value={s.student_id} />
                      </td>
                      <td className="px-4 py-3.5">
                        {batch ? (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]">
                            {batch.name}
                          </span>
                        ) : (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#8D5500]">
                            {dept ? (isRTL ? dept.name_ar || dept.code : dept.code) : s.department_id} ·{' '}
                            {t('semesterLabel')} {s.semester}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-end">{renderActionButtons(s)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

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

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('batchLabel')}</label>
                <select
                  required
                  value={batchId || ''}
                  onChange={(e) => setBatchId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-white text-sm font-bold"
                >
                  {batches.length === 0 && <option value="">{t('noBatchesYet')}</option>}
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {batchId > 0 && (() => {
                  const b = batchById.get(batchId);
                  if (!b) return null;
                  return (
                    <div className="mt-2 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2 flex items-center justify-between text-xs font-bold text-[#5F5A54]">
                      <span>{b.name}</span>
                      <span className="text-[#C46339]">
                        {t('semesterLabel')} {b.current_semester}
                      </span>
                    </div>
                  );
                })()}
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
    </div>
  );
};
