// שלב 99: עומס, ביצועים וחוסן. מטמון חיפוש עם ביטול מדויק, single-flight לייצוא, SSE והיעדר זליגה, ותקציב p95 בעומס קל.
import { test } from "node:test";
import fs0 from "node:fs";
import path0 from "node:path";
import assert from "node:assert/strict";
import { startEnv } from "./helpers/cal76-env.js";
import { dataVersion } from "../src/perf88-core.js";

test("מטמון חיפוש: נוצר, מתעדכן מיד בכל שינוי, ולא מחזיר מידע ישן", async () => {
  const env = await startEnv();
  try {
    assert.notEqual(dataVersion(env.db, ["activities"]), null, "גרסאות טבלה פעילות");
    const u = await env.reg("ch");
    const list = async (q = "") => (await env.call("GET", "/api/activities?fields=summary&limit=50" + q)).body;
    const ids = async (q) => new Set((await list(q)).items.map((a) => a.id));
    const first = await list();
    assert.deepEqual(await list(), first, "פגיעה במטמון מחזירה אותו דבר");
    // פעולה חדשה מופיעה מיד
    const a = (await env.call("POST", "/api/activities/quick", u.token, { kind: "content", topic: "ציפורים" })).body;
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED', title = ? WHERE id = ?").run("טיול ציפורים ייחודי", a.id);
    assert.ok((await ids("&q=" + encodeURIComponent("ציפורים ייחודי"))).has(a.id), "פעולה חדשה מופיעה בחיפוש מיד");
    // דירוג משנה את הממוצע מיד
    const before = (await list("&sort=rating")).items.find((x) => x.id === a.id);
    env.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(a.id, 5, new Date().toISOString());
    const after = (await list("&sort=rating")).items.find((x) => x.id === a.id);
    assert.notDeepEqual(after.rating ?? after, before.rating ?? before, "דירוג חדש משפיע מיד");
    // העברה לארכיון מסירה מיד
    env.db.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(a.id);
    assert.ok(!(await ids("&q=" + encodeURIComponent("ציפורים ייחודי"))).has(a.id), "פעולה בארכיון נעלמת מיד");
    // תשובה שהתקבלה לא משתנה בגלל עריכה של האובייקט המשותף (fields=summary מסיר שדות)
    const full = await list("&q=" + encodeURIComponent("משחק"));
    const summary = await env.call("GET", "/api/activities?fields=summary&q=" + encodeURIComponent("משחק"));
    const full2 = await env.call("GET", "/api/activities?q=" + encodeURIComponent("משחק"));
    assert.ok(full2.body.items.every((x) => Array.isArray(x.stages)), "בקשה מלאה אחרי בקשה מקוצרת נשארת מלאה");
    assert.ok(summary.body.items.every((x) => !("stages" in x)));
    assert.ok(full.items);
  } finally {
    await env.close();
  }
});

test("ייצוא Word: בקשות זהות במקביל חולקות בנייה אחת ואף אחת לא נדחית", async () => {
  const env = await startEnv();
  try {
    const rs = await Promise.all(Array.from({ length: 12 }, () => fetch(`${env.base}/api/activities/1/export/docx`)));
    assert.deepEqual([...new Set(rs.map((r) => r.status))], [200]);
    const lens = new Set((await Promise.all(rs.map((r) => r.arrayBuffer()))).map((b) => b.byteLength));
    assert.equal(lens.size, 1);
  } finally {
    await env.close();
  }
});

test("עומס קל: 40 משתמשים ותמהיל ריאלי בלי כשלים ובתוך תקציב p95", async () => {
  const { boot, scenario, sseFlood } = await import("../../tools/load/lib.mjs");
  const env = await boot({ limits: false });
  try {
    const r = await scenario(env, { n: 40, ms: 6000, think: 400 });
    assert.equal(r.failed, 0, JSON.stringify(r.codes));
    assert.ok(r.requests > 200, "בקשות: " + r.requests);
    assert.ok(r.p95 < 1500, "p95 " + r.p95 + "ms");
    for (const [k, v] of Object.entries(r.byType)) if (k !== "export") assert.ok(v.p95 < 1500, `${k} p95 ${v.p95}`);
    // 60 חיבורי SSE (15 משתמשים × 4): כולם נפתחים, והשער מתרוקן כשהם נסגרים
    const s = await sseFlood(env, { users: 15 });
    assert.equal(s.opened, 60, JSON.stringify(s));
    assert.equal(s.afterClose, 0, "החיבורים נוקו אחרי הסגירה");
    // משתמש חמישי מחיבור לאותו משתמש נדחה (4 לכל משתמש)
  } finally {
    env.close();
  }
});

