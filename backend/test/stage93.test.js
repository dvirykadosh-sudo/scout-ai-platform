// שלב 93: אמינות ותפעול. כולל תרחישי כשל: מסד נעול, דיסק מלא, גיבוי פגום, כיבוי.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { startEnv } from "./helpers/cal76-env.js";
import { buildId, closeStreams, deepHealth, diskWarnings, groupClientErrors, jsonLogMiddleware, lastIntegrity, migrationCheck, openStreams, runIntegrity, safePath, trackSse } from "../src/ops93.js";
import { openDb } from "../src/db.js";
import { openBackup, sealBackup } from "../src/persist.js";

test("buildId: קומיט מקוצר או dev", () => {
  assert.equal(buildId({ RENDER_GIT_COMMIT: "abcdef1234567" }), "abcdef1");
  assert.equal(buildId({}), "dev");
});

test("safePath מסתיר מספרים ואסימונים", () => {
  assert.equal(safePath("/api/users/123/x?token=abc"), "/api/users/:n/x");
  assert.equal(safePath("/api/share/AbCdEfGhIjKlMnOpQrStUvWx"), "/api/share/:t");
});

test("אזהרות דיסק: מלא כמעט, מסד גדול", () => {
  assert.equal(diskWarnings({ dbBytes: 1e6, freeBytes: 5e9 }).length, 0);
  assert.ok(diskWarnings({ dbBytes: 1e6, freeBytes: 50e6 }).length >= 1);
  assert.ok(diskWarnings({ dbBytes: 90e6, freeBytes: 5e9 }).some((w) => w.includes("100MB")));
});

test("בדיקה עמוקה: דיסק מלא מדומה מסמן כשל", () => {
  const db = openDb(":memory:");
  const h = deepHealth(db, ":memory:", { statfs: () => ({ bavail: 1000, bsize: 1024 }) });
  assert.equal(h.ok, false);
  assert.ok(h.checks.disk.warnings.length > 0);
  const ok = deepHealth(db, ":memory:", { statfs: () => ({ bavail: 1e7, bsize: 4096 }) });
  assert.equal(ok.ok, true);
  assert.equal(ok.checks.write.ok, true);
});

test("בדיקה עמוקה: מסד נעול על ידי חיבור אחר לא תוקע, ומדווח כשל כתיבה", () => {
  const f = path.join(os.tmpdir(), `ops93-lock-${process.pid}.db`);
  const a = openDb(f);
  const b = new DatabaseSync(f);
  b.exec("BEGIN EXCLUSIVE");
  const t0 = Date.now();
  const h = deepHealth(a, f);
  assert.ok(Date.now() - t0 < 3000, "לא מחכה לנעילה זמן רב");
  assert.equal(h.ok, false);
  assert.equal(h.checks.write?.ok ?? h.checks.read?.ok, false);
  b.exec("ROLLBACK");
  b.close();
  assert.equal(deepHealth(a, f).ok, true, "חוזר להיות תקין אחרי שחרור הנעילה");
  a.close();
  for (const s of ["", "-wal", "-shm"]) fs.rmSync(f + s, { force: true });
});

test("בדיקת תקינות יומית נשמרת ומוחזרת", () => {
  const db = openDb(":memory:");
  const r = runIntegrity(db);
  assert.equal(r.ok, true);
  assert.equal(lastIntegrity(db).result, "ok");
});

test("שגיאות לקוח מקובצות לפי חתימה", () => {
  const db = openDb(":memory:");
  const ins = db.prepare("INSERT INTO client_errors (sig, message, page, created_at) VALUES (?,?,?,?)");
  const now = new Date().toISOString();
  ins.run("s1", "boom", "/a", now);
  ins.run("s1", "boom", "/b", now);
  ins.run("s2", "other", "/a", now);
  const g = groupClientErrors(db);
  assert.equal(g[0].sig, "s1");
  assert.equal(g[0].count, 2);
  assert.equal(g.length, 2);
});

test("בדיקת מיגרציה על עותק: המסד החי לא משתנה", () => {
  const f = path.join(os.tmpdir(), `ops93-mig-src-${process.pid}.db`);
  const db = openDb(f);
  const before = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  const r = migrationCheck(db, f);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, before);
  assert.equal(migrationCheck(db, ":memory:").skipped !== undefined, true);
  db.close();
  for (const s of ["", "-wal", "-shm"]) fs.rmSync(f + s, { force: true });
});

