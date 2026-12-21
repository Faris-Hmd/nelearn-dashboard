import React, { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRightLeft,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  GraduationCap,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { CohortLeaderModal } from '../components/CohortLeaderModal';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { MoveCohortModal } from '../components/MoveCohortModal';
import { RolloverModal } from '../components/RolloverModal';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import type { CohortLeaderRow, CohortRow, CohortSubgroupRow, DepartmentRow } from '../lib/types';

const COHORTS_TABLES = [
  { table: 'cohorts' },
  { table: 'cohort_subgroups' },
  { table: 'cohort_leaders' },
  { table: 'departments' },
  { table: 'students' },
];

const COHORTS_CACHE_KEY = 'cohorts:all';

interface CohortsCachePayload {
  cohorts: CohortRow[];
  subgroups: CohortSubgroupRow[];
  leaders: CohortLeaderRow[];
  departments: DepartmentRow[];
}

export const AdminCohortsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const initialCache = useMemo(() => getCached<CohortsCachePayload>(COHORTS_CACHE_KEY), []);
  const [cohorts, setCohorts] = useState<CohortRow[]>(() => initialCache?.data.cohorts ?? []);
  const [subgroups, setSubgroups] = useState<CohortSubgroupRow[]>(() => initialCache?.data.subgroups ?? []);
  const [leaders, setLeaders] = useState<CohortLeaderRow[]>(() => initialCache?.data.leaders ?? []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [deptFilter, setDeptFilter] = useState<number>(0);
  const [semFilter, setSemFilter] = useState<number>(0);
  const [moveSemester, setMoveSemester] = useState<number | null>(null);
  const [leaderCohort, setLeaderCohort] = useState<CohortRow | null>(null);
  const [rolloverOpen, setRolloverOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const cached = getCached<CohortsCachePayload>(COHORTS_CACHE_KEY);
    if (cached?.fresh) {
      setCohorts(cached.data.cohorts);
      setSubgroups(cached.data.subgroups);
      setLeaders(cached.data.leaders ?? []);
      setDepartments(cached.data.departments);
      return;
    }

    const [cRes, sgRes, lRes, dRes] = await Promise.all([
      supabase.from('cohorts').select('*').order('semester').order('department_id'),
      supabase.from('cohort_subgroups').select('*').order('cohort_id').order('code'),
      supabase.from('cohort_leaders').select('*').eq('is_active', true),
      supabase.from('departments').select('*').order('id'),
    ]);
    const nextCohorts = (cRes.data ?? []) as CohortRow[];
    const nextSubgroups = (sgRes.data ?? []) as CohortSubgroupRow[];
    const nextLeaders = (lRes.data ?? []) as CohortLeaderRow[];
    const nextDepartments = (dRes.data ?? []) as DepartmentRow[];
    setCohorts(nextCohorts);
    setSubgroups(nextSubgroups);
    setLeaders(nextLeaders);
    setDepartments(nextDepartments);
    setCached<CohortsCachePayload>(COHORTS_CACHE_KEY, {
      cohorts: nextCohorts,
      subgroups: nextSubgroups,
      leaders: nextLeaders,
      departments: nextDepartments,
    });
  }, []);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'admin-cohorts-live',
    tables: COHORTS_TABLES,
    onLoad: loadAll,
    onRealtimeChange: () => invalidateCache('cohorts:'),
    enabled: roleInfo?.role === 'admin',
    initialSilent: Boolean(initialCache),
    debounceMs: 300,
    periodicRefreshMs: 30_000,
  });

  const deptById = useMemo(() => {
    const m = new Map<number, DepartmentRow>();
    for (const d of departments) m.set(d.id, d);
    return m;
  }, [departments]);

  const sgByCohort = useMemo(() => {
    const m = new Map<number, CohortSubgroupRow[]>();
    for (const sg of subgroups) {
      const arr = m.get(sg.cohort_id) ?? [];
      arr.push(sg);
      m.set(sg.cohort_id, arr);
    }
    return m;
  }, [subgroups]);

  const filtered = useMemo(() => {
    return cohorts.filter((c) => {
      if (deptFilter && c.department_id !== deptFilter) return false;
      if (semFilter && c.semester !== semFilter) return false;
      return true;
    });
  }, [cohorts, deptFilter, semFilter]);

  const groupedBySemester = useMemo(() => {
    const map = new Map<number, CohortRow[]>();
    for (const c of filtered) {
      const arr = map.get(c.semester) ?? [];
      arr.push(c);
      map.set(c.semester, arr);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([semester, items]) => ({
        semester,
        items,
        totalStudents: items.reduce((s, c) => s + c.student_count, 0),
      }));
  }, [filtered]);

  const stats = useMemo(() => {
    const activeCohorts = cohorts.filter((c) => c.student_count > 0);
    const totalStudents = activeCohorts.reduce((s, c) => s + c.student_count, 0);
    const splitCohorts = activeCohorts.filter((c) => (sgByCohort.get(c.id)?.length ?? 0) > 1).length;
    return {
      totalCohorts: activeCohorts.length,
      totalSubgroups: subgroups.length,
      splitCohorts,
      totalStudents,
    };
  }, [cohorts, subgroups, sgByCohort]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  async function handleSyncFromStudents() {
    setSyncing(true);
    setErr(null);
    setMsg(null);
    try {
      const { error } = await supabase.rpc('admin_sync_cohorts_from_students', {
        p_lab_capacity: 40,
      });
      if (error) throw error;
      setMsg(isRTL ? 'تمت مزامنة الفِرَق الدراسية ومجموعات المعامل من جدول الطلاب بنجاح.' : 'Cohorts and lab subgroups synced from students successfully.');
      invalidateCache('cohorts:');
      invalidateCache('students:');
      await refreshNow();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing || syncing} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('cohortsAdminTitle')}</h1>
          <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('cohortsAdminSub')}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRolloverOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#1B1B1B] hover:bg-[#333] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
          >
            <CalendarCheck2 className="w-4 h-4 text-[#E59F52]" />
            <span>{isRTL ? 'ترحيل الفصل' : 'Term Rollover'}</span>
          </button>
          <button
            disabled={syncing}
            onClick={() => void handleSyncFromStudents()}
            className="inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60 shrink-0 whitespace-nowrap"
          >
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {syncing ? t('syncingCohorts') : t('syncCohortsBtn')}
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-[#E6F7EE] border border-[#00A450]/30 text-xs font-bold text-[#00A450] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label={t('totalCohortsStat')} value={stats.totalCohorts} icon={Layers} iconClassName="bg-[#F6ECE4] text-[#C46339]" />
        <StatCard label={t('totalSubgroupsStat')} value={stats.totalSubgroups} icon={Users} iconClassName="bg-[#E3F2FD] text-[#1565C0]" />
        <StatCard label={t('splitCohortsStat')} value={stats.splitCohorts} icon={Layers} iconClassName="bg-[#FDF3E4] text-[#D08030]" />
        <StatCard label={t('totalStudentsStat')} value={stats.totalStudents} icon={Users} iconClassName="bg-[#E6F7EE] text-[#00A450]" />
      </div>

      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-3.5 grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
            {t('departmentLabel')}
          </label>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-xs sm:text-sm font-bold bg-[#FAF7F2]/60"
          >
            <option value={0}>{isRTL ? 'جميع الأقسام' : 'All Departments'}</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {isRTL ? d.name_ar || d.name_en : d.name_en} ({d.code})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-bold text-[#5F5A54] mb-1">
            {t('semesterLabel')}
          </label>
          <select
            value={semFilter}
            onChange={(e) => setSemFilter(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-xs sm:text-sm font-bold bg-[#FAF7F2]/60"
          >
            <option value={0}>{isRTL ? 'جميع الفصول' : 'All Semesters'}</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => (
              <option key={s} value={s}>
                {t('semesterLabel')} {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <table className="w-full text-sm border-separate border-spacing-0">
          <thead className="bg-[#C46339] text-xs font-extrabold text-white">
            <tr>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap text-start px-3 sm:px-4">{t('departmentLabel')}</th>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap text-start px-2 sm:px-4">{t('studentCountLabel')}</th>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap text-start px-2 sm:px-4">{t('subgroupsLabel')}</th>
              <th className="sticky top-[60px] z-20 h-[42px] bg-[#C46339] whitespace-nowrap text-end px-3 sm:px-4">{t('actionsColHeader')}</th>
            </tr>
          </thead>
          <tbody className="bg-white [&_td]:border-b [&_td]:border-[#E6DDD2] [&_tr>td:first-child]:border-s [&_tr>td:last-child]:border-e [&_tr:last-child>td:first-child]:rounded-es-2xl [&_tr:last-child>td:last-child]:rounded-ee-2xl">
            {groupedBySemester.map((group, groupIdx) => {
              const isMutedGroup = groupIdx % 2 === 1;
              return (
                <React.Fragment key={group.semester}>
                  <tr>
                    <td
                      colSpan={4}
                      className="sticky top-[102px] z-[18] h-[38px] bg-[#F3EAE0] px-3 sm:px-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#3B332B]">
                          {t('semesterLabel')} {group.semester}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="text-[11px] font-bold text-[#5F5A54]">
                            {group.items.length} {isRTL ? 'فِرَق' : 'cohorts'} · {group.totalStudents}{' '}
                            {isRTL ? 'طالب' : 'students'}
                          </span>
                          <button
                            type="button"
                            disabled={group.totalStudents === 0}
                            onClick={() => setMoveSemester(group.semester)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-[#C46339] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-extrabold text-[#3B332B] cursor-pointer transition-colors"
                          >
                            <ArrowRightLeft className="w-3 h-3" />
                            <span>{isRTL ? 'دمج / نقل' : 'Merge / Move'}</span>
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>

                  {group.items.map((c) => {
                    const isEmpty = c.student_count === 0;
                    const dept = deptById.get(c.department_id);
                    const deptLabel = dept
                      ? isRTL
                        ? dept.name_ar || dept.name_en
                        : dept.name_en
                      : String(c.department_id);
                    const sgs = sgByCohort.get(c.id) ?? [];

                    return (
                      <tr
                        key={c.id}
                        className={`${isMutedGroup ? 'bg-[#FAF7F2]/60 hover:bg-[#F6EFE6]/80' : 'bg-white hover:bg-[#FAF7F2]/60'} ${isEmpty ? 'opacity-60' : ''} transition-colors`}
                      >
                        <td className="px-3 sm:px-4 py-3 font-bold text-xs sm:text-sm text-[#1A1A1A]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{deptLabel}</span>
                            {dept?.code && (
                              <span className="hidden sm:inline text-xs text-[#5F5A54]" dir="ltr">
                                ({dept.code})
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2 sm:px-4 py-3 font-extrabold text-[#1A1A1A] whitespace-nowrap">
                          {c.student_count}
                        </td>
                        <td className="px-2 sm:px-4 py-3">
                          {sgs.length === 0 ? (
                            <span className="text-xs text-[#5F5A54]">—</span>
                          ) : (
                            <div className="flex flex-nowrap items-center gap-1 whitespace-nowrap">
                              {sgs.map((sg) => (
                                <span
                                  key={sg.id}
                                  className={`text-[11px] sm:text-xs font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                                    sgs.length > 1
                                      ? 'bg-[#E3F2FD] text-[#1565C0] border-[#1565C0]/20'
                                      : 'bg-white text-[#5F5A54] border-[#E6DDD2]'
                                  }`}
                                >
                                  {sg.code}: {sg.student_count}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 sm:px-4 py-3 text-end">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Link
                              to={`/admin/students?dept=${c.department_id}&sem=${c.semester}`}
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg border border-[#E6DDD2] bg-white hover:bg-[#F6ECE4] hover:border-[#C46339]/40 text-[#5F5A54] hover:text-[#C46339] text-[11px] font-bold transition-colors whitespace-nowrap"
                            >
                              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                              <span className="hidden sm:inline">
                                {isRTL ? 'الطلاب' : 'Students'}
                              </span>
                            </Link>
                            <Link
                              to={`/admin/courses?dept=${c.department_id}&sem=${c.semester}`}
                              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg border border-[#E6DDD2] bg-white hover:bg-[#F6ECE4] hover:border-[#C46339]/40 text-[#5F5A54] hover:text-[#C46339] text-[11px] font-bold transition-colors whitespace-nowrap"
                            >
                              <BookOpen className="w-3.5 h-3.5 shrink-0" />
                              <span className="hidden sm:inline">
                                {isRTL ? 'المقررات' : 'Courses'}
                              </span>
                            </Link>
                            <button
                              type="button"
                              onClick={() => setLeaderCohort(c)}
                              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                leaders.some((l) => l.cohort_id === c.id)
                                  ? 'border-[#00A450]/30 bg-[#E6F7EE] text-[#00A450]'
                                  : 'border-[#E6DDD2] bg-white hover:bg-[#F6ECE4] text-[#5F5A54] hover:text-[#C46339]'
                              }`}
                              title={
                                leaders.find((l) => l.cohort_id === c.id)?.full_name ||
                                (isRTL ? 'تعيين قائد الدفعة' : 'Assign cohort leader')
                              }
                            >
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span className="hidden sm:inline">
                                {leaders.find((l) => l.cohort_id === c.id)?.full_name.split(' ')[0] ||
                                  (isRTL ? 'القائد' : 'Leader')}
                              </span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}

      <MoveCohortModal
        open={moveSemester !== null}
        onClose={() => setMoveSemester(null)}
        onMoved={async ({ action, movedStudents, repeatingStudents, fromSemester, toSemester, repeatSemester, entryYear }) => {
          setErr(null);
          const repeatNote =
            repeatingStudents > 0 && repeatSemester
              ? isRTL
                ? `، وإرجاع ${repeatingStudents} طالب (إعادة سنة) للفصل ${repeatSemester}`
                : `, and moved ${repeatingStudents} repeating student(s) to Semester ${repeatSemester}`
              : '';
          setMsg(
            action === 'graduate'
              ? isRTL
                ? `تم تخريج ${movedStudents} طالب من الفصل ${fromSemester}${entryYear ? ` (دفعة ${entryYear})` : ''}${repeatNote} ومزامنة الفِرَق بنجاح.`
                : `Graduated ${movedStudents} students from Semester ${fromSemester}${entryYear ? ` (${entryYear} intake)` : ''}${repeatNote} and synced cohorts.`
              : isRTL
                ? `تم نقل ${movedStudents} طالب من الفصل ${fromSemester} إلى الفصل ${toSemester}${entryYear ? ` (دفعة ${entryYear})` : ''}${repeatNote} ومزامنة الفِرَق بنجاح.`
                : `Moved ${movedStudents} students from Semester ${fromSemester} to Semester ${toSemester}${entryYear ? ` (${entryYear} intake)` : ''}${repeatNote} and synced cohorts.`,
          );
          invalidateCache('cohorts:');
          invalidateCache('students:');
          await refreshNow();
        }}
        initialFromSemester={moveSemester ?? 1}
      />

      <RolloverModal
        open={rolloverOpen}
        onClose={() => setRolloverOpen(false)}
        onSuccess={async (res) => {
          setMsg(
            isRTL
              ? `تم الترحيل الشامل بنجاح: تخريج ${res.graduated_students} طالب، ترقية ${res.advanced_students} طالب، أرشفة ${res.archived_homeworks} واجب و${res.archived_timetables} جدول.`
              : `Rollover complete: graduated ${res.graduated_students}, advanced ${res.advanced_students}, archived ${res.archived_homeworks} homework(s) and ${res.archived_timetables} timetable(s).`,
          );
          invalidateCache('cohorts:');
          invalidateCache('students:');
          invalidateCache('graduates:');
          invalidateCache('overview:');
          await refreshNow();
        }}
      />

      <CohortLeaderModal
        open={leaderCohort !== null}
        cohort={leaderCohort}
        cohortLabel={
          leaderCohort
            ? `${
                (() => {
                  const d = deptById.get(leaderCohort.department_id);
                  return d ? (isRTL ? d.name_ar || d.name_en : d.name_en) : leaderCohort.department_id;
                })()
              } · ${t('semesterLabel')} ${leaderCohort.semester}`
            : ''
        }
        currentLeader={
          leaderCohort ? leaders.find((l) => l.cohort_id === leaderCohort.id) ?? null : null
        }
        onClose={() => setLeaderCohort(null)}
        onSaved={() => {
          invalidateCache('cohorts:');
          void refreshNow();
        }}
      />
    </div>
  );
};
