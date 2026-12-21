import React, { useCallback, useMemo, useState } from 'react';
import { CalendarDays, Clock, Edit3, Loader2, MapPin, Plus, Trash2, X } from 'lucide-react';
import { LoadingBar, LoadingPanel } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { supabase } from '../lib/supabase';
import type { CourseRow, TimetableSlotRow } from '../lib/types';

const DAYS = [
  { value: 0, en: 'Sunday', ar: 'الأحد' },
  { value: 1, en: 'Monday', ar: 'الإثنين' },
  { value: 2, en: 'Tuesday', ar: 'الثلاثاء' },
  { value: 3, en: 'Wednesday', ar: 'الأربعاء' },
  { value: 4, en: 'Thursday', ar: 'الخميس' },
  { value: 5, en: 'Friday', ar: 'الجمعة' },
  { value: 6, en: 'Saturday', ar: 'السبت' },
];

const SESSION_TYPES = [
  { value: 'lecture', en: 'Lecture', ar: 'محاضرة' },
  { value: 'lab', en: 'Lab', ar: 'معمل' },
  { value: 'practice', en: 'Practice', ar: 'تمارين' },
];

const WORKING_DAYS = [0, 1, 2, 3, 4]; // Sun–Thu
const SESSION_DURATION_HOURS = 2;
const DAILY_SLOTS: Array<{ start: string; end: string }> = [
  { start: '08:00', end: '10:00' },
  { start: '10:00', end: '12:00' },
  { start: '12:00', end: '14:00' },
  { start: '14:00', end: '16:00' },
];

function suggestNextSlot(existing: TimetableSlotRow[]): {
  day: number;
  start: string;
  end: string;
} {
  if (existing.length === 0) {
    return { day: WORKING_DAYS[0], start: DAILY_SLOTS[0].start, end: DAILY_SLOTS[0].end };
  }

  // Find the latest scheduled day & session among existing slots
  const sorted = [...existing].sort((a, b) => {
    if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
    return a.end_time.localeCompare(b.end_time);
  });
  const last = sorted[sorted.length - 1];
  const lastDay = last.day_of_week;
  const lastDayCount = existing.filter((s) => s.day_of_week === lastDay).length;

  const [endH, endM] = last.end_time.slice(0, 5).split(':').map(Number);
  const nextStartMinutes = (endH || 0) * 60 + (endM || 0);
  const nextEndMinutes = nextStartMinutes + SESSION_DURATION_HOURS * 60;

  // If the last day still has fewer than 4 sessions and next slot fits by 16:00, continue on same day
  if (lastDayCount < DAILY_SLOTS.length && nextEndMinutes <= 16 * 60) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return {
      day: lastDay,
      start: `${pad(Math.floor(nextStartMinutes / 60))}:${pad(nextStartMinutes % 60)}`,
      end: `${pad(Math.floor(nextEndMinutes / 60))}:${pad(nextEndMinutes % 60)}`,
    };
  }

  // Roll over to next working day that has fewer than 4 sessions
  const startIdx = Math.max(0, WORKING_DAYS.indexOf(lastDay));
  for (let offset = 1; offset <= WORKING_DAYS.length; offset++) {
    const candidateDay = WORKING_DAYS[(startIdx + offset) % WORKING_DAYS.length];
    const daySlots = existing.filter((s) => s.day_of_week === candidateDay);
    if (daySlots.length < DAILY_SLOTS.length) {
      const takenStarts = new Set(daySlots.map((s) => s.start_time.slice(0, 5)));
      const freeSlot = DAILY_SLOTS.find((ds) => !takenStarts.has(ds.start)) ?? DAILY_SLOTS[0];
      return { day: candidateDay, start: freeSlot.start, end: freeSlot.end };
    }
  }

  return { day: WORKING_DAYS[0], start: DAILY_SLOTS[0].start, end: DAILY_SLOTS[0].end };
}

const TABLES = [{ table: 'timetable_slots' }, { table: 'courses' }];

