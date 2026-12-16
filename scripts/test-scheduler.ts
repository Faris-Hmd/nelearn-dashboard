import assert from 'node:assert/strict';
import {
  generateSchedule,
  validateSchedule,
  type ScheduledSession,
} from '../src/lib/scheduler/index.ts';
import { buildUniversityDataset, toSchedulerInput } from './university-dataset.ts';

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    throw err;
  }
}

console.log('=== Scheduler & Constraint Engine Unit Tests ===');

runTest('1. Full 60-cohort university schedule — separate_sections mode (0 hard violations, lab <= 75%)', () => {
  const ds = buildUniversityDataset('separate_sections');
  const input = toSchedulerInput(ds);
  const res = generateSchedule(input, { restarts: 8, budgetMs: 30_000, baseSeed: 20261215 });

  assert.equal(res.status, 'VALID_SCHEDULE', `Expected VALID_SCHEDULE, got ${res.status} (${res.unscheduled.length} unscheduled)`);
  assert.equal(res.validation.total_hard_violations, 0, JSON.stringify(res.validation.hard_violations.slice(0, 5)));
  assert.equal(res.restarts.length, 8);
  assert.equal(res.validation.lab_utilization.total_available_lab_slots, 120);
  assert.ok(
    res.validation.lab_utilization.utilization_pct <= 75,
    `Expected lab util <= 75%, got ${res.validation.lab_utilization.utilization_pct}%`,
  );
  assert.equal(res.validation.soft.doctors_over_limit.length, 0, 'Expected 0 doctors over 2 days');
  assert.equal(res.validation.doctor_capacity.warning_over_80, false);

  // Verify inactive room (id 20) was never scheduled
  assert.equal(res.sessions.filter((s) => s.room_id === 20).length, 0);

  console.log(
    `        -> placed=${res.sessions.length}, labUtil=${res.validation.lab_utilization.used_lab_slots}/120 (${res.validation.lab_utilization.utilization_pct}%), docCap=${res.validation.doctor_capacity.utilization_pct}%, docs>2d=${res.validation.soft.doctors_over_limit.length}, gaps=${res.validation.soft.doctor_idle_gap_slots}, time=${res.total_duration_ms}ms`,
  );
});

runTest('2. Full 60-cohort university schedule — in_slot mode (0 hard violations, lab <= 75%, sub-windows populated)', () => {
  const ds = buildUniversityDataset('in_slot');
  const input = toSchedulerInput(ds);
  const res = generateSchedule(input, { restarts: 8, budgetMs: 30_000, baseSeed: 20261215 });

  assert.equal(res.status, 'VALID_SCHEDULE', `Expected VALID_SCHEDULE, got ${res.status}`);
  assert.equal(res.validation.total_hard_violations, 0, JSON.stringify(res.validation.hard_violations.slice(0, 5)));
  assert.ok(
    res.validation.lab_utilization.utilization_pct <= 75,
    `Expected lab util <= 75%, got ${res.validation.lab_utilization.utilization_pct}%`,
  );
  const splitLabs = res.sessions.filter((s) => s.session_type === 'lab' && s.split_groups > 1);
  assert.ok(splitLabs.length > 0, 'Expected in_slot split labs for cohorts > 40');
  for (const sl of splitLabs) {
    assert.equal(sl.groups.length, sl.split_groups);
    assert.equal(sl.groups[0].sub_start_time, sl.start_time);
    assert.equal(sl.groups[sl.groups.length - 1].sub_end_time, sl.end_time);
    assert.equal(
      sl.groups.reduce((a, g) => a + g.student_count, 0),
      sl.student_count,
    );
  }
  console.log(
    `        -> placed=${res.sessions.length}, labUtil=${res.validation.lab_utilization.used_lab_slots}/120 (${res.validation.lab_utilization.utilization_pct}%), 2x1h=${res.validation.soft.split_group_summary.in_slot_2x1h_labs}, avgLabContact=${res.validation.lab_utilization.avg_student_lab_contact_hours}h`,
  );
});

