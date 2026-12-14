import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, CheckCircle2, Loader2, Save, Search, ShieldAlert } from 'lucide-react';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { supabase } from '../lib/supabase';
import type { CourseRow, CourseTargetRow, DepartmentRow, DoctorRow } from '../lib/types';

const ADMIN_SEMESTERS_TABLES = [
  { table: 'course_targets' },
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'doctors' },
  { table: 'departments' },
];

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const AdminSemestersPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [doctors, setDoctors] = useState<DoctorRow[]>([]);
  const [targets, setTargets] = useState<CourseTargetRow[]>([]);
  const [courseDoctorsMap, setCourseDoctorsMap] = useState<Map<number, number[]>>(new Map());

  const [selectedDeptId, setSelectedDeptId] = useState<number>(0);
  const [selectedSemester, setSelectedSemester] = useState<number>(1);
  const [selectedCourseIds, setSelectedCourseIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [deptRes, cRes, dRes, tRes, cdRes] = await Promise.all([
      supabase.from('departments').select('*').order('id'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase.from('doctors').select('id, full_name, title, email, auth_user_id, is_active').order('id'),
      supabase.from('course_targets').select('course_id, department_id, semester'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
    ]);

    if (deptRes.data) {
      const depts = deptRes.data as DepartmentRow[];
      setDepartments(depts);
      setSelectedDeptId((prev) => (prev && depts.some((d) => d.id === prev) ? prev : depts[0]?.id ?? 0));
    }
    if (cRes.data) setCourses(cRes.data as CourseRow[]);
    if (dRes.data) setDoctors(dRes.data as DoctorRow[]);
    if (tRes.data) setTargets(tRes.data as CourseTargetRow[]);

    const cdMap = new Map<number, number[]>();
    for (const row of (cdRes.data ?? []) as Array<{ course_id: number; doctor_id: number }>) {
      const arr = cdMap.get(row.course_id) ?? [];
      arr.push(row.doctor_id);
      cdMap.set(row.course_id, arr);
    }
    setCourseDoctorsMap(cdMap);
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-semesters-live',
    tables: ADMIN_SEMESTERS_TABLES,
    onLoad: loadAll,
    enabled: roleInfo?.role === 'admin',
  });

  // Map: course_id -> semester in the currently selected department
  const deptCourseSemesterMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const tg of targets) {
      if (tg.department_id === selectedDeptId) {
        m.set(tg.course_id, tg.semester);
      }
    }
    return m;
  }, [targets, selectedDeptId]);

  // Count per semester for the selected department
  const semesterCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const tg of targets) {
      if (tg.department_id === selectedDeptId) {
        counts.set(tg.semester, (counts.get(tg.semester) ?? 0) + 1);
      }
    }
    return counts;
  }, [targets, selectedDeptId]);

  // Sync checked courses whenever dept, semester, or targets reload
  useEffect(() => {
    const ids = targets
      .filter((tg) => tg.department_id === selectedDeptId && tg.semester === selectedSemester)
      .map((tg) => tg.course_id);
    setSelectedCourseIds(ids);
    setErr(null);
  }, [targets, selectedDeptId, selectedSemester]);

  const docById = useMemo(() => {
    const m = new Map<number, DoctorRow>();
    for (const d of doctors) m.set(d.id, d);
    return m;
  }, [doctors]);

  const isDirty = useMemo(() => {
    const current = targets
      .filter((tg) => tg.department_id === selectedDeptId && tg.semester === selectedSemester)
      .map((tg) => tg.course_id)
      .sort((a, b) => a - b);
    const next = [...selectedCourseIds].sort((a, b) => a - b);
    if (current.length !== next.length) return true;
    return current.some((id, i) => id !== next[i]);
  }, [targets, selectedDeptId, selectedSemester, selectedCourseIds]);

  const sortedFilteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? courses.filter((c) => `${c.code} ${c.name} ${c.name_ar ?? ''}`.toLowerCase().includes(q))
      : courses;

    return [...list].sort((a, b) => {
      const aChecked = selectedCourseIds.includes(a.id) ? 0 : 1;
      const bChecked = selectedCourseIds.includes(b.id) ? 0 : 1;
      if (aChecked !== bChecked) return aChecked - bChecked;

      const aOther = deptCourseSemesterMap.get(a.id);
      const bOther = deptCourseSemesterMap.get(b.id);
      const aNoDoc = (courseDoctorsMap.get(a.id)?.length ?? 0) === 0;
      const bNoDoc = (courseDoctorsMap.get(b.id)?.length ?? 0) === 0;
      const aLocked = aNoDoc || (aOther != null && aOther !== selectedSemester) ? 1 : 0;
      const bLocked = bNoDoc || (bOther != null && bOther !== selectedSemester) ? 1 : 0;
      if (aLocked !== bLocked) return aLocked - bLocked;

      if (aLocked === 1 && bLocked === 1) {
        const aRank = aNoDoc ? 999 : (aOther ?? 998);
        const bRank = bNoDoc ? 999 : (bOther ?? 998);
        if (aRank !== bRank) return aRank - bRank;
      }

      return a.code.localeCompare(b.code);
    });
  }, [courses, search, selectedCourseIds, deptCourseSemesterMap, courseDoctorsMap, selectedSemester]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function toggleCourse(courseId: number) {
    setSavedMsg(null);
    setSelectedCourseIds((prev) =>
      prev.includes(courseId) ? prev.filter((id) => id !== courseId) : [...prev, courseId],
    );
  }

  async function handleSave() {
    if (!selectedDeptId) return;
    setBusy(true);
    setErr(null);
    setSavedMsg(null);
    try {
      const { error } = await supabase.rpc('admin_assign_semester_courses', {
        p_department_id: selectedDeptId,
        p_semester: selectedSemester,
        p_course_ids: selectedCourseIds,
      });
      if (error) throw error;
      await refreshNow();
      setSavedMsg(t('semesterCoursesSaved'));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save semester courses');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || busy} />

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('semestersAdminTitle')}</h1>
          <p className="text-xs text-[#5F5A54] mt-1">{t('semestersAdminSub')}</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={busy || !isDirty || !selectedDeptId}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-sm font-bold cursor-pointer shrink-0"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {busy ? t('saving') : t('saveSemesterCoursesBtn')}
        </button>
      </div>

      {/* Department & Semester Selector */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 space-y-4">
        <div>
          <label className="block text-xs font-extrabold text-[#5F5A54] mb-2">{t('departmentLabel')}</label>
          <div className="flex flex-wrap gap-2">
            {departments.map((d) => {
              const active = d.id === selectedDeptId;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedDeptId(d.id);
                    setSavedMsg(null);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#1B1B1B] text-white border-[#1B1B1B]'
                      : 'bg-[#FAF7F2]/60 text-[#1A1A1A] border-[#E6DDD2] hover:border-[#D08030]'
                  }`}
                >
                  {isRTL ? d.name_ar || d.name_en : d.name_en}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-extrabold text-[#5F5A54] mb-2">{t('semesterLabel')}</label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {SEMESTERS.map((sem) => {
              const active = sem === selectedSemester;
              const count = semesterCounts.get(sem) ?? 0;
              return (
                <button
                  key={sem}
                  type="button"
                  onClick={() => {
                    setSelectedSemester(sem);
                    setSavedMsg(null);
                  }}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#C46339] text-white border-[#C46339]'
                      : 'bg-white text-[#1A1A1A] border-[#E6DDD2] hover:border-[#D08030]'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <CalendarRange className="w-3.5 h-3.5 opacity-80" />
                    {t('semesterLabel')} {sem}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      active ? 'bg-white/20 text-white' : 'bg-[#FAF7F2] text-[#5F5A54]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {err && (
        <div className="rounded-xl bg-[#FDECEC] border border-[#C62828]/20 text-[#C62828] text-xs font-bold px-4 py-3">
          {err}
        </div>
      )}

      {savedMsg && (
        <div className="rounded-xl bg-[#E6F7EE] border border-[#00A450]/20 text-[#00A450] text-xs font-bold px-4 py-3 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      {/* Courses checklist */}
      <div className="bg-white rounded-2xl border border-[#E6DDD2] overflow-hidden">
        <div className="p-3.5 border-b border-[#E6DDD2] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchCoursesPlaceholder')}
              className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm"
            />
          </div>
          <span className="text-xs font-extrabold text-[#5F5A54] shrink-0">
            {selectedCourseIds.length} {t('selectedCoursesCount')}
          </span>
        </div>

        {loading ? (
          <div className="px-4 py-10 text-center">
            <LoadingSpinner size="md" label={t('loadingData')} />
          </div>
        ) : sortedFilteredCourses.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs font-bold text-[#5F5A54]">
            {t('noCoursesFound')}
          </div>
        ) : (
          <div className="divide-y divide-[#E6DDD2]">
            {sortedFilteredCourses.map((c) => {
              const checked = selectedCourseIds.includes(c.id);
              const docIds = courseDoctorsMap.get(c.id) ?? [];
              const hasNoDoctor = docIds.length === 0;
              const otherSemester = deptCourseSemesterMap.get(c.id);
              const inOtherSemester = otherSemester != null && otherSemester !== selectedSemester;
              const disabled = hasNoDoctor || inOtherSemester;

              return (
                <label
                  key={c.id}
                  className={`flex items-start sm:items-center justify-between gap-3 px-4 py-3 transition-colors ${
                    disabled ? 'bg-[#FAF7F2]/60 opacity-65 cursor-not-allowed' : 'hover:bg-[#FAF7F2]/50 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => !disabled && toggleCourse(c.id)}
                      className="mt-1 sm:mt-0 rounded border-[#E6DDD2] accent-[#C46339]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm text-[#1A1A1A] truncate">
                        {isRTL ? c.name_ar || c.name : c.name}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="text-xs text-[#5F5A54]" dir="ltr">
                          {c.code}
                        </span>
                        {docIds.map((did) => {
                          const doc = docById.get(did);
                          if (!doc) return null;
                          return (
                            <span
                              key={did}
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]"
                            >
                              {doc.title ? `${doc.title} ${doc.full_name}` : doc.full_name}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {hasNoDoctor ? (
                      <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#FDECEC] text-[#C62828] border border-[#C62828]/20">
                        {t('noDoctorBadge')}
                      </span>
                    ) : inOtherSemester ? (
                      <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#FFF4E0] text-[#8D5500] border border-[#D08030]/20">
                        {t('semesterLabel')} {otherSemester}
                      </span>
                    ) : null}
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
