import { computeDoctorCapacity, expandDemands } from './planner.ts';
import {
  buildWeeklySlots,
  parseTimeToMinutes,
  rangesOverlap,
  roomCoversSlot,
} from './slots.ts';
import type {
  CohortInput,
  CourseInput,
  HardViolation,
  HardViolationType,
  RoomInput,
  ScheduledSession,
  SchedulerInput,
  SessionDemand,
  StaffInput,
  SubgroupInput,
  ValidationReport,
} from './types.ts';

function computeIdleGaps(daySlotIndices: number[]): number {
  if (daySlotIndices.length <= 1) return 0;
  const sorted = [...daySlotIndices].sort((a, b) => a - b);
  let gaps = 0;
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i] - sorted[i - 1];
    if (diff > 1) gaps += diff - 1;
  }
  return gaps;
}

/**
 * Computes longest continuous teaching run (in hours) on a single day for a cohort.
 * Two sessions are continuous if the gap between previous end_min and next start_min is 0
 * (a configured break or free slot resets the consecutive run).
 */
function computeMaxConsecutiveHours(intervals: Array<{ start: number; end: number }>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  let best = 0;
  let curStart = sorted[0].start;
  let curEnd = sorted[0].end;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start <= curEnd) {
      curEnd = Math.max(curEnd, sorted[i].end);
    } else {
      best = Math.max(best, curEnd - curStart);
      curStart = sorted[i].start;
      curEnd = sorted[i].end;
    }
  }
  best = Math.max(best, curEnd - curStart);
  return Number((best / 60).toFixed(2));
}

