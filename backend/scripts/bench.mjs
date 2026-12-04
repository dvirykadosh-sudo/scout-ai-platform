// שלב 88: מדידת ביצועים מקומית, בלי תלות חיצונית. מרים את השרת עם מסד בקובץ (WAL, כמו בייצור) ונתונים מוגדלים
// (כ-1,500 פעולות, 300 משתמשים, 6,000 דירוגים, 4,000 הפעלות, 50,000 שורות ביומן הגישה ו-20,000 ביומן הביקורת),
// קורא לכל נתיב GET בלי פרמטרים מתוך docs/openapi.json (חוץ מזרמים והורדות), ומחשב p50 ו-p95 לכל נתיב.
// שימוש: node scripts/bench.mjs [label]   → docs/bench/<label>.json, וטבלה של עשרת האיטיים במסוף.
// BENCH_N (ברירת מחדל 30) = מספר קריאות לכל נתיב, BENCH_C (4) = מקביליות.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { grow } from "./bench-data.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const label = process.argv[2] || "run";
const N = Number(process.env.BENCH_N || 30);
const C = Number(process.env.BENCH_C || 4);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scout-bench-"));
process.env.NODE_ENV = "test"; // בלי הגבלות קצב
process.env.DB_PATH = path.join(dir, "bench.db");
process.env.SIGNUP_CODE = "bench-code";
process.env.BACKUP_DIR = path.join(dir, "backups");
process.env.BENCH = "1";

const t0 = performance.now();
const { createApp } = await import("../src/app.js");
const { openDb } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { ensureAdmin, hashPassword } = await import("../src/auth.js");
const { createMailer } = await import("../src/email.js");
const db = openDb(process.env.DB_PATH);
seedIfEmpty(db);
ensureLibrary(db); // שלב 146: הספרייה המלאה, כמו בייצור (המדידה הראשונה, משלב 88, רצה בלעדיה)
ensureAdmin(db);
const tOpen = performance.now() - t0;

const tg = performance.now();
grow(db);
const tGrow = performance.now() - tg;

const server = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false }).listen(0);
const base = `http://localhost:${server.address().port}`;
const J = { "content-type": "application/json" };
const admin = (await (await fetch(base + "/api/auth/login", { method: "POST", headers: J, body: JSON.stringify({ username: "admin", password: "admin123" }) })).json()).token;

const spec = JSON.parse(fs.readFileSync(path.join(root, "docs/openapi.json"), "utf8"));
const SKIP = /(stream|events|sse|live|export|backup|download|\.docx|\.pdf|\.ics|\.csv|zip|logout|wake|\/health\/deep|selftest|push\/test)/i;
const routes = Object.entries(spec.paths).filter(([p, v]) => v.get && !p.includes("{") && !SKIP.test(p)).map(([p]) => p);

const pct = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};
const results = [];
for (const r of routes) {
  const times = [];
  let status = 0;
  let bytes = 0;
  const one = async () => {
    const t = performance.now();
    const res = await fetch(base + r, { headers: { authorization: `Bearer ${admin}` } });
    const b = await res.arrayBuffer();
    times.push(performance.now() - t);
    status = res.status;
    bytes = b.byteLength;
  };
  await one(); // חימום
  times.length = 0;
  const started = performance.now();
  for (let i = 0; i < N && performance.now() - started < 4000; i += C) await Promise.all(Array.from({ length: Math.min(C, N - i) }, one));
  results.push({ route: r, status, bytes, n: times.length, p50: +pct(times, 0.5).toFixed(2), p95: +pct(times, 0.95).toFixed(2) });
}
server.close();
db.close();
fs.rmSync(dir, { recursive: true, force: true });

const out = {
  label,
  at: new Date().toISOString(),
  node: process.version,
  startup: { openDbMs: +tOpen.toFixed(1), growMs: +tGrow.toFixed(1) },
  routes: results.length,
  total: { p50: +pct(results.map((r) => r.p50), 0.5).toFixed(2), p95: +pct(results.map((r) => r.p95), 0.95).toFixed(2) },
  slowest: [...results].sort((a, b) => b.p95 - a.p95).slice(0, 10),
  results,
};
fs.mkdirSync(path.join(root, "docs/bench"), { recursive: true });
fs.writeFileSync(path.join(root, `docs/bench/${label}.json`), JSON.stringify(out, null, 1));
console.log(`נתיבים: ${results.length}, p50 חציוני ${out.total.p50}ms, p95 של p95 ${out.total.p95}ms, פתיחת מסד ${out.startup.openDbMs}ms`);
for (const s of out.slowest) console.log(`${String(s.p95).padStart(8)} ms p95  ${String(s.p50).padStart(8)} ms p50  ${s.status}  ${(s.bytes / 1024).toFixed(1)}KB  ${s.route}`);
const bad = results.filter((r) => r.status >= 500);
if (bad.length) console.log("שגיאות 5xx:", bad.map((r) => r.route).join(", "));
process.exit(0);
