import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { LoadingBar, LoadingSpinner } from '../components/LoadingIndicator';
import { useAuth } from '../context/AuthContext';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { buildDailySlots } from '../lib/scheduler/slots';
import { supabase } from '../lib/supabase';
import { trimTime, WEEKDAYS } from '../lib/timetableUtils';
import type { SplitMode, TimetableBreakWindow, TimetableSettingsRow } from '../lib/types';

const SETTINGS_TABLES = [{ table: 'timetable_settings' }];

export const AdminTimetableSettingsPage: React.FC = () => {
  const { roleInfo, isRTL, t } = useAuth();

  const [workingDays, setWorkingDays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [slotDuration, setSlotDuration] = useState<number>(120);
  const [dayStart, setDayStart] = useState('08:00');
  const [dayEnd, setDayEnd] = useState('17:00');
  const [breaks, setBreaks] = useState<TimetableBreakWindow[]>([
    { start_time: '12:00', end_time: '13:00', label: 'Break' },
  ]);
  const [maxDoctorDays, setMaxDoctorDays] = useState<number>(2);
  const [splitMode, setSplitMode] = useState<SplitMode>('separate_sections');

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const { data } = await supabase.from('timetable_settings').select('*').eq('id', 1).single();
    if (data) {
      const row = data as TimetableSettingsRow;
      setWorkingDays(row.working_days ?? [0, 1, 2, 3, 4]);
      setSlotDuration(row.slot_duration_minutes ?? 120);
      setDayStart(trimTime(row.day_start_time ?? '08:00'));
      setDayEnd(trimTime(row.day_end_time ?? '17:00'));
      setBreaks(
        Array.isArray(row.breaks)
          ? row.breaks.map((b) => ({
              start_time: (b as { start_time?: string; start?: string }).start_time ?? (b as { start?: string }).start ?? '12:00',
              end_time: (b as { end_time?: string; end?: string }).end_time ?? (b as { end?: string }).end ?? '13:00',
              label: b.label,
            }))
          : [],
      );
      setMaxDoctorDays(row.max_doctor_days_per_week ?? 2);
      setSplitMode(row.split_mode ?? 'separate_sections');
    }
  }, []);

  const { loading, refreshing } = useRealtimeSync({
    channelKey: 'admin-timetable-settings',
    tables: SETTINGS_TABLES,
    onLoad: loadSettings,
    enabled: roleInfo?.role === 'admin',
    debounceMs: 300,
  });

  const previewSlots = useMemo(() => {
    try {
      return buildDailySlots({
        working_days: workingDays,
        slot_duration_minutes: slotDuration,
        day_start_time: dayStart,
        day_end_time: dayEnd,
        breaks,
        max_doctor_days_per_week: maxDoctorDays,
        max_consecutive_hours_cohort: 4,
        split_mode: splitMode,
      });
    } catch {
      return [];
    }
  }, [workingDays, slotDuration, dayStart, dayEnd, breaks, maxDoctorDays, splitMode]);

  if (roleInfo?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-[#E6DDD2] p-10 text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-[#C62828] mx-auto" />
        <p className="font-bold text-[#C62828]">Restricted to Super Admin</p>
      </div>
    );
  }

  function toggleDay(dayId: number) {
    setWorkingDays((prev) =>
      prev.includes(dayId)
        ? prev.filter((d) => d !== dayId)
        : [...prev, dayId].sort((a, b) => a - b),
    );
  }

  function addBreak() {
    setBreaks((prev) => [...prev, { start_time: '12:00', end_time: '13:00', label: isRTL ? 'استراحة' : 'Break' }]);
  }

  function updateBreak(idx: number, patch: Partial<TimetableBreakWindow>) {
    setBreaks((prev) => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
  }

  function removeBreak(idx: number) {
    setBreaks((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSavedMsg(null);
    if (workingDays.length === 0) {
      setErr(isRTL ? 'يجب اختيار يوم عمل واحد على الأقل' : 'Select at least one working day');
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase
        .from('timetable_settings')
        .update({
          working_days: workingDays,
          slot_duration_minutes: slotDuration,
          day_start_time: dayStart,
          day_end_time: dayEnd,
          breaks,
          max_doctor_days_per_week: maxDoctorDays,
          split_mode: splitMode,
        })
        .eq('id', 1);
      if (error) throw error;
      setSavedMsg(t('settingsSavedMsg'));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <LoadingBar active={loading || refreshing || saving} />

      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1A1A]">{t('timetableSettingsTitle')}</h1>
        <p className="hidden sm:block text-xs text-[#5F5A54] mt-1">{t('timetableSettingsSub')}</p>
      </div>

      {savedMsg && (
        <div className="p-3 rounded-xl bg-[#E6F7EE] border border-[#00A450]/30 text-xs font-bold text-[#00A450] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-[#C62828] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {loading ? (
        <LoadingSpinner />
      ) : (
        <form onSubmit={handleSave} className="bg-white rounded-2xl border border-[#E6DDD2] p-5 space-y-5">
          {/* Working Days */}
          <div>
            <label className="block text-xs font-extrabold text-[#5F5A54] mb-2">{t('workingDaysLabel')}</label>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d) => {
                const active = workingDays.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => toggleDay(d.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C46339] text-white border-[#C46339]'
                        : 'bg-[#FAF7F2] text-[#5F5A54] border-[#E6DDD2] hover:border-[#C46339]/50'
                    }`}
                  >
                    {isRTL ? d.ar : d.en}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Times & Slot Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-extrabold text-[#5F5A54] mb-1">{t('dayStartLabel')}</label>
              <input
                type="time"
                value={dayStart}
                onChange={(e) => setDayStart(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-[#5F5A54] mb-1">{t('dayEndLabel')}</label>
              <input
                type="time"
                value={dayEnd}
                onChange={(e) => setDayEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-[#5F5A54] mb-1">{t('slotDurationLabel')}</label>
              <input
                type="number"
                min={30}
                max={240}
                step={15}
                value={slotDuration}
                onChange={(e) => setSlotDuration(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-[#5F5A54] mb-1">{t('maxDoctorDaysLabel')}</label>
              <input
                type="number"
                min={1}
                max={7}
                value={maxDoctorDays}
                onChange={(e) => setMaxDoctorDays(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
              />
            </div>
          </div>

          {/* Lab Split Mode */}
          <div>
            <label className="block text-xs font-extrabold text-[#5F5A54] mb-2">{t('splitModeLabel')}</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['separate_sections', 'in_slot'] as SplitMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSplitMode(mode)}
                  className={`text-start p-3.5 rounded-xl border transition-colors cursor-pointer ${
                    splitMode === mode
                      ? 'bg-[#FDF3E4] border-[#C46339] ring-1 ring-[#C46339]'
                      : 'bg-[#FAF7F2] border-[#E6DDD2] hover:border-[#C46339]/40'
                  }`}
                >
                  <div className="text-sm font-extrabold text-[#1A1A1A]">
                    {mode === 'separate_sections'
                      ? isRTL ? 'جلسات منفصلة (Separate Sections)' : 'Separate Sections'
                      : isRTL ? 'تقسيم داخل الفترة (In-Slot)' : 'In-Slot Split'}
                  </div>
                  <div className="text-xs text-[#5F5A54] mt-1">
                    {mode === 'separate_sections' ? t('splitModeSeparate') : t('splitModeInSlot')}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Break Windows */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-extrabold text-[#5F5A54]">{t('breaksLabel')}</label>
              <button
                type="button"
                onClick={addBreak}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#C46339] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('addBreakBtn')}
              </button>
            </div>
            <div className="space-y-2">
              {breaks.map((b, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <input
                    type="time"
                    value={b.start_time}
                    onChange={(e) => updateBreak(idx, { start_time: e.target.value })}
                    className="px-3 py-1.5 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                  <span className="text-xs font-bold text-[#5F5A54]">–</span>
                  <input
                    type="time"
                    value={b.end_time}
                    onChange={(e) => updateBreak(idx, { end_time: e.target.value })}
                    className="px-3 py-1.5 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                  <input
                    value={b.label ?? ''}
                    onChange={(e) => updateBreak(idx, { label: e.target.value })}
                    placeholder={isRTL ? 'الوصف' : 'Label'}
                    className="flex-1 min-w-[120px] px-3 py-1.5 rounded-xl border border-[#E6DDD2] text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => removeBreak(idx)}
                    className="p-1.5 rounded-lg text-[#C62828] hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Live Slot Preview */}
          <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E6DDD2]">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#5F5A54] mb-2">
              <Clock className="w-3.5 h-3.5 text-[#D08030]" />
              <span>
                {isRTL
                  ? `الفترات اليومية الناتجة (${previewSlots.length} فترات × ${workingDays.length} أيام = ${previewSlots.length * workingDays.length} فترة/أسبوع)`
                  : `Generated Daily Slots (${previewSlots.length} slots × ${workingDays.length} days = ${previewSlots.length * workingDays.length} slots/wk)`}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {previewSlots.map((s) => (
                <span
                  key={s.start_time}
                  dir="ltr"
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#E6DDD2] text-xs font-bold text-[#1A1A1A]"
                >
                  {s.start_time} – {s.end_time}
                </span>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-sm font-bold shadow-sm cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {t('saveChanges')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
