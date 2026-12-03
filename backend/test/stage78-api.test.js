// שלב 78 (API): הצהרות הורים עם מחיקה אוטומטית, קישורי מיקום שפגים, נוסח אירוע מאושר, שידור "אירוע" בחדר,
// הוצאת המידע הרגיש מהגיבויים, ובדיקה שאין שום מידע רפואי נשמר (גם כשמנסים לשלוח).
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";
import * as sse from "../../frontend/src/lib/field.ts";

const env = await startEnv();
const { db, call, reg, adminTok, base } = env;
const C = await import("../src/cal76-core.js");
const O = await import("../src/organizer.js");
const { purgeField78, deleteOn } = await import("../src/field78-core.js");
const { createBackup } = await import("../src/backup.js");
const { scrubSensitive } = await import("../src/field78-schema.js");

const T = O.israelToday();
const D = (n) => C.addDays(T, n);
let a, b;
const form = (o = {}, u = a) => call("POST", "/api/field78/forms", u.token, { title: "טיול שבט", place: "פארק הירקון", eventDate: D(3), keepDays: 7, ...o });
const ans = (token, o = {}) => call("POST", `/api/field78/decl/${token}`, null, { childName: "דנה לוי", parentName: "רונית לוי", phone: "050-1234567", agree: true, ...o });
const readIncidentRow = () => db.prepare("SELECT value FROM settings WHERE key = 'f78.incident'").get();
const count = (t) => db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;

before(async () => {
  a = await reg("אורי");
  b = await reg("בת-חן");
});
after(() => env.close());

describe("78ה. כל נתיב מדריך דורש התחברות; נתיבים ציבוריים לא חושפים כלום בלי אסימון", () => {
  const owner = [
    ["GET", "/api/field78/forms"], ["POST", "/api/field78/forms"], ["GET", "/api/field78/forms/1"], ["PATCH", "/api/field78/forms/1"], ["DELETE", "/api/field78/forms/1"],
    ["DELETE", "/api/field78/forms/1/answers/1"], ["GET", "/api/field78/locs"], ["POST", "/api/field78/locs"], ["PUT", "/api/field78/locs/" + "a".repeat(24)], ["DELETE", "/api/field78/locs/" + "a".repeat(24)],
  ];
  for (const [m, p] of owner) it(`${m} ${p.replace(/a{24}/, "…")} בלי התחברות: 401`, async () => assert.equal((await call(m, p, null, m === "GET" || m === "DELETE" ? undefined : {})).status, 401));
  it("PUT של נוסח האירוע דורש אדמין", async () => {
    assert.equal((await call("PUT", "/api/field78/incident", null, { steps: ["אחד שניים"], approve: false })).status, 401);
    assert.ok([401, 403].includes((await call("PUT", "/api/field78/incident", a.token, { steps: ["אחד שניים"], approve: false })).status), "מדריך רגיל לא יכול לשנות את נוסח האירוע");
    assert.equal(readIncidentRow(), undefined, "ושום דבר לא נשמר");
  });
  it("אסימון שגוי או קצר: 404, בלי הבדל בין 'לא קיים' ל'פג'", async () => {
    assert.equal((await call("GET", "/api/field78/decl/abc")).status, 404);
    assert.equal((await call("GET", "/api/field78/decl/" + "x".repeat(24))).status, 404);
    assert.equal((await call("GET", "/api/field78/loc/" + "x".repeat(24))).status, 404);
    assert.equal((await ans("x".repeat(24))).status, 404);
  });
});

