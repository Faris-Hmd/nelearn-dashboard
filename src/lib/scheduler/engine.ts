import { expandDemands } from './planner.ts';
import {
  buildDailySlots,
  buildWeeklySlots,
  computeInSlotGroups,
  roomCoversSlot,
} from './slots.ts';
import type {
  CohortInput,
  RestartResult,
  RoomInput,
  ScheduledSession,
  ScheduleOptions,
  ScheduleResult,
  SchedulerInput,
  SchedulerStatus,
  SessionDemand,
  StaffInput,
  TimeSlot,
  UnscheduledDemand,
} from './types.ts';
import { validateSchedule } from './validator.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Placement {
  demand: SessionDemand;
  slotIndexGlobal: number; // index into weeklySlots
  roomId: number;
  doctorId: number;
}

interface SolverContext {
  input: SchedulerInput;
  weeklySlots: TimeSlot[];
  slotsPerDay: number;
  activeRooms: RoomInput[];
  roomById: Map<number, RoomInput>;
  staffById: Map<number, StaffInput>;
  cohortById: Map<number, CohortInput>;
  eligibleRoomsByDemand: Map<string, RoomInput[]>;
  roomAvailableAtSlot: Map<number, boolean[]>; // roomId -> bool[weeklySlots.length]
  doctorPreferredDays: Map<number, Set<number>>;
}

function getEffectiveDoctorMaxDays(doc: StaffInput, defaultMax: number): number {
  return Math.min(doc.available_days.length, doc.max_days_per_week ?? defaultMax);
}

function buildPreferredDoctorDays(
  input: SchedulerInput,
  demands: SessionDemand[],
  slotsPerDay: number,
  rng: () => number,
): Map<number, Set<number>> {
  const workingDaySet = new Set(input.settings.working_days);
  const workingDays = [...workingDaySet].sort((a, b) => a - b);
  const dayLoad = new Map<number, number>();
  for (const d of workingDays) dayLoad.set(d, 0);

  const docDemandCount = new Map<number, number>();
  for (const dm of demands) {
    docDemandCount.set(dm.doctor_id, (docDemandCount.get(dm.doctor_id) ?? 0) + 1);
  }

  const result = new Map<number, Set<number>>();
  const doctors = input.staff
    .filter((s) => s.is_active && s.staff_role === 'doctor')
    .sort((a, b) => {
      const diff = (docDemandCount.get(b.id) ?? 0) - (docDemandCount.get(a.id) ?? 0);
      if (diff !== 0) return diff;
      return a.available_days.length - b.available_days.length;
    });

  for (const doc of doctors) {
    const validDays = doc.available_days.filter((d) => workingDaySet.has(d));
    const maxDays = getEffectiveDoctorMaxDays(doc, input.settings.max_doctor_days_per_week);
    const load = docDemandCount.get(doc.id) ?? 0;
    const targetDays = Math.min(validDays.length, Math.max(1, Math.min(maxDays, Math.ceil(load / Math.max(1, slotsPerDay)))));
    const desiredCount = Math.min(validDays.length, Math.max(targetDays, maxDays));

    // Sort candidate days by current global load + small deterministic jitter
    const scored = validDays
      .map((day) => ({ day, score: (dayLoad.get(day) ?? 0) + rng() * 3.5 }))
      .sort((a, b) => a.score - b.score);

    const chosen = new Set<number>();
    for (let i = 0; i < desiredCount && i < scored.length; i++) {
      chosen.add(scored[i].day);
      dayLoad.set(scored[i].day, (dayLoad.get(scored[i].day) ?? 0) + Math.max(1, Math.ceil(load / desiredCount)));
    }
    result.set(doc.id, chosen);
  }
  return result;
}

class ScheduleState {
  placements: Array<Placement | null>;
  // Occupancy maps: key = `${id}:${slotIndexGlobal}` -> placement index
  roomOcc = new Map<string, number>();
  docOcc = new Map<string, number>();
  sgOcc = new Map<string, number>();
  // Fast tracking for soft scoring
  docDayCounts = new Map<number, Map<number, number>>(); // docId -> day -> count
  docDaySlots = new Map<number, Map<number, number[]>>(); // docId -> day -> slot_index[]
  sgDaySlots = new Map<number, Map<number, number[]>>(); // sgId -> day -> slot_index[]
  cohortDayCounts = new Map<number, Map<number, number>>(); // cohortId -> day -> count
  courseCohortTypeDays = new Map<string, Map<number, number>>(); // `${courseId}:${cohortId}:${type}` -> day -> count

