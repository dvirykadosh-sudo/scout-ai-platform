// שלב 88: ביצועים בשרת ובמסד. אינדקסים ו-PRAGMAs, גרסאות טבלה ומטמון, מטמון הצהרות, ETag ו-304, גבולות גוף,
// מגביל מקביליות, שער SSE, ניקוי וכיווץ, דוח מובילים בלי N+1 (ואותן תוצאות), רשימה קלה, ותקציב ביצועים.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startEnv } from "./helpers/cal76-env.js";

let env;
before(async () => {
  env = await startEnv();
});
after(() => env.close());
const core = () => import("../src/perf88-core.js");

describe("שלב 88: מסד", () => {
  it("PRAGMAs ואינדקסים", async () => {
    const { PERF_INDEXES } = await core();
    const db = env.db;
    assert.equal(db.prepare("PRAGMA temp_store").get().temp_store, 2);
    assert.ok(db.prepare("PRAGMA cache_size").get().cache_size <= -16000);
    const idx = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((r) => r.name));
    for (const sql of PERF_INDEXES) assert.ok(idx.has(sql.match(/EXISTS (\w+)/)[1]), sql);
  });
  it("השאילתות הכבדות משתמשות באינדקס (EXPLAIN QUERY PLAN)", () => {
    const plan = (sql, ...a) => env.db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map((r) => r.detail).join(" | ");
    assert.match(plan("SELECT actor, COUNT(*) FROM audit_log WHERE action = 'login.success' AND at >= ? AND at <= ? GROUP BY actor", "a", "b"), /idx_audit_(action_at|actor_action)/);
    assert.match(plan("SELECT COUNT(*) FROM activities a WHERE a.owner_id = ? AND a.status = 'PUBLISHED'", 1), /idx_activities_owner_status|idx_activities_owner/);
    assert.match(plan("SELECT COUNT(*) FROM activities WHERE owner_id = ? AND created_at >= ? AND created_at <= ?", 1, "a", "b"), /idx_activities_owner_created/);
    assert.match(plan("SELECT COUNT(*) FROM ratings WHERE created_at >= ? AND created_at <= ?", "a", "b"), /idx_ratings_created/);
  });
  it("גיבוי אחרי ה-PRAGMAs והטריגרים הזמניים: קובץ תקין ובלי טריגרים", async () => {
    const { createBackup } = await import("../src/backup.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "b88-"));
    const b = createBackup(env.db, dir, 3);
    const d = new DatabaseSync(path.join(dir, b.name));
    assert.equal(d.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(d.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'perf88_%'").get().c, 0);
    assert.ok(d.prepare("SELECT COUNT(*) AS c FROM activities").get().c > 0);
    d.close();
  });
  it("מטמון הצהרות: אותו SQL מחזיר אותה הצהרה", () => {
    const a = env.db.prepare("SELECT 1 AS x");
    assert.equal(env.db.prepare("SELECT 1 AS x"), a);
    assert.ok(env.db.__stmtCache.size > 10);
  });
});

describe("שלב 88: מטמון לפי גרסת טבלה", () => {
  it("memo מחזיר מהמטמון, ומתרענן כשהטבלה משתנה", async () => {
    const { memo, dataVersion } = await core();
    let n = 0;
    const get = () => memo(env.db, "t88", { tables: ["ratings"], ttlMs: 60_000 }, () => ++n);
    assert.equal(get(), 1);
    assert.equal(get(), 1);
    const v0 = dataVersion(env.db, ["ratings"]);
    env.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (1, 5, ?)").run(new Date().toISOString());
    assert.notEqual(dataVersion(env.db, ["ratings"]), v0);
    assert.equal(get(), 2);
  });
  it("פעולות שפורסמו: מטמון מוקפא, וכל קורא מקבל עותק שאפשר להוסיף לו שדות", async () => {
    const { publishedActivities } = await import("../src/activities.js");
    const a = publishedActivities(env.db);
    a[0].score = 5;
    assert.equal(publishedActivities(env.db)[0].score, undefined);
    assert.throws(() => a[0].stages.push({}));
    const before = publishedActivities(env.db).length;
    env.db.prepare("UPDATE activities SET status = 'PENDING' WHERE id = ?").run(a[0].id);
    assert.equal(publishedActivities(env.db).length, before - 1);
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = ?").run(a[0].id);
  });
});

describe("שלב 88: HTTP", () => {
  it("ETag ו-If-None-Match מחזירים 304 בלי גוף, ותוכן ציבורי מקבל no-cache", async () => {
    const r1 = await fetch(env.base + "/api/activities?pageSize=5");
    const etag = r1.headers.get("etag");
    assert.ok(etag);
    assert.equal(r1.headers.get("cache-control"), "no-cache");
    await r1.arrayBuffer();
    // בלי fetch: fetch מוסיף בעצמו Cache-Control: no-cache לבקשה עם If-None-Match (כך קובע התקן), ואז השרת חייב להחזיר גוף מלא.
    // הדפדפן, כשהוא בודק מחדש עותק מהמטמון שלו, שולח רק If-None-Match, כמו כאן.
    const http = await import("node:http");
    const r2 = await new Promise((ok, no) => {
      const req = http.get(env.base + "/api/activities?pageSize=5", { headers: { "If-None-Match": etag } }, (res) => {
        let n = 0;
        res.on("data", (c) => (n += c.length));
        res.on("end", () => ok({ status: res.statusCode, bytes: n }));
      });
      req.on("error", no);
    });
    assert.equal(r2.status, 304);
    assert.equal(r2.bytes, 0);
  });
  it("תשובה אישית נשארת private, no-store", async () => {
    const u = await env.reg("p88");
    const r = await env.call("GET", "/api/activities?pageSize=2", u.token);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
  });
  it("רשימה קלה (fields=summary) בלי טקסט השלבים, עם מספר השלבים", async () => {
    const full = await env.call("GET", "/api/activities?pageSize=10");
    const lite = await env.call("GET", "/api/activities?pageSize=10&fields=summary");
    assert.equal(lite.status, 200);
    assert.equal(lite.body.items.length, full.body.items.length);
    assert.ok(!("stages" in lite.body.items[0]) && typeof lite.body.items[0].stageCount === "number");
    assert.equal(lite.body.items[0].stageCount, full.body.items[0].stages.length);
    assert.ok(lite.raw.length < full.raw.length / 2, `${lite.raw.length} / ${full.raw.length}`);
    assert.equal((await env.call("GET", "/api/activities?fields=all")).status, 400);
  });
  it("גבול גוף לפי נתיב: כניסה עד 16KB", async () => {
    const big = { username: "x", password: "y".repeat(20_000) };
    assert.equal((await env.call("POST", "/api/auth/login", null, big)).status, 413);
  });
  it("לוח ביצועים לאדמין בלבד, עם מדידה לכל נתיב", async () => {
    const u = await env.reg("p88b");
    assert.ok([401, 403].includes((await env.call("GET", "/api/admin/perf", u.token)).status));
    const r = await env.call("GET", "/api/admin/perf", env.adminTok);
    assert.equal(r.status, 200);
    assert.ok(r.body.routes > 3 && Array.isArray(r.body.slowest));
    assert.ok(r.body.slowest.every((x) => x.route.startsWith("GET ") || x.route.startsWith("POST ") || x.route.startsWith("PUT ") || x.route.startsWith("DELETE ")));
    assert.ok(r.body.memoryMB.rss > 0 && r.body.db.journal);
  });
});

describe("שלב 88: דוח מובילים בלי N+1", () => {
  it("אותן ספירות כמו בחישוב לכל מדריך, ובמעט שאילתות", async () => {
    const { instrumentDb } = await import("../src/perf88.js");
    const u = await env.reg("lead88");
    const now = new Date().toISOString();
    env.db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?, ?, 'login.success', '{}')").run(now, u.username);
    env.db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?, ?, 'login.success', '{}')").run(now, u.username);
    const perf = instrumentDb(env.db);
    perf.reset();
    const r = await env.call("GET", "/api/t82/lead/report", env.adminTok);
    assert.equal(r.status, 200, r.raw);
    assert.ok(perf.count() < 30, `שאילתות: ${perf.count()}`);
    const row = r.body.rows.find((x) => x.id === u.id);
    assert.equal(row.logins, 2);
    for (const x of r.body.rows.slice(0, 5)) {
      const uname = env.db.prepare("SELECT username FROM users WHERE id = ?").get(x.id).username;
      const a = `${r.body.from}T00:00:00`;
      const b = `${r.body.to}T23:59:59.999Z`;
      assert.equal(x.logins, env.db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE actor = ? AND action = 'login.success' AND at >= ? AND at <= ?").get(uname, a, b).c);
      assert.equal(x.docs, env.db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ? AND created_at >= ? AND created_at <= ?").get(x.id, a, b).c);
    }
  });
});

describe("שלב 88: עבודות כבדות, SSE, ניקוי וכיווץ", () => {
  it("מגביל מקביליות: לא יותר מ-max במקביל, ו-503 כשהתור מלא", async () => {
    const { limitConcurrency } = await core();
    const run = limitConcurrency(2, 2);
    let active = 0;
    let peak = 0;
    const job = () => run(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active--;
      return 1;
    });
    const ps = [job(), job(), job(), job()];
    await assert.rejects(job(), (e) => e.status === 503 && e.code === "BUSY");
    assert.deepEqual(await Promise.all(ps), [1, 1, 1, 1]);
    assert.equal(peak, 2);
  });
  it("שער SSE: עד max לכל מפתח, ושחרור פעם אחת בלבד", async () => {
    const { sseGate } = await core();
    const g = sseGate(2);
    const a = g.acquire("u1");
    const b = g.acquire("u1");
    assert.ok(a && b);
    assert.equal(g.acquire("u1"), null);
    assert.ok(g.acquire("u2"));
    a();
    a();
    assert.equal(g.count("u1"), 1);
    assert.ok(g.acquire("u1"));
  });
  it("ניקוי יומנים ישנים בלבד", async () => {
    const { cleanupLogs } = await core();
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const fresh = new Date().toISOString();
    env.db.prepare("INSERT INTO web_vitals (metric, value, at) VALUES ('LCP', 1, ?), ('LCP', 2, ?)").run(old, fresh);
    const out = cleanupLogs(env.db);
    assert.ok(out.web_vitals >= 1);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM web_vitals WHERE at = ?").get(fresh).c, 1);
  });
  it("כיווץ רק בשעות שקטות בישראל, ופעם ביום", async () => {
    const { quietVacuum, israelHour } = await core();
    const noon = Date.parse("2026-12-03T10:00:00Z"); // 12:00 בישראל
    const night = Date.parse("2026-12-03T02:00:00Z"); // 04:00 בישראל
    assert.equal(israelHour(night), 4);
    assert.equal(quietVacuum(env.db, noon, {}).ran, false);
    const st = {};
    const r = quietVacuum(env.db, night, st);
    assert.notEqual(r.reason, "not-quiet");
    assert.equal(quietVacuum(env.db, night + 60_000, st).reason, "not-quiet"); // כבר רץ היום
  });
  it("עבודות Word עוברות במגביל", async () => {
    const { heavyJobs } = await core();
    const before = heavyJobs.stats();
    const r = await fetch(env.base + "/api/activities/1/export/docx");
    assert.equal(r.status, 200);
    await r.arrayBuffer();
    assert.equal(heavyJobs.stats().active, 0);
    assert.equal(before.max, 2);
  });
});

describe("שלב 88: תקציב ביצועים", () => {
  it("נתיבים חמים מתחת לתקציב (p95, 20 קריאות)", async () => {
    const BUDGET = { "/api/activities?pageSize=20": 120, "/api/meta": 60, "/api/search/smart?q=%D7%A2%D7%A8%D7%9B%D7%99%D7%9D": 150, "/api/t82/lead/report": 200, "/api/admin/insights": 250, "/api/admin/report": 250, "/api/quick": 250 };
    const over = [];
    for (const [route, ms] of Object.entries(BUDGET)) {
      const t = [];
      for (let i = 0; i < 20; i++) {
        const s = performance.now();
        const r = await fetch(env.base + route, { headers: { authorization: `Bearer ${env.adminTok}` } });
        await r.arrayBuffer();
        assert.ok(r.status < 500, route + " " + r.status);
        t.push(performance.now() - s);
      }
      t.sort((a, b) => a - b);
      const p95 = t[Math.floor(0.95 * t.length)];
      if (p95 > ms) over.push(`${route}: ${p95.toFixed(0)}ms > ${ms}ms`);
    }
    assert.deepEqual(over, []);
  });
});
