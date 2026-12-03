// שלב 99: כלי עומס פנימי (בלי תלויות). מרים שרת מקומי עם מסד קובץ (WAL, כמו בפרודקשן), יוצר משתמשים ישירות במסד,
// ומריץ תמהיל שימוש ריאלי. המספרים כיווניים בלבד: הכול רץ על אותה מכונה ואותו תהליך כמו הלקוחות.
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

export async function boot({ limits = true } = {}) {
  process.env.NODE_ENV = "test";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "load99-"));
  process.env.DB_PATH = path.join(dir, "load.db");
  process.env.BACKUP_DIR = path.join(dir, "backups");
  process.env.SIGNUP_CODE = "shevet-code";
  if (!limits) for (const k of ["API_READ_LIMIT", "API_READ_LIMIT_ANON", "API_WRITE_LIMIT", "API_WRITE_LIMIT_ANON"]) process.env[k] = "100000000";
  const here = new URL("../../backend/src/", import.meta.url);
  const imp = (f) => import(new URL(f, here).href);
  const { createApp } = await imp("app.js");
  const { openDb } = await imp("db.js");
  const { seedIfEmpty } = await imp("seed.js");
  const { ensureAdmin, signToken } = await imp("auth.js");
  const { createMailer } = await imp("email.js");
  const db = openDb(process.env.DB_PATH);
  seedIfEmpty(db);
  ensureAdmin(db);
  const app = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false });
  app.set("trust proxy", true); // כל לקוח מדומה מגיע מכתובת אחרת (X-Forwarded-For), כמו מדריכים אמיתיים בבתים שונים
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const sseMod = await imp("perf88-core.js");
  const users = [];
  const addUsers = (n) => {
    const ins = db.prepare("INSERT INTO users (username, password_hash, role, display_name, created_at) VALUES (?,?,?,?,?)");
    for (let i = 0; i < n; i++) {
      const name = `ld${users.length}x${Math.random().toString(36).slice(2, 6)}`;
      const id = Number(ins.run(name, "$2a$04$invalidinvalidinvalidinvalidinvalidinvalidinvalidinval", "INSTRUCTOR", `מדריך ${users.length}`, new Date().toISOString()).lastInsertRowid);
      users.push({ id, username: name, token: signToken({ id, username: name, role: "INSTRUCTOR", must_change_pw: 0 }) });
    }
  };
  const close = () => {
    server.closeAllConnections?.();
    server.close();
  };
  return { db, base, server, users, addUsers, sse: sseMod.sse, close, dir };
}

export const ip = (i) => `10.${(i >> 8) & 255}.${i & 255}.7`;
export const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
};

/** תמהיל שימוש משוער בערב פעולה: חיפוש ופתיחה בעיקר, מעט יצירה וייצוא */
const MIX = [
  ["search", 38, (u, ids) => ["GET", `/api/activities?q=${encodeURIComponent(["משחק", "ניווט", "קשרים", "קבוצה"][Math.floor(Math.random() * 4)])}&fields=summary&limit=12`, null]],
  ["open", 24, (u, ids) => ["GET", `/api/activities/${ids[Math.floor(Math.random() * ids.length)]}`, null]],
  ["list", 12, () => ["GET", "/api/activities?fields=summary&limit=24", null]],
  ["mine", 10, () => ["GET", "/api/me/activities", true]],
  ["create", 8, () => ["POST", "/api/activities/quick", true, { kind: "content", topic: "קשרים" }]],
  ["export", 5, (u, ids) => ["GET", `/api/activities/${ids[Math.floor(Math.random() * ids.length)]}/export/docx`, null]],
  ["health", 3, () => ["GET", "/api/ready", null]],
];
const pick = () => {
  let r = Math.random() * MIX.reduce((a, m) => a + m[1], 0);
  for (const m of MIX) if ((r -= m[1]) <= 0) return m;
  return MIX[0];
};

/** מריץ n משתמשים בו-זמנית במשך ms אלפיות שנייה. מחזיר מדדים לכל סוג בקשה */
export async function scenario(env, { n, ms, think = 150 }) {
  if (env.users.length < n) env.addUsers(n - env.users.length);
  const ids = env.db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' LIMIT 40").all().map((r) => r.id);
  // הלקוחות רצים ב-Worker נפרד, כדי שהעומס של המדמה לא יתחרה בשרת על אותו event loop
  const { Worker } = await import("node:worker_threads");
  const w = new Worker(new URL(import.meta.url), { workerData: { base: env.base, tokens: env.users.slice(0, n).map((u) => u.token), ids, ms, think } });
  const res = await new Promise((ok, bad) => {
    w.once("message", ok);
    w.once("error", bad);
  });
  res.rssMB = Math.round(process.memoryUsage().rss / 1048576);
  return res;
}