  constructor(size: number) {
    this.placements = new Array(size).fill(null);
  }

  canPlace(
    ctx: SolverContext,
    demand: SessionDemand,
    slotIdxGlobal: number,
    roomId: number,
    doctorId: number,
    ignorePlacementIdx = -1,
  ): boolean {
    const slot = ctx.weeklySlots[slotIdxGlobal];
    const doc = ctx.staffById.get(doctorId);
    if (!doc || !doc.is_active || !doc.available_days.includes(slot.day_of_week)) return false;
    if (demand.session_type === 'lecture' && doc.staff_role !== 'doctor') return false;

    const rAvail = ctx.roomAvailableAtSlot.get(roomId);
    if (!rAvail || !rAvail[slotIdxGlobal]) return false;

    const rOcc = this.roomOcc.get(`${roomId}:${slotIdxGlobal}`);
    if (rOcc !== undefined && rOcc !== ignorePlacementIdx) return false;

    const dOcc = this.docOcc.get(`${doctorId}:${slotIdxGlobal}`);
    if (dOcc !== undefined && dOcc !== ignorePlacementIdx) return false;

    for (const sg of demand.subgroups) {
      const sOcc = this.sgOcc.get(`${sg.subgroup_id}:${slotIdxGlobal}`);
      if (sOcc !== undefined && sOcc !== ignorePlacementIdx) return false;
    }

    return true;
  }

  getBlockingIndices(
    demand: SessionDemand,
    slotIdxGlobal: number,
    roomId: number,
    doctorId: number,
  ): number[] {
    const blockers = new Set<number>();
    const rOcc = this.roomOcc.get(`${roomId}:${slotIdxGlobal}`);
    if (rOcc !== undefined) blockers.add(rOcc);
    const dOcc = this.docOcc.get(`${doctorId}:${slotIdxGlobal}`);
    if (dOcc !== undefined) blockers.add(dOcc);
    for (const sg of demand.subgroups) {
      const sOcc = this.sgOcc.get(`${sg.subgroup_id}:${slotIdxGlobal}`);
      if (sOcc !== undefined) blockers.add(sOcc);
    }
    return [...blockers];
  }

  place(ctx: SolverContext, idx: number, placement: Placement): void {
    this.placements[idx] = placement;
    const { demand, slotIndexGlobal, roomId, doctorId } = placement;
    const slot = ctx.weeklySlots[slotIndexGlobal];
    const day = slot.day_of_week;

    this.roomOcc.set(`${roomId}:${slotIndexGlobal}`, idx);
    this.docOcc.set(`${doctorId}:${slotIndexGlobal}`, idx);
    for (const sg of demand.subgroups) {
      this.sgOcc.set(`${sg.subgroup_id}:${slotIndexGlobal}`, idx);
      const sgMap = this.sgDaySlots.get(sg.subgroup_id) ?? new Map<number, number[]>();
      const arr = sgMap.get(day) ?? [];
      arr.push(slot.slot_index);
      sgMap.set(day, arr);
      this.sgDaySlots.set(sg.subgroup_id, sgMap);
    }

    const dcMap = this.docDayCounts.get(doctorId) ?? new Map<number, number>();
    dcMap.set(day, (dcMap.get(day) ?? 0) + 1);
    this.docDayCounts.set(doctorId, dcMap);

    const dsMap = this.docDaySlots.get(doctorId) ?? new Map<number, number[]>();
    const dArr = dsMap.get(day) ?? [];
    dArr.push(slot.slot_index);
    dsMap.set(day, dArr);
    this.docDaySlots.set(doctorId, dsMap);

    for (const cl of demand.cohorts) {
      const ccMap = this.cohortDayCounts.get(cl.cohort_id) ?? new Map<number, number>();
      ccMap.set(day, (ccMap.get(day) ?? 0) + 1);
      this.cohortDayCounts.set(cl.cohort_id, ccMap);

      const cctKey = `${demand.course_id}:${cl.cohort_id}:${demand.session_type}`;
      const cctMap = this.courseCohortTypeDays.get(cctKey) ?? new Map<number, number>();
      cctMap.set(day, (cctMap.get(day) ?? 0) + 1);
      this.courseCohortTypeDays.set(cctKey, cctMap);
    }
  }

