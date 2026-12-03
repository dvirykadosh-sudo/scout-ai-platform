// שלב 88: מדידת ביצועים מקומית, בלי תלות חיצונית. מרים את השרת עם מסד בקובץ (WAL, כמו בייצור) ונתונים מוגדלים
// (כ-1,500 פעולות, 300 משתמשים, 6,000 דירוגים, 4,000 הפעלות, 50,000 שורות ביומן הגישה ו-20,000 ביומן הביקורת),
// קורא לכל נתיב GET בלי פרמטרים מתוך docs/openapi.json (חוץ מזרמים והורדות), ומחשב p50 ו-p95 לכל נתיב.
// שימוש: node scripts/bench.mjs [label]   → docs/bench/<label>.json, וטבלה של עשרת האיטיים במסוף.
// BENCH_N (ברירת מחדל 30) = מספר קריאות לכל נתיב, BENCH_C (4) = מקביליות.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const { ensureAdmin, hashPassword } = await import("../src/auth.js");
const { createMailer } = await import("../src/email.js");
const db = openDb(process.env.DB_PATH);
seedIfEmpty(db);
ensureAdmin(db);
const tOpen = performance.now() - t0;

/* ── נתונים מוגדלים ── */
export function grow(db, scale = 1) {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const cols = db.prepare("PRAGMA table_info(activities)").all().map((c) => c.name).filter((c) => c !== "id");
  const sel = cols.map((c) => (c === "title" ? "title || ' #' || ?" : c)).join(", ");
  const copy = db.prepare(`INSERT INTO activities (${cols.join(", ")}) SELECT ${sel} FROM activities WHERE id = ?`);
  const base = db.prepare("SELECT id FROM activities ORDER BY id").all().map((r) => r.id);
  db.exec("BEGIN");
  for (let i = 0; base.length && i < 1500 * scale; i++) copy.run(String(i), base[i % base.length]);
  const pw = "x";
  const addU = db.prepare("INSERT INTO users (username, password_hash, role, must_change_pw, created_at, display_name) VALUES (?, ?, 'INSTRUCTOR', 0, ?, ?)");
  for (let i = 0; i < 300 * scale; i++) addU.run(`bench${i}`, pw, iso(now - i * 3600_000), `מדריך ${i}`);
  const aIds = db.prepare("SELECT id FROM activities").all().map((r) => r.id);
  const uIds = db.prepare("SELECT id FROM users").all().map((r) => r.id);
  const rate = db.prepare("INSERT INTO ratings (activity_id, stars, comment, author, created_at) VALUES (?, ?, ?, ?, ?)");
  for (let i = 0; i < 6000 * scale; i++) rate.run(aIds[(i * 7) % aIds.length], 1 + (i % 5), i % 3 ? null : "היה טוב", `מדריך ${i % 300}`, iso(now - i * 60_000));
  const run = db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 4000 * scale; i++) run.run(aIds[(i * 13) % aIds.length], uIds[i % uIds.length], iso(now - i * 3 * 3600_000).slice(0, 10), iso(now - i * 3600_000));
  const acc = db.prepare("INSERT INTO access_log (at, kind, user_id, username, ip_hash, device) VALUES (?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < 50000 * scale; i++) acc.run(iso(now - i * 50_000), i % 9 ? "login" : "fail", uIds[i % uIds.length], `bench${i % 300}`, "h" + (i % 800), i % 2 ? "mobile" : "desktop");
  const aud = db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 20000 * scale; i++) aud.run(iso(now - i * 120_000), `bench${i % 300}`, ["activity.create", "user.login", "write.save", "rating.add"][i % 4], "{}");
  db.exec("COMMIT");
  db.exec("ANALYZE");
}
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