import { isMainThread, parentPort, workerData } from "node:worker_threads";
export async function clientRun({ base, tokens, ids, ms, think }) {
  const n = tokens.length;
  const env = { base, users: tokens.map((token) => ({ token })) };
  const lat = {};
  const codes = {};
  let total = 0;
  const end = Date.now() + ms;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: n }, async (_, i) => {
      const u = env.users[i];
      await new Promise((r) => setTimeout(r, Math.random() * 500));
      while (Date.now() < end) {
        const [name, , mk] = pick();
        const [m, p, auth, body] = mk(u, ids);
        const s = performance.now();
        let code = 0;
        try {
          const r = await fetch(env.base + p, { method: m, headers: { "content-type": "application/json", "x-forwarded-for": ip(i), ...(auth || m !== "GET" ? { authorization: `Bearer ${u.token}` } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
          await r.arrayBuffer();
          code = r.status;
        } catch {
          code = 0;
        }
        (lat[name] ||= []).push(performance.now() - s);
        const k = `${name}:${code === 0 ? "timeout" : code >= 500 || code === 429 ? code : Math.floor(code / 100) + "xx"}`;
        codes[k] = (codes[k] || 0) + 1;
        total++;
        await new Promise((r) => setTimeout(r, think * (0.5 + Math.random())));
      }
    }),
  );
  const secs = (Date.now() - t0) / 1000;
  const all = Object.values(lat).flat();
  const failed = Object.entries(codes).filter(([k]) => /:(5\d\d|timeout)$/.test(k)).reduce((a, [, v]) => a + v, 0);
  return {
    users: n,
    requests: total,
    rps: Math.round(total / secs),
    p50: pct(all, 50),
    p95: pct(all, 95),
    p99: pct(all, 99),
    failed,
    byType: Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, { n: v.length, p50: pct(v, 50), p95: pct(v, 95) }])),
    codes,
  };
}
if (!isMainThread && workerData?.tokens) clientRun(workerData).then((r) => parentPort.postMessage(r));

/** פותח חיבורי SSE (למסמכי כתיבה חיים): users*perUser חיבורים. מחזיר את מספר החיבורים הפתוחים וסוגר */
export async function sseFlood(env, { users, perUser = 4 }) {
  if (env.users.length < users) env.addUsers(users - env.users.length);
  const ctl = [];
  let opened = 0;
  let refused = 0;
  const reqs = [];
  for (let i = 0; i < users; i++) {
    const u = env.users[i];
    const d = await fetch(env.base + "/api/write/docs", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip(i), authorization: `Bearer ${u.token}` }, body: JSON.stringify({ title: "עומס" }) }).then((r) => r.json());
    for (let k = 0; k < perUser; k++) {
      const ac = new AbortController();
      ctl.push(ac);
      const cid = (i * 16 + k).toString(16).padStart(8, "0") + Math.random().toString(16).slice(2, 10).padEnd(8, "0");
      reqs.push(
        fetch(`${env.base}/api/write/docs/${d.id}/live?cid=${cid}`, { headers: { "x-forwarded-for": ip(i), authorization: `Bearer ${u.token}` }, signal: ac.signal })
          .then((r) => {
            if (r.status === 200) opened++;
            else refused++;
          })
          .catch(() => {}),
      );
    }
  }
  await Promise.all(reqs);
  await new Promise((r) => setTimeout(r, 300));
  const during = env.sse.total();
  const rss = Math.round(process.memoryUsage().rss / 1048576);
  ctl.forEach((c) => c.abort());
  await new Promise((r) => setTimeout(r, 800));
  return { attempted: users * perUser, opened, refused, openOnServer: during, afterClose: env.sse.total(), rssMB: rss };
}

/** soak: עומס קל וקבוע, ומדידת RSS לאורך זמן. גידול מתמשך אחרי חימום = חשד לזליגה */
export async function soak(env, { n = 20, minutes = 1, sampleEverySec = 10, think = 100 }) {
  const samples = [];
  const timer = setInterval(() => {
    global.gc?.();
    samples.push({ t: samples.length * sampleEverySec, rssMB: Math.round(process.memoryUsage().rss / 1048576), heapMB: Math.round(process.memoryUsage().heapUsed / 1048576) });
  }, sampleEverySec * 1000);
  const r = await scenario(env, { n, ms: minutes * 60_000, think });
  clearInterval(timer);
  const half = Math.floor(samples.length / 2);
  const avg = (a) => a.reduce((x, y) => x + y.heapMB, 0) / Math.max(1, a.length);
  return { ...r, samples, heapFirstHalfMB: Math.round(avg(samples.slice(0, half))), heapSecondHalfMB: Math.round(avg(samples.slice(half))) };
}