describe("78ו. נוסח אירוע מאושר על ידי האדמין", () => {
  it("בלי נוסח שמור: אין סעיפים ולא מאושר (הלקוח משתמש בטיוטת ברירת מחדל ומסמן אותה)", async () => {
    const r = await call("GET", "/api/field78/incident");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { steps: null, approved: false, approvedBy: null, at: null });
  });
  it("אדמין שומר נוסח כטיוטה, ואחר כך מאשר; כל אחד (גם בלי התחברות) קורא", async () => {
    const steps = ["עוצרים את הפעילות", "  סופרים   ראש  ", "מעדכנים את האחראי"];
    let r = await call("PUT", "/api/field78/incident", adminTok, { steps, approve: false });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.steps, ["עוצרים את הפעילות", "סופרים ראש", "מעדכנים את האחראי"]);
    assert.equal(r.body.approved, false);
    r = await call("PUT", "/api/field78/incident", adminTok, { steps, approve: true });
    assert.equal(r.body.approved, true);
    assert.equal(r.body.approvedBy, "admin");
    const pub = await call("GET", "/api/field78/incident");
    assert.equal(pub.body.approved, true);
    assert.equal(pub.body.steps.length, 3);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'field78.incident'").get(), "נרשם ביומן הביקורת");
  });
  it("קלט שגוי נדחה: ריק, סעיף ארוך מדי, יותר מדי סעיפים, שדה לא מוכר", async () => {
    for (const body of [{ steps: [], approve: true }, { steps: ["x".repeat(301)], approve: true }, { steps: Array(13).fill("סעיף תקין"), approve: true }, { steps: ["סעיף תקין"], approve: true, extra: 1 }, { steps: ["ab"], approve: true }]) {
      assert.equal((await call("PUT", "/api/field78/incident", adminTok, body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
  });
});

describe("78ז. הצהרות הורים: יצירה, הגשה, הרשאות", () => {
  it("יצירה: אסימון בן 24 תווים, תאריך מחיקה לפי הימים שהמדריך קבע", async () => {
    const r = await form({ eventDate: D(3), keepDays: 7 });
    assert.equal(r.status, 201);
    assert.match(r.body.token, /^[A-Za-z0-9_-]{24}$/);
    assert.equal(r.body.deleteOn, D(10));
    assert.equal(r.body.keepDays, 7);
    assert.equal(r.body.open, true);
    assert.equal(r.body.answers, 0);
  });
  it("אימות קלט: תאריך שעבר, ימי שמירה מחוץ לטווח, שדה לא מוכר, תאריך רחוק", async () => {
    for (const [o, why] of [[{ eventDate: D(-1) }, "עבר"], [{ keepDays: 0 }, "0 ימים"], [{ keepDays: 61 }, "61 ימים"], [{ keepDays: 2.5 }, "שבר"], [{ eventDate: "2026-02-30" }, "תאריך לא קיים"], [{ eventDate: D(500) }, "רחוק"], [{ title: "א" }, "כותרת"], [{ health: "x" }, "שדה לא מוכר"]]) {
      assert.equal((await form(o)).status, 400, why);
    }
  });
  it("הורה בלי חשבון רואה רק את מה שצריך כדי למלא: בלי שם המדריך, בלי כמות תשובות", async () => {
    const f = (await form({ title: "ערב מדורה", eventDate: D(1), keepDays: 5 })).body;
    const r = await call("GET", `/api/field78/decl/${f.token}`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body).sort(), ["deleteOn", "eventDate", "keepDays", "open", "place", "statement", "title"]);
    assert.equal(r.body.deleteOn, D(6));
    assert.match(r.body.statement, /לא ממלאים מידע רפואי/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
  });
  it("הגשה תקינה נשמרת ומופיעה למדריך, ורק לו", async () => {
    const f = (await form({ title: "טיול לים", eventDate: D(2) })).body;
    const r = await ans(f.token, { childName: "נועם כהן", parentName: "שרה כהן", phone: "+972 50 111 2222", pickupName: "סבתא רחל" });
    assert.equal(r.status, 201);
    assert.equal(r.body.deleteOn, f.deleteOn);
    const mine = await call("GET", `/api/field78/forms/${f.id}`, a.token);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.answers, 1);
    assert.deepEqual({ ...mine.body.list[0], id: 0, at: "" }, { id: 0, childName: "נועם כהן", parentName: "שרה כהן", phone: "+972 50 111 2222", pickupName: "סבתא רחל", at: "" });
    // מדריך אחר לא רואה, לא סוגר, לא מוחק (IDOR)
    assert.equal((await call("GET", `/api/field78/forms/${f.id}`, b.token)).status, 404);
    assert.equal((await call("PATCH", `/api/field78/forms/${f.id}`, b.token, { closed: true })).status, 404);
    assert.equal((await call("DELETE", `/api/field78/forms/${f.id}`, b.token)).status, 404);
    assert.equal((await call("DELETE", `/api/field78/forms/${f.id}/answers/${mine.body.list[0].id}`, b.token)).status, 404);
    assert.equal(count("f78_answers") > 0, true);
    const list = await call("GET", "/api/field78/forms", b.token);
    assert.equal(list.body.forms.some((x) => x.id === f.id), false);
  });
  it("אימות הגשה: טלפון, שמות, אישור חובה, שדה לא מוכר, כפילות", async () => {
    const f = (await form()).body;
    assert.equal((await ans(f.token, { phone: "abc" })).status, 400);
    assert.equal((await ans(f.token, { phone: "12" })).status, 400);
    assert.equal((await ans(f.token, { childName: "ד" })).status, 400);
    assert.equal((await ans(f.token, { agree: false })).status, 400);
    assert.equal((await ans(f.token, { agree: undefined })).status, 400);
    assert.equal((await ans(f.token, { note: "אלרגית לבוטנים" })).status, 400);
    assert.equal((await ans(f.token)).status, 201);
    assert.equal((await ans(f.token, { childName: "דנה  לוי".replace("  ", " ") })).status, 409, "אותה ילדה ואותו טלפון");
    assert.equal((await ans(f.token, { childName: "דנה לוי", phone: "050-7654321" })).status, 201, "טלפון אחר: מותר");
  });
  it("שדה הפיתיון: מילוי שלו מחזיר הצלחה מדומה ולא שומר", async () => {
    const f = (await form()).body;
    const before = count("f78_answers");
    const r = await ans(f.token, { website: "http://spam.example" });
    assert.equal(r.status, 200);
    assert.equal(count("f78_answers"), before);
  });
  it("טופס סגור, או אחרי תאריך הפעילות: אי אפשר להגיש", async () => {
    const f = (await form()).body;
    assert.equal((await call("PATCH", `/api/field78/forms/${f.id}`, a.token, { closed: true })).body.open, false);
    assert.equal((await ans(f.token)).status, 409);
    assert.equal((await call("GET", `/api/field78/decl/${f.token}`)).body.open, false);
    await call("PATCH", `/api/field78/forms/${f.id}`, a.token, { closed: false });
    assert.equal((await ans(f.token)).status, 201);
    db.prepare("UPDATE f78_forms SET event_date = ? WHERE id = ?").run(D(-1), f.id);
    assert.equal((await ans(f.token, { childName: "יובל" })).status, 409, "אחרי תאריך הפעילות");
  });
  it("תקרה של 300 תשובות לטופס", async () => {
    const f = (await form()).body;
    const ins = db.prepare("INSERT INTO f78_answers (form_id, child_name, parent_name, phone, created_at) VALUES (?,?,?,?,?)");
    for (let i = 0; i < 300; i++) ins.run(f.id, `ילד ${i}`, "הורה", "050-0000000", new Date().toISOString());
    assert.equal((await ans(f.token, { childName: "עוד אחד" })).status, 409);
  });
  it("תקרה של 20 טפסים למדריך", async () => {
    const u = await reg("רבים");
    for (let i = 0; i < 20; i++) assert.equal((await form({}, u)).status, 201);
    assert.equal((await form({}, u)).status, 409);
  });
  it("מחיקת תשובה בודדת ומחיקת טופס מוחקות את התשובות", async () => {
    const f = (await form()).body;
    await ans(f.token);
    await ans(f.token, { childName: "תמר" });
    const d = (await call("GET", `/api/field78/forms/${f.id}`, a.token)).body;
    assert.equal((await call("DELETE", `/api/field78/forms/${f.id}/answers/${d.list[0].id}`, a.token)).status, 200);
    assert.equal((await call("GET", `/api/field78/forms/${f.id}`, a.token)).body.answers, 1);
    const r = await call("DELETE", `/api/field78/forms/${f.id}`, a.token);
    assert.deepEqual(r.body, { ok: true, deletedAnswers: 1 });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c, 0);
    assert.equal((await call("GET", `/api/field78/decl/${f.token}`)).status, 404);
  });
  it("מחיקת משתמש מוחקת את הטפסים והתשובות שלו", async () => {
    const u = await reg("נמחק");
    const f = (await form({}, u)).body;
    await ans(f.token);
    await call("POST", "/api/field78/locs", u.token, { lat: 32, lon: 34.8, hours: 2 });
    db.prepare("DELETE FROM users WHERE id = ?").run(u.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_forms WHERE owner_id = ?").get(u.id).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_locs WHERE owner_id = ?").get(u.id).c, 0);
  });
});

