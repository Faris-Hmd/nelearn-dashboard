import { supabase } from './supabase';

export interface DepartmentSummaryCount {
  student_count: number;
  course_count: number;
}

export async function fetchDepartmentSummaryCounts(): Promise<Map<number, DepartmentSummaryCount>> {
  const { data } = await supabase.rpc('get_department_summary_counts');
  const map = new Map<number, DepartmentSummaryCount>();
  for (const row of (data ?? []) as Array<{
    department_id: number;
    student_count: number;
    course_count: number;
  }>) {
    map.set(Number(row.department_id), {
      student_count: Number(row.student_count) || 0,
      course_count: Number(row.course_count) || 0,
    });
  }
  return map;
}
