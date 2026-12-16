import { buildDailySlots } from './slots.ts';
import type {
  CohortInput,
  DoctorCapacityReport,
  SchedulerInput,
  SessionDemand,
  StaffInput,
  SubgroupInput,
} from './types.ts';

/**
 * Partition whole cohorts into balanced sections where each section's combined
 * student_count <= maxHallCap (decreasing bin-packing).
 * Only splits an individual cohort if that single cohort > maxHallCap.
 */
function partitionLectureCohorts(
  cohorts: CohortInput[],
  maxHallCap: number,
): Array<{
  sectionLabel: string | null;
  cohorts: Array<{ cohort: CohortInput; assigned: number; subgroups: SubgroupInput[] }>;
  totalStudents: number;
  wasCapacitySplit: boolean;
}> {
  const total = cohorts.reduce((acc, c) => acc + c.student_count, 0);
  if (total <= maxHallCap) {
    return [
      {
        sectionLabel: null,
        cohorts: cohorts.map((c) => ({
          cohort: c,
          assigned: c.student_count,
          subgroups: c.subgroups,
        })),
        totalStudents: total,
        wasCapacitySplit: false,
      },
    ];
  }

  const sorted = [...cohorts].sort((a, b) => b.student_count - a.student_count);
  const bins: Array<{
    items: Array<{ cohort: CohortInput; assigned: number; subgroups: SubgroupInput[] }>;
    total: number;
  }> = [];

  for (const c of sorted) {
    if (c.student_count > maxHallCap) {
      // Single giant cohort exceeds largest hall: partition its subgroups across sections
      let curSubgroups: SubgroupInput[] = [];
      let curSum = 0;
      for (const sg of c.subgroups) {
        if (curSum + sg.student_count > maxHallCap && curSubgroups.length > 0) {
          bins.push({ items: [{ cohort: c, assigned: curSum, subgroups: curSubgroups }], total: curSum });
          curSubgroups = [];
          curSum = 0;
        }
        curSubgroups.push(sg);
        curSum += sg.student_count;
      }
      if (curSubgroups.length > 0) {
        bins.push({ items: [{ cohort: c, assigned: curSum, subgroups: curSubgroups }], total: curSum });
      }
      continue;
    }

    // Best-fit decreasing among existing bins
    let bestBinIdx = -1;
    let bestRemaining = Infinity;
    for (let i = 0; i < bins.length; i++) {
      const rem = maxHallCap - (bins[i].total + c.student_count);
      if (rem >= 0 && rem < bestRemaining) {
        bestRemaining = rem;
        bestBinIdx = i;
      }
    }
    if (bestBinIdx >= 0) {
      bins[bestBinIdx].items.push({ cohort: c, assigned: c.student_count, subgroups: c.subgroups });
      bins[bestBinIdx].total += c.student_count;
    } else {
      bins.push({
        items: [{ cohort: c, assigned: c.student_count, subgroups: c.subgroups }],
        total: c.student_count,
      });
    }
  }

  return bins.map((b, idx) => ({
    sectionLabel: `Sec ${idx + 1}`,
    cohorts: b.items,
    totalStudents: b.total,
    wasCapacitySplit: true,
  }));
}

