// שלב 146: פרופיל של מסלולי המשתמש האמיתיים. מרים את האפליקציה בתוך התהליך על הספרייה המלאה ונתונים מוגדלים,
// וקורא לכל מסלול ברצף (לא במקביל, כדי שהזמן יהיה של המסלול עצמו ולא של התור). לכל מסלול נמדדים:
//   • קריאה ראשונה (קרה: מטמונים ריקים) וקריאות חמות (p50, p95),
//   • כמה הצהרות מסד רצו בבקשה (גבוה = חשד ל-N+1) וכמה מהזמן הן לקחו,
//   • כמה KB חזרו.
// שימוש: node scripts/profile146.mjs [label] [--scale=0.2] [--n=15]  → docs/bench/<label>.json וטבלה במסוף.
// ברירת המחדל (scale 0.2) היא כ-530 פעולות, פי שניים מהספרייה האמיתית; scale 1 הוא עומס מוגזם של כ-1,700 פעולות.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { grow } from "./bench-data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const label = process.argv.slice(2).find((a) => !a.startsWith("--")) || "profile";
const scale = Number(arg("scale", 0.2));
const N = Number(arg("n", 15));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scout-profile-"));
process.env.NODE_ENV = "test"; // בלי הגבלות קצב
process.env.DB_PATH = path.join(dir, "profile.db");
process.env.SIGNUP_CODE = "bench-code";
process.env.BACKUP_DIR = path.join(dir, "backups");
process.env.BENCH = "1";

const { createApp } = await import("../src/app.js");
const { openDb } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { ensureAdmin } = await import("../src/auth.js");
const { createMailer } = await import("../src/email.js");
const { instrumentDb } = await import("../src/perf88.js");

const db = openDb(process.env.DB_PATH);
seedIfEmpty(db);
ensureLibrary(db);
ensureAdmin(db);
grow(db, scale);
db.exec("ANALYZE");
const perf = instrumentDb(db);
const server = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false }).listen(0);
const base = `http://localhost:${server.address().port}`;
const J = { "content-type": "application/json" };
const admin = (await (await fetch(base + "/api/auth/login", { method: "POST", headers: J, body: JSON.stringify({ username: "admin", password: "admin123" }) })).json()).token;

const libId = db.prepare("SELECT id FROM activities WHERE is_seed = 1 ORDER BY id LIMIT 1 OFFSET 20").get().id;
const enc = encodeURIComponent;
const WORDS = ["מדורה", "משחק", "אחריות", "הכרות", "כיתה ז", "פעולה על אחריות לכיתה ז", "שיתוף פעולה", "ניווט", "ערבי שבט", "גשם", "קבוצה"];
const today = new Date().toISOString().slice(0, 10);

// כל רשומה: [שם, מסלול או מערך מסלולים שונים (לקריאות קרות של חיפוש), {cold: true} = כל קריאה במערך היא קרה]
const FLOWS = [
  ["ספרייה: עמוד ראשון", `/api/activities?page=1&pageSize=6`],
  ["ספרייה: עמוד ראשון, 12", `/api/activities?page=1&pageSize=12`],
  ["בית: הכי מדורגות", `/api/activities?sort=rating&pageSize=4&fields=summary`],
  ["ספרייה: חיפוש (שאילתות שונות)", WORDS.map((w) => `/api/activities?q=${enc(w)}&page=1`), true],
  ["ספרייה: חיפוש רחב", `/api/activities?q=${enc("משחק")}&wide=1&page=1`],
  ["ספרייה: חיפוש + כיתה", `/api/activities?q=${enc("משחק")}&age=${enc("כיתה ז' - מעורב")}&page=1`],
  ["ספרייה: מיון נבדקו בשטח", `/api/activities?sort=field&page=1`],
  ["ספרייה: סינון נבדקו בשטח", `/api/activities?field=1&page=1`],
  ["ספרייה: מיון פופולריות", `/api/activities?sort=popular&page=1`],
  ["ספרייה: מיון דירוג", `/api/activities?sort=rating&page=1`],
  ["ספרייה: סינון משך וציוד קל", `/api/activities?maxDuration=30&lightGear=1&page=1`],
  ["פעולה: פתיחה", `/api/activities/${libId}`],
  ["פעולה: דומות", `/api/activities/${libId}/similar`],
  ["פעולה: דירוגים", `/api/activities/${libId}/ratings`],
  ["פעולה: סריקת בטיחות", `/api/activities/${libId}/safety-scan`],
  ["נושאים (SSR): עמוד שלם של 50", `/api/activities?pageSize=50&page=2&sort=new`],
  ["מפת האתר: תקציר", `/api/activities?pageSize=50&page=1&sort=new&fields=summary`],
  ["ערכות", `/api/kits`],
  ["מטא", `/api/meta`],
  ["סוגי פעולות", `/api/kinds`],
  ["התראות", `/api/me/notifications`],
  ["תזכורות", `/api/me/reminders`],
  ["יומן החודש", `/api/me/calendar?from=${today.slice(0, 8)}01&to=${today.slice(0, 8)}28`],
  ["כיסוי", `/api/coverage`],
  ["כיסוי חגים", `/api/holidays/coverage`],
  ["תובנות", `/api/ins81/dashboard?preset=month`],
  ["אדמין: בריאות התוכן", `/api/admin/content-health`],
  ["אדמין: תובנות", `/api/admin/insights`],
  ["אדמין: אבטחה", `/api/admin/security/overview`],
  ["אדמין: דוח", `/api/admin/report`],
  ["אדמין: מערכת", `/api/admin/system`],
  ["אדמין: פיילוט", `/api/admin/pilot`],
  ["אדמין: סטטיסטיקה", `/api/admin/stats`],
];

