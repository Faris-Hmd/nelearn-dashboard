import type {
  RoomInput,
  SessionGroupWindow,
  TimeSlot,
  TimetableSettingsInput,
} from './types.ts';

export function parseTimeToMinutes(timeStr: string): number {
  const parts = timeStr.trim().split(':');
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  return h * 60 + m;
}

export function formatMinutesToTime(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function buildDailySlots(settings: TimetableSettingsInput): Array<{
  slot_index: number;
  start_min: number;
  end_min: number;
  start_time: string;
  end_time: string;
}> {
  const dayStart = parseTimeToMinutes(settings.day_start_time);
  const dayEnd = parseTimeToMinutes(settings.day_end_time);
  const dur = settings.slot_duration_minutes;
  const breaks = (settings.breaks ?? [])
    .map((b) => ({
      start: parseTimeToMinutes(b.start_time),
      end: parseTimeToMinutes(b.end_time),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);

  const slots: Array<{
    slot_index: number;
    start_min: number;
    end_min: number;
    start_time: string;
    end_time: string;
  }> = [];

  let cursor = dayStart;
  while (cursor + dur <= dayEnd) {
    const overlappingBreak = breaks.find((b) => rangesOverlap(cursor, cursor + dur, b.start, b.end));
    if (overlappingBreak) {
      cursor = Math.max(cursor + 1, overlappingBreak.end);
      continue;
    }
    slots.push({
      slot_index: slots.length,
      start_min: cursor,
      end_min: cursor + dur,
      start_time: formatMinutesToTime(cursor),
      end_time: formatMinutesToTime(cursor + dur),
    });
    cursor += dur;
  }

  return slots;
}

export function buildWeeklySlots(settings: TimetableSettingsInput): TimeSlot[] {
  const daily = buildDailySlots(settings);
  const days = [...new Set(settings.working_days)].sort((a, b) => a - b);
  const out: TimeSlot[] = [];
  for (const day of days) {
    for (const s of daily) {
      out.push({
        day_of_week: day,
        slot_index: s.slot_index,
        start_min: s.start_min,
        end_min: s.end_min,
        start_time: s.start_time,
        end_time: s.end_time,
      });
    }
  }
  return out;
}

/**
 * Canonical room availability check:
 * 0 availability windows => unavailable.
 * A room is available for [startMin, endMin) on dayOfWeek iff is_active=true
 * and at least one room_availability window covers [startMin, endMin).
 */
export function roomCoversSlot(
  room: RoomInput,
  dayOfWeek: number,
  startMin: number,
  endMin: number,
): boolean {
  if (!room.is_active) return false;
  for (const w of room.availability) {
    if (w.day_of_week !== dayOfWeek) continue;
    const ws = parseTimeToMinutes(w.start_time);
    const we = parseTimeToMinutes(w.end_time);
    if (ws <= startMin && we >= endMin) {
      return true;
    }
  }
  return false;
}

export function computeInSlotGroups(
  startMin: number,
  endMin: number,
  studentCount: number,
  splitGroups: number,
): SessionGroupWindow[] {
  if (splitGroups <= 1) return [];
  const totalDur = endMin - startMin;
  const perMin = Math.floor(totalDur / splitGroups);
  const baseStudents = Math.floor(studentCount / splitGroups);
  const remStudents = studentCount % splitGroups;

  const groups: SessionGroupWindow[] = [];
  for (let i = 0; i < splitGroups; i++) {
    const subStart = startMin + i * perMin;
    const subEnd = i === splitGroups - 1 ? endMin : subStart + perMin;
    groups.push({
      group_index: i + 1,
      group_label: `G${i + 1}`,
      student_count: baseStudents + (i < remStudents ? 1 : 0),
      sub_start_time: formatMinutesToTime(subStart),
      sub_end_time: formatMinutesToTime(subEnd),
    });
  }
  return groups;
}
