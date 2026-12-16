import React, { useEffect, useState } from 'react';
import { CalendarCheck2, Loader2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { DelayedConfirmButton } from './DelayedConfirmButton';

export interface RolloverResult {
  term_label: string | null;
  graduated_students: number;
  advanced_students: number;
  repeating_students: number;
  cohorts_synced: number;
  archived_homeworks: number;
  archived_timetables: number;
  unpublished_chapters: number;
  cleared_calendar_events: number;
}

interface RolloverModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (res: RolloverResult) => void;
}

export const RolloverModal: React.FC<RolloverModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const { isRTL, t } = useAuth();
  const [termLabel, setTermLabel] = useState('');
  const [unpublishChapters, setUnpublishChapters] = useState(false);

  const [countsBySem, setCountsBySem] = useState<Map<number, number>>(new Map());
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    setLoadingPreview(true);
    void (async () => {
      try {
        const { data } = await supabase
          .from('cohorts')
          .select('semester, student_count')
          .gt('student_count', 0);
        const m = new Map<number, number>();
        for (const row of (data ?? []) as Array<{ semester: number; student_count: number }>) {
          m.set(row.semester, (m.get(row.semester) ?? 0) + (row.student_count ?? 0));
        }
        setCountsBySem(m);
      } finally {
        setLoadingPreview(false);
      }
    })();
  }, [open]);

  if (!open) return null;

  const activeSemesters = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].filter(
    (s) => (countsBySem.get(s) ?? 0) > 0,
  );
  const totalStudents = Array.from(countsBySem.values()).reduce((sum, n) => sum + n, 0);

  async function handleRunRollover() {
    setErr(null);
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_academic_rollover', {
        p_term_label: termLabel.trim() || null,
        p_repeat_student_ids: null,
        p_archive_homeworks: true,
        p_archive_timetable: false,
        p_unpublish_chapters: unpublishChapters,
        p_clear_old_calendar: true,
        p_lab_capacity: 40,
      });
      if (error) throw error;
      onSuccess(data as RolloverResult);
      onClose();
    } catch (e2) {
      const msg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2
            ? String((e2 as { message: unknown }).message)
            : 'Rollover failed';
      setErr(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarCheck2 className="w-4 h-4 text-[#E59F52]" />
            <h3 className="font-extrabold text-base">
              {isRTL ? 'الترحيل الشامل للفصل الدراسي' : 'Academic Term Rollover'}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {err && (
            <div className="rounded-xl bg-[#FDECEC] text-[#C62828] text-xs font-bold px-3.5 py-2.5">
              {err}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1">
              {isRTL ? 'اسم / وسم الفصل المنتهي (اختياري للأرشفة)' : 'Closing Term Label (optional for archive)'}
            </label>
            <input
              type="text"
              dir="ltr"
              value={termLabel}
              onChange={(e) => setTermLabel(e.target.value)}
              placeholder="2025-2026 S1"
              className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] text-sm"
            />
          </div>

          <div className="pt-3 border-t border-[#E6DDD2] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#5F5A54]">
                {isRTL ? 'معاينة الترحيل (من الفصل 10 إلى 1)' : 'Rollover Preview (Sem 10 down to 1)'}
              </span>
              <span className="text-xs font-extrabold text-[#1A1A1A]">
                {totalStudents} {isRTL ? 'طالب نشط' : 'active students'}
              </span>
            </div>

            {loadingPreview ? (
              <div className="py-4 flex items-center justify-center text-xs text-[#5F5A54] gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t('loadingData')}</span>
              </div>
            ) : activeSemesters.length === 0 ? (
              <p className="text-xs text-[#5F5A54]">
                {isRTL ? 'لا يوجد طلاب نشطون حالياً.' : 'No active students found.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {activeSemesters.map((sem) => {
                  const cnt = countsBySem.get(sem) ?? 0;
                  return (
                    <div
                      key={sem}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#FAF7F2] border border-[#E6DDD2]"
                    >
                      <span className="font-bold text-[#1A1A1A]">
                        {sem === 10
                          ? isRTL
                            ? 'ف10 ← تخرج'
                            : 'S10 → Grad'
                          : isRTL
                            ? `ف${sem} ← ف${sem + 1}`
                            : `S${sem} → S${sem + 1}`}
                      </span>
                      <span className="font-extrabold text-[#C46339] tabular-nums">{cnt}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#E6DDD2] space-y-2">
            <label className="flex items-center gap-2.5 text-xs font-bold text-[#1A1A1A] cursor-pointer">
              <input
                type="checkbox"
                checked={unpublishChapters}
                onChange={(e) => setUnpublishChapters(e.target.checked)}
                className="accent-[#C46339] w-4 h-4"
              />
              <span>
                {isRTL
                  ? 'إعادة فصول المقررات إلى مسودة (لإعادة نشرها تدريجياً)'
                  : 'Reset published course chapters to draft'}
              </span>
            </label>
            <p className="text-[11px] text-[#5F5A54]">
              {isRTL
                ? 'سيتم تلقائياً إغلاق وأرشفة واجبات الفصل الحالي وحذف أحداث التقويم السابقة، مع الإبقاء على الجدول الدراسي الحالي.'
                : 'Automatically archives current homeworks and clears past calendar events while keeping the current timetable.'}
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#FAF7F2] border-t border-[#E6DDD2] flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E6DDD2] bg-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <DelayedConfirmButton
            delaySeconds={4}
            busy={busy}
            disabled={loadingPreview || totalStudents === 0}
            onClick={() => void handleRunRollover()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] text-white text-xs font-extrabold cursor-pointer"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CalendarCheck2 className="w-3.5 h-3.5" />
            )}
            {busy
              ? isRTL
                ? 'جاري الترحيل...'
                : 'Rolling over...'
              : isRTL
                ? 'تنفيذ الترحيل الشامل'
                : 'Confirm Rollover'}
          </DelayedConfirmButton>
        </div>
      </div>
    </div>
  );
};