describe("78ח. מחיקה אוטומטית", () => {
  it("נשמר עד תאריך המחיקה כולל, ונמחק (טופס ותשובות) יום אחריו", async () => {
    const f = (await form({ eventDate: D(0), keepDays: 3 })).body;
    await ans(f.token);
    await ans(f.token, { childName: "רותם" });
    assert.equal(f.deleteOn, D(3));
    let r = purgeField78(db, { today: D(3) });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c, 2, "ביום האחרון עדיין קיים");
    r = purgeField78(db, { today: D(4) });
    assert.ok(r.forms >= 1 && r.answers >= 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_forms WHERE id = ?").get(f.id).c, 0);
  });
  it("טופס אחר שעדיין בתוקף לא נפגע", async () => {
    const keep = (await form({ eventDate: D(5), keepDays: 10 })).body;
    await ans(keep.token);
    purgeField78(db, { today: D(6) });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(keep.id).c, 1);
  });
  it("מחיקה עצלה: גם בלי המשימה התקופתית, קריאה בשרת שהתעורר מוחקת (ההורה כבר לא רואה את הטופס)", async () => {
    const f = (await form()).body;
    await ans(f.token);
    db.prepare("UPDATE f78_forms SET delete_on = ? WHERE id = ?").run(D(-1), f.id);
    assert.equal((await call("GET", `/api/field78/decl/${f.token}`)).status, 404);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c, 0, "התשובות נמחקו פיזית");
  });
  it("המשימה התקופתית של השרת (ops) מפעילה את המחיקה", async () => {
    const f = (await form()).body;
    await ans(f.token);
    db.prepare("UPDATE f78_forms SET delete_on = ? WHERE id = ?").run(D(-1), f.id);
    const src = fs.readFileSync(new URL("../src/ops.js", import.meta.url), "utf8");
    assert.match(src, /purgeField78\(db\)/, "ops.js קורא למחיקה");
    purgeField78(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_forms WHERE id = ?").get(f.id).c, 0);
  });
  it("deleteOn בשרת זהה לחישוב שהמדריך רואה בלקוח", () => {
    assert.equal(deleteOn("2026-12-28", 7), "2027-01-04");
  });
});

