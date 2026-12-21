import React, { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  FolderUp,
  GraduationCap,
  Layers,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { DistributionPieCard } from '../components/DistributionPieCard';
import { LoadingBar } from '../components/LoadingIndicator';
import { StatCard } from '../components/StatCard';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { getCached, invalidateCache, setCached } from '../lib/queryCache';
import { supabase } from '../lib/supabase';
import type {
  CohortRow,
  CourseRow,
  CourseTargetRow,
  DepartmentRow,
  HomeworkRow,
  TimetableSlotRow,
} from '../lib/types';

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
  leaderSlots?: TimetableSlotRow[];
  leaderDeptName?: string;
}

const OVERVIEW_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'course_targets' },
  { table: 'doctors' },
  { table: 'cohorts' },
  { table: 'students' },
  { table: 'homeworks' },
  { table: 'timetable_slots' },
];

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export const OverviewPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const isAdmin = roleInfo?.role === 'admin';
  const isLeader = roleInfo?.role === 'cohort_leader';

  const cacheKey = isAdmin ? 'overview:admin' : isLeader ? 'overview:leader' : 'overview:doctor';
  const initialCache = useMemo(() => getCached<OverviewCachePayload>(cacheKey), [cacheKey]);

  const [courses, setCourses] = useState<CourseRow[]>(() => initialCache?.data.courses ?? []);
  const [homeworks, setHomeworks] = useState<HomeworkRow[]>(() => initialCache?.data.homeworks ?? []);
  const [leaderSlots, setLeaderSlots] = useState<TimetableSlotRow[]>(() => initialCache?.data.leaderSlots ?? []);
  const [leaderDeptName, setLeaderDeptName] = useState<string>(() => initialCache?.data.leaderDeptName ?? '');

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
      setLeaderSlots(cached.data.leaderSlots ?? []);
      setLeaderDeptName(cached.data.leaderDeptName ?? '');
      return;
    }

    const baseQueries = [
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase
        .from('homeworks')
        .select('*, courses(id, code, name, name_ar)')
        .order('due_at', { ascending: true }),
    ] as const;

    if (isLeader) {
      const deptId = roleInfo?.leaderDepartmentId;
      const sem = roleInfo?.leaderSemester;
      const [cRes, hRes, stCountRes, slRes, dRes] = await Promise.all([
        ...baseQueries,
        deptId && sem
          ? supabase
              .from('students')
              .select('*', { count: 'exact', head: true })
              .eq('department_id', deptId)
              .eq('semester', sem)
          : Promise.resolve({ count: 0 }),
        deptId && sem
          ? supabase
              .from('timetable_slots')
              .select('*')
              .eq('department_id', deptId)
              .eq('semester', sem)
              .order('day_of_week')
              .order('start_time')
          : Promise.resolve({ data: [] }),
        deptId
          ? supabase.from('departments').select('code, name_en, name_ar').eq('id', deptId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      const nextCourses = (cRes.data ?? []) as CourseRow[];
      const nextHws = (hRes.data ?? []) as HomeworkRow[];
      const nextTotalStudents = typeof stCountRes.count === 'number' ? stCountRes.count : 0;
      const nextSlots = (slRes.data ?? []) as TimetableSlotRow[];
      const nextDeptName = dRes.data
        ? isRTL
          ? (dRes.data as { name_ar: string | null; name_en: string }).name_ar ||
            (dRes.data as { name_en: string }).name_en
          : (dRes.data as { name_en: string }).name_en
        : '';

      setCourses(nextCourses);
      setHomeworks(nextHws);
      setTotalStudents(nextTotalStudents);
      setLeaderSlots(nextSlots);
      setLeaderDeptName(nextDeptName);
      setCached<OverviewCachePayload>(cacheKey, {
        courses: nextCourses,
        homeworks: nextHws,
        doctorIds: [],
        cohorts: [],
        departments: [],
        courseDoctors: [],
        courseTargets: [],
        totalStudents: nextTotalStudents,
        totalGraduates: 0,
        leaderSlots: nextSlots,
        leaderDeptName: nextDeptName,
      });
      return;
    }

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
  }, [
    cacheKey,
    isAdmin,
    isLeader,
    isRTL,
    roleInfo?.leaderDepartmentId,
    roleInfo?.leaderSemester,
    doctorIds,
    cohorts,
    departments,
    courseDoctors,
    courseTargets,
    totalStudents,
    totalGraduates,
  ]);

  const { loading, refreshing } = useRealtimeSync({
    channelKey: 'overview-live',
    tables: OVERVIEW_TABLES,
    onLoad: loadOverview,
    onRealtimeChange: () => invalidateCache('overview:'),
    initialSilent: Boolean(initialCache),
    periodicRefreshMs: 30_000,
  });

  const activeHws = homeworks.filter((h) => h.status === 'published' && !h.is_archived);
  const todayDow = new Date().getDay();
  const todaySlots = useMemo(
    () => leaderSlots.filter((s) => s.day_of_week === todayDow),
    [leaderSlots, todayDow],
  );
  const upcomingHws = useMemo(
    () =>
      activeHws
        .filter((h) => new Date(h.due_at).getTime() >= Date.now() - 86_400_000)
        .slice(0, 5),
    [activeHws],
  );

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
        <p className="text-xs sm:text-sm text-[#5F5A54] mt-0.5">
          {isLeader && leaderDeptName
            ? isRTL
              ? `${leaderDeptName} · الفصل ${roleInfo?.leaderSemester ?? '—'}`
              : `${leaderDeptName} · Semester ${roleInfo?.leaderSemester ?? '—'}`
            : t('portalSubtitle')}
        </p>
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
      ) : isLeader ? (
        <div className="space-y-5">
          {/* Leader KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              to="/leader/students"
              icon={Users}
              iconClassName="bg-[#EEF2FF] text-[#2563EB]"
              label={isRTL ? 'طلاب الدفعة' : 'Cohort Students'}
              value={totalStudents}
              loading={loading}
            />
            <StatCard
              to="/courses"
              icon={BookOpen}
              iconClassName="bg-[#E6F7EE] text-[#00A450]"
              label={isRTL ? 'المقررات' : 'Courses'}
              value={courses.length}
              loading={loading}
            />
            <StatCard
              to="/leader/timetable"
              icon={CalendarDays}
              iconClassName="bg-[#FDF3E4] text-[#D08030]"
              label={isRTL ? 'حصص الجدول' : 'Timetable Slots'}
              value={leaderSlots.length}
              loading={loading}
            />
            <StatCard
              to="/homeworks"
              icon={ClipboardList}
              iconClassName="bg-[#F6ECE4] text-[#C46339]"
              label={isRTL ? 'واجبات نشطة' : 'Active Homeworks'}
              value={activeHws.length}
              loading={loading}
            />
          </div>

          {/* Quick Actions */}
          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 space-y-2.5">
            <h2 className="text-sm font-extrabold text-[#1A1A1A]">
              {isRTL ? 'إجراءات سريعة' : 'Quick Actions'}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { to: '/leader/students', icon: GraduationCap, label: isRTL ? 'إدارة الطلاب' : 'Manage Students' },
                { to: '/leader/timetable', icon: CalendarDays, label: isRTL ? 'تعديل الجدول' : 'Edit Timetable' },
                { to: '/courses', icon: FolderUp, label: isRTL ? 'المحتوى والملازم' : 'Course Materials' },
                { to: '/homeworks', icon: ClipboardList, label: isRTL ? 'الواجبات' : 'Homeworks' },
              ].map((a) => {
                const Icon = a.icon;
                return (
                  <Link
                    key={a.to}
                    to={a.to}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 hover:border-[#C46339] hover:bg-[#F6ECE4]/60 text-xs font-bold text-[#1A1A1A] transition-colors"
                  >
                    <Icon className="w-4 h-4 text-[#C46339] shrink-0" />
                    <span className="truncate">{a.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Today's Classes */}
          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#1A1A1A] inline-flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#C46339]" />
                {isRTL ? 'محاضرات اليوم' : "Today's Classes"}
              </h2>
              <Link to="/leader/timetable" className="text-xs font-bold text-[#C46339] hover:underline">
                {isRTL ? 'عرض الجدول' : 'View timetable'}
              </Link>
            </div>
            {todaySlots.length === 0 ? (
              <p className="text-xs text-[#5F5A54] py-2">
                {isRTL ? 'لا توجد محاضرات مجدولة اليوم.' : 'No classes scheduled for today.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {todaySlots.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 p-3 space-y-1"
                  >
                    <p className="text-xs font-bold text-[#C46339] tabular-nums">
                      {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                    </p>
                    <p className="text-sm font-extrabold text-[#1A1A1A] truncate">
                      {isRTL ? s.title_ar || s.title : s.title}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-[#5F5A54]">
                      {s.room && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {s.room}
                        </span>
                      )}
                      {s.instructor && <span className="truncate">{s.instructor}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Upcoming Homeworks */}
          <div className="bg-white rounded-2xl border border-[#E6DDD2] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-[#1A1A1A] inline-flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#C46339]" />
                {isRTL ? 'الواجبات القادمة' : 'Upcoming Homeworks'}
              </h2>
              <Link to="/homeworks" className="text-xs font-bold text-[#C46339] hover:underline">
                {isRTL ? 'الكل' : 'View all'}
              </Link>
            </div>
            {upcomingHws.length === 0 ? (
              <p className="text-xs text-[#5F5A54] py-2">
                {isRTL ? 'لا توجد واجبات قادمة حالياً.' : 'No upcoming homeworks right now.'}
              </p>
            ) : (
              <div className="divide-y divide-[#E6DDD2]">
                {upcomingHws.map((hw) => (
                  <Link
                    key={hw.id}
                    to={`/homeworks/${hw.id}`}
                    className="py-2.5 flex items-center justify-between gap-3 hover:opacity-80 transition-opacity"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1A1A1A] truncate">
                        {isRTL ? hw.title_ar || hw.title : hw.title}
                      </p>
                      <p className="text-[11px] font-bold text-[#5F5A54]">{hw.courses?.code}</p>
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FAF7F2] border border-[#E6DDD2] text-[#5F5A54] shrink-0">
                      {new Date(hw.due_at).toLocaleDateString(isRTL ? 'ar-EG' : 'en-GB', {
                        day: 'numeric',
                        month: 'short',
                      })}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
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
