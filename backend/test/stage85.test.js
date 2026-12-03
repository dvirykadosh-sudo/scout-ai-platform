// שלב 85: נייד ועבודה בלי קליטה (צד השרת). סנכרון תור השינויים עם מפתח כפילות (שינוי נשלח פעמיים = מבוצע פעם אחת),
// מנויי Push (רק שירותי Push מוכרים, בהסכמה), חתימת VAPID, תזכורות שהגיע זמנן, וההרשאות.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const S = await import("../src/s85-core.js");
const env = await startEnv();
const { db, call, reg, adminTok } = env;
after(() => env.close());
const g = await reg("מדריך");
const other = await reg("אחר");
const actId = db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' LIMIT 1").get().id;
const withKey = (method, path, tok, body, key) => call(method, path, tok, body, { "Idempotency-Key": key });

describe("85א. סנכרון תור השינויים: מפתח כפילות", () => {
  it("אותה הערה שנשלחת פעמיים (הקליטה חזרה באמצע) נשמרת פעם אחת, והתשובה זהה", async () => {
    const key = "note-" + "a".repeat(20);
    const a = await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "הערה מהשטח בלי קליטה" }, key);
    const b = await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "הערה מהשטח בלי קליטה" }, key);
    assert.equal(a.status, b.status);
    assert.deepEqual(a.body, b.body);
    assert.equal(b.headers.get("idempotent-replay"), "true");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activity_notes WHERE body = 'הערה מהשטח בלי קליטה'").get().c, 1);
  });
  it("רישום הפעלה מהתור: פעם אחת", async () => {
    const key = "run-" + "b".repeat(20);
    const body = { ranOn: "2026-11-30", groupLabel: "ז1", worked: "עבד", changeNext: "" };
    for (let i = 0; i < 3; i++) await withKey("POST", `/api/activities/${actId}/runs`, g.token, body, key);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM runs WHERE user_id = ? AND group_label = 'ז1'").get(g.id).c, 1);
  });
  it("מפתחות שונים = שני שינויים", async () => {
    await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "שתיים א" }, "k1-xxxxxxxxxx");
    await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "שתיים ב" }, "k2-xxxxxxxxxx");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activity_notes WHERE body LIKE 'שתיים%'").get().c, 2);
  });
  it("המפתח שייך למשתמש: משתמש אחר עם אותו מפתח מבצע בעצמו", async () => {
    const key = "shared-key-123456";
    await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "של המדריך" }, key);
    const r = await withKey("POST", `/api/activities/${actId}/notes`, other.token, { body: "של האחר" }, key);
    assert.notEqual(r.headers.get("idempotent-replay"), "true");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activity_notes WHERE body = 'של האחר'").get().c, 1);
  });
  it("אותו מפתח לנתיב אחר: 422", async () => {
    const key = "mismatch-key-1234";
    await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "ראשונה" }, key);
    assert.equal((await withKey("POST", `/api/activities/${actId}/runs`, g.token, { ranOn: "2026-11-30" }, key)).status, 422);
  });
  it("שגיאת קלט נשמרת (לא תצליח גם בפעם הבאה), ומפתח לא תקין נדחה", async () => {
    const key = "bad-input-key-999";
    const a = await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "" }, key);
    assert.equal(a.status, 400);
    assert.equal((await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "" }, key)).headers.get("idempotent-replay"), "true");
    assert.equal((await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "x" }, "short")).status, 400);
    assert.equal((await withKey("POST", `/api/activities/${actId}/notes`, g.token, { body: "x" }, "bad key with spaces!!")).status, 400);
  });
  it("מחיקה מהתור פעמיים: הראשונה מוחקת, השנייה מקבלת את אותה תשובה (ולא 404)", async () => {
    const id = db.prepare("INSERT INTO activity_notes (activity_id, user_id, author_name, body, created_at) VALUES (?,?,?,?,?)").run(actId, g.id, g.name, "למחיקה", new Date().toISOString()).lastInsertRowid;
    const key = "del-key-123456789";
    const a = await withKey("DELETE", `/api/notes/${id}`, g.token, undefined, key);
    const b = await withKey("DELETE", `/api/notes/${id}`, g.token, undefined, key);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
  });
  it("אורח ו-GET: בלי שמירה", async () => {
    const before = db.prepare("SELECT COUNT(*) AS c FROM s85_idem").get().c;
    await call("GET", `/api/activities/${actId}`, null, undefined, { "Idempotency-Key": "get-key-12345678" });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM s85_idem").get().c, before);
  });
});

