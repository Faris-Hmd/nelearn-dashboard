import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  GraduationCap,
  Loader2,
  RotateCcw,
  Search,
  UserMinus,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export type CohortMoveAction = 'advance' | 'repeat' | 'graduate';

interface EntryYearBucket {
  year: number;
  count: number;
}

interface CohortYearRow {
  department_id: number;
  semester: number;
  entry_year: number | null;
  student_count: number;
}

interface RepeatCandidate {
  student_id: string;
  full_name: string;
  department_id: number;
  entry_year: number;
}

interface MoveCohortModalProps {
  open: boolean;
  onClose: () => void;
  onMoved: (summary: {
    action: CohortMoveAction;
    movedStudents: number;
    repeatingStudents: number;
    fromSemester: number;
    toSemester: number | null;
    repeatSemester: number | null;
    entryYear: number | null;
  }) => Promise<void> | void;
  initialFromSemester: number;
  initialEntryYear?: number | null;
}

export const MoveCohortModal: React.FC<MoveCohortModalProps> = ({
  open,
  onClose,
  onMoved,
  initialFromSemester,
  initialEntryYear = null,
}) => {
  const { isRTL, t } = useAuth();
  const [fromSem, setFromSem] = useState(initialFromSemester);
  const [action, setAction] = useState<CohortMoveAction>(
    initialFromSemester === 10 ? 'graduate' : 'advance',
  );
  const [entryYear, setEntryYear] = useState<string>(initialEntryYear ? String(initialEntryYear) : 'all');
  const [allowMerge, setAllowMerge] = useState(false);

  // Optional repeating-year students picker (even semesters during advance/graduate)
  const [showRepeatPicker, setShowRepeatPicker] = useState(false);
  const [repeatQuery, setRepeatQuery] = useState('');
  const [repeatResults, setRepeatResults] = useState<RepeatCandidate[]>([]);
  const [repeatSearching, setRepeatSearching] = useState(false);
  const [selectedRepeats, setSelectedRepeats] = useState<RepeatCandidate[]>([]);

  const [loadingCounts, setLoadingCounts] = useState(false);
  const [allRows, setAllRows] = useState<CohortYearRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const isEvenSem = fromSem % 2 === 0;
  const toSem: number | null =
    action === 'graduate' ? null : action === 'repeat' ? fromSem - 1 : fromSem + 1;
  const repeatSem: number | null =
    isEvenSem && (action === 'advance' || action === 'graduate') ? fromSem - 1 : null;

  useEffect(() => {
    if (!open) return;
    setFromSem(initialFromSemester);
    setAction(initialFromSemester === 10 ? 'graduate' : 'advance');
    setEntryYear(initialEntryYear ? String(initialEntryYear) : 'all');
    setAllowMerge(false);
    setShowRepeatPicker(false);
    setRepeatQuery('');
    setRepeatResults([]);
    setSelectedRepeats([]);
    setErr(null);

    let cancelled = false;
    setLoadingCounts(true);
    void (async () => {
      try {
        const { data } = await supabase.rpc('get_cohort_entry_year_counts');
        if (!cancelled && data) {
          setAllRows(data as CohortYearRow[]);
        }
      } finally {
        if (!cancelled) setLoadingCounts(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, initialFromSemester, initialEntryYear]);

  // Enforce valid action whenever fromSem changes
  useEffect(() => {
    if (fromSem === 10 && action === 'advance') {
      setAction('graduate');
    } else if (fromSem !== 10 && action === 'graduate') {
      setAction('advance');
    } else if (fromSem % 2 !== 0 && action === 'repeat') {
      setAction('advance');
    }
    setAllowMerge(false);
    setSelectedRepeats([]);
    setRepeatQuery('');
    setRepeatResults([]);
    setShowRepeatPicker(false);
    setErr(null);
  }, [fromSem]);

  useEffect(() => {
    setAllowMerge(false);
    setErr(null);
    if (action === 'repeat') {
      setSelectedRepeats([]);
      setShowRepeatPicker(false);
    }
  }, [action, entryYear]);

  // Debounced search for repeating students inside fromSem
  useEffect(() => {
    if (!open || !showRepeatPicker || !repeatSem) return;
    const q = repeatQuery.trim();
    if (q.length < 2) {
      setRepeatResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRepeatSearching(true);
      void (async () => {
        try {
          const safeQ = q.replace(/[,()%]/g, ' ').trim();
          let query = supabase
            .from('students')
            .select('student_id, full_name, department_id, entry_year')
            .eq('semester', fromSem)
            .eq('status', 'active')
            .or(`full_name.ilike.%${safeQ}%,student_id.ilike.%${safeQ}%`)
            .order('student_id')
            .limit(12);
          if (entryYear !== 'all') {
            query = query.eq('entry_year', Number(entryYear));
          }
          const { data } = await query;
          if (!cancelled && data) {
            setRepeatResults(data as RepeatCandidate[]);
          }
        } finally {
          if (!cancelled) setRepeatSearching(false);
        }
      })();
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, showRepeatPicker, repeatQuery, fromSem, entryYear, repeatSem]);

  const activeSemesters = useMemo(() => {
    const counts = new Map<number, number>();
    for (const r of allRows) {
      if (r.student_count > 0) {
        counts.set(r.semester, (counts.get(r.semester) ?? 0) + r.student_count);
      }
    }
    return SEMESTERS.filter((s) => (counts.get(s) ?? 0) > 0).map((s) => ({
      semester: s,
      count: counts.get(s) ?? 0,
    }));
  }, [allRows]);

  useEffect(() => {
    if (loadingCounts || activeSemesters.length === 0) return;
    if (!activeSemesters.some((item) => item.semester === fromSem)) {
      setFromSem(activeSemesters[0].semester);
    }
  }, [loadingCounts, activeSemesters, fromSem]);

  const sourceBuckets = useMemo<EntryYearBucket[]>(() => {
    const m = new Map<number, number>();
    for (const r of allRows) {
      if (r.semester !== fromSem || r.student_count <= 0) continue;
      const y = r.entry_year ?? 0;
      m.set(y, (m.get(y) ?? 0) + r.student_count);
    }
    return Array.from(m.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year - a.year);
  }, [allRows, fromSem]);

  const targetBuckets = useMemo<EntryYearBucket[]>(() => {
    if (toSem === null) return [];
    const m = new Map<number, number>();
    for (const r of allRows) {
      if (r.semester !== toSem || r.student_count <= 0) continue;
      const y = r.entry_year ?? 0;
      m.set(y, (m.get(y) ?? 0) + r.student_count);
    }
    return Array.from(m.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => b.year - a.year);
  }, [allRows, toSem]);

  const isSingleEntryYear = sourceBuckets.length === 1;

  useEffect(() => {
    if (isSingleEntryYear) {
      const onlyYear = String(sourceBuckets[0].year);
      if (entryYear !== onlyYear) setEntryYear(onlyYear);
      return;
    }
    if (entryYear !== 'all' && !sourceBuckets.some((b) => String(b.year) === entryYear)) {
      setEntryYear('all');
    }
  }, [sourceBuckets, isSingleEntryYear, entryYear]);

  const totalSourceCount = useMemo(() => {
    if (entryYear === 'all') return sourceBuckets.reduce((s, b) => s + b.count, 0);
    return sourceBuckets.find((b) => String(b.year) === entryYear)?.count ?? 0;
  }, [sourceBuckets, entryYear]);

  const repeatingCount = repeatSem ? selectedRepeats.length : 0;
  const passingCount = Math.max(0, totalSourceCount - repeatingCount);

  const targetCount = useMemo(
    () => targetBuckets.reduce((s, b) => s + b.count, 0),
    [targetBuckets],
  );

  const hasCollision = toSem !== null && targetCount > 0 && passingCount > 0;
  const canSubmit =
    !busy &&
    !loadingCounts &&
    totalSourceCount > 0 &&
    (!hasCollision || allowMerge);

  if (!open) return null;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      const parsedYear = entryYear === 'all' ? null : Number(entryYear);
      const repeatIds = repeatSem && selectedRepeats.length > 0
        ? selectedRepeats.map((s) => s.student_id)
        : null;

      const { error } = await supabase.rpc('admin_advance_semester_cohort', {
        p_from_semester: fromSem,
        p_action: action,
        p_entry_year: parsedYear,
        p_repeat_student_ids: repeatIds,
        p_allow_merge: allowMerge,
        p_lab_capacity: 40,
      });
      if (error) throw error;

      await onMoved({
        action,
        movedStudents: passingCount,
        repeatingStudents: repeatingCount,
        fromSemester: fromSem,
        toSemester: toSem,
        repeatSemester: repeatingCount > 0 ? repeatSem : null,
        entryYear: parsedYear,
      });
      onClose();
    } catch (e2) {
      const rawMsg =
        e2 instanceof Error
          ? e2.message
          : typeof e2 === 'object' && e2 !== null && 'message' in e2 && typeof (e2 as { message: unknown }).message === 'string'
            ? (e2 as { message: string }).message
            : 'Failed to move semester';
      setErr(rawMsg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleConfirm}
        className="bg-white rounded-2xl border border-[#E6DDD2] w-full max-w-lg lg:max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 bg-[#1B1B1B] text-white border-b-[3px] border-[#D08030] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {action === 'graduate' ? (
              <GraduationCap className="w-4 h-4 text-[#D08030]" />
            ) : (
              <ArrowRightLeft className="w-4 h-4 text-[#D08030]" />
            )}
            <h3 className="font-extrabold text-base">
              {isRTL ? 'ترقية أو نقل الفصل (جميع الأقسام)' : 'Advance / Repeat Semester (All Departments)'}
            </h3>
          </div>
          <button type="button" disabled={busy} onClick={onClose} className="cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 lg:p-6 space-y-4 overflow-y-auto">
          {err && (
            <div className="rounded-xl bg-[#FDECEC] border border-[#C62828]/20 text-[#C62828] text-xs font-bold px-3 py-2.5">
              {err}
            </div>
          )}

          {/* Source Semester & Entry Year */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                {isRTL ? 'الفصل الحالي' : 'Current Semester'}
              </label>
              <select
                value={fromSem}
                onChange={(e) => setFromSem(Number(e.target.value))}
                disabled={loadingCounts || activeSemesters.length === 0}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-bold disabled:opacity-60"
              >
                {loadingCounts ? (
                  <option value={fromSem}>
                    {t('semesterLabel')} {fromSem}
                  </option>
                ) : activeSemesters.length === 0 ? (
                  <option value={fromSem}>
                    {isRTL ? 'لا توجد فصول تحتوي على طلاب' : 'No semesters with active students'}
                  </option>
                ) : (
                  activeSemesters.map(({ semester, count }) => (
                    <option key={semester} value={semester}>
                      {t('semesterLabel')} {semester} ({count} {isRTL ? 'طالب' : 'students'})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#5F5A54] mb-1">
                {isRTL ? 'سنة الدخول (لفصل الدفعات المدمجة)' : 'Entry Year (for separating merged batches)'}
              </label>
              <select
                value={isSingleEntryYear ? String(sourceBuckets[0].year) : entryYear}
                onChange={(e) => setEntryYear(e.target.value)}
                disabled={loadingCounts || sourceBuckets.length <= 1}
                className="w-full px-3 py-2 rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/60 text-sm font-bold disabled:opacity-60"
              >
                {!isSingleEntryYear && (
                  <option value="all">
                    {isRTL
                      ? `جميع سنوات الدخول (${sourceBuckets.reduce((s, b) => s + b.count, 0)} طالب)`
                      : `All entry years (${sourceBuckets.reduce((s, b) => s + b.count, 0)} students)`}
                  </option>
                )}
                {sourceBuckets.map((b) => (
                  <option key={b.year} value={String(b.year)}>
                    {b.year} ({b.count} {isRTL ? 'طالب' : 'students'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Strictly constrained Action: +1 forward (or graduate for Sem 10), or -1 repeat on even sems */}
          <div>
            <label className="block text-xs font-bold text-[#5F5A54] mb-1.5">
              {isRTL ? 'الإجراء المسموح' : 'Allowed Action'}
            </label>
            {isEvenSem ? (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAction(fromSem === 10 ? 'graduate' : 'advance')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors ${
                    action === 'advance' || action === 'graduate'
                      ? 'bg-[#C46339] text-white border-[#C46339]'
                      : 'bg-[#FAF7F2]/60 text-[#1A1A1A] border-[#E6DDD2] hover:border-[#D08030]'
                  }`}
                >
                  {fromSem === 10 ? (
                    <>
                      <GraduationCap className="w-4 h-4 shrink-0" />
                      <span>{isRTL ? 'تخريج الدفعة' : 'Graduate Cohort'}</span>
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="w-4 h-4 shrink-0" />
                      <span>
                        {isRTL ? `ترقية إلى الفصل ${fromSem + 1}` : `Advance → Sem ${fromSem + 1}`}
                      </span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setAction('repeat')}
                  className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors ${
                    action === 'repeat'
                      ? 'bg-[#1B1B1B] text-white border-[#1B1B1B]'
                      : 'bg-[#FAF7F2]/60 text-[#1A1A1A] border-[#E6DDD2] hover:border-[#D08030]'
                  }`}
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>
                    {isRTL ? `إعادة السنة → الفصل ${fromSem - 1}` : `Repeat Year → Sem ${fromSem - 1}`}
                  </span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#F6ECE4] border border-[#C46339]/25 text-xs font-extrabold text-[#C46339]">
                <ArrowRightLeft className="w-4 h-4 shrink-0" />
                <span>
                  {isRTL
                    ? `التقدم فصل واحد فقط: الفصل ${fromSem} ← الفصل ${fromSem + 1}`
                    : `One semester forward: Semester ${fromSem} → Semester ${fromSem + 1}`}
                </span>
              </div>
            )}
          </div>

          {/* Optional Repeating-Year Students Picker (End of Year: Even Semesters) */}
          {repeatSem !== null && totalSourceCount > 0 && (
            <div className="rounded-xl border border-[#E6DDD2] bg-[#FAF7F2]/40 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#1A1A1A]">
                  <UserMinus className="w-3.5 h-3.5 text-[#D08030]" />
                  {isRTL
                    ? `طلاب إعادة السنة (→ الفصل ${repeatSem})`
                    : `Repeating-Year Students (→ Sem ${repeatSem})`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowRepeatPicker((prev) => !prev)}
                  className="text-[11px] font-extrabold text-[#C46339] hover:underline cursor-pointer"
                >
                  {showRepeatPicker
                    ? isRTL ? 'إخفاء البحث' : 'Hide search'
                    : isRTL ? '+ تحديد طلاب راسبين' : '+ Select repeating students'}
                </button>
              </div>

              {selectedRepeats.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedRepeats.map((st) => (
                    <span
                      key={st.student_id}
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF4E0] text-[#8D5500] border border-[#D08030]/30"
                    >
                      <span>{st.full_name}</span>
                      <span className="opacity-70" dir="ltr">({st.student_id})</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedRepeats((prev) => prev.filter((x) => x.student_id !== st.student_id))
                        }
                        className="hover:text-[#C62828] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {showRepeatPicker && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#5F5A54] absolute top-1/2 -translate-y-1/2 start-2.5" />
                    <input
                      type="text"
                      value={repeatQuery}
                      onChange={(e) => setRepeatQuery(e.target.value)}
                      placeholder={
                        isRTL
                          ? 'ابحث بالاسم أو الرقم الجامعي لإضافته لإعادة السنة...'
                          : 'Search by name or student ID to mark as repeating...'
                      }
                      className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-[#E6DDD2] bg-white text-xs"
                    />
                    {repeatSearching && (
                      <Loader2 className="w-3.5 h-3.5 text-[#C46339] animate-spin absolute top-1/2 -translate-y-1/2 end-2.5" />
                    )}
                  </div>

                  {repeatResults.length > 0 && (
                    <div className="max-h-36 overflow-y-auto divide-y divide-[#E6DDD2] rounded-lg border border-[#E6DDD2] bg-white">
                      {repeatResults.map((st) => {
                        const already = selectedRepeats.some((x) => x.student_id === st.student_id);
                        return (
                          <button
                            key={st.student_id}
                            type="button"
                            disabled={already}
                            onClick={() => setSelectedRepeats((prev) => [...prev, st])}
                            className="w-full px-2.5 py-1.5 text-start flex items-center justify-between gap-2 text-xs hover:bg-[#FAF7F2] disabled:opacity-50 cursor-pointer"
                          >
                            <span className="font-bold text-[#1A1A1A] truncate">{st.full_name}</span>
                            <span className="text-[11px] font-semibold text-[#5F5A54] shrink-0" dir="ltr">
                              {st.student_id}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Summary */}
          <div className="rounded-xl bg-[#FAF7F2] border border-[#E6DDD2] p-3 text-xs space-y-1">
            {loadingCounts ? (
              <div className="flex items-center gap-2 text-[#5F5A54] font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t('loadingData')}
              </div>
            ) : totalSourceCount === 0 ? (
              <p className="font-bold text-[#C62828]">
                {isRTL
                  ? `لا يوجد طلاب نشطون في الفصل ${fromSem}.`
                  : `No active students found in Semester ${fromSem}.`}
              </p>
            ) : (
              <>
                {passingCount > 0 && (
                  <p className="font-bold text-[#1A1A1A]">
                    {action === 'graduate'
                      ? isRTL
                        ? `سيتم تخريج ${passingCount} طالب من الفصل 10 (حفظهم كخريجين وإفراغ الفصل 10).`
                        : `Graduating ${passingCount} students from Semester 10 (archived as graduated).`
                      : isRTL
                        ? `سيتم نقل ${passingCount} طالب من الفصل ${fromSem} إلى الفصل ${toSem}`
                        : `Moving ${passingCount} students from Semester ${fromSem} to Semester ${toSem}`}
                    {entryYear !== 'all' ? (isRTL ? ` (دفعة ${entryYear})` : ` (${entryYear} intake)`) : ''}
                  </p>
                )}
                {repeatingCount > 0 && repeatSem !== null && (
                  <p className="font-bold text-[#8D5500]">
                    {isRTL
                      ? `سيتم إرجاع ${repeatingCount} طالب (إعادة السنة) إلى الفصل ${repeatSem}.`
                      : `${repeatingCount} repeating student(s) will move back to Semester ${repeatSem}.`}
                  </p>
                )}
                <p className="text-[#5F5A54] font-medium">
                  {isRTL
                    ? 'يتم التنفيذ على جميع أقسام الفصل معاً وإعادة مزامنة مجموعات المعامل تلقائياً.'
                    : 'Applies across all departments together and re-syncs lab subgroups automatically.'}
                </p>
              </>
            )}
          </div>

          {/* Collision Guard */}
          {hasCollision && !loadingCounts && toSem !== null && (
            <div className="rounded-xl bg-[#FFF4E0] border border-[#D08030]/40 p-3 space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#D08030] shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-extrabold text-[#8D5500]">
                    {isRTL ? 'تنبيه: الفصل المستهدف يحتوي على طلاب بالفعل!' : 'Collision Warning: Target semester is occupied!'}
                  </p>
                  <p className="text-[#5F5A54] font-semibold leading-relaxed">
                    {isRTL
                      ? `يوجد حالياً ${targetCount} طالب في الفصل ${toSem} (${targetBuckets.map((b) => `${b.year}: ${b.count}`).join('، ')}). الدمج سيجمع الدفعتين بإجمالي ${targetCount + passingCount} طالب.`
                      : `Semester ${toSem} currently has ${targetCount} students (${targetBuckets.map((b) => `${b.year}: ${b.count}`).join(', ')}). Merging will combine them into ${targetCount + passingCount} students.`}
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-extrabold text-[#8D5500] cursor-pointer pt-1 border-t border-[#D08030]/20">
                <input
                  type="checkbox"
                  checked={allowMerge}
                  onChange={(e) => setAllowMerge(e.target.checked)}
                  className="rounded accent-[#D08030]"
                />
                <span>
                  {isRTL
                    ? `السماح بدمج الدفعتين في الفصل ${toSem}`
                    : `Allow merging both cohorts into Semester ${toSem}`}
                </span>
              </label>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#E6DDD2] text-xs font-bold text-[#5F5A54] hover:bg-[#FAF7F2] cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#C46339] hover:bg-[#b0552f] disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : action === 'graduate' ? (
                <GraduationCap className="w-3.5 h-3.5" />
              ) : (
                <ArrowRightLeft className="w-3.5 h-3.5" />
              )}
              {action === 'graduate'
                ? isRTL ? 'تأكيد التخريج' : 'Confirm Graduation'
                : hasCollision
                  ? isRTL ? 'تأكيد الدمج والنقل' : 'Confirm Merge & Move'
                  : isRTL ? 'تأكيد النقل' : 'Confirm Move'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
