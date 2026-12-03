// שלב 100: יוצר את docs/ENV.md (משתני סביבה) מהקוד עצמו, ומתיאורים ב-tools/docs/env-notes.json ובהערות של backend/.env.example.
// node tools/docs/env-table.mjs          כותב את הקובץ
// node tools/docs/env-table.mjs --check  נכשל אם יש משתנה בקוד בלי תיאור, או אם הקובץ לא מעודכן
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
const files = [...walk(path.join(root, "backend/src")), ...walk(path.join(root, "backend/scripts")), path.join(root, "run.mjs")].filter((f) => /\.(m?js)$/.test(f));
const found = new Map(); // name -> {defaults:Set, files:Set}
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/(?:process\.env|\benv)\.([A-Z][A-Z0-9_]{2,})(?:\s*(?:\|\||\?\?)\s*("[^"]*"|'[^']*'|`[^`]*`|[\w.-]+))?/g)) {
    const e = found.get(m[1]) ?? { defaults: new Set(), files: new Set() };
    if (m[2] && !/^(process|env|config)\b/.test(m[2])) e.defaults.add(m[2].replace(/^["'`]|["'`]$/g, ""));
    e.files.add(path.relative(root, f));
    found.set(m[1], e);
  }
}
const notes = JSON.parse(fs.readFileSync(path.join(root, "tools/docs/env-notes.json"), "utf8"));
const example = fs.readFileSync(path.join(root, "backend/.env.example"), "utf8").split("\n");
const fromExample = {};
example.forEach((l, i) => {
  const m = /^#?\s*([A-Z][A-Z0-9_]{2,})=/.exec(l);
  if (m && i > 0 && example[i - 1].startsWith("#") && !/^#\s*[A-Z][A-Z0-9_]{2,}=/.test(example[i - 1])) fromExample[m[1]] = example[i - 1].replace(/^#\s*/, "").slice(0, 160);
});
const SECRET = /(SECRET|TOKEN|PASSWORD|API_KEY|_KEY$|^BACKUP_KEY|SMS_WEBHOOK|SIGNUP_CODE)/;
const rows = [...found.keys()].sort().map((k) => {
  const n = notes[k] ?? {};
  const def = n.default ?? ([...found.get(k).defaults][0] ?? "");
  return { k, desc: n.desc ?? fromExample[k] ?? "", def, secret: n.secret ?? SECRET.test(k) };
});
const missing = rows.filter((r) => !r.desc).map((r) => r.k);
let md = `# משתני סביבה

נוצר אוטומטית מהקוד (\`node tools/docs/env-table.mjs\`). **סודי** = ערך שאסור להעלות ל-GitHub, לשלוח בצ'אט או לרשום בלוג. מגדירים ב-Render ← Environment, או בקובץ \`backend/.env\` מקומית (ראו \`backend/.env.example\`).

| שם | תפקיד | ברירת מחדל | סודי |
|---|---|---|---|
`;
for (const r of rows) md += `| \`${r.k}\` | ${(r.desc || "—").replace(/\|/g, "\\|")} | ${r.def ? "`" + String(r.def).replace(/\|/g, "\\|") + "`" : "—"} | ${r.secret ? "**כן**" : "לא"} |\n`;
md += `\nסה"כ ${rows.length} משתנים. אין חובה להגדיר כמעט אף אחד מהם: חובה רק \`JWT_SECRET\` ו-\`ADMIN_PASSWORD\` בפרודקשן (וסיסמה חזקה), ובתוכנית חינמית של Render גם \`DATA_REPO\`, \`DATA_TOKEN\` ו-\`BACKUP_KEY\`.\n`;
const out = path.join(root, "docs/ENV.md");
if (process.argv.includes("--check")) {
  if (missing.length) (console.error("חסר תיאור ב-tools/docs/env-notes.json:", missing.join(", ")), process.exit(1));
  if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== md) (console.error("docs/ENV.md לא מעודכן: node tools/docs/env-table.mjs"), process.exit(1));
  console.log("docs/ENV.md מעודכן,", rows.length, "משתנים");
} else {
  fs.writeFileSync(out, md);
  console.log("נכתבו", rows.length, "משתנים;", missing.length ? "חסר תיאור: " + missing.join(", ") : "הכול מתואר");
}
