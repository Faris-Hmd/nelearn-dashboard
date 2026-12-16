export const WEEKDAYS = [
  { id: 0, en: 'Sunday', enShort: 'Sun', ar: 'الأحد', arShort: 'أحد' },
  { id: 1, en: 'Monday', enShort: 'Mon', ar: 'الإثنين', arShort: 'إثنين' },
  { id: 2, en: 'Tuesday', enShort: 'Tue', ar: 'الثلاثاء', arShort: 'ثلاثاء' },
  { id: 3, en: 'Wednesday', enShort: 'Wed', ar: 'الأربعاء', arShort: 'أربعاء' },
  { id: 4, en: 'Thursday', enShort: 'Thu', ar: 'الخميس', arShort: 'خميس' },
  { id: 5, en: 'Friday', enShort: 'Fri', ar: 'الجمعة', arShort: 'جمعة' },
  { id: 6, en: 'Saturday', enShort: 'Sat', ar: 'السبت', arShort: 'سبت' },
] as const;

export function getDayLabel(day: number, isRTL: boolean, short = false): string {
  const found = WEEKDAYS.find((d) => d.id === day);
  if (!found) return String(day);
  if (isRTL) return short ? found.arShort : found.ar;
  return short ? found.enShort : found.en;
}

export function trimTime(t: string): string {
  return t.length >= 5 ? t.slice(0, 5) : t;
}
