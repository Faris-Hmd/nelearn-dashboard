import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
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
import { fetchBatchDepartmentCounts, fetchDepartmentBatchCounts } from '../lib/stats';
import { supabase } from '../lib/supabase';
import type { BatchRow, CourseRow, CourseTargetRow, DepartmentRow, HomeworkRow } from '../lib/types';

const OVERVIEW_TABLES = [
  { table: 'courses' },
  { table: 'course_doctors' },
  { table: 'course_targets' },
  { table: 'doctors' },
  { table: 'batches' },
  { table: 'students' },
  { table: 'homeworks' },
];

export const OverviewPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();
  const isAdmin = roleInfo?.role === 'admin';

  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [homeworks, setHomeworks] = useState<HomeworkRow[]>([]);

  // Admin stats state
  const [doctorIds, setDoctorIds] = useState<number[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number>(0);
  const [selectedBatchId, setSelectedBatchId] = useState<number>(0);
  const [batchStudentCounts, setBatchStudentCounts] = useState<Map<number, number>>(new Map());
  const [deptBatchCounts, setDeptBatchCounts] = useState<Map<number, number>>(new Map());
  const [batchDeptCounts, setBatchDeptCounts] = useState<Map<number, number>>(new Map());
  const [courseDoctors, setCourseDoctors] = useState<Array<{ course_id: number; doctor_id: number }>>([]);
  const [courseTargets, setCourseTargets] = useState<CourseTargetRow[]>([]);
  const [totalStudents, setTotalStudents] = useState<number>(0);

  const loadOverview = useCallback(async () => {
    const baseQueries = [
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
      supabase
        .from('homeworks')
        .select('*, courses(id, code, name, name_ar)')
        .order('due_at', { ascending: true }),
    ] as const;

    if (!isAdmin) {
      const [cRes, hRes] = await Promise.all(baseQueries);
      if (cRes.data) setCourses(cRes.data as CourseRow[]);
      if (hRes.data) setHomeworks(hRes.data as HomeworkRow[]);
      return;
    }

    const [cRes, hRes, dRes, bRes, deptRes, cdRes, ctRes, cntRes, stdCountRes] = await Promise.all([
      ...baseQueries,
      supabase.from('doctors').select('id'),
      supabase.from('batches').select('*').order('entry_year', { ascending: false }),
      supabase.from('departments').select('*').order('id'),
      supabase.from('course_doctors').select('course_id, doctor_id'),
      supabase.from('course_targets').select('course_id, department_id, semester'),
      supabase.rpc('get_batch_student_counts'),
      supabase.from('students').select('*', { count: 'exact', head: true }),
    ]);

    if (cRes.data) setCourses(cRes.data as CourseRow[]);
    if (hRes.data) setHomeworks(hRes.data as HomeworkRow[]);
    if (dRes.data) setDoctorIds((dRes.data as Array<{ id: number }>).map((d) => d.id));
    if (bRes.data) {
      const list = bRes.data as BatchRow[];
      setBatches(list);
      setSelectedBatchId((prev) => (prev && list.some((b) => b.id === prev) ? prev : list[0]?.id ?? 0));
    }
    if (deptRes.data) {
      const depts = deptRes.data as DepartmentRow[];
      setDepartments(depts);
      setSelectedDeptId((prev) => (prev && depts.some((d) => d.id === prev) ? prev : depts[0]?.id ?? 0));
    }
    if (cdRes.data) setCourseDoctors(cdRes.data as Array<{ course_id: number; doctor_id: number }>);
    if (ctRes.data) setCourseTargets(ctRes.data as CourseTargetRow[]);
    if (cntRes.data) {
      const map = new Map<number, number>();
      for (const row of cntRes.data as Array<{ batch_id: number; student_count: number }>) {
        map.set(row.batch_id, Number(row.student_count) || 0);
      }
      setBatchStudentCounts(map);
    }
    if (typeof stdCountRes.count === 'number') setTotalStudents(stdCountRes.count);
  }, [isAdmin]);

  const { loading, refreshing } = useRealtimeSync({
    channelKey: 'overview-live',
    tables: OVERVIEW_TABLES,
    onLoad: loadOverview,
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

    const emptyBatches = batches.filter((b) => (batchStudentCounts.get(b.id) ?? 0) === 0).length;

    return {
      unassignedDoctors,
      unassignedCourses,
      emptySemesters,
      emptyBatches,
    };
  }, [doctorIds, courseDoctors, courseTargets, courses, departments.length, batches, batchStudentCounts]);

  useEffect(() => {
    if (!isAdmin || !selectedDeptId) return;
    let cancelled = false;
    fetchDepartmentBatchCounts(selectedDeptId).then((map) => {
      if (!cancelled) setDeptBatchCounts(map);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedDeptId, batches, totalStudents]);

  useEffect(() => {
    if (!isAdmin || !selectedBatchId) return;
    let cancelled = false;
    fetchBatchDepartmentCounts(selectedBatchId).then((map) => {
      if (!cancelled) setBatchDeptCounts(map);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedBatchId, batches, totalStudents]);

  const deptPieItems = useMemo(
    () =>
      batches.map((b) => ({
        id: b.id,
        label: b.name,
        count: deptBatchCounts.get(b.id) ?? 0,
      })),
    [batches, deptBatchCounts],
  );

  const batchPieItems = useMemo(
    () =>
      departments.map((d) => ({
        id: d.id,
        label: isRTL ? d.name_ar || d.name_en : d.name_en,
        count: batchDeptCounts.get(d.id) ?? 0,
      })),
    [departments, batchDeptCounts, isRTL],
  );

  return (
    <div className="space-y-6">
      <LoadingBar active={loading || refreshing} />

      <div>
        <h1 className="text-2xl font-extrabold text-[#1A1A1A]">{t('navOverview')}</h1>
        <p className="text-sm text-[#5F5A54] mt-0.5">{t('portalSubtitle')}</p>
      </div>

      {isAdmin ? (
        <>
          {/* System Totals */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              to="/admin/doctors"
              icon={ShieldCheck}
              iconClassName="bg-[#FDF3E4] text-[#D08030]"
              label={t('totalDoctorsStat')}
              value={doctorIds.length}
              loading={loading}
            />
            <StatCard
              to="/admin/batches"
              icon={Layers}
              iconClassName="bg-[#F6ECE4] text-[#C46339]"
              label={t('totalBatchesStat')}
              value={batches.length}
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
              to="/admin/students"
              icon={GraduationCap}
              iconClassName="bg-[#EEF2FF] text-[#2563EB]"
              label={t('totalStudentsStat')}
              value={totalStudents}
              loading={loading}
            />
          </div>

          {/* Unassigned / Attention Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              to="/admin/doctors?filter=unassigned"
              icon={AlertCircle}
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
              icon={AlertCircle}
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
              to="/admin/semesters"
              icon={AlertCircle}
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
              to="/admin/batches?filter=empty"
              icon={AlertCircle}
              iconClassName={
                adminStats.emptyBatches > 0
                  ? 'bg-[#F6ECE4] text-[#C46339]'
                  : 'bg-[#E6F7EE] text-[#00A450]'
              }
              label={t('emptyBatchesStat')}
              value={adminStats.emptyBatches}
              hint={t('clickToShowHint')}
              loading={loading}
            />
          </div>

          {/* Distribution Pie Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <DistributionPieCard
              title={t('deptStudentsPieTitle')}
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
              title={t('batchDeptsPieTitle')}
              subtitleUnit={t('studentsInBatchLabel')}
              centerLabel={t('totalStudentsStat')}
              emptyText={t('noStudentsInBatch')}
              loadingText={t('loadingData')}
              loading={loading}
              options={batches.map((b) => ({ id: b.id, label: b.name }))}
              selectedId={selectedBatchId}
              onSelectChange={setSelectedBatchId}
              items={batchPieItems}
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
