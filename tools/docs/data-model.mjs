// שלב 100: docs/DATA-MODEL.md נוצר מהמסד עצמו (אחרי שכל המודולים יצרו את הטבלאות שלהם). node tools/docs/data-model.mjs [--check]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const imp = (f) => import(path.join(root, "backend/src", f));
const { createApp } = await imp("app.js");
const { openDb } = await imp("db.js");
const { createMailer } = await imp("email.js");
const db = openDb(":memory:");
createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false });

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
const info = Object.fromEntries(tables.map((t) => [t, { cols: db.prepare(`PRAGMA table_info("${t}")`).all(), fks: db.prepare(`PRAGMA foreign_key_list("${t}")`).all() }]));
const edges = tables.flatMap((t) => info[t].fks.map((f) => ({ from: t, to: f.table, col: f.from, del: f.on_delete })));
// קבוצות לפי קידומת (התחילית שלפני הקו התחתון הראשון, או "ליבה")
const CORE = new Set(["users", "activities", "ratings", "runs", "audit_log", "settings", "versions", "activity_versions", "collections", "schedule", "feedback", "auth_sessions", "login_attempts"]);
const groupOf = (t) => (CORE.has(t) ? "ליבה" : (/^([a-z]+\d*)_/.exec(t)?.[1] ?? "אחר"));
const groups = {};
for (const t of tables) (groups[groupOf(t)] ||= []).push(t);
const degree = (t) => edges.filter((e) => e.from === t || e.to === t).length;
const mainTables = tables.filter((t) => degree(t) >= 2 || CORE.has(t)).slice(0, 40);
const set = new Set(mainTables);
let md = `# מודל הנתונים

נוצר אוטומטית מהמסד עצמו (\`node tools/docs/data-model.mjs\`), אחרי שכל המודולים יצרו את הטבלאות שלהם. **${tables.length} טבלאות, ${edges.length} קשרי מפתח זר.** כמעט כל טבלה שקשורה למשתמש נמחקת איתו (\`ON DELETE CASCADE\`).

## תרשים הקשרים המרכזיים

\`\`\`mermaid
erDiagram
`;
for (const e of edges.filter((e) => set.has(e.from) && set.has(e.to))) md += `  ${e.to} ||--o{ ${e.from} : "${e.col}"\n`;
md += "```\n\n## הטבלאות לפי תחום (הקידומת היא השלב שיצר אותן)\n\n";
for (const [g, ts] of Object.entries(groups).sort((a, b) => (a[0] === "ליבה" ? -1 : b[0] === "ליבה" ? 1 : a[0].localeCompare(b[0])))) {
  md += `### ${g} (${ts.length})\n\n`;
  for (const t of ts) {
    const cols = info[t].cols.map((c) => c.name + (c.pk ? "*" : "")).join(", ");
    const fks = info[t].fks.map((f) => `${f.from}→${f.table}`).join(", ");
    md += `- \`${t}\`: ${cols}${fks ? ` · קשרים: ${fks}` : ""}\n`;
  }
  md += "\n";
}
md += "`*` = מפתח ראשי.\n";
const out = path.join(root, "docs/DATA-MODEL.md");
if (process.argv.includes("--check")) {
  const same = fs.existsSync(out) && fs.readFileSync(out, "utf8") === md;
  console.log(same ? "docs/DATA-MODEL.md מעודכן" : "docs/DATA-MODEL.md לא מעודכן: node tools/docs/data-model.mjs");
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(out, md);
console.log(`נכתבו ${tables.length} טבלאות, ${edges.length} קשרים`);
process.exit(0);