runTest('3. Subgroup conflict rules: whole-cohort clashes with subgroup, G1 & G2 may run in parallel', () => {
  const ds = buildUniversityDataset('separate_sections');
  const input = toSchedulerInput(ds);
  const itSem1 = ds.cohorts.find((c) => c.department_code === 'IT' && c.semester === 1)!;
  assert.equal(itSem1.subgroups.length, 2, 'IT Sem 1 (54) should have G1 and G2');
  const [g1, g2] = itSem1.subgroups;
  const cs101 = ds.courses.find((c) => c.code === 'CS101')!;
  const doc1 = ds.staff.find((s) => s.staff_role === 'doctor')!;
  const [ta1, ta2] = ds.staff.filter((s) => s.staff_role === 'teacher');

  // 3a. G1 & G2 simultaneous in different labs with different TAs => 0 subgroup clashes!
  const parallelSubgroups: ScheduledSession[] = [
    {
      demand_id: 'T-G1',
      course_id: cs101.id,
      doctor_id: ta1.id,
      room_id: 14,
      session_type: 'lab',
      section_label: 'G1',
      student_count: g1.student_count,
      split_groups: 1,
      per_group_students: g1.student_count,
      per_group_minutes: null,
      day_of_week: 0,
      start_time: '08:00',
      end_time: '10:00',
      cohorts: [{ cohort_id: itSem1.id, assigned_students: g1.student_count }],
      subgroups: [{ subgroup_id: g1.id, cohort_id: itSem1.id, assigned_students: g1.student_count }],
      groups: [],
    },
    {
      demand_id: 'T-G2',
      course_id: cs101.id,
      doctor_id: ta2.id,
      room_id: 15,
      session_type: 'lab',
      section_label: 'G2',
      student_count: g2.student_count,
      split_groups: 1,
      per_group_students: g2.student_count,
      per_group_minutes: null,
      day_of_week: 0,
      start_time: '08:00',
      end_time: '10:00',
      cohorts: [{ cohort_id: itSem1.id, assigned_students: g2.student_count }],
      subgroups: [{ subgroup_id: g2.id, cohort_id: itSem1.id, assigned_students: g2.student_count }],
      groups: [],
    },
  ];
  const rParallel = validateSchedule(input, parallelSubgroups, []);
  assert.equal(rParallel.hard_violation_counts.SUBGROUP_CLASH, 0);
  assert.equal(rParallel.total_hard_violations, 0);

  // 3b. Whole-cohort lecture overlapping G1 lab => MUST flag SUBGROUP_CLASH!
  const lecClashesWithG1: ScheduledSession[] = [
    parallelSubgroups[0],
    {
      demand_id: 'T-LEC',
      course_id: cs101.id,
      doctor_id: doc1.id,
      room_id: 1,
      session_type: 'lecture',
      section_label: null,
      student_count: itSem1.student_count,
      split_groups: 1,
      per_group_students: itSem1.student_count,
      per_group_minutes: null,
      day_of_week: 0,
      start_time: '08:00',
      end_time: '10:00',
      cohorts: [{ cohort_id: itSem1.id, assigned_students: itSem1.student_count }],
      subgroups: [
        { subgroup_id: g1.id, cohort_id: itSem1.id, assigned_students: g1.student_count },
        { subgroup_id: g2.id, cohort_id: itSem1.id, assigned_students: g2.student_count },
      ],
      groups: [],
    },
  ];
  const rClash = validateSchedule(input, lecClashesWithG1, []);
  assert.ok(rClash.hard_violation_counts.SUBGROUP_CLASH >= 1, 'Whole-cohort lecture must clash with subgroup lab');
});

runTest('4. Oversized shared lecture auto-splits into balanced sections when > max hall capacity', () => {
  const ds = buildUniversityDataset('separate_sections');
  // Cap Hall A to 180 so all-6 UNI101 (274 students) must split into 2 whole-cohort sections
  ds.rooms[0].capacity = 180;
  ds.rooms[1].capacity = 180;
  ds.rooms[2].capacity = 180;
  const res = generateSchedule(toSchedulerInput(ds), { restarts: 2, budgetMs: 5000, baseSeed: 42 });
  assert.equal(res.status, 'VALID_SCHEDULE');
  assert.equal(res.validation.total_hard_violations, 0);
  assert.ok(
    res.validation.soft.unmerged_shared_lectures.length >= 2,
    'Expected UNI101/UNI102 to split into balanced sections when max hall is 180',
  );
});

runTest('5. Pigeonhole impossibility returns UNSATISFIABLE with proof (not silent failure)', () => {
  const ds = buildUniversityDataset('separate_sections');
  // Deactivate all computer labs -> impossible to schedule any lab
  for (const r of ds.rooms) {
    if (r.type === 'lab') r.is_active = false;
  }
  const res = generateSchedule(toSchedulerInput(ds), { restarts: 2, budgetMs: 2000 });
  assert.equal(res.status, 'UNSATISFIABLE');
  assert.ok(res.impossibility_proof && res.impossibility_proof.length > 0);
});

runTest('6. Determinism: identical seed produces byte-for-byte identical schedule', () => {
  const input = toSchedulerInput(buildUniversityDataset('separate_sections'));
  const a = generateSchedule(input, { restarts: 4, budgetMs: 10_000, baseSeed: 999 });
  const b = generateSchedule(input, { restarts: 4, budgetMs: 10_000, baseSeed: 999 });
  assert.deepEqual(a.sessions, b.sessions);
});

console.log('ALL SCHEDULER UNIT TESTS PASSED!');