export const LeaderTimetablePage: React.FC = () => {
  const { roleInfo, isRTL } = useAuth();
  const deptId = roleInfo?.leaderDepartmentId ?? null;
  const semester = roleInfo?.leaderSemester ?? null;

  const [slots, setSlots] = useState<TimetableSlotRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TimetableSlotRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [dayOfWeek, setDayOfWeek] = useState(0);
  const [startTime, setStartTime] = useState('08:30');
  const [endTime, setEndTime] = useState('10:00');
  const [courseId, setCourseId] = useState('');
  const [sessionType, setSessionType] = useState('lecture');
  const [title, setTitle] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [instructor, setInstructor] = useState('');
  const [room, setRoom] = useState('');

  const loadData = useCallback(async () => {
    if (!deptId || !semester) return;
    const [slRes, cRes] = await Promise.all([
      supabase
        .from('timetable_slots')
        .select('*')
        .eq('department_id', deptId)
        .eq('semester', semester)
        .order('day_of_week')
        .order('start_time'),
      supabase.from('courses').select('id, code, name, name_ar, description, credit_hours').order('code'),
    ]);
    if (slRes.data) setSlots(slRes.data as TimetableSlotRow[]);
    if (cRes.data) setCourses(cRes.data as CourseRow[]);
  }, [deptId, semester]);

  const { loading, refreshing, refreshNow } = useRealtimeSync({
    channelKey: 'leader-timetable-live',
    tables: TABLES,
    onLoad: loadData,
    enabled: Boolean(deptId && semester),
  });

  const slotsByDay = useMemo(() => {
    const map = new Map<number, TimetableSlotRow[]>();
    for (const s of slots) {
      const list = map.get(s.day_of_week) ?? [];
      list.push(s);
      map.set(s.day_of_week, list);
    }
    return map;
  }, [slots]);

  function openAdd() {
    const next = suggestNextSlot(slots);
    setEditing(null);
    setDayOfWeek(next.day);
    setStartTime(next.start);
    setEndTime(next.end);
    setCourseId('');
    setSessionType('lecture');
    setTitle('');
    setTitleAr('');
    setInstructor('');
    setRoom('');
    setErr(null);
    setModalOpen(true);
  }

  function openEdit(s: TimetableSlotRow) {
    setEditing(s);
    setDayOfWeek(s.day_of_week);
    setStartTime(s.start_time.slice(0, 5));
    setEndTime(s.end_time.slice(0, 5));
    setCourseId(s.course_id ? String(s.course_id) : '');
    setSessionType(s.session_type);
    setTitle(s.title);
    setTitleAr(s.title_ar ?? '');
    setInstructor(s.instructor ?? '');
    setRoom(s.room ?? '');
    setErr(null);
    setModalOpen(true);
  }

  function handleCourseSelect(val: string) {
    setCourseId(val);
    const c = courses.find((x) => x.id === Number(val));
    if (c && !editing) {
      setTitle(c.name);
      setTitleAr(c.name_ar ?? '');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!deptId || !semester) return;
    setSaving(true);
    setErr(null);
    try {
      const payload = {
        department_id: deptId,
        semester,
        course_id: courseId ? Number(courseId) : null,
        session_type: sessionType,
        title: title.trim(),
        title_ar: titleAr.trim() || null,
        instructor: instructor.trim() || null,
        day_of_week: dayOfWeek,
        start_time: startTime.length === 5 ? `${startTime}:00` : startTime,
        end_time: endTime.length === 5 ? `${endTime}:00` : endTime,
        room: room.trim() || null,
        is_active: true,
      };
      const { error } = editing
        ? await supabase.from('timetable_slots').update(payload).eq('id', editing.id)
        : await supabase.from('timetable_slots').insert(payload);

      if (error) {
        setErr(error.message);
        return;
      }
      setModalOpen(false);
      await refreshNow();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(s: TimetableSlotRow) {
    if (!window.confirm(isRTL ? 'حذف هذه الحصة من الجدول؟' : 'Delete this slot from the timetable?')) return;
    setDeletingId(s.id);
    try {
      const { error } = await supabase.from('timetable_slots').delete().eq('id', s.id);
      if (error) window.alert(error.message);
      else await refreshNow();
    } finally {
      setDeletingId(null);
    }
  }

  if (roleInfo?.role !== 'cohort_leader') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center text-sm font-bold text-[#5F5A54]">
        {isRTL ? 'هذه الصفحة مخصصة لقائد الدفعة فقط.' : 'This page is for cohort leaders only.'}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <LoadingBar active={loading || refreshing} />

      <div className="flex items-start sm:items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">
            {isRTL ? 'جدول الدفعة' : 'Cohort Timetable'}
          </h1>
          <p className="text-xs font-bold text-[#5F5A54] mt-0.5">
            {isRTL
              ? `الفصل ${semester} · التغييرات تظهر مباشرة للطلاب في التطبيق`
              : `Semester ${semester} · Changes sync directly to students in the app`}
          </p>
        </div>
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-sm cursor-pointer shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          {isRTL ? 'إضافة حصة' : 'Add Slot'}
        </button>
      </div>

      {loading ? (
        <LoadingPanel />
      ) : slots.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E6DDD2] p-12 text-center space-y-2">
          <CalendarDays className="w-10 h-10 text-[#5F5A54]/60 mx-auto" />
          <p className="text-sm font-bold text-[#5F5A54]">
            {isRTL ? 'لا توجد حصص في الجدول بعد' : 'No timetable slots added yet'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {DAYS.filter((d) => (slotsByDay.get(d.value) ?? []).length > 0).map((d) => (
            <div key={d.value} className="bg-white rounded-2xl border border-[#E6DDD2] p-4 space-y-3">
              <h2 className="text-sm font-extrabold text-[#1A1A1A]">{isRTL ? d.ar : d.en}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(slotsByDay.get(d.value) ?? []).map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/50 p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F6ECE4] text-[#C46339]">
                          {SESSION_TYPES.find((t) => t.value === s.session_type)?.[isRTL ? 'ar' : 'en'] ?? s.session_type}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#5F5A54]">
                          <Clock className="w-3 h-3" />
                          {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold text-[#1A1A1A] truncate">
                        {isRTL ? s.title_ar || s.title : s.title}
                      </p>
                      <div className="flex items-center gap-3 text-xs text-[#5F5A54]">
                        {s.instructor && <span>{s.instructor}</span>}
                        {s.room && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {s.room}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEdit(s)}
                        className="p-1.5 rounded-lg hover:bg-white text-[#5F5A54] cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(s)}
                        disabled={deletingId === s.id}
                        className="p-1.5 rounded-lg hover:bg-[#FDECEC] text-[#C62828] cursor-pointer disabled:opacity-50"
                      >
                        {deletingId === s.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-md p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-[#1A1A1A]">
                {editing ? (isRTL ? 'تعديل حصة' : 'Edit Slot') : isRTL ? 'إضافة حصة' : 'Add Slot'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-[#FAF7F2] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {err && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold">{err}</div>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'اليوم' : 'Day'}
                  </label>
                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    {DAYS.map((d) => (
                      <option key={d.value} value={d.value}>
                        {isRTL ? d.ar : d.en}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'النوع' : 'Type'}
                  </label>
                  <select
                    value={sessionType}
                    onChange={(e) => setSessionType(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                  >
                    {SESSION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {isRTL ? t.ar : t.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'من' : 'Start'}
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStartTime(val);
                      if (!editing && /^\d{2}:\d{2}$/.test(val)) {
                        const [h, m] = val.split(':').map(Number);
                        const endMin = Math.min(23 * 60 + 59, h * 60 + m + SESSION_DURATION_HOURS * 60);
                        setEndTime(
                          `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`,
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'إلى' : 'End'}
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>
              {!editing && (
                <p className="text-[11px] text-[#5F5A54]">
                  {isRTL
                    ? 'تم اختيار أقرب فترة تلقائياً (ساعتان للحصة، 4 حصص يومياً ثم الانتقال لليوم التالي) — يمكنك التعديل يدوياً.'
                    : 'Auto-filled next open slot (2h per session, 4 sessions/day then rolls over to next day) — edit anytime.'}
                </p>
              )}

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'المقرر (اختياري)' : 'Course (optional)'}
                </label>
                <select
                  value={courseId}
                  onChange={(e) => handleCourseSelect(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm bg-white"
                >
                  <option value="">{isRTL ? '— بدون ربط بمقرر —' : '— No course link —'}</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {isRTL ? c.name_ar || c.name : c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'العنوان (EN)' : 'Title (EN)'}
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                  {isRTL ? 'العنوان (AR)' : 'Title (AR)'}
                </label>
                <input
                  value={titleAr}
                  onChange={(e) => setTitleAr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'المحاضر (اختياري)' : 'Instructor (optional)'}
                  </label>
                  <input
                    value={instructor}
                    onChange={(e) => setInstructor(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                    {isRTL ? 'القاعة (اختياري)' : 'Room (optional)'}
                  </label>
                  <input
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-xs font-bold cursor-pointer"
              >
                {isRTL ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isRTL ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
