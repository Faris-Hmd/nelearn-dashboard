import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, UserMinus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { callEdgeFunction, normalizeStaffEmail, supabase } from '../lib/supabase';
import type { CohortLeaderRow, CohortRow, StudentAdminRow } from '../lib/types';

interface Props {
  open: boolean;
  cohort: CohortRow | null;
  cohortLabel: string;
  currentLeader: CohortLeaderRow | null;
  onClose: () => void;
  onSaved: () => void;
}

export const CohortLeaderModal: React.FC<Props> = ({
  open,
  cohort,
  cohortLabel,
  currentLeader,
  onClose,
  onSaved,
}) => {
  const { isRTL } = useAuth();
  const [students, setStudents] = useState<StudentAdminRow[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !cohort) return;
    setErr(null);
    setMsg(null);
    setSelectedStudentId('');
    setPassword('');
    setResetPassword('');
    setLoading(true);
    supabase
      .from('students')
      .select('student_id, auth_user_id, full_name, department_id, semester, entry_year, google_email, status, created_at')
      .eq('department_id', cohort.department_id)
      .eq('semester', cohort.semester)
      .eq('status', 'active')
      .order('full_name')
      .then(({ data, error }) => {
        if (error) setErr(error.message);
        setStudents((data ?? []) as StudentAdminRow[]);
        setLoading(false);
      });
  }, [open, cohort]);

  if (!open || !cohort) return null;

  const selectedStudent = students.find((s) => s.student_id === selectedStudentId) ?? null;
  const loginEmail = selectedStudentId ? normalizeStaffEmail(selectedStudentId) : '';

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!cohort || !selectedStudent) return;
    if (password.length < 6) {
      setErr(isRTL ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await callEdgeFunction('assign-cohort-leader', {
        action: 'assign',
        cohort_id: cohort.id,
        student_id: selectedStudent.student_id,
        full_name: selectedStudent.full_name,
        email: loginEmail,
        password,
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to assign leader');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!currentLeader || resetPassword.length < 6) return;
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await callEdgeFunction('assign-cohort-leader', {
        action: 'reset_password',
        leader_id: currentLeader.id,
        new_password: resetPassword,
      });
      setResetPassword('');
      setMsg(isRTL ? 'تم تحديث كلمة مرور القائد بنجاح.' : 'Leader password updated successfully.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to reset password');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove() {
    if (!currentLeader) return;
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await callEdgeFunction('assign-cohort-leader', {
        action: 'remove',
        leader_id: currentLeader.id,
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to remove leader');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#1A1A1A] inline-flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#C46339]" />
              {isRTL ? 'قائد الدفعة' : 'Cohort Leader'}
            </h2>
            <p className="text-xs font-bold text-[#5F5A54] mt-0.5">{cohortLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-[#FAF7F2] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {err && (
          <div className="p-2.5 rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold">{err}</div>
        )}
        {msg && (
          <div className="p-2.5 rounded-xl bg-[#E6F7EE] text-[#00A450] text-xs font-bold">{msg}</div>
        )}

        {currentLeader && (
          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#5F5A54]">
                  {isRTL ? 'القائد الحالي' : 'Current Leader'}
                </p>
                <p className="text-sm font-extrabold text-[#1A1A1A] truncate">
                  {currentLeader.full_name}
                </p>
                <p className="text-xs font-mono text-[#5F5A54] truncate" dir="ltr">
                  {currentLeader.student_id || currentLeader.email}
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleRemove}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FDECEC] text-[#C62828] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <UserMinus className="w-3.5 h-3.5" />
                {isRTL ? 'إزالة' : 'Remove'}
              </button>
            </div>

            <form onSubmit={handleResetPassword} className="flex items-center gap-2 pt-2 border-t border-[#E6DDD2]">
              <input
                type="password"
                minLength={6}
                dir="ltr"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder={isRTL ? 'كلمة مرور جديدة...' : 'New password...'}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDD2] bg-white text-xs"
              />
              <button
                type="submit"
                disabled={saving || resetPassword.length < 6}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1B1B1B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {isRTL ? 'تغيير' : 'Reset'}
              </button>
            </form>
          </div>
        )}

        <form onSubmit={handleAssign} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">
              {currentLeader
                ? isRTL ? 'تسليم القيادة إلى طالب آخر' : 'Hand over leadership to'
                : isRTL ? 'اختيار طالب من الدفعة' : 'Select student from cohort'}
            </label>
            {loading ? (
              <div className="py-2 flex items-center gap-2 text-xs text-[#5F5A54]">
                <Loader2 className="w-4 h-4 animate-spin text-[#C46339]" />
                {isRTL ? 'جاري تحميل الطلاب...' : 'Loading students...'}
              </div>
            ) : (
              <select
                required
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
              >
                <option value="">{isRTL ? '— اختر طالباً —' : '— Select a student —'}</option>
                {students.map((s) => (
                  <option key={s.student_id} value={s.student_id}>
                    {s.full_name} ({s.student_id})
                  </option>
                ))}
              </select>
            )}
          </div>

          {selectedStudentId && (
            <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] px-3 py-2 text-xs">
              <span className="font-bold text-[#5F5A54]">
                {isRTL ? 'معرّف الدخول: ' : 'Login ID: '}
              </span>
              <span className="font-mono font-extrabold text-[#1A1A1A]" dir="ltr">
                {selectedStudentId}
              </span>
              <p className="text-[11px] text-[#5F5A54] mt-0.5">
                {isRTL
                  ? 'يسجل القائد الدخول برقمه الجامعي وكلمة المرور ويمكنه تغييرها لاحقاً.'
                  : 'The leader logs in with their Student ID and password, and can change it later.'}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">
              {isRTL ? 'كلمة المرور المبدئية (6 أحرف على الأقل)' : 'Initial Password (min 6 chars)'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-xs font-bold cursor-pointer"
            >
              {isRTL ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving || !selectedStudentId}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {currentLeader
                ? isRTL ? 'تسليم القيادة' : 'Hand Over'
                : isRTL ? 'تعيين قائد' : 'Assign Leader'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
