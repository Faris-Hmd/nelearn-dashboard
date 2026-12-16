import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Edit3,
  GraduationCap,
  KeyRound,
  Link2,
  Loader2,
  Power,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { ActionMenu } from '../components/ActionMenu';
import { CopyBadge } from '../components/CopyBadge';
import { InfoPopover } from '../components/InfoPopover';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { StatusDotTooltip } from '../components/StatusDotTooltip';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { callEdgeFunction, normalizeStaffEmail, supabase } from '../lib/supabase';
import { WEEKDAYS } from '../lib/timetableUtils';
import type { CourseRow, DoctorRow, StaffRole } from '../lib/types';

const DOCTORS_CACHE_KEY = 'doctors:all';

interface DoctorsCachePayload {
  doctors: DoctorRow[];
  courses: CourseRow[];
  docCoursesMap: Map<number, number[]>;
}

const ADMIN_DOCTORS_TABLES = [
  { table: 'doctors' },
  { table: 'course_doctors' },
  { table: 'courses' },
];

export const AdminDoctorsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const initialCache = useMemo(() => getCached<DoctorsCachePayload>(DOCTORS_CACHE_KEY), []);
  const [doctors, setDoctors] = useState<DoctorRow[]>(() => initialCache?.data.doctors ?? []);
  const [courses, setCourses] = useState<CourseRow[]>(() => initialCache?.data.courses ?? []);
  const [docCoursesMap, setDocCoursesMap] = useState<Map<number, number[]>>(
    () => initialCache?.data.docCoursesMap ?? new Map(),
  );
  const [err, setErr] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const onlyUnassigned = searchParams.get('filter') === 'unassigned';
  const roleFilter = searchParams.get('role') as StaffRole | null;

  // Add/Link Modal
  const [addOpen, setAddOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<DoctorRow | null>(null);
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('د.');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Reset Password Modal
  const [pwTarget, setPwTarget] = useState<DoctorRow | null>(null);
  const [newPw, setNewPw] = useState('');

  // Edit Details & Schedule Modal
  const [schedTarget, setSchedTarget] = useState<DoctorRow | null>(null);
  const [editTitle, setEditTitle] = useState('د.');
  const [editFullName, setEditFullName] = useState('');
  const [schedRole, setSchedRole] = useState<StaffRole>('doctor');
  const [schedDays, setSchedDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [schedMaxDays, setSchedMaxDays] = useState<string>('');

  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    const cached = getCached<DoctorsCachePayload>(DOCTORS_CACHE_KEY);
    if (cached?.fresh) {
      setDoctors(cached.data.doctors);
      setCourses(cached.data.courses);
      setDocCoursesMap(cached.data.docCoursesMap);
      return;
    }

    const [dRes, cRes, cdRes] = await Promise.all([
      supabase
        .from('doctors')
        .select('id, full_name, title, email, auth_user_id, is_active, staff_role, available_days, max_days_per_week')
        .order('id'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
    ]);

    const nextDoctors = dRes.data ? (dRes.data as DoctorRow[]) : doctors;
    const nextCourses = cRes.data ? (cRes.data as CourseRow[]) : courses;
    if (dRes.data) setDoctors(nextDoctors);
    if (cRes.data) setCourses(nextCourses);

    const byDoc = new Map<number, number[]>();
    for (const row of (cdRes.data ?? []) as Array<{ course_id: number; doctor_id: number }>) {
      const arr = byDoc.get(row.doctor_id) ?? [];
      if (!arr.includes(row.course_id)) arr.push(row.course_id);
      byDoc.set(row.doctor_id, arr);
    }
    setDocCoursesMap(byDoc);

    setCached<DoctorsCachePayload>(DOCTORS_CACHE_KEY, {
      doctors: nextDoctors,
      courses: nextCourses,
      docCoursesMap: byDoc,
    });
  }, [doctors, courses]);

  const courseById = useMemo(() => {
    const m = new Map<number, CourseRow>();
    for (const c of courses) m.set(c.id, c);
    return m;
  }, [courses]);

  const doctorsCount = useMemo(
    () => doctors.filter((d) => (d.staff_role ?? 'doctor') === 'doctor').length,
    [doctors],
  );
  const teachersCount = useMemo(
    () => doctors.filter((d) => d.staff_role === 'teacher').length,
    [doctors],
  );
  const unassignedCount = useMemo(
    () => doctors.filter((d) => (docCoursesMap.get(d.id)?.length ?? 0) === 0).length,
    [doctors, docCoursesMap],
  );

  const filteredDoctors = useMemo(() => {
    return doctors.filter((d) => {
      if (onlyUnassigned && (docCoursesMap.get(d.id)?.length ?? 0) > 0) return false;
      if (roleFilter === 'doctor' && (d.staff_role ?? 'doctor') !== 'doctor') return false;
      if (roleFilter === 'teacher' && d.staff_role !== 'teacher') return false;
      return true;
    });
  }, [doctors, docCoursesMap, onlyUnassigned, roleFilter]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-doctors-live',
    tables: ADMIN_DOCTORS_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('doctors:'),
    enabled: roleInfo?.role === 'admin',
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  const resolvedEmail = normalizeStaffEmail(email);

  async function handleCreateOrLink(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!resolvedEmail) {
      setErr(t('invalidEmailMsg'));
      return;
    }
    setBusy(true);
    try {
      if (linkTarget) {
        await callEdgeFunction('create-doctor', {
          action: 'link_existing',
          doctor_id: linkTarget.id,
          email: resolvedEmail,
          password,
        });
      } else {
        await callEdgeFunction('create-doctor', {
          action: 'create',
          full_name: fullName,
          title,
          email: resolvedEmail,
          password,
        });
      }
      setAddOpen(false);
      setLinkTarget(null);
      invalidateCache('doctors:');
      invalidateCache('courses:');
      invalidateCache('semesters:');
      invalidateCache('overview:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed');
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
      if (doc.is_active) {
        const { error: delErr } = await supabase
          .from('course_doctors')
          .delete()
          .eq('doctor_id', doc.id);
        if (delErr) throw delErr;
      }
      invalidateCache('doctors:');
      invalidateCache('courses:');
      invalidateCache('semesters:');
      invalidateCache('overview:');
      await refreshNow();
    } finally {
      setTogglingId(null);
    }
  }

  function openScheduleModal(doc: DoctorRow) {
    setSchedTarget(doc);
    setEditTitle(doc.title ?? '');
    setEditFullName(doc.full_name);
    setSchedRole(doc.staff_role ?? 'doctor');
    setSchedDays(doc.available_days ?? [0, 1, 2, 3, 4]);
    setSchedMaxDays(doc.max_days_per_week != null ? String(doc.max_days_per_week) : '');
    setErr(null);
  }

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!schedTarget) return;
    const cleanName = editFullName.trim();
    if (!cleanName) {
      setErr(isRTL ? 'الاسم الكامل مطلوب' : 'Full name is required');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const parsedMax = schedMaxDays.trim() ? Math.max(1, Math.min(7, Number(schedMaxDays) || 2)) : null;
      const { error } = await supabase
        .from('doctors')
        .update({
          title: editTitle.trim() || null,
          full_name: cleanName,
          staff_role: schedRole,
          available_days: schedDays,
          max_days_per_week: parsedMax,
        })
        .eq('id', schedTarget.id);
      if (error) throw error;
      setSchedTarget(null);
      invalidateCache('doctors:');
      invalidateCache('courses:');
      invalidateCache('semesters:');
      invalidateCache('overview:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to update staff schedule');
    } finally {
      setBusy(false);
    }
  }

  function renderCourseBadges(doctorId: number) {
    const ids = docCoursesMap.get(doctorId) ?? [];
    if (ids.length === 0) {
      return <span className="text-xs text-[#5F5A54]">{t('noCoursesAssigned')}</span>;
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {ids.map((cid) => {
          const c = courseById.get(cid);
          if (!c) return null;
          return (
            <span
              key={cid}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E6DDD2] text-[11px] font-bold text-[#1A1A1A]"
            >
              <span>{isRTL ? c.name_ar || c.name : c.name}</span>
              <span className="text-[#5F5A54]" dir="ltr">({c.code})</span>
            </span>
          );
        })}
      </div>
    );
  }

  function renderActionButtons(doc: DoctorRow) {
    const courseCount = (docCoursesMap.get(doc.id)?.length ?? 0);
    return (
      <div className="flex items-center justify-end gap-1.5 shrink-0">
        <InfoPopover title={t('assignedCoursesLabel')} badgeCount={courseCount}>
          {renderCourseBadges(doc.id)}
        </InfoPopover>

        {!doc.auth_user_id ? (
          <button
            onClick={() => {
              setLinkTarget(doc);
              setEmail(doc.email || '');
              setPassword('');
              setErr(null);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#C46339] hover:bg-[#b0552f] text-white text-xs font-bold cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            {t('linkAccountBtn')}
          </button>
        ) : (
          <ActionMenu
            items={[
              {
                label: isRTL ? 'تعديل البيانات والجدول' : 'Edit Details & Schedule',
                icon: Edit3,
                iconClassName: 'text-[#C46339]',
                onClick: () => openScheduleModal(doc),
              },
              {
                label: t('resetPasswordBtn'),
                icon: KeyRound,
                iconClassName: 'text-[#D08030]',
                onClick: () => {
                  setPwTarget(doc);
                  setNewPw('');
                  setErr(null);
                },
              },
              {
                label: doc.is_active ? t('disableAccountBtn') : t('enableAccountBtn'),
                icon: Power,
                iconClassName: doc.is_active ? 'text-[#C62828]' : 'text-[#00A450]',
                labelClassName: doc.is_active ? 'text-[#C62828]' : 'text-[#00A450]',
                disabled: togglingId === doc.id,
                onClick: () => void handleToggleActive(doc),
              },
            ]}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy || togglingId !== null} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('doctorsAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('doctorsAdminSub')}</p>
        </div>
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
          className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0 whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          {t('addDoctorBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard
          icon={ShieldCheck}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={isRTL ? 'المحاضرون' : 'Doctors'}
          value={doctorsCount}
          loading={loading}
          active={roleFilter === 'doctor'}
          hint={roleFilter === 'doctor' ? t('clearFilterBtn') : t('clickToShowHint')}
          onClick={() =>
            setSearchParams(
              roleFilter === 'doctor' ? {} : { role: 'doctor' },
              { replace: true },
            )
          }
        />
        <StatCard
          icon={GraduationCap}
          iconClassName="bg-[#EEF2FF] text-[#2563EB]"
          label={isRTL ? 'المعيدون' : 'Teaching Assistants'}
          value={teachersCount}
          loading={loading}
          active={roleFilter === 'teacher'}
          hint={roleFilter === 'teacher' ? t('clearFilterBtn') : t('clickToShowHint')}
          onClick={() =>
            setSearchParams(
              roleFilter === 'teacher' ? {} : { role: 'teacher' },
              { replace: true },
            )
          }
        />
        <StatCard
          icon={AlertCircle}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={t('unassignedDoctorsStat')}
          value={unassignedCount}
          hint={onlyUnassigned ? t('clearFilterBtn') : t('clickToShowHint')}
          loading={loading}
          active={onlyUnassigned}
          className="col-span-2 sm:col-span-1"
          onClick={() => setSearchParams(onlyUnassigned ? {} : { filter: 'unassigned' }, { replace: true })}
        />
      </div>

      {(onlyUnassigned || roleFilter) && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>
            {onlyUnassigned
              ? `${t('unassignedDoctorsStat')} (${filteredDoctors.length})`
              : roleFilter === 'teacher'
                ? `${isRTL ? 'المعيدون' : 'Teaching Assistants'} (${filteredDoctors.length})`
                : `${isRTL ? 'المحاضرون' : 'Doctors'} (${filteredDoctors.length})`}
          </span>
          <button
            type="button"
            onClick={() => setSearchParams({}, { replace: true })}
            className="underline cursor-pointer"
          >
            {t('clearFilterBtn')}
          </button>
        </div>
      )}

      <table className="w-full text-sm border-separate border-spacing-0">
        <thead className="bg-[#C46339] text-xs font-extrabold text-white">
          <tr>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-start">{t('fullNameLabel')}</th>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-2 sm:px-4 py-3 text-start">{t('email')}</th>
            <th className="sticky top-[60px] z-20 bg-[#C46339] whitespace-nowrap px-3 sm:px-4 py-3 text-end">{t('actionsColHeader')}</th>
          </tr>
        </thead>
        <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
            {loading ? (
              <tr>
                <td colSpan={3} className="px-4 py-10 text-center">
                  <LoadingSpinner size="md" label={t('loadingData')} />
                </td>
              </tr>
            ) : (
              filteredDoctors.map((doc) => {
                const isInactive = !doc.is_active;
                const isUnlinked = !doc.auth_user_id;
                const isUnverified = isUnlinked || isInactive;
                const statusTitle = isInactive
                  ? isRTL ? 'الحساب معطّل' : 'Account Disabled'
                  : isRTL ? 'حساب غير مفعّل' : 'Account Not Linked';
                const statusMessage =
                  isInactive && isUnlinked
                    ? isRTL
                      ? 'حساب هذا المحاضر معطّل ولم يتم ربطه بحساب تسجيل دخول بعد.'
                      : 'This doctor account is disabled and not linked to a login account yet.'
                    : isInactive
                      ? isRTL
                        ? 'حساب هذا المحاضر معطّل حالياً ولا يمكنه تسجيل الدخول.'
                        : 'This doctor account is currently disabled and cannot sign in.'
                      : isRTL
                        ? 'لم يتم ربط هذا المحاضر بحساب تسجيل دخول بعد.'
                        : 'This doctor does not have a linked login account yet.';
                return (
                  <tr key={doc.id} className="hover:bg-[#FAF7F2]/60">
                    <td className="px-3 sm:px-4 py-3.5 font-bold text-[#1A1A1A] max-w-[160px] sm:max-w-none">
                      <div className="flex items-center gap-2 min-w-0">
                        {isUnverified && (
                          <StatusDotTooltip title={statusTitle} message={statusMessage} />
                        )}
                        <span className="truncate">
                          {doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name}
                        </span>
                      </div>
                    </td>
                    <td className="px-2 sm:px-4 py-3.5 whitespace-nowrap">
                      {doc.email ? <CopyBadge value={doc.email} /> : <span className="text-xs text-[#5F5A54]">—</span>}
                    </td>
                    <td className="px-3 sm:px-4 py-3.5 text-end">{renderActionButtons(doc)}</td>
                  </tr>
                );
              })
            )}
        </tbody>
      </table>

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
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('titleLabel')}</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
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
                  type="text"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor / doctor@nelearn.edu"
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
                {resolvedEmail && !email.includes('@') && (
                  <p className="text-xs font-semibold text-[#C46339] mt-1 px-0.5" dir="ltr">
                    {resolvedEmail}
                  </p>
                )}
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
      {/* Edit Details & Schedule Modal */}
      {schedTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSchedule}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <h3 className="font-extrabold text-base truncate">
                {isRTL ? 'تعديل بيانات المحاضر والجدول' : 'Edit Staff Details & Schedule'} — {schedTarget.full_name}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSchedTarget(null)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">
                  {err}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('titleLabel')}</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="د. / أ."
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('fullNameLabel')}</label>
                  <input
                    type="text"
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('staffRoleLabel')}</label>
                <select
                  value={schedRole}
                  onChange={(e) => setSchedRole(e.target.value as StaffRole)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                >
                  <option value="doctor">{t('staffRoleDoctor')}</option>
                  <option value="teacher">{t('staffRoleTeacher')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1.5">{t('availableDaysLabel')}</label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.slice(0, 5).map((d) => {
                    const active = schedDays.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() =>
                          setSchedDays((prev) =>
                            prev.includes(d.id)
                              ? prev.filter((x) => x !== d.id)
                              : [...prev, d.id].sort((a, b) => a - b),
                          )
                        }
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                          active
                            ? 'bg-[#C46339] text-white border-[#C46339]'
                            : 'bg-[#FAF7F2] text-[#5F5A54] border-[#E6DDD2]'
                        }`}
                      >
                        {isRTL ? d.ar : d.enShort}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">{t('maxDaysOverrideLabel')}</label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={schedMaxDays}
                  onChange={(e) => setSchedMaxDays(e.target.value)}
                  placeholder={isRTL ? 'افتراضي النظام (يومان)' : 'System default (2 days)'}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setSchedTarget(null)}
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
                {t('saveChanges')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
