// יוצר docs/STAGES.md: טבלת כל השלבים עם קישור לפרטים ב-STAGES-LOG.md. node tools/docs/stages.mjs [--check]
import fs from "node:fs";
const log = fs.readFileSync("docs/STAGES-LOG.md", "utf8").split("\n");
// כותרות שלב ביומן, בשני הסגנונות שהיו בו:
//   "## שלב 91: נושא", "## שלב 117 - נושא" ו"## שלבים 120-122 - נושא" (טווח של שלבים שתועדו יחד);
//   "## 126 - נושא" (מאז שלב 126). בלי המילה "שלב" רק כותרת ברמה 2 נחשבת, כדי שתת-כותרת כמו "### 3 - ..." בתוך שלב לא תיכנס לטבלה.
const WITH_WORD = /^#{2,3} שלב(?:ים)? (\d+)(?:-(\d+))?([א-ת]?)\s*[–:-]\s*(.+)$/;
const BARE = /^## (\d+)\s*[–:-]\s*(.+)$/;
const rows = new Map(); // מפתח: מספר השלב הראשון, ערך: { to, title }
for (const l of log) {
  const line = l.trim();
  const w = WITH_WORD.exec(line);
  const b = w ? null : BARE.exec(line);
  if (!w && !b) continue;
  const n = Number((w || b)[1]);
  if (rows.has(n)) continue;
  const to = w && w[2] ? Number(w[2]) : n;
  const title = (w ? w[4] : b[2]).replace(/\s*\(רעיונות.*$/, "").trim();
  rows.set(n, { to, title });
}
const out = ["# כל השלבים במבט אחד", "", "נוצר אוטומטית מ-[`STAGES-LOG.md`](STAGES-LOG.md) (`node tools/docs/stages.mjs`). הפירוט המלא של כל שלב נמצא שם, לפי מספר השלב.", "", "| שלב | נושא |", "|---|---|"];
let total = 0;
for (const [n, r] of [...rows].sort((a, b) => a[0] - b[0])) {
  total += r.to - n + 1;
  out.push(`| ${r.to > n ? `${n}–${r.to}` : n} | ${r.title.replace(/\|/g, "/")} |`);
}
out.push("", `סה"כ ${total} שלבים מתועדים בכותרות. שלבים ללא כותרת נפרדת: 1 עד 48 (מתועדים בסעיפי היומן הראשונים) ו-60 (אין לו כותרת ביומן).`, "");
const text = out.join("\n");
if (process.argv.includes("--check")) {
  if (!fs.existsSync("docs/STAGES.md") || fs.readFileSync("docs/STAGES.md", "utf8") !== text) { console.error("docs/STAGES.md לא מעודכן"); process.exit(1); }
} else fs.writeFileSync("docs/STAGES.md", text);
console.log("stages:", total);