  remove(ctx: SolverContext, idx: number): Placement | null {
    const p = this.placements[idx];
    if (!p) return null;
    this.placements[idx] = null;
    const { demand, slotIndexGlobal, roomId, doctorId } = p;
    const slot = ctx.weeklySlots[slotIndexGlobal];
    const day = slot.day_of_week;

    this.roomOcc.delete(`${roomId}:${slotIndexGlobal}`);
    this.docOcc.delete(`${doctorId}:${slotIndexGlobal}`);

    for (const sg of demand.subgroups) {
      this.sgOcc.delete(`${sg.subgroup_id}:${slotIndexGlobal}`);
      const sgMap = this.sgDaySlots.get(sg.subgroup_id);
      if (sgMap) {
        const arr = sgMap.get(day);
        if (arr) {
          const pos = arr.indexOf(slot.slot_index);
          if (pos >= 0) arr.splice(pos, 1);
          if (arr.length === 0) sgMap.delete(day);
        }
      }
    }

    const dcMap = this.docDayCounts.get(doctorId);
    if (dcMap) {
      const next = (dcMap.get(day) ?? 1) - 1;
      if (next <= 0) dcMap.delete(day);
      else dcMap.set(day, next);
    }
    const dsMap = this.docDaySlots.get(doctorId);
    if (dsMap) {
      const arr = dsMap.get(day);
      if (arr) {
        const pos = arr.indexOf(slot.slot_index);
        if (pos >= 0) arr.splice(pos, 1);
        if (arr.length === 0) dsMap.delete(day);
      }
    }

    for (const cl of demand.cohorts) {
      const ccMap = this.cohortDayCounts.get(cl.cohort_id);
      if (ccMap) {
        const next = (ccMap.get(day) ?? 1) - 1;
        if (next <= 0) ccMap.delete(day);
        else ccMap.set(day, next);
      }
      const cctKey = `${demand.course_id}:${cl.cohort_id}:${demand.session_type}`;
      const cctMap = this.courseCohortTypeDays.get(cctKey);
      if (cctMap) {
        const next = (cctMap.get(day) ?? 1) - 1;
        if (next <= 0) cctMap.delete(day);
        else cctMap.set(day, next);
      }
    }

    return p;
  }

