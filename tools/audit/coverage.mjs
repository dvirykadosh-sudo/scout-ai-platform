// שלב 135: מפת כיסוי של מאגר הפעולות המוכנות. מדפיסה איפה יש חללים (סוג x שכבה, חגים, נושאים, משך, שטח).
// הרצה: node tools/audit/coverage.mjs [--json]
import { LIBRARY, EXTRA } from "../../backend/src/library/index.js";
import { KINDS } from "../../backend/src/kinds.js";

export const ALL = [...LIBRARY, ...EXTRA];
export const GRADES = ["ג'", "ד'", "ה'", "ו'", "ז'", "ח'", "ט'", "י'", "יא'", "יב'"];
export const gradeOf = (a) => (/כיתה\s+(\S+)\s+-/.exec(a.ageGroup) || [])[1] || "";

export function coverage(list = ALL) {
  const kinds = Object.keys(KINDS);
  const grid = Object.fromEntries(kinds.map((k) => [k, Object.fromEntries(GRADES.map((g) => [g, 0]))]));
  const tags = {};
  const dur = { "עד 30": 0, "31-45": 0, "46-60": 0, "61-90": 0, "91+": 0 };
  let outdoor = 0;
  for (const a of list) {
    const g = gradeOf(a);
    if (grid[a.kind] && g in grid[a.kind]) grid[a.kind][g] += 1;
    for (const t of a.tags || []) tags[t] = (tags[t] || 0) + 1;
    const d = a.durationMin;
    dur[d <= 30 ? "עד 30" : d <= 45 ? "31-45" : d <= 60 ? "46-60" : d <= 90 ? "61-90" : "91+"] += 1;
    if ((a.tags || []).includes("שטח") || a.kind === "field") outdoor += 1;
  }
  const perGrade = Object.fromEntries(GRADES.map((g) => [g, list.filter((a) => gradeOf(a) === g).length]));
  return { total: list.length, grid, perGrade, tags, dur, outdoor };
}

if (process.argv[1] && process.argv[1].endsWith("coverage.mjs")) {
  const c = coverage();
  if (process.argv.includes("--json")) console.log(JSON.stringify(c, null, 1));
  else {
    console.log(`סה"כ ${c.total} פעולות, בשטח ${c.outdoor}`);
    console.log("\nסוג x שכבה:");
    console.log("kind".padEnd(9) + GRADES.map((g) => g.padStart(4)).join(""));
    for (const [k, row] of Object.entries(c.grid)) console.log(k.padEnd(9) + GRADES.map((g) => String(row[g]).padStart(4)).join(""));
    console.log("\nלפי שכבה:", JSON.stringify(c.perGrade));
    console.log("משך:", JSON.stringify(c.dur));
    const top = Object.entries(c.tags).sort((a, b) => b[1] - a[1]);
    console.log("\nתגיות (" + top.length + "):", top.map(([t, n]) => `${t}:${n}`).join(" "));
  }
}
