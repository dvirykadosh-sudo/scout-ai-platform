// שלב 135: מפת כיסוי של מאגר הפעולות המוכנות. מדפיסה איפה יש חללים (סוג x שכבה, חגים, נושאים, משך, שטח).
// הרצה: node tools/audit/coverage.mjs [--json]
// שלב 144: הפונקציה עצמה עברה ל-backend/src/content-coverage.js, כי גם לוח בריאות התוכן באדמין מחשב אותה על המאגר החי.
import { LIBRARY, EXTRA } from "../../backend/src/library/index.js";
import { coverage as coverageOf, gradeOf, GRADES } from "../../backend/src/content-coverage.js";

export { gradeOf, GRADES };
export const ALL = [...LIBRARY, ...EXTRA];
export const coverage = (list = ALL) => coverageOf(list);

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
