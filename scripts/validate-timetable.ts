/**
 * CLI Timetable Validator (Phase 3 Checkpoint).
 *
 * Usage:
 *   node scripts/validate-timetable.ts                     # validates fresh 8-restart runs in both split modes
 *   node scripts/validate-timetable.ts --snapshot=<file>   # validates a live DB JSON snapshot exported from Supabase
 *
 * Exits with non-zero code if ANY hard-constraint violation > 0.
 */
import fs from 'node:fs';
import {
  generateSchedule,
  validateSchedule,
  type ScheduledSession,
  type SchedulerInput,
  type ValidationReport,
} from '../src/lib/scheduler/index.ts';
import { buildUniversityDataset, toSchedulerInput } from './university-dataset.ts';

function printValidationReport(title: string, report: ValidationReport) {
  console.log(`\n==================== ${title} ====================`);
  console.log(`Contact Hours Formula : ${report.contact_hours_formula}`);
  console.log(`Required / Placed     : ${report.total_required_sessions} / ${report.total_placed_sessions}`);

  console.log('\n--- HARD CONSTRAINT VIOLATIONS (MUST BE 0) ---');
  for (const [k, v] of Object.entries(report.hard_violation_counts)) {
    console.log(`  ${k.padEnd(26)}: ${v}`);
  }
  console.log(`  ${'TOTAL_HARD_VIOLATIONS'.padEnd(26)}: ${report.total_hard_violations}`);

  console.log('\n--- DOCTOR CAPACITY PRE-CHECK ---');
  const dc = report.doctor_capacity;
  console.log(`  Active Doctors        : ${dc.doctor_count}`);
  console.log(`  Effective Max Days    : ${dc.effective_max_days_avg} days/wk | Slots/day: ${dc.slots_per_day}`);
  console.log(
    `  Doctor Demand         : ${dc.total_doctor_demand} (lec=${dc.lecture_demand}, lab=${dc.doctor_lab_demand}, prac=${dc.doctor_practice_demand})`,
  );
  console.log(`  Doctor Capacity       : ${dc.total_doctor_capacity}`);
  console.log(`  Utilization           : ${dc.utilization_pct}% | Warning (>80%): ${dc.warning_over_80 ? 'YES' : 'NO'}`);

  console.log('\n--- LAB UTILIZATION ---');
  const lu = report.lab_utilization;
  console.log(`  Active Split Mode     : ${lu.split_mode}`);
  console.log(`  Active Computer Labs  : ${lu.active_lab_rooms}`);
  console.log(`  Total Available Slots : ${lu.total_available_lab_slots}`);
  console.log(`  Used Lab Slots        : ${lu.used_lab_slots}`);
  console.log(`  Unused Lab Slots      : ${lu.unused_lab_slots}`);
  console.log(`  Utilization           : ${lu.utilization_pct}% | <= 75% Target: ${lu.within_75_target ? 'PASS' : 'FAIL'}`);
  console.log(`  Capacity Violations   : ${lu.capacity_violations}`);
  console.log(`  Avg Student Lab Hours : ${lu.avg_student_lab_contact_hours}h / lab session`);
  console.log(`  Per-Day Used Labs     : ${JSON.stringify(lu.per_day_used)}`);

  console.log('\n--- SOFT CONSTRAINTS REPORT ---');
  const s = report.soft;
  console.log(`  Doctors > 2 days/wk   : ${s.doctors_over_limit.length}`);
  for (const d of s.doctors_over_limit) {
    console.log(`    - ${d.full_name}: ${d.days_used} days (limit ${d.effective_limit}) [${d.days.join(',')}]`);
  }
  console.log(`  Doctor Idle Gap Slots : ${s.doctor_idle_gap_slots}`);
  console.log(`  Teacher Idle Gap Slots: ${s.teacher_idle_gap_slots}`);
  console.log(`  Unmerged Shared Lecs  : ${s.unmerged_shared_lectures.length}`);
  for (const u of s.unmerged_shared_lectures) {
    console.log(`    - ${u.course_code} (Sem ${u.semester}): ${u.sections} sections (${u.reason})`);
  }
  console.log(`  Cohorts > 4h Consec.  : ${s.cohorts_over_consecutive_hours.length}`);
  console.log(
    `  Lab+Practice Same-Day : ${s.lab_practice_same_day_paired}/${s.lab_practice_same_day_total} (${s.lab_practice_pairing_pct}%)`,
  );
  console.log(`  Split-Group Summary   : ${JSON.stringify(s.split_group_summary)}`);
  console.log(
    `  TA Load (16 teachers) : min=${s.ta_load.min_sessions}, avg=${s.ta_load.avg_sessions}, max=${s.ta_load.max_sessions}`,
  );
}

const args = process.argv.slice(2);
const snapArg = args.find((a) => a.startsWith('--snapshot='));

let anyHardFailures = false;

if (snapArg) {
  const snapPath = snapArg.split('=')[1];
  const raw = JSON.parse(fs.readFileSync(snapPath, 'utf8')) as {
    input: SchedulerInput;
    sessions: ScheduledSession[];
  };
  const report = validateSchedule(raw.input, raw.sessions);
  printValidationReport(`LIVE SUPABASE PUBLISHED TIMETABLE (${snapPath})`, report);
  if (report.total_hard_violations > 0) anyHardFailures = true;
} else {
  const budgetMs = Number(process.env.SCHEDULER_BUDGET_MS ?? 30_000);
  for (const mode of ['separate_sections', 'in_slot'] as const) {
    const ds = buildUniversityDataset(mode);
    const res = generateSchedule(toSchedulerInput(ds), {
      restarts: 8,
      budgetMs,
      baseSeed: 20261215,
    });
    printValidationReport(`SCHEDULER VALIDATION (${mode})`, res.validation);
    console.log('\n--- 8 RESTARTS SUMMARY ---');
    console.log(`  Final Status : ${res.status} | Best Restart: #${res.best_restart_index + 1} | Total: ${res.total_duration_ms}ms (budget ${res.budget_ms}ms)`);
    for (const r of res.restarts) {
      console.log(
        `  Restart #${r.restart_index + 1}: seed=${r.seed} time=${r.duration_ms}ms placed=${r.placed_count} unsched=${r.unscheduled_count} docs>2d=${r.doctors_over_limit} penalty=${r.soft_penalty}`,
      );
    }
    if (res.validation.total_hard_violations > 0 || res.status !== 'VALID_SCHEDULE') {
      anyHardFailures = true;
    }
  }
}

if (anyHardFailures) {
  console.error('\nVALIDATION FAILED: Hard constraint violations > 0!');
  process.exit(1);
}
console.log('\nVALIDATION PASSED: 0 HARD VIOLATIONS!');
