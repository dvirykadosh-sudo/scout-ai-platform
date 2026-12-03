// יוצר docs/STAGES.md: טבלת כל השלבים עם קישור לפרטים ב-STAGES-LOG.md. node tools/docs/stages.mjs [--check]
import fs from "node:fs";
const log = fs.readFileSync("docs/STAGES-LOG.md", "utf8").split("\n");
const rows = new Map();
for (const l of log) {
  const m = /^#{2,3} שלב (\d+)([א-ת]?)\s*[–:-]\s*(.+)$/.exec(l.trim());
  if (!m) continue;
  const n = Number(m[1]);
  if (rows.has(n)) continue;
  rows.set(n, m[3].replace(/\s*\(רעיונות.*$/, "").trim());
}
const out = ["# כל השלבים במבט אחד", "", "נוצר אוטומטית מ-[`STAGES-LOG.md`](STAGES-LOG.md) (`node tools/docs/stages.mjs`). הפירוט המלא של כל שלב נמצא שם, לפי מספר השלב.", "", "| שלב | נושא |", "|---|---|"];
for (const [n, t] of [...rows].sort((a, b) => a[0] - b[0])) out.push(`| ${n} | ${t.replace(/\|/g, "/")} |`);
out.push("", `סה"כ ${rows.size} שלבים מתועדים בכותרות. שלבים ללא כותרת נפרדת (1 עד 48) מתועדים בסעיפי היומן הראשונים.`, "");
const text = out.join("\n");
if (process.argv.includes("--check")) {
  if (!fs.existsSync("docs/STAGES.md") || fs.readFileSync("docs/STAGES.md", "utf8") !== text) { console.error("docs/STAGES.md לא מעודכן"); process.exit(1); }
} else fs.writeFileSync("docs/STAGES.md", text);
console.log("stages:", rows.size);