const pct = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
const results = [];
for (const [name, route, cold] of FLOWS) {
  const one = async (url) => {
    perf.reset();
    const t = performance.now();
    const res = await fetch(base + url, { headers: { authorization: `Bearer ${admin}` } });
    const body = await res.arrayBuffer();
    const ms = performance.now() - t;
    const sqlMs = perf.top(1000).reduce((a, s) => a + s.ms, 0);
    return { ms, status: res.status, bytes: body.byteLength, statements: perf.count(), sqlMs };
  };
  const routes = Array.isArray(route) ? route : [route];
  const first = [];
  for (const r of routes) first.push(await one(r)); // קריאה ראשונה לכל מסלול: קרה
  const warm = [];
  if (!cold) for (let i = 0; i < N; i++) warm.push(await one(routes[0]));
  else for (let i = 0; i < Math.max(3, Math.floor(N / 3)); i++) for (const r of routes) warm.push(await one(r));
  const ms = warm.map((x) => x.ms);
  const row = {
    name,
    route: routes.length > 1 ? `${routes[0]} (+${routes.length - 1})` : routes[0],
    status: first.at(-1).status,
    kb: +(first.at(-1).bytes / 1024).toFixed(1),
    coldMs: +Math.max(...first.map((x) => x.ms)).toFixed(1),
    coldAvgMs: +(first.reduce((a, x) => a + x.ms, 0) / first.length).toFixed(1),
    p50: +pct(ms, 0.5).toFixed(1),
    p95: +pct(ms, 0.95).toFixed(1),
    statements: Math.max(...warm.map((x) => x.statements)),
    sqlMs: +pct(warm.map((x) => x.sqlMs), 0.5).toFixed(1),
  };
  results.push(row);
}
server.close();
const counts = Object.fromEntries(["activities", "ratings", "runs", "users"].map((t) => [t, db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c]));
db.close();
fs.rmSync(dir, { recursive: true, force: true });

const out = { label, at: new Date().toISOString(), node: process.version, scale, counts, results };
fs.mkdirSync(path.join(root, "docs/bench"), { recursive: true });
fs.writeFileSync(path.join(root, `docs/bench/${label}.json`), JSON.stringify(out, null, 1));
console.log(`נתונים: ${JSON.stringify(counts)}`);
const pad = (x, n) => String(x).padStart(n);
console.log(`${"קרה".padStart(8)} ${"p50".padStart(7)} ${"p95".padStart(7)} ${"שאילתות".padStart(8)} ${"SQL".padStart(7)} ${"KB".padStart(7)}  מסלול`);
for (const r of results) console.log(`${pad(r.coldMs, 8)} ${pad(r.p50, 7)} ${pad(r.p95, 7)} ${pad(r.statements, 8)} ${pad(r.sqlMs, 7)} ${pad(r.kb, 7)}  ${r.status !== 200 ? "[" + r.status + "] " : ""}${r.name}`);
const bad = results.filter((r) => r.status >= 500);
if (bad.length) console.log("שגיאות 5xx:", bad.map((r) => r.route).join(", "));
process.exit(0);