export function expandDemands(input: SchedulerInput): {
  demands: SessionDemand[];
  impossibilityProof?: string;
} {
  const activeHalls = input.rooms.filter((r) => r.is_active && r.type === 'lecture_hall');
  const activeLabs = input.rooms.filter((r) => r.is_active && r.type === 'lab');
  const maxHallCap = activeHalls.reduce((m, r) => Math.max(m, r.capacity), 0);

  const staffById = new Map<number, StaffInput>();
  for (const s of input.staff) staffById.set(s.id, s);

  const cohortByKey = new Map<string, CohortInput>();
  for (const c of input.cohorts) {
    cohortByKey.set(`${c.department_id}:${c.semester}`, c);
  }

  const courseStaffMap = new Map<number, { doctors: StaffInput[]; teachers: StaffInput[] }>();
  for (const cd of input.courseDoctors) {
    const s = staffById.get(cd.doctor_id);
    if (!s || !s.is_active) continue;
    const entry = courseStaffMap.get(cd.course_id) ?? { doctors: [], teachers: [] };
    if (s.staff_role === 'doctor') entry.doctors.push(s);
    else entry.teachers.push(s);
    courseStaffMap.set(cd.course_id, entry);
  }

  // Track TA assignment load so shared courses distribute lab/practice blocks evenly across assigned teachers
  const taAssignedCount = new Map<number, number>();
  const pickBalancedTeacher = (candidates: StaffInput[]): StaffInput => {
    let best = candidates[0];
    let bestCnt = taAssignedCount.get(best.id) ?? 0;
    for (let i = 1; i < candidates.length; i++) {
      const c = taAssignedCount.get(candidates[i].id) ?? 0;
      if (c < bestCnt || (c === bestCnt && candidates[i].id < best.id)) {
        best = candidates[i];
        bestCnt = c;
      }
    }
    taAssignedCount.set(best.id, bestCnt + 1);
    return best;
  };

  const demands: SessionDemand[] = [];

  for (const course of input.courses) {
    const targets = input.courseTargets.filter((t) => t.course_id === course.id);
    if (targets.length === 0) continue;

    const assignedStaff = courseStaffMap.get(course.id) ?? { doctors: [], teachers: [] };
    const lecturers = [...assignedStaff.doctors].sort((a, b) => a.id - b.id);
    const labStaffPool =
      assignedStaff.teachers.length > 0
        ? [...assignedStaff.teachers].sort((a, b) => a.id - b.id)
        : lecturers;

    // Group targets by semester (Amendment F: shared lectures merge ONLY for same (course_id, semester))
    const bySem = new Map<number, CohortInput[]>();
    for (const tg of targets) {
      const cohort = cohortByKey.get(`${tg.department_id}:${tg.semester}`);
      if (!cohort || cohort.student_count <= 0) continue;
      const list = bySem.get(tg.semester) ?? [];
      list.push(cohort);
      bySem.set(tg.semester, list);
    }

    for (const [semester, semCohorts] of [...bySem.entries()].sort((a, b) => a[0] - b[0])) {
      semCohorts.sort((a, b) => a.department_id - b.department_id);

      // 1. Lectures
      if (course.lecture_sessions_per_week > 0) {
        if (lecturers.length === 0) {
          return {
            demands,
            impossibilityProof: `Course ${course.code} (Sem ${semester}) requires ${course.lecture_sessions_per_week} lecture(s) but has no active doctor assigned.`,
          };
        }
        if (maxHallCap === 0) {
          return {
            demands,
            impossibilityProof: `No active lecture halls available for course ${course.code}.`,
          };
        }

        const primaryLecturer = lecturers[0];
        const sections = partitionLectureCohorts(semCohorts, maxHallCap);
        const isShared = semCohorts.length > 1;

        for (let occ = 1; occ <= course.lecture_sessions_per_week; occ++) {
          for (let secIdx = 0; secIdx < sections.length; secIdx++) {
            const sec = sections[secIdx];
            const secTag =
              sections.length > 1
                ? sec.sectionLabel
                : course.lecture_sessions_per_week > 1
                  ? `L${occ}`
                  : null;
            demands.push({
              demand_id: `${course.code}-S${semester}-LEC-${occ}-${secIdx + 1}`,
              course_id: course.id,
              course_code: course.code,
              semester,
              session_type: 'lecture',
              occurrence_index: occ,
              doctor_id: primaryLecturer.id,
              eligible_staff_ids: lecturers.map((d) => d.id),
              required_lab_type: null,
              section_label: secTag,
              student_count: sec.totalStudents,
              split_groups: 1,
              per_group_students: sec.totalStudents,
              per_group_minutes: null,
              cohorts: sec.cohorts.map((x) => ({
                cohort_id: x.cohort.id,
                assigned_students: x.assigned,
              })),
              subgroups: sec.cohorts.flatMap((x) =>
                x.subgroups.map((sg) => ({
                  subgroup_id: sg.id,
                  cohort_id: x.cohort.id,
                  assigned_students: sg.student_count,
                })),
              ),
              is_shared_lecture: isShared,
              was_capacity_split: sec.wasCapacitySplit,
              capacity_split_reason: sec.wasCapacitySplit
                ? `Combined ${semCohorts.reduce((a, c) => a + c.student_count, 0)} students > max hall capacity (${maxHallCap})`
                : undefined,
            });
          }
        }
      }

      // 2. Labs (strictly per individual cohort, respecting split_mode)
      if (course.lab_sessions_per_week > 0) {
        if (labStaffPool.length === 0) {
          return {
            demands,
            impossibilityProof: `Course ${course.code} requires lab(s) but has no active teacher or doctor assigned.`,
          };
        }
        const matchingLabs = activeLabs.filter(
          (r) => !course.required_lab_type || r.lab_type === course.required_lab_type,
        );
        const maxLabCap = matchingLabs.reduce((m, r) => Math.max(m, r.capacity), 0);
        if (maxLabCap === 0) {
          return {
            demands,
            impossibilityProof: `Course ${course.code} requires lab type '${course.required_lab_type}' but no matching active lab exists.`,
          };
        }

        for (const cohort of semCohorts) {
          for (let occ = 1; occ <= course.lab_sessions_per_week; occ++) {
            if (input.settings.split_mode === 'separate_sections') {
              // Each subgroup of the cohort gets its own full 2h lab slot
              const subgroups =
                cohort.subgroups.length > 0
                  ? cohort.subgroups
                  : [{ id: -cohort.id, cohort_id: cohort.id, code: 'G1', student_count: cohort.student_count }];

              for (const sg of subgroups) {
                if (sg.student_count > maxLabCap) {
                  return {
                    demands,
                    impossibilityProof: `Subgroup ${cohort.department_code}-S${semester} ${sg.code} (${sg.student_count}) exceeds max lab capacity (${maxLabCap}).`,
                  };
                }
                const teacher = pickBalancedTeacher(labStaffPool);
                demands.push({
                  demand_id: `${course.code}-S${semester}-${cohort.department_code}-LAB-${occ}-${sg.code}`,
                  course_id: course.id,
                  course_code: course.code,
                  semester,
                  session_type: 'lab',
                  occurrence_index: occ,
                  doctor_id: teacher.id,
                  eligible_staff_ids: labStaffPool.map((t) => t.id),
                  required_lab_type: course.required_lab_type,
                  section_label: subgroups.length > 1 ? sg.code : null,
                  student_count: sg.student_count,
                  split_groups: 1,
                  per_group_students: sg.student_count,
                  per_group_minutes: null,
                  cohorts: [{ cohort_id: cohort.id, assigned_students: sg.student_count }],
                  subgroups: [
                    { subgroup_id: sg.id, cohort_id: cohort.id, assigned_students: sg.student_count },
                  ],
                  is_shared_lecture: false,
                  was_capacity_split: false,
                });
              }
            } else {
              // in_slot mode: 1 block per cohort, internally split into 2x60m or 3x40m if student_count > maxLabCap
              const neededSplits = Math.max(1, Math.ceil(cohort.student_count / maxLabCap));
              if (neededSplits <= 3) {
                const perGroup = Math.ceil(cohort.student_count / neededSplits);
                const perMin =
                  neededSplits > 1
                    ? Math.floor(input.settings.slot_duration_minutes / neededSplits)
                    : null;
                const teacher = pickBalancedTeacher(labStaffPool);
                demands.push({
                  demand_id: `${course.code}-S${semester}-${cohort.department_code}-LAB-${occ}-INSLOT`,
                  course_id: course.id,
                  course_code: course.code,
                  semester,
                  session_type: 'lab',
                  occurrence_index: occ,
                  doctor_id: teacher.id,
                  eligible_staff_ids: labStaffPool.map((t) => t.id),
                  required_lab_type: course.required_lab_type,
                  section_label: neededSplits > 1 ? `${neededSplits}x${perMin}m` : null,
                  student_count: cohort.student_count,
                  split_groups: neededSplits,
                  per_group_students: perGroup,
                  per_group_minutes: perMin,
                  cohorts: [{ cohort_id: cohort.id, assigned_students: cohort.student_count }],
                  subgroups: cohort.subgroups.map((sg) => ({
                    subgroup_id: sg.id,
                    cohort_id: cohort.id,
                    assigned_students: sg.student_count,
                  })),
                  is_shared_lecture: false,
                  was_capacity_split: false,
                });
              } else {
                // Fallback when > 3 splits needed: fall back to separate subgroup blocks
                for (const sg of cohort.subgroups) {
                  const teacher = pickBalancedTeacher(labStaffPool);
                  demands.push({
                    demand_id: `${course.code}-S${semester}-${cohort.department_code}-LAB-${occ}-${sg.code}`,
                    course_id: course.id,
                    course_code: course.code,
                    semester,
                    session_type: 'lab',
                    occurrence_index: occ,
                    doctor_id: teacher.id,
                    eligible_staff_ids: labStaffPool.map((t) => t.id),
                    required_lab_type: course.required_lab_type,
                    section_label: sg.code,
                    student_count: sg.student_count,
                    split_groups: 1,
                    per_group_students: sg.student_count,
                    per_group_minutes: null,
                    cohorts: [{ cohort_id: cohort.id, assigned_students: sg.student_count }],
                    subgroups: [
                      { subgroup_id: sg.id, cohort_id: cohort.id, assigned_students: sg.student_count },
                    ],
                    is_shared_lecture: false,
                    was_capacity_split: false,
                  });
                }
              }
            }
          }
        }
      }

      // 3. Practice / Tutorial sessions (per individual cohort, prefers small/medium halls)
      if (course.practice_sessions_per_week > 0) {
        if (labStaffPool.length === 0) {
          return {
            demands,
            impossibilityProof: `Course ${course.code} requires practice(s) but has no active teacher or doctor assigned.`,
          };
        }
        if (maxHallCap === 0) {
          return {
            demands,
            impossibilityProof: `No active lecture halls available for practice on ${course.code}.`,
          };
        }

        for (const cohort of semCohorts) {
          for (let occ = 1; occ <= course.practice_sessions_per_week; occ++) {
            const teacher = pickBalancedTeacher(labStaffPool);
            demands.push({
              demand_id: `${course.code}-S${semester}-${cohort.department_code}-PRAC-${occ}`,
              course_id: course.id,
              course_code: course.code,
              semester,
              session_type: 'practice',
              occurrence_index: occ,
              doctor_id: teacher.id,
              eligible_staff_ids: labStaffPool.map((t) => t.id),
              required_lab_type: null,
              section_label: null,
              student_count: cohort.student_count,
              split_groups: 1,
              per_group_students: cohort.student_count,
              per_group_minutes: null,
              cohorts: [{ cohort_id: cohort.id, assigned_students: cohort.student_count }],
              subgroups: cohort.subgroups.map((sg) => ({
                subgroup_id: sg.id,
                cohort_id: cohort.id,
                assigned_students: sg.student_count,
              })),
              is_shared_lecture: false,
              was_capacity_split: false,
            });
          }
        }
      }
    }
  }

  return { demands };
}

