import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  KeyRound,
  Link2,
  Loader2,
  Power,
  Search,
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
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { callEdgeFunction, normalizeStaffEmail, supabase } from '../lib/supabase';
import type { CourseRow, DoctorRow } from '../lib/types';

const ADMIN_DOCTORS_TABLES = [
  { table: 'doctors' },
  { table: 'course_doctors' },
  { table: 'courses' },
  { table: 'course_targets' },
];

export const AdminDoctorsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [docCoursesMap, setDocCoursesMap] = useState<Map<number, number[]>>(new Map());
  const [courseDocCountMap, setCourseDocCountMap] = useState<Map<number, number>>(new Map());
  const [batchAssignedCourseIds, setBatchAssignedCourseIds] = useState<Set<number>>(new Set());
  const [err, setErr] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const onlyUnassigned = searchParams.get('filter') === 'unassigned';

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

  // Assign Courses Modal
  const [assignTarget, setAssignTarget] = useState<DoctorRow | null>(null);
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>([]);
  const [courseSearch, setCourseSearch] = useState('');

  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    const [dRes, cRes, cdRes, ctRes] = await Promise.all([
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active').order('id'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
      supabase.from('course_targets').select('course_id'),
    ]);

    if (dRes.data) setDoctors(dRes.data as DoctorRow[]);
    if (cRes.data) setCourses(cRes.data as CourseRow[]);

    const byDoc = new Map<number, number[]>();
    const docCountByCourse = new Map<number, number>();
    for (const row of (cdRes.data ?? []) as Array<{ course_id: number; doctor_id: number }>) {
      const arr = byDoc.get(row.doctor_id) ?? [];
      arr.push(row.course_id);
      byDoc.set(row.doctor_id, arr);
      docCountByCourse.set(row.course_id, (docCountByCourse.get(row.course_id) ?? 0) + 1);
    }
    setDocCoursesMap(byDoc);
    setCourseDocCountMap(docCountByCourse);

    const targeted = new Set<number>();
    for (const row of (ctRes.data ?? []) as Array<{ course_id: number }>) {
      targeted.add(row.course_id);
    }
    setBatchAssignedCourseIds(targeted);
  }, []);

  const courseById = useMemo(() => {
    const m = new Map<number, CourseRow>();
    for (const c of courses) m.set(c.id, c);
    return m;
  }, [courses]);

  const unassignedCount = useMemo(() => {
    return doctors.filter((d) => (docCoursesMap.get(d.id)?.length ?? 0) === 0).length;
  }, [doctors, docCoursesMap]);

  const filteredDoctors = useMemo(() => {
    if (!onlyUnassigned) return doctors;
    return doctors.filter((d) => (docCoursesMap.get(d.id)?.length ?? 0) === 0);
  }, [doctors, docCoursesMap, onlyUnassigned]);

  const filteredModalCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((c) => `${c.code} ${c.name} ${c.name_ar ?? ''}`.toLowerCase().includes(q));
  }, [courses, courseSearch]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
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
      await refreshNow();
    } finally {
      setTogglingId(null);
    }
  }

  async function handleSaveAssignedCourses(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTarget) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('admin_assign_doctor_courses', {
        p_doctor_id: assignTarget.id,
        p_course_ids: selectedCourseIds,
      });
      if (error) throw error;
      setAssignTarget(null);
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  function openAssignCourses(doc: DoctorRow) {
    setAssignTarget(doc);
    setSelectedCourseIds(docCoursesMap.get(doc.id) ?? []);
    setCourseSearch('');
    setErr(null);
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
    const courseCount = (docCoursesMap.get(doc.id) ?? []).length;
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
                label: t('assignCoursesBtn'),
                icon: BookOpen,
                iconClassName: 'text-[#C46339]',
                onClick: () => openAssignCourses(doc),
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

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('doctorsAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('doctorsAdminSub')}</p>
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
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          {t('addDoctorBtn')}
        </button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-3">
        <StatCard
          icon={ShieldCheck}
          iconClassName="bg-[#FDF3E4] text-[#D08030]"
          label={t('totalDoctorsStat')}
          value={doctors.length}
          loading={loading}
          onClick={() => setSearchParams({}, { replace: true })}
        />
        <StatCard
          icon={AlertCircle}
          iconClassName="bg-[#F6ECE4] text-[#C46339]"
          label={t('unassignedDoctorsStat')}
          value={unassignedCount}
          hint={onlyUnassigned ? t('clearFilterBtn') : t('clickToShowHint')}
          loading={loading}
          active={onlyUnassigned}
          onClick={() => setSearchParams(onlyUnassigned ? {} : { filter: 'unassigned' }, { replace: true })}
        />
      </div>

      {onlyUnassigned && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F6ECE4] border border-[#C46339]/30 px-3.5 py-2 text-xs font-bold text-[#C46339]">
          <span>{t('unassignedDoctorsStat')} ({filteredDoctors.length})</span>
          <button
            type="button"
            onClick={() => setSearchParams({}, { replace: true })}
            className="underline cursor-pointer"
          >
            {t('clearFilterBtn')}
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E6DDD2]">
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-[#E6DDD2]">
          {loading ? (
            <div className="px-4 py-10 text-center">
              <LoadingSpinner size="md" label={t('loadingData')} />
            </div>
          ) : (
            filteredDoctors.map((doc) => {
              const displayName = doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name;
              const isUnverified = !doc.auth_user_id || !doc.is_active;
              return (
                <div key={doc.id} className="px-4 py-4 flex items-center gap-2.5">
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    {isUnverified && (
                      <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                    )}
                    <p className="font-bold text-sm text-[#1A1A1A] truncate">{displayName}</p>
                  </div>
                  <div className="flex items-center shrink-0">
                    {doc.email ? <CopyBadge value={doc.email} /> : <span className="text-xs text-[#5F5A54]">—</span>}
                  </div>
                  <div className="shrink-0">{renderActionButtons(doc)}</div>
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
                <th className="px-4 py-3 text-start">{t('email')}</th>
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
              ) : (
                filteredDoctors.map((doc) => {
                  const isUnverified = !doc.auth_user_id || !doc.is_active;
                  return (
                    <tr key={doc.id} className="hover:bg-[#FAF7F2]/60">
                      <td className="px-4 py-3.5 font-bold text-[#1A1A1A] whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {isUnverified && (
                            <span className="w-2 h-2 rounded-full bg-[#C62828] shrink-0" />
                          )}
                          <span>{doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {doc.email ? <CopyBadge value={doc.email} /> : <span className="text-xs text-[#5F5A54]">—</span>}
                      </td>
                      <td className="px-4 py-3.5 text-end">{renderActionButtons(doc)}</td>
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
      {/* Assign Courses Modal */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAssignedCourses}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-extrabold text-sm truncate">
                  {t('assignCoursesBtn')}: {assignTarget.title ? `${assignTarget.title} ${assignTarget.full_name}` : assignTarget.full_name}
                </h3>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAssignTarget(null)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              {err && (
                <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3 py-2">
                  {err}
                </div>
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="text"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  placeholder={t('searchCoursesAssignPlaceholder')}
                  className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6DDD2] text-xs"
                />
              </div>

              <div className="divide-y divide-[#E6DDD2] border border-[#E6DDD2] rounded-xl max-h-72 overflow-y-auto">
                {filteredModalCourses.map((c) => {
                  const checked = selectedCourseIds.includes(c.id);
                  const isCurrentlyAssigned = (docCoursesMap.get(assignTarget.id) ?? []).includes(c.id);
                  const isLastDocForBatch =
                    isCurrentlyAssigned &&
                    batchAssignedCourseIds.has(c.id) &&
                    (courseDocCountMap.get(c.id) ?? 0) <= 1;

                  return (
                    <label
                      key={c.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                        isLastDocForBatch ? 'bg-[#FAF7F2]/70 cursor-not-allowed' : 'hover:bg-[#FAF7F2] cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLastDocForBatch}
                          onChange={() => {
                            if (isLastDocForBatch) return;
                            setSelectedCourseIds((prev) =>
                              prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                            );
                          }}
                          className="rounded border-[#E6DDD2] accent-[#C46339]"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-[#1A1A1A] truncate">
                            {isRTL ? c.name_ar || c.name : c.name}
                          </p>
                          <p className="text-[11px] text-[#5F5A54]">
                            <span dir="ltr">{c.code}</span>
                          </p>
                        </div>
                      </div>
                      {isLastDocForBatch && (
                        <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF4E0] text-[#8D5500] border border-[#D08030]/20">
                          {t('lastDoctorForSemesterHint')}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAssignTarget(null)}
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
                {busy ? t('saving') : t('saveCoursesBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