test("גיבוי: צילום אמיתי של המסד נחתם, נפתח ועובר בדיקת SQLite; מפתח שגוי וקובץ פגום נכשלים", async () => {
  const zlib = await import("node:zlib");
  const { checkSqliteFile } = await import("../src/persist.js");
  const f = path.join(os.tmpdir(), `ops93-bk-${process.pid}.db`);
  const db = openDb(f);
  const snap = path.join(os.tmpdir(), `ops93-bk-snap-${process.pid}.db`);
  db.exec(`VACUUM INTO '${snap}'`);
  const raw = fs.readFileSync(snap);
  const gz = zlib.gzipSync(raw);
  const env = { BACKUP_KEY: "k".repeat(32) };
  const sealed = sealBackup(gz, env);
  assert.equal(sealed.encrypted, true);
  assert.notDeepEqual(sealed.buf, gz);
  const opened = openBackup(sealed.buf, env);
  assert.deepEqual(opened.gz, gz);
  assert.doesNotThrow(() => checkSqliteFile(zlib.gunzipSync(opened.gz)));
  assert.throws(() => openBackup(sealed.buf, { BACKUP_KEY: "z".repeat(32) }), (e) => e.code === "LOCKED");
  const bad = Buffer.from(sealed.buf);
  bad[bad.length - 1] ^= 1;
  assert.throws(() => openBackup(bad, env), (e) => e.code === "LOCKED");
  assert.throws(() => openBackup(Buffer.from("not a backup at all"), env), (e) => e.code === "BAD");
  assert.throws(() => checkSqliteFile(Buffer.from("garbage garbage garbage garbage garbage")));
  db.close();
  for (const x of [f, snap]) for (const s of ["", "-wal", "-shm"]) fs.rmSync(x + s, { force: true });
});

test("לוג JSON: בלי IP ובלי גוף, נתיב נקי, ומדלג על בדיקות בריאות", () => {
  const lines = [];
  const mw = jsonLogMiddleware({ write: (s) => lines.push(s), enabled: () => true });
  const mk = (p) => {
    const handlers = {};
    const res = { statusCode: 200, getHeader: () => "rid1", on: (e, f) => (handlers[e] = f) };
    mw({ path: p, method: "POST", originalUrl: p + "?secret=1", ip: "1.2.3.4", body: { pw: "x" } }, res, () => {});
    handlers.finish?.();
  };
  mk("/api/users/55/note");
  mk("/api/health");
  assert.equal(lines.length, 1);
  const j = JSON.parse(lines[0]);
  assert.equal(j.p, "/api/users/:n/note");
  assert.ok(!lines[0].includes("1.2.3.4") && !lines[0].includes("secret"));
});

test("SSE: סגירה בכיבוי שולחת bye לכל החיבורים", () => {
  const got = [];
  const mk = () => ({ write: (s) => got.push(s), end: () => got.push("END"), on: () => {} });
  trackSse(mk());
  trackSse(mk());
  assert.equal(openStreams(), 2);
  assert.equal(closeStreams("restart"), 2);
  assert.ok(got.filter((x) => x.startsWith("event: bye")).length === 2);
  assert.equal(openStreams(), 0);
});

test("API: ready, health עם build, ניהול מוגן ובדיקות תקינות", async () => {
  const env = await startEnv();
  try {
    const r = await env.call("GET", "/api/ready");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, true);
    const h = await env.call("GET", "/api/health");
    assert.ok(h.body.build);
    assert.equal((await env.call("GET", "/api/admin/ops93")).status, 401);
    const a = await env.call("GET", "/api/admin/ops93", env.adminTok);
    assert.equal(a.status, 200);
    assert.equal(a.body.health.ok, true);
    assert.ok(Array.isArray(a.body.migrations));
    assert.equal((await env.call("POST", "/api/admin/ops93/integrity", env.adminTok)).body.ok, true);
    assert.equal((await env.call("POST", "/api/admin/ops93/migration-check", env.adminTok)).status, 200);
  } finally {
    env.close();
  }
});