export function validateSchedule(
  input: SchedulerInput,
  sessions: ScheduledSession[],
  precomputedDemands?: SessionDemand[],
): ValidationReport {
  const demands = precomputedDemands ?? expandDemands(input).demands;
  const doctorCapacity = computeDoctorCapacity(input, demands);
  const weeklySlots = buildWeeklySlots(input.settings);

  const slotIndexByKey = new Map<string, number>();
  for (const s of weeklySlots) {
    slotIndexByKey.set(`${s.day_of_week}:${s.start_min}:${s.end_min}`, s.slot_index);
  }

  const roomById = new Map<number, RoomInput>();
  for (const r of input.rooms) roomById.set(r.id, r);

  const staffById = new Map<number, StaffInput>();
  for (const s of input.staff) staffById.set(s.id, s);

  const courseById = new Map<number, CourseInput>();
  for (const c of input.courses) courseById.set(c.id, c);

  const cohortById = new Map<number, CohortInput>();
  const subgroupById = new Map<number, SubgroupInput>();
  for (const c of input.cohorts) {
    cohortById.set(c.id, c);
    for (const sg of c.subgroups) subgroupById.set(sg.id, sg);
  }

  const targetSet = new Set<string>();
  for (const t of input.courseTargets) {
    targetSet.add(`${t.course_id}:${t.department_id}:${t.semester}`);
  }

  const hardViolations: HardViolation[] = [];
  const counts: Record<HardViolationType, number> = {
    ROOM_CLASH: 0,
    DOCTOR_CLASH: 0,
    SUBGROUP_CLASH: 0,
    CAPACITY_OVERFLOW: 0,
    ROOM_TYPE_MISMATCH: 0,
    STAFF_ROLE_MISMATCH: 0,
    AVAILABILITY_OR_BOUNDS: 0,
    ELIGIBILITY_ERROR: 0,
    UNSCHEDULED_SESSION: 0,
  };

  const addViolation = (v: HardViolation) => {
    hardViolations.push(v);
    counts[v.type]++;
  };

  const workingDaySet = new Set(input.settings.working_days);
  const dayStartMin = parseTimeToMinutes(input.settings.day_start_time);
  const dayEndMin = parseTimeToMinutes(input.settings.day_end_time);
  const breakRanges = (input.settings.breaks ?? []).map((b) => ({
    start: parseTimeToMinutes(b.start_time),
    end: parseTimeToMinutes(b.end_time),
  }));

  // Per-session checks & pairwise overlap buckets
  const roomBookings = new Map<string, Array<{ idx: number; start: number; end: number }>>();
  const docBookings = new Map<string, Array<{ idx: number; start: number; end: number }>>();
  const sgBookings = new Map<string, Array<{ idx: number; start: number; end: number }>>();

  let labCapViolations = 0;

  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    const startMin = parseTimeToMinutes(s.start_time);
    const endMin = parseTimeToMinutes(s.end_time);
    const room = roomById.get(s.room_id);
    const doc = staffById.get(s.doctor_id);
    const course = courseById.get(s.course_id);

    if (!room || !room.is_active) {
      addViolation({
        type: 'AVAILABILITY_OR_BOUNDS',
        session_index: i,
        demand_id: s.demand_id,
        message: `Session ${s.demand_id} uses inactive or missing room ${s.room_id}`,
      });
    } else {
      // Capacity
      const expectedPerGroup = Math.ceil(s.student_count / Math.max(1, s.split_groups));
      if (room.capacity < s.per_group_students || s.per_group_students < expectedPerGroup) {
        addViolation({
          type: 'CAPACITY_OVERFLOW',
          session_index: i,
          demand_id: s.demand_id,
          message: `Room ${room.name} cap ${room.capacity} < per_group_students ${s.per_group_students}`,
        });
        if (s.session_type === 'lab') labCapViolations++;
      }

      // Room type / lab_type
      if (s.session_type === 'lecture' || s.session_type === 'practice') {
        if (room.type !== 'lecture_hall') {
          addViolation({
            type: 'ROOM_TYPE_MISMATCH',
            session_index: i,
            demand_id: s.demand_id,
            message: `${s.session_type} ${s.demand_id} assigned to non-hall ${room.name} (${room.type})`,
          });
        }
      } else if (s.session_type === 'lab') {
        if (room.type !== 'lab' || (course?.required_lab_type && room.lab_type !== course.required_lab_type)) {
          addViolation({
            type: 'ROOM_TYPE_MISMATCH',
            session_index: i,
            demand_id: s.demand_id,
            message: `Lab ${s.demand_id} assigned to incompatible room ${room.name} (${room.type}/${room.lab_type})`,
          });
        }
      }

      // Room availability
      if (!roomCoversSlot(room, s.day_of_week, startMin, endMin)) {
        addViolation({
          type: 'AVAILABILITY_OR_BOUNDS',
          session_index: i,
          demand_id: s.demand_id,
          message: `Room ${room.name} unavailable on day ${s.day_of_week} ${s.start_time}-${s.end_time}`,
        });
      }
    }

    // Staff checks
    if (!doc || !doc.is_active) {
      addViolation({
        type: 'AVAILABILITY_OR_BOUNDS',
        session_index: i,
        demand_id: s.demand_id,
        message: `Session ${s.demand_id} uses inactive or missing staff ${s.doctor_id}`,
      });
    } else {
      if (s.session_type === 'lecture' && doc.staff_role !== 'doctor') {
        addViolation({
          type: 'STAFF_ROLE_MISMATCH',
          session_index: i,
          demand_id: s.demand_id,
          message: `Teacher ${doc.full_name} cannot teach lecture ${s.demand_id}`,
        });
      }
      if (!doc.available_days.includes(s.day_of_week)) {
        addViolation({
          type: 'AVAILABILITY_OR_BOUNDS',
          session_index: i,
          demand_id: s.demand_id,
          message: `Staff ${doc.full_name} not available on day ${s.day_of_week}`,
        });
      }
    }

    // Settings bounds & breaks
    if (!workingDaySet.has(s.day_of_week) || startMin < dayStartMin || endMin > dayEndMin) {
      addViolation({
        type: 'AVAILABILITY_OR_BOUNDS',
        session_index: i,
        demand_id: s.demand_id,
        message: `Session ${s.demand_id} outside working days/hours (${s.day_of_week} ${s.start_time}-${s.end_time})`,
      });
    }
    for (const brk of breakRanges) {
      if (rangesOverlap(startMin, endMin, brk.start, brk.end)) {
        addViolation({
          type: 'AVAILABILITY_OR_BOUNDS',
          session_index: i,
          demand_id: s.demand_id,
          message: `Session ${s.demand_id} overlaps break window`,
        });
      }
    }

    // Eligibility checks
    if (s.cohorts.length === 0) {
      addViolation({
        type: 'ELIGIBILITY_ERROR',
        session_index: i,
        demand_id: s.demand_id,
        message: `Session ${s.demand_id} has no cohorts attached`,
      });
    }
    if ((s.session_type === 'lab' || s.session_type === 'practice') && s.cohorts.length !== 1) {
      addViolation({
        type: 'ELIGIBILITY_ERROR',
        session_index: i,
        demand_id: s.demand_id,
        message: `${s.session_type} ${s.demand_id} must attach exactly 1 cohort (got ${s.cohorts.length})`,
      });
    }

    let sumCohortStudents = 0;
    const sems = new Set<number>();
    for (const cl of s.cohorts) {
      const ch = cohortById.get(cl.cohort_id);
      if (!ch) {
        addViolation({
          type: 'ELIGIBILITY_ERROR',
          session_index: i,
          demand_id: s.demand_id,
          message: `Unknown cohort ${cl.cohort_id}`,
        });
        continue;
      }
      sems.add(ch.semester);
      sumCohortStudents += cl.assigned_students;
      if (!targetSet.has(`${s.course_id}:${ch.department_id}:${ch.semester}`)) {
        addViolation({
          type: 'ELIGIBILITY_ERROR',
          session_index: i,
          demand_id: s.demand_id,
          message: `Cohort ${ch.department_code}-S${ch.semester} not in course_targets for course ${s.course_id}`,
        });
      }
      if (cl.assigned_students > ch.student_count) {
        addViolation({
          type: 'ELIGIBILITY_ERROR',
          session_index: i,
          demand_id: s.demand_id,
          message: `assigned_students (${cl.assigned_students}) > cohort size (${ch.student_count})`,
        });
      }
    }
    if (s.session_type === 'lecture' && sems.size > 1) {
      addViolation({
        type: 'ELIGIBILITY_ERROR',
        session_index: i,
        demand_id: s.demand_id,
        message: `Shared lecture ${s.demand_id} mixes different semesters`,
      });
    }
    if (sumCohortStudents !== s.student_count) {
      addViolation({
        type: 'ELIGIBILITY_ERROR',
        session_index: i,
        demand_id: s.demand_id,
        message: `student_count (${s.student_count}) != sum(cohorts) (${sumCohortStudents})`,
      });
    }

    // Room overlap
    const rKey = `${s.room_id}:${s.day_of_week}`;
    const rList = roomBookings.get(rKey) ?? [];
    for (const prev of rList) {
      if (rangesOverlap(prev.start, prev.end, startMin, endMin)) {
        addViolation({
          type: 'ROOM_CLASH',
          session_index: i,
          demand_id: s.demand_id,
          message: `Room ${room?.name ?? s.room_id} clash on day ${s.day_of_week} ${s.start_time}-${s.end_time}`,
        });
      }
    }
    rList.push({ idx: i, start: startMin, end: endMin });
    roomBookings.set(rKey, rList);

    // Doctor/Teacher overlap
    const dKey = `${s.doctor_id}:${s.day_of_week}`;
    const dList = docBookings.get(dKey) ?? [];
    for (const prev of dList) {
      if (rangesOverlap(prev.start, prev.end, startMin, endMin)) {
        addViolation({
          type: 'DOCTOR_CLASH',
          session_index: i,
          demand_id: s.demand_id,
          message: `Staff ${doc?.full_name ?? s.doctor_id} clash on day ${s.day_of_week} ${s.start_time}-${s.end_time}`,
        });
      }
    }
    dList.push({ idx: i, start: startMin, end: endMin });
    docBookings.set(dKey, dList);

    // Subgroup / student overlap (whole-cohort lectures attach all subgroups of each cohort)
    for (const sgLink of s.subgroups) {
      const sgObj = subgroupById.get(sgLink.subgroup_id);
      if (sgObj && sgLink.assigned_students > sgObj.student_count) {
        addViolation({
          type: 'ELIGIBILITY_ERROR',
          session_index: i,
          demand_id: s.demand_id,
          message: `Subgroup ${sgObj.code} assigned_students (${sgLink.assigned_students}) > size (${sgObj.student_count})`,
        });
      }
      const sgKey = `${sgLink.subgroup_id}:${s.day_of_week}`;
      const sgList = sgBookings.get(sgKey) ?? [];
      for (const prev of sgList) {
        if (rangesOverlap(prev.start, prev.end, startMin, endMin)) {
          addViolation({
            type: 'SUBGROUP_CLASH',
            session_index: i,
            demand_id: s.demand_id,
            message: `Subgroup ${sgLink.subgroup_id} clash on day ${s.day_of_week} ${s.start_time}-${s.end_time}`,
          });
        }
      }
      sgList.push({ idx: i, start: startMin, end: endMin });
      sgBookings.set(sgKey, sgList);
    }
  }

  // Unscheduled sessions check (required demands minus placed)
  const placedIds = new Set(sessions.map((s) => s.demand_id));
  for (const d of demands) {
    if (!placedIds.has(d.demand_id)) {
      addViolation({
        type: 'UNSCHEDULED_SESSION',
        demand_id: d.demand_id,
        message: `Required session ${d.demand_id} was not scheduled`,
      });
    }
  }

  // Lab utilization report
  const activeLabs = input.rooms.filter((r) => r.is_active && r.type === 'lab');
  let totalLabSlots = 0;
  for (const lab of activeLabs) {
    for (const slot of weeklySlots) {
      if (roomCoversSlot(lab, slot.day_of_week, slot.start_min, slot.end_min)) {
        totalLabSlots++;
      }
    }
  }
  const perDayLabUsed: Record<number, number> = {};
  for (const day of input.settings.working_days) perDayLabUsed[day] = 0;
  let usedLabSlots = 0;
  let sumStudentLabContactHours = 0;
  let labContactCount = 0;
  let unsplitLabs = 0;
  let inSlot2x1h = 0;
  let inSlot3x40m = 0;
  let separateSectionLabGroups = 0;
  let splitPractices = 0;

  for (const s of sessions) {
    if (s.session_type === 'lab') {
      usedLabSlots++;
      perDayLabUsed[s.day_of_week] = (perDayLabUsed[s.day_of_week] ?? 0) + 1;
      const durMin = parseTimeToMinutes(s.end_time) - parseTimeToMinutes(s.start_time);
      const studentMin = s.split_groups > 1 ? durMin / s.split_groups : durMin;
      sumStudentLabContactHours += studentMin / 60;
      labContactCount++;

      if (s.split_groups === 2) inSlot2x1h++;
      else if (s.split_groups === 3) inSlot3x40m++;
      else if (s.section_label && /^G\d+$/.test(s.section_label)) separateSectionLabGroups++;
      else unsplitLabs++;
    } else if (s.session_type === 'practice' && s.split_groups > 1) {
      splitPractices++;
    }
  }
  const unusedLabSlots = Math.max(0, totalLabSlots - usedLabSlots);
  const labUtilPct = totalLabSlots > 0 ? Number(((usedLabSlots / totalLabSlots) * 100).toFixed(1)) : 0;

  // Soft metrics: doctor days, idle gaps, TA load
  const staffDaySlots = new Map<number, Map<number, number[]>>();
  const staffSessionCount = new Map<number, number>();
  for (const s of sessions) {
    staffSessionCount.set(s.doctor_id, (staffSessionCount.get(s.doctor_id) ?? 0) + 1);
    const byDay = staffDaySlots.get(s.doctor_id) ?? new Map<number, number[]>();
    const startMin = parseTimeToMinutes(s.start_time);
    const endMin = parseTimeToMinutes(s.end_time);
    const sIdx = slotIndexByKey.get(`${s.day_of_week}:${startMin}:${endMin}`) ?? 0;
    const list = byDay.get(s.day_of_week) ?? [];
    list.push(sIdx);
    byDay.set(s.day_of_week, list);
    staffDaySlots.set(s.doctor_id, byDay);
  }

  const doctorsOverLimit: ValidationReport['soft']['doctors_over_limit'] = [];
  let doctorIdleGapSlots = 0;
  let teacherIdleGapSlots = 0;
  const perTeacher: ValidationReport['soft']['ta_load']['per_teacher'] = [];

  for (const st of input.staff) {
    if (!st.is_active) continue;
    const byDay = staffDaySlots.get(st.id) ?? new Map<number, number[]>();
    const days = [...byDay.keys()].sort((a, b) => a - b);
    let gaps = 0;
    for (const slotIdxs of byDay.values()) gaps += computeIdleGaps(slotIdxs);

    if (st.staff_role === 'doctor') {
      doctorIdleGapSlots += gaps;
      const effLimit = Math.min(
        st.available_days.length,
        st.max_days_per_week ?? input.settings.max_doctor_days_per_week,
      );
      if (days.length > effLimit) {
        doctorsOverLimit.push({
          doctor_id: st.id,
          full_name: st.full_name,
          days_used: days.length,
          effective_limit: effLimit,
          days,
        });
      }
    } else {
      teacherIdleGapSlots += gaps;
      perTeacher.push({
        doctor_id: st.id,
        full_name: st.full_name,
        sessions: staffSessionCount.get(st.id) ?? 0,
        days: days.length,
      });
    }
  }

  const taCounts = perTeacher.map((t) => t.sessions);
  const taMin = taCounts.length > 0 ? Math.min(...taCounts) : 0;
  const taMax = taCounts.length > 0 ? Math.max(...taCounts) : 0;
  const taAvg =
    taCounts.length > 0
      ? Number((taCounts.reduce((a, b) => a + b, 0) / taCounts.length).toFixed(2))
      : 0;

  // Unmerged shared lectures
  const lecSectionsByKey = new Map<string, { course_code: string; semester: number; count: number; reason: string }>();
  for (const d of demands) {
    if (d.session_type === 'lecture' && d.is_shared_lecture && d.was_capacity_split) {
      const k = `${d.course_id}:${d.semester}:${d.occurrence_index}`;
      const existing = lecSectionsByKey.get(k);
      if (existing) existing.count++;
      else {
        lecSectionsByKey.set(k, {
          course_code: d.course_code,
          semester: d.semester,
          count: 1,
          reason: d.capacity_split_reason ?? 'Split for hall capacity or scheduling',
        });
      }
    }
  }
  const unmergedSharedLectures = [...lecSectionsByKey.values()].map((v) => ({
    course_code: v.course_code,
    semester: v.semester,
    sections: v.count,
    reason: v.reason,
  }));

  // Cohort consecutive hours (evaluated per subgroup so parallel G1/G2 labs don't falsely stack on one student)
  const sgDayIntervals = new Map<string, Array<{ start: number; end: number }>>();
  for (const s of sessions) {
    const start = parseTimeToMinutes(s.start_time);
    const end = parseTimeToMinutes(s.end_time);
    for (const sg of s.subgroups) {
      const k = `${sg.cohort_id}:${sg.subgroup_id}:${s.day_of_week}`;
      const list = sgDayIntervals.get(k) ?? [];
      list.push({ start, end });
      sgDayIntervals.set(k, list);
    }
  }
  const cohortDayMaxMap = new Map<string, { cohort_id: number; day_of_week: number; maxH: number }>();
  for (const [k, intervals] of sgDayIntervals.entries()) {
    const [cohortIdStr, , dayStr] = k.split(':');
    const cohortId = Number(cohortIdStr);
    const day = Number(dayStr);
    const maxH = computeMaxConsecutiveHours(intervals);
    const ck = `${cohortId}:${day}`;
    const prev = cohortDayMaxMap.get(ck);
    if (!prev || maxH > prev.maxH) {
      cohortDayMaxMap.set(ck, { cohort_id: cohortId, day_of_week: day, maxH });
    }
  }
  const cohortsOverConsecutive: ValidationReport['soft']['cohorts_over_consecutive_hours'] = [];
  for (const entry of cohortDayMaxMap.values()) {
    if (entry.maxH > input.settings.max_consecutive_hours_cohort) {
      const ch = cohortById.get(entry.cohort_id);
      cohortsOverConsecutive.push({
        cohort_id: entry.cohort_id,
        label: ch ? `${ch.department_code}-S${ch.semester}` : String(entry.cohort_id),
        day_of_week: entry.day_of_week,
        max_consecutive_hours: entry.maxH,
      });
    }
  }

  // Lab + Practice same-day pairing rate (for courses having both lab & practice for the same cohort)
  const labDaysByCourseCohort = new Map<string, Set<number>>();
  const pracDaysByCourseCohort = new Map<string, Set<number>>();
  for (const s of sessions) {
    if (s.session_type === 'lab' && s.cohorts.length === 1) {
      const k = `${s.course_id}:${s.cohorts[0].cohort_id}`;
      const set = labDaysByCourseCohort.get(k) ?? new Set<number>();
      set.add(s.day_of_week);
      labDaysByCourseCohort.set(k, set);
    } else if (s.session_type === 'practice' && s.cohorts.length === 1) {
      const k = `${s.course_id}:${s.cohorts[0].cohort_id}`;
      const set = pracDaysByCourseCohort.get(k) ?? new Set<number>();
      set.add(s.day_of_week);
      pracDaysByCourseCohort.set(k, set);
    }
  }
  let pairedCount = 0;
  let pairTotal = 0;
  for (const [k, lDays] of labDaysByCourseCohort.entries()) {
    const pDays = pracDaysByCourseCohort.get(k);
    if (!pDays) continue;
    pairTotal++;
    const hasSameDay = [...lDays].some((d) => pDays.has(d));
    if (hasSameDay) pairedCount++;
  }

  return {
    hard_violation_counts: counts,
    total_hard_violations: hardViolations.length,
    hard_violations: hardViolations,
    doctor_capacity: doctorCapacity,
    lab_utilization: {
      split_mode: input.settings.split_mode,
      active_lab_rooms: activeLabs.length,
      total_available_lab_slots: totalLabSlots,
      used_lab_slots: usedLabSlots,
      unused_lab_slots: unusedLabSlots,
      utilization_pct: labUtilPct,
      within_75_target: labUtilPct <= 75,
      per_day_used: perDayLabUsed,
      capacity_violations: labCapViolations,
      avg_student_lab_contact_hours:
        labContactCount > 0 ? Number((sumStudentLabContactHours / labContactCount).toFixed(2)) : 0,
    },
    soft: {
      doctors_over_limit: doctorsOverLimit,
      doctor_idle_gap_slots: doctorIdleGapSlots,
      teacher_idle_gap_slots: teacherIdleGapSlots,
      unmerged_shared_lectures: unmergedSharedLectures,
      cohorts_over_consecutive_hours: cohortsOverConsecutive,
      lab_practice_same_day_paired: pairedCount,
      lab_practice_same_day_total: pairTotal,
      lab_practice_pairing_pct:
        pairTotal > 0 ? Number(((pairedCount / pairTotal) * 100).toFixed(1)) : 100,
      split_group_summary: {
        unsplit_labs: unsplitLabs,
        in_slot_2x1h_labs: inSlot2x1h,
        in_slot_3x40m_labs: inSlot3x40m,
        separate_section_lab_groups: separateSectionLabGroups,
        split_practices: splitPractices,
      },
      ta_load: {
        teacher_count: perTeacher.length,
        min_sessions: taMin,
        avg_sessions: taAvg,
        max_sessions: taMax,
        per_teacher: perTeacher,
      },
    },
    contact_hours_formula: `weekly_contact_hours = sessions_per_week * ${input.settings.slot_duration_minutes} / 60 (${input.settings.slot_duration_minutes / 60}h per session)`,
    total_required_sessions: demands.length,
    total_placed_sessions: sessions.length,
  };
}