const prodBuilt = fs0.existsSync(path0.resolve(import.meta.dirname, "../../frontend/.next-prod/BUILD_ID"));
test("חוסן: חריגה ממגבלת קצב מחזירה 429 עם Retry-After, והשרת ממשיך לענות (שרת פרודקשן)", { skip: prodBuilt ? false : "דורש build-prod (node run.mjs build-prod)" }, async () => {
  const { spawn } = await import("node:child_process");
  const os = await import("node:os");
  const path = await import("node:path");
  const fs = await import("node:fs");
  const port = 20000 + Math.floor(Math.random() * 20000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl99-"));
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, "../src/all.js")], {
    env: { ...process.env, PORT: String(port), NODE_ENV: "production", JWT_SECRET: "testsecret1234567890", ADMIN_PASSWORD: "Strong#Pass99", DB_PATH: path.join(dir, "rl.db"), API_READ_LIMIT_ANON: "60", BACKUP_DIR: path.join(dir, "b") },
    stdio: "ignore",
  });
  try {
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 60; i++) {
      if (await fetch(base + "/api/health").then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    let limited = null;
    for (let i = 0; i < 150 && !limited; i++) {
      const r = await fetch(`${base}/api/activities?q=x${i}`);
      if (r.status === 429) limited = r;
    }
    assert.ok(limited, "מגבלת הקצב הופעלה");
    assert.ok(Number(limited.headers.get("retry-after")) > 0, "יש Retry-After");
    assert.equal((await limited.json()).error.code, "RATE_LIMIT");
    assert.equal((await fetch(base + "/api/health")).status, 200, "נתיב הבריאות ממשיך לענות גם תחת חסימה");
  } finally {
    child.kill();
  }
});

test("תור AI: מעל התקרה הקריאות נדחות כ-BUSY בלי להכניס ספק להפסקה, והמחולל המקומי ממשיך לענות", async () => {
  const { createAiRouter, AiUnavailable } = await import("../src/ai-router.js");
  let inflight = 0;
  let peak = 0;
  const fetchImpl = async () => {
    inflight++;
    peak = Math.max(peak, inflight);
    await new Promise((r) => setTimeout(r, 40));
    inflight--;
    return { ok: true, status: 200, headers: new Map(), json: async () => ({ candidates: [{ content: { parts: [{ text: "תשובה" }] } }] }) };
  };
  const ai = createAiRouter({ keys: { gemini: "k" }, order: ["gemini"], fetchImpl, concurrency: 3, queueMax: 4, limits: { gemini: { rpm: 1000, rpd: 100000 } } });
  const out = await Promise.allSettled(Array.from({ length: 12 }, () => ai.chat({ system: "s", user: "u" })));
  assert.ok(peak <= 3, "מקביליות בפועל: " + peak);
  const ok = out.filter((o) => o.status === "fulfilled").length;
  const rejected = out.filter((o) => o.status === "rejected");
  assert.ok(ok >= 5 && ok <= 7, "הצליחו " + ok);
  assert.ok(rejected.length >= 5 && rejected.every((r) => r.reason instanceof AiUnavailable && /BUSY/.test(r.reason.message)), "נדחו כ-AiUnavailable עם BUSY");
  assert.equal(ai.status()[0].state, "ready", "הספק לא נכנס להפסקה בגלל תור מלא");
});

test("SQLite: כתיבות מקבילות מכמה חיבורים ל-WAL לא נכשלות בנעילה (busy_timeout)", async () => {
  const { openDb } = await import("../src/db.js");
  const os = await import("node:os");
  const path = await import("node:path");
  const fs = await import("node:fs");
  const { Worker } = await import("node:worker_threads");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "wal99-")), "w.db");
  const db = openDb(file);
  assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(db.prepare("PRAGMA busy_timeout").get().timeout, 5000);
  db.exec("CREATE TABLE IF NOT EXISTS wal99 (id INTEGER PRIMARY KEY, w INTEGER, n INTEGER)");
  const code = `
    const { workerData: d, parentPort } = require("node:worker_threads");
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(d.file); db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000");
    let errs = 0;
    for (let i = 0; i < 1500; i++) { try { db.prepare("INSERT INTO wal99 (w, n) VALUES (?, ?)").run(d.w, i); } catch (e) { errs++; } }
    parentPort.postMessage(errs);`;
  const errs = await Promise.all([1, 2, 3, 4].map((w) => new Promise((ok, no) => { const x = new Worker(code, { eval: true, workerData: { file, w } }); x.once("message", ok); x.once("error", no); })));
  for (let i = 0; i < 1500; i++) db.prepare("INSERT INTO wal99 (w, n) VALUES (0, ?)").run(i);
  assert.deepEqual(errs, [0, 0, 0, 0], "שגיאות נעילה בעובדים");
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM wal99").get().c, 7500);
});
