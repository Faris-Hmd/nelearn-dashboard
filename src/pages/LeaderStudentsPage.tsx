import React, { useCallback, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  Printer,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { CopyBadge } from '../components/CopyBadge';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingPanel } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { downloadWordDoc, downloadXlsx, openPrintableReport } from '../lib/exportGrades';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { CohortSubgroupRow, StudentAdminRow } from '../lib/types';

const LEADER_STUDENT_TABLES = [{ table: 'students' }, { table: 'cohort_subgroups' }];

export const LeaderStudentsPage: React.FC = () => {
  const { roleInfo, isRTL } = useAuth();
  const cohortId = roleInfo?.leaderCohortId ?? null;
  const deptId = roleInfo?.leaderDepartmentId ?? null;
  const semester = roleInfo?.leaderSemester ?? null;

  const [students, setStudents] = useState<StudentAdminRow[]>([]);
  const [subgroups, setSubgroups] = useState<CohortSubgroupRow[]>([]);
  const [deptName, setDeptName] = useState<string>('');
  const [deptCode, setDeptCode] = useState<string>('');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'id'>('name');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSort, setExportSort] = useState<'name' | 'id'>('name');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StudentAdminRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [fullName, setFullName] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [entryYear, setEntryYear] = useState(String(new Date().getFullYear()));
  const [subgroupId, setSubgroupId] = useState('');

  const [resetTarget, setResetTarget] = useState<StudentAdminRow | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetSaving, setResetSaving] = useState(false);
  const [resetErr, setResetErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(null), 3000);
  }

  const loadData = useCallback(async () => {
    if (!deptId || !semester) return;
    const [sRes, sgRes, dRes] = await Promise.all([
      supabase
        .from('students')
        .select('*')
        .eq('department_id', deptId)
        .eq('semester', semester)
        .order('full_name'),
      cohortId
        ? supabase.from('cohort_subgroups').select('*').eq('cohort_id', cohortId).order('code')
        : Promise.resolve({ data: [] }),
      supabase.from('departments').select('code, name_en, name_ar').eq('id', deptId).maybeSingle(),
    ]);
    if (sRes.data) setStudents(sRes.data as StudentAdminRow[]);
    if (sgRes.data) setSubgroups(sgRes.data as CohortSubgroupRow[]);
    if (dRes.data) {
      const d = dRes.data as { code: string; name_en: string; name_ar: string | null };
      setDeptName(isRTL ? d.name_ar || d.name_en : d.name_en);
      setDeptCode(d.code || '');
    }
  }, [cohortId, deptId, semester, isRTL]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'leader-students-live',
    tables: LEADER_STUDENT_TABLES,
    onLoad: loadData,
    enabled: Boolean(deptId && semester),
  });

  const subgroupCodeById = useMemo(() => {
    const m = new Map<number, string>();
    for (const sg of subgroups) m.set(sg.id, sg.code);
    return m;
  }, [subgroups]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? students
      : students.filter(
          (s) =>
            s.full_name.toLowerCase().includes(q) ||
            s.student_id.toLowerCase().includes(q) ||
            (s.google_email ?? '').toLowerCase().includes(q),
        );
    return [...list].sort((a, b) =>
      sortBy === 'id'
        ? a.student_id.localeCompare(b.student_id, undefined, { numeric: true })
        : a.full_name.localeCompare(b.full_name, isRTL ? 'ar' : 'en'),
    );
  }, [students, search, sortBy, isRTL]);

  const stats = useMemo(() => {
    const withLogin = students.filter((s) => Boolean(s.auth_user_id)).length;
    const yearsCount = new Set(students.map((s) => s.entry_year)).size;
    return { total: students.length, withLogin, groups: subgroups.length, yearsCount };
  }, [students, subgroups.length]);

  function getExportList() {
    return [...filtered].sort((a, b) =>
      exportSort === 'id'
        ? a.student_id.localeCompare(b.student_id, undefined, { numeric: true })
        : a.full_name.localeCompare(b.full_name, isRTL ? 'ar' : 'en'),
    );
  }

  function getExportBaseName() {
    const safeDept = (deptCode || `Dept${deptId ?? ''}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
    const today = new Date().toISOString().slice(0, 10);
    return `${safeDept}_Sem${semester ?? ''}_Students_${today}`;
  }

  function buildExportData() {
    const list = getExportList();
    const deptLabel = deptName || deptCode || `#${deptId ?? ''}`;
    const title = isRTL
      ? `${deptLabel} — الفصل ${semester}`
      : `${deptLabel} — Semester ${semester}`;
    const subtitle = `${list.length} ${isRTL ? 'طالب' : 'students'} · ${formatReadableDate()}`;
    const headers = [
      '#',
      isRTL ? 'الاسم الكامل' : 'Full Name',
      isRTL ? 'الرقم الجامعي' : 'Student ID',
    ];
    const rows = list.map((s, idx) => [idx + 1, s.full_name, s.student_id]);
    return { title, subtitle, headers, rows };
  }

  function handleExportExcel() {
    const { title, subtitle, headers, rows } = buildExportData();
    downloadXlsx({
      filename: `${getExportBaseName()}.xlsx`,
      sheetName: `${deptCode || 'Cohort'}_S${semester ?? ''}`,
      title,
      subtitle,
      headers,
      rows,
      isRTL,
    });
  }

  function formatReadableDate() {
    return new Date().toLocaleDateString(isRTL ? 'ar-EG' : 'en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  function handleExportPdf() {
    const { title, subtitle, headers, rows } = buildExportData();
    openPrintableReport({
      title,
      subtitle,
      stats: [],
      headers,
      rows,
      isRTL,
    });
  }

  function handleExportWord() {
    const { title, subtitle, headers, rows } = buildExportData();
    downloadWordDoc({
      filename: `${getExportBaseName()}.doc`,
      title,
      subtitle,
      headers,
      rows,
      isRTL,
    });
  }

  const hasMultipleYears = useMemo(() => {
    const years = new Set(students.map((s) => s.entry_year));
    return years.size > 1;
  }, [students]);

  const groupedByYear = useMemo(() => {
    if (!hasMultipleYears) {
      return [{ year: null as number | null, items: filtered }];
    }
    const map = new Map<number, StudentAdminRow[]>();
    for (const s of filtered) {
      const yr = s.entry_year;
      const arr = map.get(yr) ?? [];
      arr.push(s);
      map.set(yr, arr);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, items]) => ({ year, items }));
  }, [filtered, hasMultipleYears]);

  function openAdd() {
    setEditing(null);
    setStudentId('');
    setPassword('');
    setPasswordTouched(false);
    setFullName('');
    setGoogleEmail('');
    setEntryYear(String(new Date().getFullYear()));
    setSubgroupId('');
    setErr(null);
    setModalOpen(true);
  }

  function openEdit(s: StudentAdminRow) {
    setEditing(s);
    setStudentId(s.student_id);
    setPassword('');
    setPasswordTouched(true);
    setFullName(s.full_name);
    setGoogleEmail(s.google_email ?? '');
    setEntryYear(String(s.entry_year ?? new Date().getFullYear()));
    setSubgroupId(s.subgroup_id ? String(s.subgroup_id) : '');
    setErr(null);
    setModalOpen(true);
  }

  function openReset(s: StudentAdminRow) {
    setResetTarget(s);
    setResetPassword(s.student_id);
    setResetErr(null);
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget || resetPassword.trim().length < 6) {
      setResetErr(isRTL ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    setResetSaving(true);
    setResetErr(null);
    try {
      await callEdgeFunction('assign-cohort-leader', {
        action: 'reset_student_password',
        student_id: resetTarget.student_id,
        new_password: resetPassword.trim(),
      });
      setResetTarget(null);
      showToast(isRTL ? 'تم تعيين كلمة مرور الطالب بنجاح' : 'Student password updated successfully');
      await refreshNow();
    } catch (e) {
      setResetErr(e instanceof Error ? e.message : 'Failed to reset password');
    } finally {
      setResetSaving(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!deptId || !semester) return;
    setSaving(true);
    setErr(null);
    try {
      if (editing) {
        const { error } = await supabase
          .from('students')
          .update({
            full_name: fullName.trim(),
            google_email: googleEmail.trim() || null,
            entry_year: Number(entryYear) || new Date().getFullYear(),
            subgroup_id: subgroupId ? Number(subgroupId) : null,
          })
          .eq('student_id', editing.student_id);
        if (error) {
          setErr(error.message);
          return;
        }
      } else {
        const finalPassword = (password.trim() || studentId.trim());
        if (finalPassword.length < 6) {
          setErr(isRTL ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
          return;
        }
        await callEdgeFunction('assign-cohort-leader', {
          action: 'create_student',
          student_id: studentId.trim(),
          full_name: fullName.trim(),
          google_email: googleEmail.trim() || null,
          entry_year: Number(entryYear) || new Date().getFullYear(),
          subgroup_id: subgroupId ? Number(subgroupId) : null,
          department_id: deptId,
          semester,
          password: finalPassword,
        });
        showToast(isRTL ? 'تمت إضافة الطالب وتفعيل الدخول' : 'Student added with login enabled');
      }
      setModalOpen(false);
      await refreshNow();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save student');
    } finally {
      setSaving(false);
    }
  }

  if (roleInfo?.role !== 'cohort_leader') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center text-sm font-bold text-[#5F5A54]">
        {isRTL ? 'هذه الصفحة مخصصة لقائد الدفعة فقط.' : 'This page is for cohort leaders only.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <LoadingBar active={loading || refreshing} />

      {toast && (
        <div className="fixed bottom-5 end-5 z-50 bg-[#1B1B1B] text-white border-b-2 border-[#00A450] px-4 py-2.5 rounded-xl text-xs font-extrabold shadow-lg">
          {toast}
        </div>
      )}

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">
            {isRTL ? 'طلاب الدفعة' : 'Cohort Students'}
          </h1>
          <p className="text-xs font-bold text-[#5F5A54] mt-0.5">
            {isRTL
              ? `الفصل ${semester} · ${students.length} طالب`
              : `Semester ${semester} · ${students.length} students`}
          </p>
        </div>
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4 shrink-0" />
          {isRTL ? 'إضافة طالب' : 'Add Student'}
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
        <StatCard
          icon={Users}
          label={isRTL ? 'إجمالي الطلاب' : 'Total Students'}
          value={stats.total}
          loading={loading}
        />
        <StatCard
          icon={Building2}
          iconClassName="bg-[#E3F2FD] text-[#1565C0]"
          label={isRTL ? 'القسم' : 'Department'}
          value={deptName || '—'}
          loading={loading}
        />
        <StatCard
          icon={Calendar}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={isRTL ? 'الفصل الدراسي' : 'Semester'}
          value={semester ?? '—'}
          loading={loading}
        />
        <StatCard
          icon={Layers}
          iconClassName="bg-[#E6F7EE] text-[#00A450]"
          label={isRTL ? 'المجموعات' : 'Groups'}
          value={stats.groups}
          loading={loading}
        />
      </div>

      {/* Search, Sort & Export */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-[#5F5A54] shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isRTL ? 'بحث بالاسم أو الرقم الجامعي أو البريد...' : 'Search by name, ID, or email...'}
            className="flex-1 min-w-0 text-sm bg-transparent outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-xl border border-[#E6DDD2] bg-[#FAF7F2] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setSortBy('name')}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                sortBy === 'name' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54]'
              }`}
            >
              {isRTL ? 'أ–ي' : 'A–Z'}
            </button>
            <button
              type="button"
              onClick={() => setSortBy('id')}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                sortBy === 'id' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54]'
              }`}
            >
              {isRTL ? 'الرقم' : 'ID'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setExportSort(sortBy);
              setExportOpen(true);
            }}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E6DDD2] bg-white hover:border-[#C46339] hover:text-[#C46339] text-[#1A1A1A] text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-[#C46339]" />
            <span>{isRTL ? 'تصدير' : 'Export'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingPanel />
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-12 text-center space-y-2">
          <Users className="w-10 h-10 text-[#5F5A54]/60 mx-auto" />
          <p className="text-sm font-bold text-[#5F5A54]">
            {isRTL ? 'لا يوجد طلاب في هذه الدفعة' : 'No students found in this cohort'}
          </p>
        </div>
      ) : (
        <table className="w-full table-fixed text-sm border-separate border-spacing-0">
          <thead className="bg-[#C46339] text-xs font-extrabold text-white">
            <tr>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] first:rounded-ss-2xl text-center px-2 w-[40px] sm:w-[46px]">
                #
              </th>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] text-start px-2.5 sm:px-4">
                {isRTL ? 'الطالب' : 'Student'}
              </th>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] last:rounded-se-2xl text-end px-2 sm:px-3 whitespace-nowrap w-[76px]">
                {isRTL ? 'إجراء' : 'Actions'}
              </th>
            </tr>
          </thead>
          <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
            {(() => {
              let rowCounter = 0;
              return groupedByYear.map((group) => (
                <React.Fragment key={group.year ?? 'all'}>
                  {group.year !== null && (
                    <tr>
                      <td
                        colSpan={3}
                        className="sticky top-[102px] z-[18] h-[38px] bg-[#F3EAE0] px-3 sm:px-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#3B332B]">
                            {isRTL ? `دفعة ${group.year}` : `Entry Year ${group.year}`}
                          </span>
                          <span className="text-[11px] font-bold text-[#5F5A54]">
                            {group.items.length} {isRTL ? 'طالب' : 'students'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  )}

                  {group.items.map((s) => {
                    rowCounter += 1;
                    const groupCode = s.subgroup_id
                      ? subgroupCodeById.get(s.subgroup_id) || `#${s.subgroup_id}`
                      : null;

                    return (
                      <tr key={s.student_id} className="hover:bg-[#FAF7F2]/60 transition-colors">
                        <td className="px-2 py-3 text-center text-xs font-bold text-[#5F5A54] tabular-nums">
                          {rowCounter}
                        </td>
                        <td className="px-2.5 sm:px-4 py-3 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="font-bold text-[#1A1A1A] text-sm truncate min-w-0 flex-1"
                              title={s.full_name}
                            >
                              {s.full_name}
                            </span>
                            <CopyBadge value={s.student_id} className="shrink-0" />
                          </div>
                        </td>
                        <td className="px-2 sm:px-3 py-3 text-end whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <InfoPopover title={s.full_name}>
                              <div className="space-y-2 text-xs">
                                <div>
                                  <p className="text-[10px] font-bold text-[#5F5A54]">
                                    {isRTL ? 'البريد الإلكتروني' : 'Email'}
                                  </p>
                                  <p className="font-bold text-[#1A1A1A] break-all" dir="ltr">
                                    {s.google_email || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold text-[#5F5A54]">
                                    {isRTL ? 'المجموعة' : 'Group'}
                                  </p>
                                  <p className="font-bold text-[#1A1A1A]">
                                    {groupCode || '—'}
                                  </p>
                                </div>
                              </div>
                            </InfoPopover>
                            <ActionMenu
                              ariaLabel={isRTL ? 'إجراءات الطالب' : 'Student actions'}
                              items={[
                                {
                                  label: isRTL ? 'تعديل البيانات' : 'Edit Student',
                                  icon: Edit3,
                                  onClick: () => openEdit(s),
                                },
                                {
                                  label: isRTL ? 'إعادة تعيين كلمة المرور' : 'Reset Password',
                                  icon: KeyRound,
                                  iconClassName: 'text-[#C46339]',
                                  onClick: () => openReset(s),
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ));
            })()}
          </tbody>
        </table>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#1A1A1A]">
                {editing
                  ? isRTL ? 'تعديل بيانات الطالب' : 'Edit Student'
                  : isRTL ? 'إضافة طالب جديد' : 'Add Student'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-[#FAF7F2] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {err && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold">{err}</div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'الرقم الجامعي' : 'Student ID'}
                </label>
                <input
                  required
                  disabled={Boolean(editing)}
                  dir="ltr"
                  value={studentId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStudentId(val);
                    if (!editing && !passwordTouched) {
                      setPassword(val);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm disabled:bg-[#FAF7F2]"
                />
              </div>
              {!editing && (
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'كلمة المرور المبدئية (تُملأ تلقائياً بالرقم الجامعي)' : 'Initial Password (auto-filled with Student ID)'}
                  </label>
                  <input
                    required
                    minLength={6}
                    dir="ltr"
                    value={password}
                    onChange={(e) => {
                      setPasswordTouched(true);
                      setPassword(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm font-mono"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'البريد الإلكتروني (Google)' : 'Google Email'}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  value={googleEmail}
                  onChange={(e) => setGoogleEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'سنة القبول' : 'Entry Year'}
                  </label>
                  <input
                    type="number"
                    required
                    value={entryYear}
                    onChange={(e) => setEntryYear(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'المجموعة' : 'Subgroup'}
                  </label>
                  <select
                    value={subgroupId}
                    onChange={(e) => setSubgroupId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    <option value="">{isRTL ? 'بدون' : 'None'}</option>
                    {subgroups.map((sg) => (
                      <option key={sg.id} value={sg.id}>
                        {sg.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-xs font-bold cursor-pointer"
              >
                {isRTL ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isRTL ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {exportOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-xs p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#1A1A1A]">
                {isRTL ? 'تصدير كشف الطلاب' : 'Export Student List'}
              </h2>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="p-1 rounded-lg hover:bg-[#FAF7F2] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#5F5A54]">
              {isRTL
                ? `اختر الترتيب والصيغة (${filtered.length} طالب):`
                : `Choose order & format (${filtered.length} students):`}
            </p>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-[#5F5A54]">
                {isRTL ? 'ترتيب الكشف' : 'Sort order'}
              </p>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2] p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setExportSort('name')}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    exportSort === 'name' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54]'
                  }`}
                >
                  {isRTL ? 'أبجدي (أ–ي)' : 'Alphabetical'}
                </button>
                <button
                  type="button"
                  onClick={() => setExportSort('id')}
                  className={`py-1.5 rounded-lg cursor-pointer transition-colors ${
                    exportSort === 'id' ? 'bg-[#1B1B1B] text-white' : 'text-[#5F5A54]'
                  }`}
                >
                  {isRTL ? 'الرقم الجامعي' : 'Student ID'}
                </button>
              </div>
            </div>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  handleExportExcel();
                }}
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6DDD2] hover:border-[#00A450] hover:bg-[#E6F7EE]/50 flex items-center gap-2.5 text-sm font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#00A450]" />
                <span>Excel (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  handleExportWord();
                }}
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6DDD2] hover:border-[#1565C0] hover:bg-[#E3F2FD]/50 flex items-center gap-2.5 text-sm font-bold cursor-pointer"
              >
                <FileText className="w-4 h-4 text-[#1565C0]" />
                <span>Word (.doc)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  handleExportPdf();
                }}
                className="w-full px-4 py-2.5 rounded-xl border border-[#E6DDD2] hover:border-[#C62828] hover:bg-[#FDECEC]/50 text-[#1A1A1A] flex items-center gap-2.5 text-sm font-bold cursor-pointer transition-colors"
              >
                <Printer className="w-4 h-4 text-[#C62828]" />
                <span>PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPassword}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-sm p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-[#1A1A1A] inline-flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#C46339]" />
                  {isRTL ? 'إعادة تعيين كلمة المرور' : 'Reset Student Password'}
                </h2>
                <p className="text-xs font-bold text-[#5F5A54] truncate mt-0.5">{resetTarget.full_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 rounded-lg hover:bg-[#FAF7F2] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetErr && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold">{resetErr}</div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                {isRTL ? 'كلمة المرور الجديدة (6 أحرف على الأقل)' : 'New Password (min 6 chars)'}
              </label>
              <input
                required
                minLength={6}
                dir="ltr"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm font-mono"
              />
              <p className="text-[11px] text-[#5F5A54] mt-1">
                {isRTL
                  ? 'يمكن للطالب تغيير كلمة المرور لاحقاً من داخل التطبيق.'
                  : 'The student can change this password later inside the app.'}
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-xs font-bold cursor-pointer"
              >
                {isRTL ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={resetSaving || resetPassword.trim().length < 6}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {resetSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isRTL ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