  /**
   * Computes local soft-constraint penalty contribution of placing (demand, slotIdxGlobal, roomId, doctorId).
   * Lower is better.
   */
  scoreCandidate(
    ctx: SolverContext,
    demand: SessionDemand,
    slotIdxGlobal: number,
    roomId: number,
    doctorId: number,
  ): number {
    const slot = ctx.weeklySlots[slotIdxGlobal];
    const day = slot.day_of_week;
    const doc = ctx.staffById.get(doctorId)!;
    const room = ctx.roomById.get(roomId)!;

    let cost = 0;

    // 1. Doctor <= 2 days/week (HIGHEST priority — doctors only, per Amendment F)
    const dcMap = this.docDayCounts.get(doctorId);
    const curDocDays = dcMap ? dcMap.size : 0;
    const alreadyOnDay = dcMap ? dcMap.has(day) : false;
    const newDocDays = alreadyOnDay ? curDocDays : curDocDays + 1;

    if (doc.staff_role === 'doctor') {
      const effMax = getEffectiveDoctorMaxDays(doc, ctx.input.settings.max_doctor_days_per_week);
      if (newDocDays > effMax) {
        cost += 100_000 * (newDocDays - effMax);
      }
      const prefDays = ctx.doctorPreferredDays.get(doctorId);
      if (prefDays && !prefDays.has(day)) {
        cost += 12_000;
      }
      if (!alreadyOnDay && curDocDays > 0) {
        cost += 1_500;
      }
    } else {
      // Teachers/TAs: NOT subject to 2-day cap, just pack compactly (fewer days > earlier slot)
      if (!alreadyOnDay && curDocDays > 0) {
        cost += 800;
      }
    }

    // 2. Instructor intra-day idle gaps (prefer adjacent slots on the same day)
    const existingDocSlots = this.docDaySlots.get(doctorId)?.get(day) ?? [];
    if (existingDocSlots.length > 0) {
      const minDist = existingDocSlots.reduce((m, sIdx) => Math.min(m, Math.abs(sIdx - slot.slot_index)), 99);
      if (minDist === 1) cost -= 600; // Reward consecutive slots
      else cost += (minDist - 1) * 900;
    }

    // 3. Cohort consecutive-hour check & daily balance
    const durMin = slot.end_min - slot.start_min;
    const maxConsecMin = ctx.input.settings.max_consecutive_hours_cohort * 60;
    const dailySlots = buildDailySlots(ctx.input.settings);

    for (const sg of demand.subgroups) {
      const existingSgSlots = this.sgDaySlots.get(sg.subgroup_id)?.get(day) ?? [];
      if (existingSgSlots.length > 0) {
        // Compute longest continuous clock run including this candidate slot
        const intervals = existingSgSlots.map((sIdx) => ({
          start: dailySlots[sIdx].start_min,
          end: dailySlots[sIdx].end_min,
        }));
        intervals.push({ start: slot.start_min, end: slot.end_min });
        intervals.sort((a, b) => a.start - b.start);
        let runStart = intervals[0].start;
        let runEnd = intervals[0].end;
        let maxRun = 0;
        for (let i = 1; i < intervals.length; i++) {
          if (intervals[i].start <= runEnd) runEnd = Math.max(runEnd, intervals[i].end);
          else {
            maxRun = Math.max(maxRun, runEnd - runStart);
            runStart = intervals[i].start;
            runEnd = intervals[i].end;
          }
        }
        maxRun = Math.max(maxRun, runEnd - runStart);
        if (maxRun > maxConsecMin) {
          cost += 4_000 * Math.ceil((maxRun - maxConsecMin) / Math.max(1, durMin));
        }
      }
    }

    // Cohort active days vs target_active_days + avoid overloading one day (> 3 blocks)
    for (const cl of demand.cohorts) {
      const ch = ctx.cohortById.get(cl.cohort_id);
      const ccMap = this.cohortDayCounts.get(cl.cohort_id);
      const dayCnt = ccMap?.get(day) ?? 0;
      if (dayCnt >= 3) cost += 2_000;
      else if (dayCnt === 2) cost += 250;

      const curActiveDays = ccMap ? ccMap.size : 0;
      if (dayCnt === 0 && curActiveDays > 0) {
        // Prefer fewer active days per week for the cohort over earlier time slots
        cost += 800;
      }
      if (ch?.target_active_days) {
        const nextActiveDays = dayCnt > 0 ? curActiveDays : curActiveDays + 1;
        if (nextActiveDays > ch.target_active_days) {
          cost += 450 * (nextActiveDays - ch.target_active_days);
        }
      }

      // 4. Same-day Lab & Practice pairing bonus (and lecture pairing if <= 4h)
      if (demand.session_type === 'lab') {
        const pracDays = this.courseCohortTypeDays.get(`${demand.course_id}:${cl.cohort_id}:practice`);
        if (pracDays && pracDays.has(day)) cost -= 500;
      } else if (demand.session_type === 'practice') {
        const labDays = this.courseCohortTypeDays.get(`${demand.course_id}:${cl.cohort_id}:lab`);
        if (labDays && labDays.has(day)) cost -= 500;
      }
    }

    // 5. Best-fit room capacity (don't waste a 320-seat hall on a 40-student class)
    const wastedSeats = room.capacity - demand.per_group_students;
    cost += Math.min(400, wastedSeats * 1.5);

    // 6. Prefer earlier time slots (and slightly earlier days)
    cost += slot.slot_index * 180 + day * 15;

    return cost;
  }
}