describe("78ט. קישור מיקום זמני לצוות", () => {
  it("יצירה: תוקף בשעות, קואורדינטות מעוגלות, וקריאה ציבורית בלי פרטי בעלים", async () => {
    const r = await call("POST", "/api/field78/locs", a.token, { lat: 31.9730049, lon: 34.7890123, label: "נקודת איסוף", hours: 3 });
    assert.equal(r.status, 201);
    assert.match(r.body.token, /^[A-Za-z0-9_-]{24}$/);
    assert.equal(r.body.lat, 31.973);
    assert.equal(r.body.lon, 34.78901);
    assert.ok(r.body.minutesLeft >= 179 && r.body.minutesLeft <= 180);
    const pub = await call("GET", `/api/field78/loc/${r.body.token}`);
    assert.equal(pub.status, 200);
    assert.deepEqual(Object.keys(pub.body).sort(), ["expiresAt", "label", "lat", "lon", "minutesLeft", "updatedAt"]);
    assert.equal(pub.headers.get("cache-control"), "no-store");
  });
  it("אימות קלט: שעות 1..12, קואורדינטות תקינות, שדה לא מוכר", async () => {
    for (const body of [{ lat: 32, lon: 34, hours: 0 }, { lat: 32, lon: 34, hours: 13 }, { lat: 91, lon: 34, hours: 2 }, { lat: 32, lon: 181, hours: 2 }, { lat: "32", lon: 34, hours: 2 }, { lat: 32, lon: 34, hours: 2, x: 1 }, { lat: 32, lon: 34 }]) {
      assert.equal((await call("POST", "/api/field78/locs", a.token, body)).status, 400, JSON.stringify(body));
    }
  });
  it("עדכון מיקום: רק הבעלים, והתפוגה לא מתארכת", async () => {
    const r = (await call("POST", "/api/field78/locs", b.token, { lat: 32, lon: 34.8, hours: 1 })).body;
    const up = await call("PUT", `/api/field78/locs/${r.token}`, b.token, { lat: 32.1, lon: 34.9 });
    assert.equal(up.status, 200);
    assert.equal(up.body.lat, 32.1);
    assert.equal(up.body.expiresAt, r.expiresAt, "התפוגה קבועה");
    assert.equal((await call("PUT", `/api/field78/locs/${r.token}`, a.token, { lat: 1, lon: 1 })).status, 404);
    assert.equal((await call("DELETE", `/api/field78/locs/${r.token}`, a.token)).status, 404);
    assert.equal((await call("DELETE", `/api/field78/locs/${r.token}`, b.token)).status, 200);
    assert.equal((await call("GET", `/api/field78/loc/${r.token}`)).status, 404);
  });
  it("פג תוקף: הקישור לא עובד והשורה נמחקת", async () => {
    const r = (await call("POST", "/api/field78/locs", a.token, { lat: 32, lon: 34.8, hours: 1 })).body;
    db.prepare("UPDATE f78_locs SET expires_at = ? WHERE token = ?").run(Date.now() - 1000, r.token);
    assert.equal((await call("GET", `/api/field78/loc/${r.token}`)).status, 404);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_locs WHERE token = ?").get(r.token).c, 0);
  });
  it("purgeField78 מוחק לפי שעון מוזרק (בדיקה דטרמיניסטית)", async () => {
    const r = (await call("POST", "/api/field78/locs", a.token, { lat: 32, lon: 34.8, hours: 2 })).body;
    assert.equal(purgeField78(db, { now: r.expiresAt - 1 }).locs, 0);
    assert.equal(purgeField78(db, { now: r.expiresAt }).locs >= 1, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM f78_locs WHERE token = ?").get(r.token).c, 0);
  });
  it("תקרה של 5 קישורים פעילים למדריך", async () => {
    const u = await reg("מיקומים");
    for (let i = 0; i < 5; i++) assert.equal((await call("POST", "/api/field78/locs", u.token, { lat: 32, lon: 34.8, hours: 1 })).status, 201);
    assert.equal((await call("POST", "/api/field78/locs", u.token, { lat: 32, lon: 34.8, hours: 1 })).status, 409);
    assert.equal((await call("GET", "/api/field78/locs", u.token)).body.locs.length, 5);
  });
});

describe("78י. שידור 'אירוע' בחדר שטח אמיתי (SSE)", () => {
  const openStream = (code, cid) =>
    new Promise((resolve, reject) => {
      const msgs = [];
      let rest = "";
      const waiters = [];
      const req = http.get(`${base}/api/field/rooms/${code}/stream?cid=${cid}`, { agent: false }, (res) => {
        res.setEncoding("utf8");
        res.on("data", (d) => {
          const p = sse.parseSse(rest + d);
          rest = p.rest;
          for (const m of p.messages) msgs.push({ event: m.event, ...JSON.parse(m.data) });
          for (const w of [...waiters]) if (msgs.some(w.pred)) (waiters.splice(waiters.indexOf(w), 1), w.ok(msgs.find(w.pred)));
        });
        resolve({
          msgs,
          wait: (pred, ms = 3000) =>
            new Promise((ok, no) => {
              const hit = msgs.find(pred);
              if (hit) return ok(hit);
              waiters.push({ pred, ok });
              setTimeout(() => no(new Error("timeout, got: " + JSON.stringify(msgs))), ms).unref?.();
            }),
          close: () => req.destroy(),
        });
      });
      req.on("error", (e) => (e.code === "ECONNRESET" ? null : reject(e)));
    });
  const act = () => db.prepare("SELECT id FROM activities LIMIT 1").get().id;
  const alert = (code, cid, kind) => call("POST", `/api/field/rooms/${code}/incident`, null, { cid, kind });

  it("מדריך לוחץ 'אירוע': כל האחרים בחדר מקבלים מיד, השולח לא, ומי שמצטרף אחר כך מקבל אותו ב-hello", async () => {
    const { code } = (await call("POST", "/api/field/rooms", a.token, { activityId: act() })).body;
    const A = "a1".repeat(8), B = "b2".repeat(8), Cc = "c3".repeat(8);
    const sa = await openStream(code, A);
    const sb = await openStream(code, B);
    await sa.wait((m) => m.event === "hello");
    await sb.wait((m) => m.event === "hello");
    const r = await alert(code, A, "incident");
    assert.equal(r.status, 200);
    assert.equal(r.body.members, 2);
    const got = await sb.wait((m) => m.event === "incident");
    assert.equal(got.kind, "incident");
    assert.ok(Math.abs(got.at - Date.now()) < 5000);
    assert.deepEqual(Object.keys(got).sort(), ["at", "event", "kind", "members"], "אין שם ואין טקסט חופשי");
    assert.ok(!sa.msgs.some((m) => m.event === "incident"), "השולח לא מקבל הד");
    const sc = await openStream(code, Cc);
    const late = await sc.wait((m) => m.event === "hello");
    assert.equal(late.alert.kind, "incident");
    assert.equal((await alert(code, B, "all_clear")).status, 200);
    await sa.wait((m) => m.event === "incident" && m.kind === "all_clear");
    const sd = await openStream(code, "d4".repeat(8));
    assert.equal("alert" in (await sd.wait((m) => m.event === "hello")), false);
    for (const s of [sa, sb, sc, sd]) s.close();
    await call("DELETE", `/api/field/rooms/${code}`, a.token);
  });
  it("אימות: סוג לא מוכר, מזהה שגוי, חיבור שלא קיים, קוד לא קיים", async () => {
    const { code } = (await call("POST", "/api/field/rooms", a.token, { activityId: act() })).body;
    const A = "a1".repeat(8);
    const sa = await openStream(code, A);
    await sa.wait((m) => m.event === "hello");
    assert.equal((await alert(code, A, "boom")).status, 400);
    assert.equal((await call("POST", `/api/field/rooms/${code}/incident`, null, { cid: A, kind: "incident", text: "יוסי נפל" })).status, 400, "אין טקסט חופשי");
    assert.equal((await alert(code, "zz", "incident")).status, 400);
    assert.equal((await alert(code, "e5".repeat(8), "incident")).status, 409);
    assert.equal((await alert("ZZZZZZ", A, "incident")).status, 409);
    assert.equal((await alert("bad", A, "incident")).status, 400);
    sa.close();
    await call("DELETE", `/api/field/rooms/${code}`, a.token);
  });
});

describe("78כ. אין מידע רפואי ואין קשר חירום בשרת, לא כברירת מחדל ולא בכוח", () => {
  const MARKER = "ZZ-MEDICAL-MARKER-9F3A";
  it("ניסיון לשלוח שדות רפואיים בכל מקום שמקבל גוף: נדחה (strict) ולא נשמר", async () => {
    const f = (await form()).body;
    for (const key of ["medical", "health", "allergies", "medication", "diagnosis", "note", "notes", "condition"]) {
      assert.equal((await ans(f.token, { [key]: MARKER })).status, 400, `הגשה עם ${key}`);
      assert.equal((await form({ [key]: MARKER })).status, 400, `טופס עם ${key}`);
      assert.equal((await call("POST", "/api/field78/locs", a.token, { lat: 32, lon: 34, hours: 1, [key]: MARKER })).status, 400, `מיקום עם ${key}`);
    }
    // אפילו שם חניך שמכיל טקסט כזה נשמר רק בשדה השם (מוגבל ל-40 תווים), לא בשדה אחר
    assert.equal((await ans(f.token, { childName: MARKER })).status, 201);
  });
  it("אין נתיב שמקבל רשימות קשר חירום של חניכים", async () => {
    for (const p of ["/api/field78/contacts", "/api/field78/emergency", "/api/field78/medical", "/api/field78/health", "/api/field/contacts"]) {
      for (const m of ["GET", "POST", "PUT"]) assert.equal((await call(m, p, a.token, m === "GET" ? undefined : { child: MARKER, phone: "050-1112222" })).status, 404, `${m} ${p}`);
    }
  });
  it("חיפוש הסימן בכל עמודות הטקסט בכל הטבלאות: מופיע רק בשם החניך, ובשום מקום אחר", () => {
    const hits = [];
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
      for (const col of db.prepare(`PRAGMA table_info("${name}")`).all()) {
        if (!/CHAR|TEXT|CLOB|^$/i.test(col.type)) continue;
        const n = db.prepare(`SELECT COUNT(*) AS c FROM "${name}" WHERE "${col.name}" LIKE ?`).get(`%${MARKER}%`).c;
        if (n) hits.push(`${name}.${col.name}`);
      }
    }
    assert.deepEqual(hits.filter((h) => h !== "f78_answers.child_name"), []);
  });
  it("הצהרת ההורה מציגה הפניה רפואית רק כמשפט 'לא ממלאים מידע רפואי'", async () => {
    const f = (await form({ statement: "" })).body;
    const r = (await call("GET", `/api/field78/decl/${f.token}`)).body;
    assert.match(r.statement, /לא ממלאים מידע רפואי/);
    assert.doesNotMatch(r.statement, /אלרגי|תרופ|מחל|אבחנ/);
  });
});

