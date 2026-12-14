import React, { useCallback, useState } from 'react';
import { BookOpen, KeyRound, Link2, Loader2, ShieldAlert, UserPlus, X } from 'lucide-react';
import { LoadingBar, LoadingSpinner, SyncStatusBadge } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { callEdgeFunction, supabase } from '../lib/supabase';
import type { CourseRow, DoctorRow } from '../lib/types';

const ADMIN_DOCTORS_TABLES = [
  { table: 'doctors' },
  { table: 'courses' },
  { table: 'course_doctors' },
];

export const AdminDoctorsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [err, setErr] = useState<string | null>(null);

  // Add/Link Modal
  const [addOpen, setAddOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<DoctorRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('د.');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Assign Courses Modal
  const [assignTarget, setAssignTarget] = useState<DoctorRow | null>(null);
  const [selectedCourses, setSelectedCourses] = useState<number[]>([]);

  // Reset Password Modal
  const [pwTarget, setPwTarget] = useState<DoctorRow | null>(null);
  const [newPw, setNewPw] = useState('');

  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    const [dRes, cRes, cdRes] = await Promise.all([
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active').order('id'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
    ]);

    const map = new Map<number, number[]>();
    for (const row of cdRes.data ?? []) {
      const r = row as { course_id: number; doctor_id: number };
      const arr = map.get(r.doctor_id) ?? [];
      arr.push(r.course_id);
      map.set(r.doctor_id, arr);
    }

    if (dRes.data) {
      setDoctors(
        (dRes.data as DoctorRow[]).map((d) => ({
          ...d,
          course_ids: map.get(d.id) ?? [],
        })),
      );
    }
    if (cRes.data) {
      setCourses(cRes.data as CourseRow[]);
    }
  }, []);

  const { loading, refreshing, realtimeStatus, refreshNow } = useRealtimeSync({
    channelKey: 'admin-doctors-live',
    tables: ADMIN_DOCTORS_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
  });

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  async function handleCreateOrLink(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (linkTarget) {
        await callEdgeFunction('create-doctor', {
          action: 'link_existing',
          doctor_id: linkTarget.id,
          email,
          password,
        });
      } else {
        await callEdgeFunction('create-doctor', {
          action: 'create',
          full_name: fullName,
          title,
          email,
          password,
        });
      }
      setAddOpen(false);
      setLinkTarget(null);
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCourses() {
    if (!assignTarget) return;
    setBusy(true);
    try {
      await supabase.from('course_doctors').delete().eq('doctor_id', assignTarget.id);
      if (selectedCourses.length > 0) {
        await supabase.from('course_doctors').insert(
          selectedCourses.map((course_id) => ({ course_id, doctor_id: assignTarget.id })),
        );
      }
      setAssignTarget(null);
      await refreshNow();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPw(e: React.FormEvent) {
    e.preventDefault();
    if (!pwTarget) return;
    setBusy(true);
    setErr(null);
    try {
      await callEdgeFunction('create-doctor', {
        action: 'reset_password',
        doctor_id: pwTarget.id,
        new_password: newPw,
      });
      setPwTarget(null);
      setNewPw('');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(doc: DoctorRow) {
    setTogglingId(doc.id);
    try {
      await callEdgeFunction('create-doctor', {
        action: 'toggle_active',
        doctor_id: doc.id,
        is_active: !doc.is_active,
      });
      await refreshNow();
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || togglingId !== null} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1A1A1A]">{t('doctorsAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('doctorsAdminSub')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <SyncStatusBadge
            status={realtimeStatus}
            refreshing={refreshing}
            onRefresh={() => void refreshNow()}
          />
          <button
            onClick={() => {
              setLinkTarget(null);
              setFullName('');
              setTitle('د.');
              setEmail('');
              setPassword('');
              setErr(null);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            {t('addDoctorBtn')}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-[#E6DDD2] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#FAF7F2] border-b border-[#E6DDD2] text-xs font-extrabold text-[#5F5A54]">
              <tr>
                <th className="px-4 py-3 text-start">{t('fullNameLabel')}</th>
                <th className="px-4 py-3 text-start">{t('email')}</th>
                <th className="px-4 py-3 text-start">{t('assignedCourses')}</th>
                <th className="px-4 py-3 text-start">{t('statusAll')}</th>
                <th className="px-4 py-3 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD2]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    <LoadingSpinner size="md" label={t('loadingData')} />
                  </td>
                </tr>
              ) : (
                doctors.map((doc) => {
                  const assigned = courses.filter((c) => doc.course_ids?.includes(c.id));
                  return (
                    <tr key={doc.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-4 py-3 font-bold text-[#1A1A1A]">
                        {doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5F5A54]" dir="ltr">
                        {doc.email || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {assigned.length === 0 ? (
                            <span className="text-xs text-[#5F5A54]">—</span>
                          ) : (
                            assigned.map((c) => (
                              <span
                                key={c.id}
                                className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FDF3E4] text-[#D08030]"
                              >
                                {c.code}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              doc.auth_user_id
                                ? 'bg-[#E6F7EE] text-[#00A450]'
                                : 'bg-[#FFF4E0] text-[#8D5500]'
                            }`}
                          >
                            {doc.auth_user_id ? t('linkedBadge') : t('unlinkedBadge')}
                          </span>
                          {doc.auth_user_id && (
                            <button
                              onClick={() => handleToggleActive(doc)}
                              disabled={togglingId === doc.id}
                              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full cursor-pointer disabled:opacity-60 ${
                                doc.is_active
                                  ? 'bg-[#F6ECE4] text-[#C46339]'
                                  : 'bg-[#FDECEC] text-[#C62828]'
                              }`}
                            >
                              {togglingId === doc.id && <Loader2 className="w-3 h-3 animate-spin" />}
                              {doc.is_active ? t('activeBadge') : t('inactiveBadge')}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {!doc.auth_user_id ? (
                            <button
                              onClick={() => {
                                setLinkTarget(doc);
                                setEmail(doc.email || '');
                                setPassword('');
                                setErr(null);
                                setAddOpen(true);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#C46339] text-white text-xs font-bold cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              {t('linkAccountBtn')}
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setPwTarget(doc);
                                setNewPw('');
                                setErr(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              {t('resetPasswordBtn')}
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setAssignTarget(doc);
                              setSelectedCourses(doc.course_ids ?? []);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            {t('assignCoursesBtn')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Link Doctor Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateOrLink}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {linkTarget ? `${t('linkAccountBtn')}: ${linkTarget.full_name}` : t('addDoctorBtn')}
              </h3>
              <button type="button" onClick={() => setAddOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">{err}</div>
              )}
              {!linkTarget && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('titleLabel')}</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('fullNameLabel')}</label>
                    <input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('email')}</label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('password')}</label>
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
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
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

      {/* Assign Courses Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {t('assignCoursesBtn')}: {assignTarget.full_name}
              </h3>
              <button onClick={() => setAssignTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-2">
              {courses.map((c) => {
                const checked = selectedCourses.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer ${
                      checked ? 'border-[#C46339] bg-[#F6ECE4]/50' : 'border-[#E6DDD2]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCourses((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                        )
                      }
                      className="accent-[#C46339]"
                    />
                    <span className="text-xs font-extrabold text-[#D08030]">{c.code}</span>
                    <span className="text-sm font-bold text-[#1A1A1A]">
                      {isRTL ? c.name_ar || c.name : c.name}
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                onClick={() => setAssignTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer"
              >
                {t('cancel')}
              </button>
              <button
                onClick={handleSaveCourses}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {busy ? t('saving') : t('saveChanges')}
              </button>
            </div>
          </div>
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
              <h3 className="font-extrabold text-sm">
                {t('resetPasswordBtn')}: {pwTarget.full_name}
              </h3>
              <button type="button" onClick={() => setPwTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">{err}</div>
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
    </div>
  );
};