function runSingleRestart(
  ctx: SolverContext,
  demands: SessionDemand[],
  seed: number,
  deadlineMs: number,
): {
  sessions: ScheduledSession[];
  unscheduled: UnscheduledDemand[];
  softPenalty: number;
  doctorsOverLimit: number;
} {
  const rng = mulberry32(seed);
  ctx.doctorPreferredDays = buildPreferredDoctorDays(
    ctx.input,
    demands,
    ctx.slotsPerDay,
    rng,
  );

  // Order demands by MRV (Most-Constrained-First) with slight deterministic tie-break jitter
  const indexed = demands.map((d, originalIdx) => {
    const rooms = ctx.eligibleRoomsByDemand.get(d.demand_id) ?? [];
    const doc = ctx.staffById.get(d.doctor_id);
    const docDays = doc ? doc.available_days.length : 5;
    const typeRank =
      d.session_type === 'lecture' && d.student_count >= 140
        ? 0
        : d.session_type === 'lab'
          ? 1
          : d.session_type === 'lecture'
            ? 2
            : 3;
    const score =
      typeRank * 1000 +
      rooms.length * 25 +
      docDays * 15 -
      d.cohorts.length * 40 +
      rng() * 30;
    return { demand: d, originalIdx, score };
  });
  indexed.sort((a, b) => a.score - b.score);

  const state = new ScheduleState(demands.length);
  const unscheduled: UnscheduledDemand[] = [];

  // Stage 1: Feasibility placement with single-step eviction repair
  for (let orderPos = 0; orderPos < indexed.length; orderPos++) {
    const { demand, originalIdx } = indexed[orderPos];
    const eligibleRooms = ctx.eligibleRoomsByDemand.get(demand.demand_id) ?? [];

    if (eligibleRooms.length === 0) {
      unscheduled.push({
        demand_id: demand.demand_id,
        course_code: demand.course_code,
        session_type: demand.session_type,
        doctor_id: demand.doctor_id,
        student_count: demand.student_count,
        reason: 'NO_ROOM_CAPACITY',
        detail: `No active ${demand.session_type} room with capacity >= ${demand.per_group_students}`,
      });
      continue;
    }

    const staffCandidates =
      demand.session_type === 'lecture' ? [demand.doctor_id] : demand.eligible_staff_ids;

    let bestPlacement: Placement | null = null;
    let bestCost = Infinity;

    for (let sIdx = 0; sIdx < ctx.weeklySlots.length; sIdx++) {
      for (const docId of staffCandidates) {
        const doc = ctx.staffById.get(docId);
        if (!doc || !doc.available_days.includes(ctx.weeklySlots[sIdx].day_of_week)) continue;
        for (const room of eligibleRooms) {
          if (!state.canPlace(ctx, demand, sIdx, room.id, docId)) continue;
          const cost = state.scoreCandidate(ctx, demand, sIdx, room.id, docId) + rng() * 5;
          if (cost < bestCost) {
            bestCost = cost;
            bestPlacement = { demand, slotIndexGlobal: sIdx, roomId: room.id, doctorId: docId };
          }
        }
      }
    }

    if (bestPlacement) {
      state.place(ctx, originalIdx, bestPlacement);
      continue;
    }

    // Single-step eviction repair: try relocating ONE blocking session to a free slot
    let repaired = false;
    outerRepair: for (let sIdx = 0; sIdx < ctx.weeklySlots.length; sIdx++) {
      if (Date.now() > deadlineMs) break;
      for (const docId of staffCandidates) {
        const doc = ctx.staffById.get(docId);
        if (!doc || !doc.available_days.includes(ctx.weeklySlots[sIdx].day_of_week)) continue;
        for (const room of eligibleRooms) {
          const rAvail = ctx.roomAvailableAtSlot.get(room.id);
          if (!rAvail || !rAvail[sIdx]) continue;

          const blockers = state.getBlockingIndices(demand, sIdx, room.id, docId);
          if (blockers.length !== 1) continue;

          const blockerIdx = blockers[0];
          const blocker = state.remove(ctx, blockerIdx);
          if (!blocker) continue;

          if (state.canPlace(ctx, demand, sIdx, room.id, docId)) {
            const tempPlacement: Placement = {
              demand,
              slotIndexGlobal: sIdx,
              roomId: room.id,
              doctorId: docId,
            };
            state.place(ctx, originalIdx, tempPlacement);

            // Find an alternative slot for the evicted blocker
            const blockerRooms = ctx.eligibleRoomsByDemand.get(blocker.demand.demand_id) ?? [];
            let altBest: Placement | null = null;
            let altCost = Infinity;
            for (let bSlot = 0; bSlot < ctx.weeklySlots.length; bSlot++) {
              for (const bRoom of blockerRooms) {
                if (!state.canPlace(ctx, blocker.demand, bSlot, bRoom.id, blocker.doctorId)) continue;
                const c = state.scoreCandidate(ctx, blocker.demand, bSlot, bRoom.id, blocker.doctorId);
                if (c < altCost) {
                  altCost = c;
                  altBest = {
                    demand: blocker.demand,
                    slotIndexGlobal: bSlot,
                    roomId: bRoom.id,
                    doctorId: blocker.doctorId,
                  };
                }
              }
            }

            if (altBest) {
              state.place(ctx, blockerIdx, altBest);
              repaired = true;
              break outerRepair;
            } else {
              // Roll back eviction
              state.remove(ctx, originalIdx);
              state.place(ctx, blockerIdx, blocker);
            }
          } else {
            state.place(ctx, blockerIdx, blocker);
          }
        }
      }
    }

    if (!repaired) {
      unscheduled.push({
        demand_id: demand.demand_id,
        course_code: demand.course_code,
        session_type: demand.session_type,
        doctor_id: demand.doctor_id,
        student_count: demand.student_count,
        reason: Date.now() > deadlineMs ? 'SEARCH_BUDGET' : 'COHORT_SATURATED',
        detail: `Could not place ${demand.demand_id} without violating hard constraints`,
      });
    }
  }

  // Stage 2: Bounded Local Search Optimization (strictly preserving 0 hard violations)
  const placedIndices: number[] = [];
  for (let i = 0; i < state.placements.length; i++) {
    if (state.placements[i]) placedIndices.push(i);
  }

  const maxPasses = 4;
  for (let pass = 0; pass < maxPasses; pass++) {
    if (Date.now() > deadlineMs) break;
    let improved = false;

    // Shuffle order deterministically each pass
    for (let i = placedIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = placedIndices[i];
      placedIndices[i] = placedIndices[j];
      placedIndices[j] = tmp;
    }

    for (const idx of placedIndices) {
      if (Date.now() > deadlineMs) break;
      const cur = state.placements[idx];
      if (!cur) continue;

      const eligibleRooms = ctx.eligibleRoomsByDemand.get(cur.demand.demand_id) ?? [];
      state.remove(ctx, idx);
      const curScore = state.scoreCandidate(
        ctx,
        cur.demand,
        cur.slotIndexGlobal,
        cur.roomId,
        cur.doctorId,
      );

      let bestCand: Placement = cur;
      let bestScore = curScore;

      for (let sIdx = 0; sIdx < ctx.weeklySlots.length; sIdx++) {
        const doc = ctx.staffById.get(cur.doctorId);
        if (!doc || !doc.available_days.includes(ctx.weeklySlots[sIdx].day_of_week)) continue;
        for (const room of eligibleRooms) {
          if (!state.canPlace(ctx, cur.demand, sIdx, room.id, cur.doctorId)) continue;
          const sc = state.scoreCandidate(ctx, cur.demand, sIdx, room.id, cur.doctorId);
          if (sc < bestScore - 1) {
            bestScore = sc;
            bestCand = {
              demand: cur.demand,
              slotIndexGlobal: sIdx,
              roomId: room.id,
              doctorId: cur.doctorId,
            };
          }
        }
      }

      state.place(ctx, idx, bestCand);
      if (bestCand !== cur) improved = true;
    }

    if (!improved) break;
  }

  // Convert placements to ScheduledSession[]
  const sessions: ScheduledSession[] = [];
  for (const p of state.placements) {
    if (!p) continue;
    const slot = ctx.weeklySlots[p.slotIndexGlobal];
    const groups =
      p.demand.split_groups > 1
        ? computeInSlotGroups(slot.start_min, slot.end_min, p.demand.student_count, p.demand.split_groups)
        : [];
    sessions.push({
      demand_id: p.demand.demand_id,
      course_id: p.demand.course_id,
      doctor_id: p.doctorId,
      room_id: p.roomId,
      session_type: p.demand.session_type,
      section_label: p.demand.section_label,
      student_count: p.demand.student_count,
      split_groups: p.demand.split_groups,
      per_group_students: p.demand.per_group_students,
      per_group_minutes: p.demand.per_group_minutes,
      day_of_week: slot.day_of_week,
      start_time: slot.start_time,
      end_time: slot.end_time,
      cohorts: p.demand.cohorts,
      subgroups: p.demand.subgroups,
      groups,
    });
  }

  const report = validateSchedule(ctx.input, sessions, demands);
  const softPenalty =
    report.soft.doctors_over_limit.length * 100_000 +
    report.soft.unmerged_shared_lectures.length * 15_000 +
    report.soft.cohorts_over_consecutive_hours.length * 4_000 +
    report.soft.doctor_idle_gap_slots * 800 +
    report.soft.teacher_idle_gap_slots * 200 -
    report.soft.lab_practice_same_day_paired * 350;

  return {
    sessions,
    unscheduled,
    softPenalty,
    doctorsOverLimit: report.soft.doctors_over_limit.length,
  };
}