describe("85ב. כתובת Push: רק שירותי Push מוכרים", () => {
  it("מקבל FCM, מוזילה, אפל ו-Windows", () => {
    for (const u of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/QF8", "https://wns2-db5p.notify.windows.com/w/?token=x"]) assert.ok(S.validPushEndpoint(u), u);
  });
  it("דוחה כל כתובת אחרת (כדי שהשרת לא ישמש לשליחת בקשות לכל מקום)", () => {
    for (const u of ["http://fcm.googleapis.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/x", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://localhost/x", "https://169.254.169.254/latest", "not a url", "https://fcm.googleapis.com/" + "a".repeat(800)]) assert.ok(!S.validPushEndpoint(u), u);
  });
});

describe("85ג. VAPID ותזכורות", () => {
  it("חתימת VAPID מאומתת במפתח הציבורי, עם קהל ותפוגה", () => {
    const k = S.generateVapid();
    assert.equal(Buffer.from(k.publicKey, "base64url").length, 65);
    const h = S.vapidHeader("https://fcm.googleapis.com/fcm/send/abc", k, "mailto:a@b.c", 1_000_000);
    const p = S.verifyVapid(h, k.publicKey);
    assert.deepEqual(p, { aud: "https://fcm.googleapis.com", exp: 1_000_000 + 43_200, sub: "mailto:a@b.c" });
    assert.equal(S.verifyVapid(h, S.generateVapid().publicKey), null, "מפתח אחר לא מאמת");
  });
  it("שעון ישראל, כולל שעון חורף וקיץ", () => {
    assert.equal(new Date(S.ilToMs("2026-01-15", "17:00")).toISOString(), "2026-01-15T15:00:00.000Z");
    assert.equal(new Date(S.ilToMs("2026-07-15", "17:00")).toISOString(), "2026-07-15T14:00:00.000Z");
  });
  it("רק שיבוצים שמתחילים בחלון, שלא התחילו ושלא נשלחו", () => {
    const now = S.ilToMs("2026-12-02", "15:00");
    const rows = [
      { id: 1, date: "2026-12-02", time: "16:30" },
      { id: 2, date: "2026-12-02", time: "18:00" },
      { id: 3, date: "2026-12-02", time: "15:05" },
      { id: 4, date: "2026-12-02", time: "14:00" },
      { id: 5, date: "2026-12-02", time: "16:00" },
      { id: 6, date: "2026-12-02", time: "" },
    ];
    const due = S.dueReminders(rows, { nowMs: now, hoursBefore: 2, sent: new Set([5]) });
    assert.deepEqual(due.map((r) => r.id), [1]);
    assert.equal(due[0].minutes, 90);
  });
});

describe("85ד. Push דרך ה-API", () => {
  const fcm = "https://fcm.googleapis.com/fcm/send/test-device-1";
  it("מפתח ציבורי פתוח לכולם; הרשמה רק למחובר ורק לכתובת מוכרת", async () => {
    const k = await call("GET", "/api/s85/push/key");
    assert.equal(k.body.enabled, true);
    assert.equal(Buffer.from(k.body.publicKey, "base64url").length, 65);
    assert.equal((await call("POST", "/api/s85/push/subscribe", null, { endpoint: fcm })).status, 401);
    assert.equal((await call("POST", "/api/s85/push/subscribe", g.token, { endpoint: "https://evil.com/x" })).status, 400);
    assert.equal((await call("POST", "/api/s85/push/subscribe", g.token, { endpoint: fcm, hoursBefore: 3 })).status, 201);
    assert.equal((await call("GET", "/api/s85/push/me", g.token)).body.devices, 1);
  });
  it("תזכורת לפני פעולה ביומן: נשלחת פעם אחת, חתומה, בלי תוכן; וה-service worker מקבל את הנוסח", async () => {
    const sent = [];
    const now = Date.now();
    const start = new Date(now + 90 * 60_000);
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(start);
    const get = (t) => parts.find((p) => p.type === t).value;
    db.prepare("INSERT INTO schedule (user_id, activity_id, title, date, time, created_at) VALUES (?,?,?,?,?,?)").run(g.id, actId, "פעולה בדיקה", `${get("year")}-${get("month")}-${get("day")}`, `${get("hour")}:${get("minute")}`, new Date(now - 86_400_000).toISOString());
    // ספק Push מזויף: אף בקשה לא יוצאת לרשת. registerS85Routes על "אפליקציה" ריקה חושף את מנגנון השליחה
    const { registerS85Routes } = await import("../src/routes-s85.js");
    const noop = () => (_q, _s, n) => n();
    const fakeApp = { locals: { s85Fetch: async (url, opts) => (sent.push({ url, opts }), { status: 201 }) }, get() {}, post() {}, put() {}, delete() {} };
    registerS85Routes(fakeApp, { db, limiter: noop, fail: (c, m) => ({ error: { code: c, message: m } }), requireUser: noop, requireAdmin: noop, timers: false });
    assert.equal(await fakeApp.locals.s85RunPush(now), 1);
    assert.equal(await fakeApp.locals.s85RunPush(now), 0, "לא נשלחת פעמיים");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, fcm);
    assert.match(sent[0].opts.headers.Authorization, /^vapid t=.+, k=/);
    assert.equal(sent[0].opts.body, undefined, "בלי תוכן");
    const pub = (await call("GET", "/api/s85/push/key")).body.publicKey;
    assert.ok(S.verifyVapid(sent[0].opts.headers.Authorization, pub), "חתום במפתח של השרת");
    const latest = await call("POST", "/api/s85/push/latest", null, { endpoint: fcm });
    const title = db.prepare("SELECT title FROM activities WHERE id = ?").get(actId).title;
    assert.ok(latest.body.body.includes(title), latest.body.body);
    assert.match(latest.body.body, /^בעוד/);
    assert.equal(latest.body.url, "/calendar");
    const unknown = await call("POST", "/api/s85/push/latest", null, { endpoint: "https://fcm.googleapis.com/fcm/send/other" });
    assert.ok(!unknown.body.body.includes(title), "מנוי אחר לא רואה את התזכורת");
  });
  it("מנוי שבוטל בדפדפן (410) נמחק", async () => {
    const { registerS85Routes } = await import("../src/routes-s85.js");
    const fakeApp = { locals: { s85Fetch: async () => ({ status: 410 }) }, get() {}, post() {}, put() {}, delete() {} };
    registerS85Routes(fakeApp, { db, limiter: () => null, fail: () => null, requireUser: () => null, requireAdmin: () => null, timers: false });
    db.prepare("DELETE FROM s85_push_sent").run();
    await fakeApp.locals.s85RunPush(Date.now());
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM s85_push WHERE endpoint LIKE '%test-device-1'").get().c, 0);
  });
  it("ביטול, הגבלת 5 מכשירים, וכיבוי מהאדמין", async () => {
    for (let i = 0; i < 5; i++) assert.equal((await call("POST", "/api/s85/push/subscribe", g.token, { endpoint: `https://fcm.googleapis.com/fcm/send/d${i}` })).status, 201);
    assert.equal((await call("POST", "/api/s85/push/subscribe", g.token, { endpoint: "https://fcm.googleapis.com/fcm/send/d9" })).status, 409);
    assert.equal((await call("DELETE", "/api/s85/push/subscribe", g.token, { endpoint: "https://fcm.googleapis.com/fcm/send/d0" })).status, 200);
    assert.equal((await call("DELETE", "/api/s85/push/subscribe", other.token, { endpoint: "https://fcm.googleapis.com/fcm/send/d1" })).status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM s85_push WHERE user_id = ?").get(g.id).c, 4, "משתמש אחר לא מוחק מנוי שלא שלו");
    assert.equal((await call("PUT", "/api/admin/s85/settings", g.token, { pushOff: true })).status, 401);
    assert.equal((await call("PUT", "/api/admin/s85/settings", adminTok, { pushOff: true })).status, 200);
    assert.equal((await call("GET", "/api/s85/push/key")).body.enabled, false);
    assert.equal((await call("POST", "/api/s85/push/subscribe", g.token, { endpoint: "https://fcm.googleapis.com/fcm/send/z" })).status, 503);
    await call("PUT", "/api/admin/s85/settings", adminTok, { pushOff: false });
    const st = await call("GET", "/api/admin/s85/status", adminTok);
    assert.equal(st.body.subscriptions, 4);
    assert.ok(st.body.budget.js > 0);
  });
});
