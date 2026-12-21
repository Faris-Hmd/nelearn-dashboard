import React, { useEffect, useState } from 'react';
import { Building2, KeyRound, Loader2, Mail, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

export const ProfilePage: React.FC = () => {
  const { roleInfo, isRTL } = useAuth();
  const [deptName, setDeptName] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const deptId = roleInfo?.leaderDepartmentId;
    if (!deptId) {
      setDeptName(null);
      return;
    }
    supabase
      .from('departments')
      .select('code, name_en, name_ar')
      .eq('id', deptId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setDeptName(isRTL ? data.name_ar || data.name_en : data.name_en);
      });
  }, [roleInfo?.leaderDepartmentId, isRTL]);

  if (!roleInfo) return null;

  const roleLabel =
    roleInfo.role === 'admin'
      ? isRTL ? 'مشرف النظام' : 'Admin'
      : roleInfo.role === 'cohort_leader'
        ? isRTL ? 'قائد الدفعة' : 'Cohort Leader'
        : isRTL ? 'محاضر' : 'Doctor';

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (newPassword.length < 6) {
      setErr(isRTL ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr(isRTL ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setErr(error.message);
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      setMsg(isRTL ? 'تم تحديث كلمة المرور بنجاح.' : 'Password updated successfully.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-[#1A1A1A]">
          {isRTL ? 'الملف الشخصي' : 'My Profile'}
        </h1>
        <p className="text-xs font-bold text-[#5F5A54] mt-0.5">
          {isRTL ? 'بيانات حسابك وإعدادات كلمة المرور' : 'Your account details and password settings'}
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-4">
        <div className="flex items-center gap-3.5 pb-4 border-b border-[#E6DDD2]">
          <div className="w-12 h-12 rounded-2xl bg-[#F6ECE4] text-[#C46339] flex items-center justify-center text-lg font-extrabold shrink-0">
            {(roleInfo.fullName || roleInfo.email || 'U').trim().charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-[#1A1A1A] break-words">{roleInfo.fullName}</h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030] mt-1">
              <ShieldCheck className="w-3 h-3" />
              {roleLabel}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 flex items-start gap-2.5">
            <Mail className="w-4 h-4 text-[#5F5A54] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#5F5A54]">
                {isRTL ? 'حساب الدخول' : 'Login Account'}
              </p>
              <p className="text-xs font-extrabold text-[#1A1A1A] break-all mt-0.5" dir="ltr">
                {roleInfo.email}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 flex items-start gap-2.5">
            <User className="w-4 h-4 text-[#5F5A54] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-[#5F5A54]">
                {isRTL ? 'الدور' : 'Role'}
              </p>
              <p className="text-xs font-extrabold text-[#1A1A1A] mt-0.5">{roleLabel}</p>
            </div>
          </div>

          {roleInfo.role === 'cohort_leader' && (
            <>
              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-[#5F5A54] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#5F5A54]">
                    {isRTL ? 'القسم' : 'Department'}
                  </p>
                  <p className="text-xs font-extrabold text-[#1A1A1A] mt-0.5">
                    {deptName || `#${roleInfo.leaderDepartmentId ?? '—'}`}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#5F5A54] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#5F5A54]">
                    {isRTL ? 'الفصل الدراسي' : 'Semester'}
                  </p>
                  <p className="text-xs font-extrabold text-[#1A1A1A] mt-0.5">
                    {roleInfo.leaderSemester ?? '—'}
                  </p>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <form
        onSubmit={handleChangePassword}
        className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-4"
      >
        <h3 className="text-base font-extrabold text-[#1A1A1A] inline-flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#C46339]" />
          {isRTL ? 'تغيير كلمة المرور' : 'Change Password'}
        </h3>

        {err && (
          <div className="p-2.5 rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold">{err}</div>
        )}
        {msg && (
          <div className="p-2.5 rounded-xl bg-[#E6F7EE] text-[#00A450] text-xs font-bold">{msg}</div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">
              {isRTL ? 'كلمة المرور الجديدة' : 'New Password'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">
              {isRTL ? 'تأكيد كلمة المرور' : 'Confirm Password'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving || newPassword.length < 6}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isRTL ? 'تحديث كلمة المرور' : 'Update Password'}
          </button>
        </div>
      </form>
    </div>
  );
};
