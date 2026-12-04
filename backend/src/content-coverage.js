// שלב 135 (הועבר לכאן בשלב 144): מפת כיסוי של רשימת פעולות. סוג x שכבה, משך, תגיות ופעולות בשטח.
// משמשת את הסריקה tools/audit/coverage.mjs, את הבדיקות של שלבי 135 עד 138 ואת לוח בריאות התוכן באדמין (content-health.js).
import { KINDS } from "./kinds.js";
import { GRADES } from "./shared/constants.js";

export { GRADES };

/** הכיתה של פעולה, כמו "ז'" (מתוך "כיתה ז' - מעורב"). ריק כשאין. */
export const gradeOf = (a) => (/כיתה\s+(\S+)\s+-/.exec(a.ageGroup) || [])[1] || "";

const durBucket = (d) => (d <= 30 ? "עד 30" : d <= 45 ? "31-45" : d <= 60 ? "46-60" : d <= 90 ? "61-90" : "91+");

/**
 * @param {{kind?: string|null, ageGroup: string, durationMin: number, tags?: string[]}[]} list
 * @returns {{total: number, grid: Record<string, Record<string, number>>, perGrade: Record<string, number>, tags: Record<string, number>, dur: Record<string, number>, outdoor: number}}
 */
export function coverage(list) {
  const kinds = Object.keys(KINDS);
  const grid = Object.fromEntries(kinds.map((k) => [k, Object.fromEntries(GRADES.map((g) => [g, 0]))]));
  const tags = {};
  const dur = { "עד 30": 0, "31-45": 0, "46-60": 0, "61-90": 0, "91+": 0 };
  let outdoor = 0;
  for (const a of list) {
    const g = gradeOf(a);
    if (grid[a.kind] && g in grid[a.kind]) grid[a.kind][g] += 1;
    for (const t of a.tags || []) tags[t] = (tags[t] || 0) + 1;
    dur[durBucket(a.durationMin)] += 1;
    if ((a.tags || []).includes("שטח") || a.kind === "field") outdoor += 1;
  }
  const perGrade = Object.fromEntries(GRADES.map((g) => [g, list.filter((a) => gradeOf(a) === g).length]));
  return { total: list.length, grid, perGrade, tags, dur, outdoor };
}
