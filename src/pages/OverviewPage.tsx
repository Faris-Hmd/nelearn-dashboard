import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  Layers,
  ShieldCheck,
} from 'lucide-react';
import { DistributionPieCard } from '../components/DistributionPieCard';
import { LoadingBar } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import type { CohortRow, CourseRow, CourseTargetRow, DepartmentRow, HomeworkRow } from '../lib/types';

interface OverviewCachePayload {
  courses: CourseRow[];
  homeworks: HomeworkRow[];
  doctorIds: number[];
  cohorts: CohortRow[];
  departments: DepartmentRow[];
  courseDoctors: Array<{ course_id: number; doctor_id: number }>;
  courseTargets: CourseTargetRow[];
  totalStudents: number;
  totalGraduates: number;
}

const OVERVIEW_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'course_targets' },
  { table: 'doctors' },
  { table: 'cohorts' },
  { table: 'students' },
  { table: 'homeworks' },
];

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const OverviewPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const isAdmin = roleInfo?.role === 'admin';

  const cacheKey = isAdmin ? 'overview:admin' : 'overview:doctor';
  const initialCache = useMemo(() => getCached<OverviewCachePayload>(cacheKey), [cacheKey]);

  const [courses, setCourses] = useState<CourseRow[]>(() => initialCache?.data.courses ?? []);
  const [homeworks, setHomeworks] = useState<HomeworkRow[]>(() => initialCache?.data.homeworks ?? []);

  // Admin stats state
  const [doctorIds, setDoctorIds] = useState<number[]>(() => initialCache?.data.doctorIds ?? []);
  const [cohorts, setCohorts] = useState<CohortRow[]>(() => initialCache?.data.cohorts ?? []);
  const [departments, setDepartments] = useState<DepartmentRow[]>(() => initialCache?.data.departments ?? []);
  const [selectedDeptId, setSelectedDeptId] = useState<number>(() => initialCache?.data.departments[0]?.id ?? 0);
  const [selectedSemester, setSelectedSemester] = useState<number>(1);
  const [courseDoctors, setCourseDoctors] = useState<Array<{ course_id: number; doctor_id: number }>>(
    () => initialCache?.data.courseDoctors ?? [],
  );
  const [courseTargets, setCourseTargets] = useState<CourseTargetRow[]>(() => initialCache?.data.courseTargets ?? []);
  const [totalStudents, setTotalStudents] = useState<number>(() => initialCache?.data.totalStudents ?? 0);
  const [totalGraduates, setTotalGraduates] = useState<number>(() => initialCache?.data.totalGraduates ?? 0);

  const loadOverview = useCallback(async () => {
    const cached = getCached<OverviewCachePayload>(cacheKey);
    if (cached?.fresh) {
      setCourses(cached.data.courses);
      setHomeworks(cached.data.homeworks);
      setDoctorIds(cached.data.doctorIds);
      setCohorts(cached.data.cohorts);
      setDepartments(cached.data.departments);
      setSelectedDeptId((prev) =>
        prev && cached.data.departments.some((d) => d.id === prev) ? prev : cached.data.departments[0]?.id ?? 0,
      );
      setCourseDoctors(cached.data.courseDoctors);
      setCourseTargets(cached.data.courseTargets);
      setTotalStudents(cached.data.totalStudents);
      setTotalGraduates(cached.data.totalGraduates);
      return;
    }

    const baseQueries = [
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase
        .from('homeworks')
        .select('*, courses(id, code, name, name_ar)')
        .order('due_at', { ascending: true }),
    ] as const;

    if (!isAdmin) {
      const [cRes, hRes] = await Promise.all(baseQueries);
      const nextCourses = (cRes.data ?? []) as CourseRow[];
      const nextHws = (hRes.data ?? []) as HomeworkRow[];
      if (cRes.data) setCourses(nextCourses);
      if (hRes.data) setHomeworks(nextHws);
      setCached<OverviewCachePayload>(cacheKey, {
        courses: nextCourses,
        homeworks: nextHws,
        doctorIds: [],
        cohorts: [],
        departments: [],
        courseDoctors: [],
        courseTargets: [],
        totalStudents: 0,
        totalGraduates: 0,
      });
      return;
    }

    const [cRes, hRes, dRes, cohRes, deptRes, cdRes, ctRes, stdCountRes, gradCountRes] = await Promise.all([
      ...baseQueries,
      supabase.from('doctors').select('id'),
      supabase.from('cohorts').select('id, department_id, semester, student_count, target_active_days').order('semester').order('department_id'),
      supabase.from('departments').select('*').order('id'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
      supabase.from('course_targets').select('course_id, cohorts(department_id, semester)'),
      supabase.from('students').select('*', { count: 'exact', head: true }).neq('status', 'graduated'),
      supabase.from('students').select('*', { count: 'exact', head: true }).eq('status', 'graduated'),
    ]);

    const nextCourses = (cRes.data ?? []) as CourseRow[];
    const nextHws = (hRes.data ?? []) as HomeworkRow[];
    const nextDoctorIds = dRes.data ? (dRes.data as Array<{ id: number }>).map((d) => d.id) : doctorIds;
    const nextCohorts = cohRes.data ? (cohRes.data as CohortRow[]) : cohorts;
    const nextDepts = deptRes.data ? (deptRes.data as DepartmentRow[]) : departments;
    const nextCourseDoctors = cdRes.data
      ? (cdRes.data as Array<{ course_id: number; doctor_id: number }>)
      : courseDoctors;
    const nextCourseTargets = ctRes.data
      ? (
          ctRes.data as unknown as Array<{
            course_id: number;
            cohorts: { department_id: number; semester: number } | null;
          }>
        )
          .filter((r) => r.cohorts !== null)
          .map((r) => ({
            course_id: r.course_id,
            department_id: r.cohorts!.department_id,
            semester: r.cohorts!.semester,
          }))
      : courseTargets;
    const nextTotalStudents = typeof stdCountRes.count === 'number' ? stdCountRes.count : totalStudents;
    const nextTotalGraduates = typeof gradCountRes.count === 'number' ? gradCountRes.count : totalGraduates;

    if (cRes.data) setCourses(nextCourses);
    if (hRes.data) setHomeworks(nextHws);
    if (dRes.data) setDoctorIds(nextDoctorIds);
    if (cohRes.data) setCohorts(nextCohorts);
    if (deptRes.data) {
      setDepartments(nextDepts);
      setSelectedDeptId((prev) => (prev && nextDepts.some((d) => d.id === prev) ? prev : nextDepts[0]?.id ?? 0));
    }
    if (cdRes.data) setCourseDoctors(nextCourseDoctors);
    if (ctRes.data) setCourseTargets(nextCourseTargets);
    if (typeof stdCountRes.count === 'number') setTotalStudents(nextTotalStudents);
    if (typeof gradCountRes.count === 'number') setTotalGraduates(nextTotalGraduates);

    setCached<OverviewCachePayload>(cacheKey, {
      courses: nextCourses,
      homeworks: nextHws,
      doctorIds: nextDoctorIds,
      cohorts: nextCohorts,
      departments: nextDepts,
      courseDoctors: nextCourseDoctors,
      courseTargets: nextCourseTargets,
      totalStudents: nextTotalStudents,
      totalGraduates: nextTotalGraduates,
    });
  }, [cacheKey, isAdmin, doctorIds, cohorts, departments, courseDoctors, courseTargets, totalStudents, totalGraduates]);

  const { loading, refreshing } = useRealtimeSync({
    channelKey: 'overview-live',
    tables: OVERVIEW_TABLES,
    onLoad: loadOverview,
    onRealtimeChange: () => invalidateCache('overview:'),
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const activeHws = homeworks.filter((h) => h.status === 'published');

  // Admin computed stats
  const adminStats = useMemo(() => {
    const docsWithCourses = new Set(courseDoctors.map((cd) => cd.doctor_id));
    const unassignedDoctors = doctorIds.filter((id) => !docsWithCourses.has(id)).length;

    const coursesWithDocs = new Set(courseDoctors.map((cd) => cd.course_id));
    const coursesWithSems = new Set(courseTargets.map((ct) => ct.course_id));
    const unassignedCourses = courses.filter(
      (c) => !coursesWithDocs.has(c.id) || !coursesWithSems.has(c.id),
    ).length;

    const filledSemKeys = new Set(courseTargets.map((ct) => `${ct.department_id}-${ct.semester}`));
    const totalSemSlots = departments.length * 10;
    const emptySemesters = Math.max(0, totalSemSlots - filledSemKeys.size);

    const occupiedCohorts = cohorts.filter((c) => c.student_count > 0).length;
    const occupiedWithoutCourses = cohorts.filter(
      (c) => c.student_count > 0 && !filledSemKeys.has(`${c.department_id}-${c.semester}`),
    ).length;

    return {
      unassignedDoctors,
      unassignedCourses,
      emptySemesters,
      occupiedCohorts,
      occupiedWithoutCourses,
    };
  }, [doctorIds, courseDoctors, courseTargets, courses, departments.length, cohorts]);

  const deptPieItems = useMemo(
    () =>
      SEMESTERS.map((sem) => ({
        id: sem,
        label: `${t('semesterLabel')} ${sem}`,
        count: cohorts.find((c) => c.department_id === selectedDeptId && c.semester === sem)?.student_count ?? 0,
      })),
    [cohorts, selectedDeptId, t],
  );

  const semPieItems = useMemo(
    () =>
      departments.map((d) => ({
        id: d.id,
        label: isRTL ? d.name_ar || d.name_en : d.name_en,
        count: cohorts.find((c) => c.department_id === d.id && c.semester === selectedSemester)?.student_count ?? 0,
      })),
    [departments, cohorts, selectedSemester, isRTL],
  );

  return (
    <div className="space-y-6">
      <LoadingBar active={loading || refreshing} />

      <div>
        <h1 className="text-2xl font-extrabold text-[#1A1A1A]">{t('navOverview')}</h1>
        <p className="hidden sm:block text-sm text-[#5F5A54] mt-0.5">{t('portalSubtitle')}</p>
      </div>

      {isAdmin ? (
        <>
          {/* System Totals */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <StatCard
              to="/admin/doctors"
              icon={ShieldCheck}
              iconClassName="bg-[#FDF3E4] text-[#D08030]"
              label={t('totalDoctorsStat')}
              value={doctorIds.length}
              loading={loading}
            />
            <StatCard
              to="/admin/cohorts"
              icon={Layers}
              iconClassName="bg-[#F6ECE4] text-[#C46339]"
              label={t('totalCohortsStat')}
              value={adminStats.occupiedCohorts}
              loading={loading}
            />
            <StatCard
              to="/admin/courses"
              icon={BookOpen}
              iconClassName="bg-[#E6F7EE] text-[#00A450]"
              label={t('totalCoursesStat')}
              value={courses.length}
              loading={loading}
            />
            <StatCard
              to="/admin/graduates"
              icon={Award}
              iconClassName="bg-[#E6F7EE] text-[#00A450]"
              label={isRTL ? 'إجمالي الخريجين' : 'Total Graduates'}
              value={totalGraduates}
              loading={loading}
            />
            <StatCard
              to="/admin/students"
              icon={GraduationCap}
              iconClassName="bg-[#EEF2FF] text-[#2563EB]"
              label={t('totalStudentsStat')}
              value={totalStudents}
              loading={loading}
              className="col-span-2 sm:col-span-1"
            />
          </div>

          {/* Unassigned / Attention Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              to="/admin/doctors?filter=unassigned"
              icon={adminStats.unassignedDoctors > 0 ? AlertCircle : CheckCircle2}
              iconClassName={
                adminStats.unassignedDoctors > 0
                  ? 'bg-[#F6ECE4] text-[#C46339]'
                  : 'bg-[#E6F7EE] text-[#00A450]'
              }
              label={t('unassignedDoctorsStat')}
              value={adminStats.unassignedDoctors}
              hint={t('clickToShowHint')}
              loading={loading}
            />
            <StatCard
              to="/admin/courses?filter=unassigned"
              icon={adminStats.unassignedCourses > 0 ? AlertCircle : CheckCircle2}
              iconClassName={
                adminStats.unassignedCourses > 0
                  ? 'bg-[#F6ECE4] text-[#C46339]'
                  : 'bg-[#E6F7EE] text-[#00A450]'
              }
              label={t('unassignedCoursesStat')}
              value={adminStats.unassignedCourses}
              hint={t('clickToShowHint')}
              loading={loading}
            />
            <StatCard
              to="/admin/courses"
              icon={adminStats.emptySemesters > 0 ? AlertCircle : CheckCircle2}
              iconClassName={
                adminStats.emptySemesters > 0
                  ? 'bg-[#F6ECE4] text-[#C46339]'
                  : 'bg-[#E6F7EE] text-[#00A450]'
              }
              label={t('emptySemestersStat')}
              value={adminStats.emptySemesters}
              hint={t('clickToShowHint')}
              loading={loading}
            />
            <StatCard
              to="/admin/courses"
              icon={adminStats.occupiedWithoutCourses > 0 ? AlertCircle : CheckCircle2}
              iconClassName={
                adminStats.occupiedWithoutCourses > 0
                  ? 'bg-[#F6ECE4] text-[#C46339]'
                  : 'bg-[#E6F7EE] text-[#00A450]'
              }
              label={isRTL ? 'فِرَق نشطة بدون مقررات' : 'Active Cohorts Without Courses'}
              value={adminStats.occupiedWithoutCourses}
              hint={t('clickToShowHint')}
              loading={loading}
            />
          </div>

          {/* Distribution Pie Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <DistributionPieCard
              title={isRTL ? 'الطلاب حسب الفصل في القسم' : 'Students by Semester in Department'}
              subtitleUnit={t('studentsInDeptLabel')}
              centerLabel={t('totalStudentsStat')}
              emptyText={t('noStudentsInDept')}
              loadingText={t('loadingData')}
              loading={loading}
              options={departments.map((d) => ({
                id: d.id,
                label: isRTL ? d.name_ar || d.name_en : d.name_en,
              }))}
              selectedId={selectedDeptId}
              onSelectChange={setSelectedDeptId}
              items={deptPieItems}
            />

            <DistributionPieCard
              title={isRTL ? 'الطلاب حسب القسم في الفصل' : 'Students by Department in Semester'}
              subtitleUnit={isRTL ? 'طالب في الفصل' : 'students in semester'}
              centerLabel={t('totalStudentsStat')}
              emptyText={isRTL ? 'لا يوجد طلاب في هذا الفصل' : 'No students in this semester'}
              loadingText={t('loadingData')}
              loading={loading}
              options={SEMESTERS.map((s) => ({ id: s, label: `${t('semesterLabel')} ${s}` }))}
              selectedId={selectedSemester}
              onSelectChange={setSelectedSemester}
              items={semPieItems}
            />
          </div>
        </>
      ) : (
        /* Doctor Stat Cards */
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#FDF3E4] text-[#D08030] flex items-center justify-center">
              <BookOpen className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#5F5A54]">{t('assignedCourses')}</p>
              {loading ? (
                <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
              ) : (
                <p className="text-2xl font-extrabold text-[#1A1A1A]">{courses.length}</p>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#F6ECE4] text-[#C46339] flex items-center justify-center">
              <ClipboardList className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#5F5A54]">{t('activeHomeworks')}</p>
              {loading ? (
                <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
              ) : (
                <p className="text-2xl font-extrabold text-[#1A1A1A]">{activeHws.length}</p>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-5 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#E6F7EE] text-[#00A450] flex items-center justify-center">
              <CalendarClock className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#5F5A54]">{t('totalHomeworks')}</p>
              {loading ? (
                <div className="h-7 w-12 mt-1 rounded-lg bg-[#E6DDD2]/60 animate-pulse" />
              ) : (
                <p className="text-2xl font-extrabold text-[#1A1A1A]">{homeworks.length}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
