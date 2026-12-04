// שלב 134: "לוח הורים": קישור סודי לצפייה בלבד, בלי שמות, בלי שם המדריך, בלי ציוד פנימי ובלי הערות.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg } = env;
after(() => env.close());
const O = await import("../src/organizer.js");
const C = await import("../src/cal76-core.js");
const T = O.israelToday();

const mkLink = (u, body) => call("POST", "/api/me/cal-links", u.token, body);

describe("134. לוח הורים: יצירה ובדיקות הודעה", () => {
  it("יוצר קישור הורים עם כותרת והודעה, ומחזיר נתיב /parents/", async () => {
    const u = await reg("הורים1");
    const r = await mkLink(u, { kind: "parents", label: "הורי כיתה ו'", note: "נא להגיע בחולצת הצופים ועם בקבוק מים." });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.path, /^\/parents\/[A-Za-z0-9_-]{32}$/);
    assert.ok(r.body.expiresAt, "קישור הורים פג תוקף כברירת מחדל");
    const list = await call("GET", "/api/me/cal-links", u.token);
    const row = list.body.find((l) => l.id === r.body.id);
    assert.equal(row.kind, "parents");
    assert.equal(row.note, "נא להגיע בחולצת הצופים ועם בקבוק מים.");
  });

  it("הודעה עם טלפון, מייל, קישור, שם משתמש או שם חניך נדחית בלי אפשרות עקיפה", async () => {
    const u = await reg("הורים2");
    for (const note of ["לשאלות 052-1234567 דבורה", "כתבו לי ל-dvora@example.com בבקשה", "הפרטים כאן https://example.com/x", "תעקבו אחרינו ב-@shevet_maoz", "הילד דני לא מגיע השבוע"]) {
      const r = await mkLink(u, { kind: "parents", note });
      assert.equal(r.status, 409, note);
      assert.equal(r.body.error?.code ?? r.body.code, "PRIVACY");
      const again = await mkLink(u, { kind: "parents", note, ignoreWarnings: true });
      assert.ok(again.status === 400 || again.status === 409, "אין עקיפה: " + again.status);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM cal_links WHERE user_id = ?").get(u.id).c, 0);
  });

  it("הודעה אפשרית רק בקישור הורים", async () => {
    const u = await reg("הורים3");
    assert.equal((await mkLink(u, { kind: "week", note: "שלום" })).status, 400);
    assert.equal((await mkLink(u, { kind: "ics", note: "שלום" })).status, 400);
    assert.equal((await mkLink(u, { kind: "parents", note: "x".repeat(401) })).status, 400);
  });
});

describe("134. לוח הורים: מה רואים בקישור", () => {
  it("רואים יום, שעה, משך, קבוצה ומקום. לא רואים מדריך, ציוד, הערה או מזהה פעולה", async () => {
    const u = await reg("הורים4");
    const name = db.prepare("SELECT COALESCE(display_name, username) AS n FROM users WHERE id = ?").get(u.id).n;
    const ev = await call("POST", "/api/me/schedule", u.token, { title: "פעולת בדיקה להורים", date: T, time: "18:30", durationMin: 60, groupLabel: "כיתה ו'", room: "חדר הצופים", note: "הערה פנימית סודית", gear: ["water"] });
    assert.equal(ev.status, 201, JSON.stringify(ev.body));
    const link = (await mkLink(u, { kind: "parents", label: "הורי ו'", note: "מגיעים בזמן" })).body;
    const r = await call("GET", `/api/share/parents/${link.token}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.equal(r.body.label, "הורי ו'");
    assert.equal(r.body.note, "מגיעים בזמן");
    const events = r.body.days.flatMap((d) => d.events);
    assert.equal(events.length, 1);
    assert.deepEqual(Object.keys(events[0]).sort(), ["durationMin", "groupLabel", "room", "time", "title"]);
    assert.deepEqual(events[0], { title: "פעולת בדיקה להורים", time: "18:30", durationMin: 60, groupLabel: "כיתה ו'", room: "חדר הצופים" });
    const raw = JSON.stringify(r.body);
    assert.ok(!raw.includes(name), "שם המדריך לא אמור להופיע");
    assert.ok(!raw.includes("סודית"), "הערה פנימית לא אמורה להופיע");
    assert.ok(!/owner|gear|activityId/.test(raw), "שדות פנימיים לא אמורים להופיע");
  });

  it("ניווט בין שבועות: prev ו-next, ועבור שבוע אחר אין אירועים", async () => {
    const u = await reg("הורים5");
    await call("POST", "/api/me/schedule", u.token, { title: "השבוע", date: T });
    const link = (await mkLink(u, { kind: "parents" })).body;
    const r = await call("GET", `/api/share/parents/${link.token}`);
    assert.equal(r.body.next, C.addDays(r.body.weekStart, 7));
    assert.equal(r.body.prev, C.addDays(r.body.weekStart, -7));
    const later = await call("GET", `/api/share/parents/${link.token}?date=${C.addDays(T, 21)}`);
    assert.equal(later.body.days.flatMap((d) => d.events).length, 0);
  });
});

describe("134. לוח הורים: הפרדה בין סוגי קישורים, ביטול ופקיעה", () => {
  it("קישור שבוע לא פותח את לוח ההורים, וקישור הורים לא פותח את שיבוץ המחליף", async () => {
    const u = await reg("הורים6");
    const week = (await mkLink(u, { kind: "week" })).body;
    const parents = (await mkLink(u, { kind: "parents" })).body;
    assert.equal((await call("GET", `/api/share/parents/${week.token}`)).status, 404);
    assert.equal((await call("GET", `/api/share/week/${parents.token}`)).status, 404);
    assert.equal((await call("GET", `/api/share/parents/${parents.token}`)).status, 200);
  });

  it("טוקן לא תקין, לא קיים, מבוטל או שפג תוקפו: 404 זהה", async () => {
    const u = await reg("הורים7");
    const a = (await mkLink(u, { kind: "parents" })).body;
    const b = (await mkLink(u, { kind: "parents" })).body;
    assert.equal((await call("GET", "/api/share/parents/abc")).status, 404);
    assert.equal((await call("GET", "/api/share/parents/" + "A".repeat(32))).status, 404);
    assert.equal((await call("DELETE", `/api/me/cal-links/${a.id}`, u.token)).status, 200);
    assert.equal((await call("GET", `/api/share/parents/${a.token}`)).status, 404);
    db.prepare("UPDATE cal_links SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), b.id);
    assert.equal((await call("GET", `/api/share/parents/${b.token}`)).status, 404);
  });

  it("חשבון מושבת סוגר את הקישור", async () => {
    const u = await reg("הורים8");
    const l = (await mkLink(u, { kind: "parents" })).body;
    db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(u.id);
    assert.equal((await call("GET", `/api/share/parents/${l.token}`)).status, 404);
  });

  it("הטוקן לא נשמר בטקסט: רק גיבוב", async () => {
    const u = await reg("הורים9");
    const l = (await mkLink(u, { kind: "parents" })).body;
    const rows = db.prepare("SELECT * FROM cal_links WHERE user_id = ?").all(u.id);
    assert.ok(!JSON.stringify(rows).includes(l.token));
  });
});
