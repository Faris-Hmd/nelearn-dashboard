import { supabase } from './supabase';

async function toCountMap(
  rpcName: 'get_department_batch_student_counts' | 'get_batch_department_student_counts',
  params: Record<string, number>,
  keyField: 'batch_id' | 'department_id',
): Promise<Map<number, number>> {
  const { data } = await supabase.rpc(rpcName, params);
  const map = new Map<number, number>();
  for (const row of (data ?? []) as Array<Record<string, number>>) {
    map.set(Number(row[keyField]), Number(row.student_count) || 0);
  }
  return map;
}

export function fetchDepartmentBatchCounts(departmentId: number): Promise<Map<number, number>> {
  return toCountMap(
    'get_department_batch_student_counts',
    { p_department_id: departmentId },
    'batch_id',
  );
}

export function fetchBatchDepartmentCounts(batchId: number): Promise<Map<number, number>> {
  return toCountMap(
    'get_batch_department_student_counts',
    { p_batch_id: batchId },
    'department_id',
  );
}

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