describe("78ל. גיבויים לא כוללים הצהרות הורים וקישורי מיקום", () => {
  it("קובץ גיבוי, צילום ל-GitHub ומייל מוצפן: הטבלאות הרגישות ריקות, כל השאר שלם", async () => {
    const f = (await form()).body;
    await ans(f.token, { childName: "בדיקת גיבוי" });
    await call("POST", "/api/field78/locs", a.token, { lat: 32, lon: 34.8, hours: 2 });
    assert.ok(count("f78_answers") > 0 && count("f78_locs") > 0 && count("f78_forms") > 0, "בשרת החי יש נתונים");
    const users = count("users");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m78-bak-"));
    const bk = createBackup(db, dir);
    const { DatabaseSync } = await import("node:sqlite");
    const copy = new DatabaseSync(path.join(dir, bk.name), { readOnly: true });
    for (const t of ["f78_answers", "f78_forms", "f78_locs"]) assert.equal(copy.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c, 0, t);
    assert.equal(copy.prepare("SELECT COUNT(*) AS c FROM users").get().c, users, "שאר הנתונים נשמרו");
    copy.close();
    assert.equal(fs.readFileSync(path.join(dir, bk.name)).includes(Buffer.from("בדיקת גיבוי")), false, "גם בעמודים פנויים אין שאריות");
    // ובשרת החי הנתונים נשארו
    assert.ok(count("f78_answers") > 0);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("scrubSensitive על קובץ ישן בלי הטבלאות לא נכשל", async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const file = path.join(os.tmpdir(), `m78-old-${process.pid}.db`);
    const d = new DatabaseSync(file);
    d.exec("CREATE TABLE x (a TEXT); INSERT INTO x VALUES ('keep')");
    d.close();
    assert.doesNotThrow(() => scrubSensitive(file));
    const r = new DatabaseSync(file, { readOnly: true });
    assert.equal(r.prepare("SELECT a FROM x").get().a, "keep");
    r.close();
    fs.rmSync(file, { force: true });
  });
  it("כל ארבעת מסלולי היצוא של המסד קוראים ל-scrubSensitive", () => {
    const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    for (const f of ["backup.js", "persist.js", "ops.js", "routes-system.js"]) assert.match(read(f), /scrubSensitive\(/, f);
  });
});