/**
 * Pure TypeScript 8-restart budgeted timetable generator (Section 5, Amendment E).
 * No Supabase or DOM imports.
 */
export function generateSchedule(
  input: SchedulerInput,
  options: ScheduleOptions = {},
): ScheduleResult {
  const startedAt = Date.now();
  const numRestarts = options.restarts ?? 8;
  const baseSeed = options.baseSeed ?? 20261215;
  const budgetMs = options.budgetMs ?? 3000;
  const globalDeadline = startedAt + budgetMs;

  const { demands, impossibilityProof } = expandDemands(input);
  const weeklySlots = buildWeeklySlots(input.settings);
  const dailySlots = buildDailySlots(input.settings);

  // Pigeonhole impossibility checks (Section 5: only report UNSATISFIABLE with valid proof)
  let proof = impossibilityProof;
  if (!proof && weeklySlots.length === 0) {
    proof = 'Timetable settings produce 0 valid weekly time slots.';
  }
  if (!proof) {
    const activeLabs = input.rooms.filter((r) => r.is_active && r.type === 'lab');
    const labDemands = demands.filter((d) => d.session_type === 'lab');
    let totalLabSupply = 0;
    for (const lab of activeLabs) {
      for (const s of weeklySlots) {
        if (roomCoversSlot(lab, s.day_of_week, s.start_min, s.end_min)) totalLabSupply++;
      }
    }
    if (labDemands.length > totalLabSupply) {
      proof = `Pigeonhole impossibility: ${labDemands.length} required lab sessions > ${totalLabSupply} total available lab room-slots.`;
    }
  }
  if (!proof) {
    // Check if any single doctor has more demands than available slots
    const docDemands = new Map<number, number>();
    for (const d of demands) {
      if (d.session_type === 'lecture') {
        docDemands.set(d.doctor_id, (docDemands.get(d.doctor_id) ?? 0) + 1);
      }
    }
    const workingSet = new Set(input.settings.working_days);
    for (const [docId, cnt] of docDemands.entries()) {
      const doc = input.staff.find((s) => s.id === docId);
      const validDays = doc ? doc.available_days.filter((d) => workingSet.has(d)).length : 0;
      const maxSlots = validDays * dailySlots.length;
      if (cnt > maxSlots) {
        proof = `Pigeonhole impossibility: doctor ${doc?.full_name ?? docId} has ${cnt} required lecture sessions > ${maxSlots} available slots.`;
        break;
      }
    }
  }

  if (proof) {
    const validation = validateSchedule(input, [], demands);
    return {
      status: 'UNSATISFIABLE',
      sessions: [],
      unscheduled: demands.map((d) => ({
        demand_id: d.demand_id,
        course_code: d.course_code,
        session_type: d.session_type,
        doctor_id: d.doctor_id,
        student_count: d.student_count,
        reason: 'NO_ROOM_CAPACITY',
        detail: proof!,
      })),
      validation,
      restarts: [],
      best_restart_index: -1,
      total_duration_ms: Date.now() - startedAt,
      budget_ms: budgetMs,
      impossibility_proof: proof,
    };
  }

  // Precompute room availability bitsets and eligible rooms per demand
  const activeRooms = input.rooms.filter((r) => r.is_active);
  const roomById = new Map<number, RoomInput>();
  const roomAvailableAtSlot = new Map<number, boolean[]>();
  for (const r of activeRooms) {
    roomById.set(r.id, r);
    roomAvailableAtSlot.set(
      r.id,
      weeklySlots.map((s) => roomCoversSlot(r, s.day_of_week, s.start_min, s.end_min)),
    );
  }

  const staffById = new Map<number, StaffInput>();
  for (const s of input.staff) staffById.set(s.id, s);

  const cohortById = new Map<number, CohortInput>();
  for (const c of input.cohorts) cohortById.set(c.id, c);

  const eligibleRoomsByDemand = new Map<string, RoomInput[]>();
  for (const d of demands) {
    const rooms = activeRooms
      .filter((r) => {
        if (r.capacity < d.per_group_students) return false;
        if (d.session_type === 'lab') {
          return r.type === 'lab' && (!d.required_lab_type || r.lab_type === d.required_lab_type);
        }
        return r.type === 'lecture_hall';
      })
      .sort((a, b) => a.capacity - b.capacity);
    eligibleRoomsByDemand.set(d.demand_id, rooms);
  }

  const ctx: SolverContext = {
    input,
    weeklySlots,
    slotsPerDay: dailySlots.length,
    activeRooms,
    roomById,
    staffById,
    cohortById,
    eligibleRoomsByDemand,
    roomAvailableAtSlot,
    doctorPreferredDays: new Map(),
  };

  const restarts: RestartResult[] = [];
  let bestIdx = 0;
  let bestSessions: ScheduledSession[] = [];
  let bestUnscheduled: UnscheduledDemand[] = [];
  let bestKey: [number, number] = [Infinity, Infinity]; // [unscheduledCount, softPenalty]
  let hitBudget = false;

  for (let r = 0; r < numRestarts; r++) {
    const now = Date.now();
    if (r > 0 && now >= globalDeadline) {
      hitBudget = true;
      break;
    }
    const remainingMs = Math.max(50, globalDeadline - now);
    const perRestartSlice = Math.max(80, Math.floor(remainingMs / (numRestarts - r)));
    const restartStart = Date.now();
    const seed = (baseSeed + r * 7919) >>> 0;

    const outcome = runSingleRestart(ctx, demands, seed, restartStart + perRestartSlice);
    const durMs = Date.now() - restartStart;

    restarts.push({
      restart_index: r,
      seed,
      duration_ms: durMs,
      placed_count: outcome.sessions.length,
      unscheduled_count: outcome.unscheduled.length,
      hard_violations: outcome.unscheduled.length,
      soft_penalty: outcome.softPenalty,
      doctors_over_limit: outcome.doctorsOverLimit,
    });

    const key: [number, number] = [outcome.unscheduled.length, outcome.softPenalty];
    if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
      bestKey = key;
      bestIdx = r;
      bestSessions = outcome.sessions;
      bestUnscheduled = outcome.unscheduled;
    }
  }

  const validation = validateSchedule(input, bestSessions, demands);
  let status: SchedulerStatus;
  if (validation.total_hard_violations === 0 && bestUnscheduled.length === 0) {
    status = 'VALID_SCHEDULE';
  } else if (hitBudget) {
    status = 'SEARCH_LIMIT_REACHED';
  } else {
    status = 'PARTIAL_SCHEDULE';
  }

  return {
    status,
    sessions: bestSessions,
    unscheduled: bestUnscheduled,
    validation,
    restarts,
    best_restart_index: bestIdx,
    total_duration_ms: Date.now() - startedAt,
    budget_ms: budgetMs,
  };
}
