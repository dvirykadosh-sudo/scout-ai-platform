// שלב 142: ניסוח משך בעברית ("45 דקות", "שעה", "שעתיים ו-15 דקות"). משמש את הערכות ואת תכנון החודש.
export function hoursText(min: number): string {
  if (min < 90) return `${min} דקות`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  return m ? `${hours} ו-${m} דקות` : hours;
}

/** "הוזז בשבוע", "הוזז בשבועיים", "הוזז ב-3 שבועות": כמה זזה תאריך מפגש בגלל חג או חסימה. */
export function shiftText(days: number): string {
  const w = Math.max(1, Math.round(days / 7));
  return w === 1 ? "הוזז בשבוע" : w === 2 ? "הוזז בשבועיים" : `הוזז ב-${w} שבועות`;
}