/**
 * Pre-scheduling Doctor Demand vs Capacity check (Section 8).
 */
export function computeDoctorCapacity(
  input: SchedulerInput,
  demands: SessionDemand[],
): DoctorCapacityReport {
  const dailySlots = buildDailySlots(input.settings);
  const slotsPerDay = dailySlots.length;
  const activeDoctors = input.staff.filter((s) => s.is_active && s.staff_role === 'doctor');
  const doctorIdSet = new Set(activeDoctors.map((d) => d.id));

  let lectureDemand = 0;
  let doctorLabDemand = 0;
  let doctorPracticeDemand = 0;

  for (const d of demands) {
    if (!doctorIdSet.has(d.doctor_id)) continue;
    if (d.session_type === 'lecture') lectureDemand++;
    else if (d.session_type === 'lab') doctorLabDemand++;
    else if (d.session_type === 'practice') doctorPracticeDemand++;
  }

  let totalCapacity = 0;
  let sumEffectiveDays = 0;
  for (const doc of activeDoctors) {
    const effMaxDays = Math.min(
      doc.available_days.length,
      doc.max_days_per_week ?? input.settings.max_doctor_days_per_week,
    );
    sumEffectiveDays += effMaxDays;
    totalCapacity += effMaxDays * slotsPerDay;
  }

  const totalDemand = lectureDemand + doctorLabDemand + doctorPracticeDemand;
  const utilizationPct = totalCapacity > 0 ? Number(((totalDemand / totalCapacity) * 100).toFixed(1)) : 0;

  return {
    doctor_count: activeDoctors.length,
    slots_per_day: slotsPerDay,
    effective_max_days_avg:
      activeDoctors.length > 0 ? Number((sumEffectiveDays / activeDoctors.length).toFixed(2)) : 0,
    lecture_demand: lectureDemand,
    doctor_lab_demand: doctorLabDemand,
    doctor_practice_demand: doctorPracticeDemand,
    total_doctor_demand: totalDemand,
    total_doctor_capacity: totalCapacity,
    utilization_pct: utilizationPct,
    warning_over_80: utilizationPct > 80,
  };
}
