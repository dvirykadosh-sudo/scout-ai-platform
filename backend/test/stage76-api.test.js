// שלב 76 (חלק ב): היומן מקצה לקצה. תצוגות, חזרתיות, חסימות, הערות, שיבוץ מדריכים ואישורי הגעה, הגדרות תזכורת,
// תזכורת וואטסאפ 24 שעות, וקישורים (צפייה בלבד ומנוי ICS). התאריכים יחסיים להיום כדי שהבדיקות לא יפוגו.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";
import { checkIcs } from "./helpers/ics.js";

const env = await startEnv();
const { db, call, reg } = env;
const C = await import("../src/cal76-core.js");
const O = await import("../src/organizer.js");
const { runDay24 } = await import("../src/cal76-remind.js");
const { loadSettings } = await import("../src/wa/settings.js");
const { ilParts } = await import("../src/wa/il-time.js");

const T = O.israelToday();
const D = (n) => C.addDays(T, n);
const post = (u, body) => call("POST", "/api/me/schedule", u.token, { title: "פעולה", date: D(5), ...body });
const count = (uid) => db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE user_id = ?").get(uid).c;
let a, b, c, gone;

before(async () => {
  a = await reg("אלה");
  b = await reg("בן");
  c = await reg("גיל");
  gone = await reg("דן");
  db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(gone.id);
});
after(() => env.close());

describe("76ז. הרשאות: כל נתיב חדש דורש התחברות, והקישורים הציבוריים מחזירים 404 לטוקן לא תקין", () => {
  const authed = [
    ["GET", `/api/me/calendar?from=${T}&to=${D(6)}`], ["GET", "/api/me/calendar/year?year=2027"], ["GET", "/api/me/series"], ["POST", "/api/me/series"],
    ["PATCH", "/api/me/series/1"], ["DELETE", "/api/me/series/1"], ["GET", "/api/me/blocks"], ["POST", "/api/me/blocks"], ["POST", "/api/me/blocks/holidays"],
    ["DELETE", "/api/me/blocks/1"], ["GET", `/api/me/day-notes?from=${T}&to=${D(6)}`], ["POST", "/api/me/day-notes"], ["DELETE", "/api/me/day-notes/1"],
    ["GET", "/api/me/cal-prefs"], ["PUT", "/api/me/cal-prefs"], ["POST", "/api/me/schedule/batch"], ["POST", "/api/me/schedule/copy"], ["POST", "/api/me/schedule/import"],
    ["POST", "/api/me/plan-backward"], ["GET", "/api/guides"], ["POST", "/api/me/schedule/1/guides"], ["DELETE", "/api/me/schedule/1/guides/2"], ["GET", "/api/me/assignments"],
    ["POST", "/api/me/assignments/1/rsvp"], ["GET", "/api/me/cal-links"], ["POST", "/api/me/cal-links"], ["DELETE", "/api/me/cal-links/1"], ["GET", "/api/me/coverage"],
    ["PUT", "/api/me/coverage/targets"], ["GET", "/api/me/schedule/1/swap"], ["POST", "/api/me/schedule/1/swap"], ["GET", "/api/me/parent-drafts"], ["POST", "/api/me/parent-drafts"],
    ["PATCH", "/api/me/parent-drafts/1"], ["POST", "/api/me/parent-drafts/1/approve"], ["DELETE", "/api/me/parent-drafts/1"],
  ];
  it("בלי טוקן: 401 בכל אחד מ-36 הנתיבים", async () => {
    for (const [m, p] of authed) assert.equal((await call(m, p, null, m === "GET" || m === "DELETE" ? undefined : {})).status, 401, `${m} ${p}`);
  });
  it("טוקן קישור לא תקין, קצר, או עם תווים מסוכנים: 404 ובלי כותרות שמאפשרות אינדוקס", async () => {
    for (const t of ["abc", "x".repeat(32), "../../etc/passwd", "a".repeat(33), "%00"]) {
      const r = await call("GET", `/api/share/week/${encodeURIComponent(t)}`);
      assert.equal(r.status, 404, t);
      assert.match(r.headers.get("x-robots-tag"), /noindex/);
      assert.equal(r.headers.get("cache-control"), "no-store");
    }
    assert.equal((await call("GET", `/api/cal/${"x".repeat(32)}.ics`)).status, 404);
    assert.equal((await call("GET", `/api/cal/${"x".repeat(32)}`)).status, 404);
  });
});

describe("76ח. תצוגות חודש/שבוע ושנה", () => {
  let ev;
  it("שיבוץ וקריאה: אירוע, הערה ליום, אירוע שבט, ומדריך שמשובץ אליו, בקריאה אחת", async () => {
    ev = (await post(a, { time: "17:00", durationMin: 60, room: "חדר ראשי" })).body;
    assert.equal(ev.seriesId, null);
    await call("POST", "/api/me/day-notes", a.token, { date: D(5), text: "מבחן בבית הספר" });
    db.prepare("INSERT INTO team_events (user_id, leader, title, date, age_group, note, created_at) VALUES (?, 'ל', 'מחנה חורף', ?, 'ז', '', ?)").run(a.id, D(6), new Date().toISOString());
    const r = await call("GET", `/api/me/calendar?from=${T}&to=${D(30)}`, a.token);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.ok(r.body.events.some((e) => e.id === ev.id && e.mine === true));
    assert.equal(r.body.notes[0].text, "מבחן בבית הספר");
    assert.equal(r.body.team[0].title, "מחנה חורף");
    assert.ok(Array.isArray(r.body.holidays) && Array.isArray(r.body.blocks) && Array.isArray(r.body.warnings));
    assert.equal(r.body.today, T);
  });
  it("מדריך אחר לא רואה את האירוע, ההערה או את הסדרות", async () => {
    const r = await call("GET", `/api/me/calendar?from=${T}&to=${D(30)}`, b.token);
    assert.equal(r.body.events.length, 0);
    assert.equal(r.body.notes.length, 0);
    assert.equal(r.body.team.length, 1, "אירועי שבט משותפים לכולם");
  });
  it("טווח חסר, הפוך או ארוך מ-100 יום נדחה", async () => {
    assert.equal((await call("GET", "/api/me/calendar", a.token)).status, 400);
    assert.equal((await call("GET", `/api/me/calendar?from=${D(5)}&to=${T}`, a.token)).status, 400);
    assert.equal((await call("GET", `/api/me/calendar?from=${T}&to=${D(101)}`, a.token)).status, 400);
    assert.equal((await call("GET", `/api/me/calendar?from=${T}&to=${D(100)}`, a.token)).status, 200);
    assert.equal((await call("GET", "/api/me/calendar?from=2027-02-30&to=2027-03-01", a.token)).status, 400);
  });
  it("תצוגת שנה: ספירה לכל יום, חגים, אירועי שבט, חסימות ויום המעבר לשעון קיץ", async () => {
    const y = Number(D(5).slice(0, 4));
    const r = await call("GET", `/api/me/calendar/year?year=${y}`, a.token);
    assert.equal(r.status, 200);
    assert.equal(r.body.days[D(5)].n, 1);
    assert.equal(r.body.days[D(5)].notes, 1);
    assert.ok(r.body.holidays.length >= 20);
    assert.deepEqual(r.body.dst, C.dstDays(y));
    assert.equal(r.body.total, 1);
    assert.equal((await call("GET", "/api/me/calendar/year?year=1999", a.token)).status, 400);
    assert.equal((await call("GET", "/api/me/calendar/year?year=abc", a.token)).status, 400);
    assert.equal((await call("GET", `/api/me/calendar/year?year=${y}`, b.token)).body.total, 0);
  });
});

describe("76ט. סדרות שבועיות עם חריגים", () => {
  let sid;
  const body = (o = {}) => ({ title: "פעולת שבט קבועה", startDate: D(10), untilDate: D(38), time: "18:00", durationMin: 60, groupLabel: "ו׳", ...o });
  it("תצוגה מקדימה לא שומרת כלום", async () => {
    const before = count(a.id);
    const r = await call("POST", "/api/me/series", a.token, body({ preview: true }));
    assert.equal(r.status, 200);
    assert.equal(r.body.wouldCreate, 5);
    assert.equal(r.body.seriesId, null);
    assert.equal(count(a.id), before);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_series").get().c, 0);
  });
  it("יצירה: חמישה מופעים, כל שבוע באותו יום ובאותה שעה, מקושרים לסדרה", async () => {
    const r = await call("POST", "/api/me/series", a.token, body());
    assert.equal(r.status, 201);
    sid = r.body.seriesId;
    assert.equal(r.body.created, 5);
    const rows = db.prepare("SELECT date, time, series_id, series_date FROM schedule WHERE series_id = ? ORDER BY date").all(sid);
    assert.deepEqual(rows.map((x) => x.date), [D(10), D(17), D(24), D(31), D(38)]);
    assert.ok(rows.every((x) => x.time === "18:00" && x.series_date === x.date));
    assert.equal(new Set(rows.map((x) => C.weekdayOf(x.date))).size, 1);
    const list = (await call("GET", "/api/me/series", a.token)).body;
    assert.equal(list.length, 1);
    assert.equal(list[0].everyWeeks, 1);
  });
  it("מחיקת מופע בודד נרשמת כחריג, והארכת הסדרה לא מחיה אותו", async () => {
    const mid = db.prepare("SELECT id FROM schedule WHERE series_id = ? AND date = ?").get(sid, D(24)).id;
    assert.equal((await call("DELETE", `/api/me/schedule/${mid}`, a.token)).status, 200);
    assert.deepEqual((await call("GET", "/api/me/series", a.token)).body[0].skips, [D(24)]);
    const r = await call("PATCH", `/api/me/series/${sid}`, a.token, { untilDate: D(52) });
    assert.equal(r.status, 200);
    assert.equal(r.body.added, 2, "נוספו שני מופעים חדשים (D45, D52), לא המופע שנמחק");
    const dates = db.prepare("SELECT date FROM schedule WHERE series_id = ? ORDER BY date").all(sid).map((x) => x.date);
    assert.deepEqual(dates, [D(10), D(17), D(31), D(38), D(45), D(52)]);
  });
  it("קיצור הסדרה מוחק מופעים מאוחרים, ושינוי שעה מתעדכן בכל המופעים העתידיים", async () => {
    const r = await call("PATCH", `/api/me/series/${sid}`, a.token, { untilDate: D(38), time: "18:30", groupLabel: "ז׳" });
    assert.equal(r.body.removed, 2);
    assert.equal(r.body.updated, 4);
    const rows = db.prepare("SELECT time, group_label FROM schedule WHERE series_id = ?").all(sid);
    assert.ok(rows.length === 4 && rows.every((x) => x.time === "18:30" && x.group_label === "ז׳"));
  });
  it("עריכת מופע אחד (העברת יום) לא נוגעת בשאר, ומשאירה את תאריך הסדרה המקורי", async () => {
    const one = db.prepare("SELECT id FROM schedule WHERE series_id = ? AND date = ?").get(sid, D(31)).id;
    assert.equal((await call("PATCH", `/api/me/schedule/${one}`, a.token, { date: D(32) })).status, 200);
    const r = db.prepare("SELECT date, series_date FROM schedule WHERE id = ?").get(one);
    assert.deepEqual([r.date, r.series_date], [D(32), D(31)]);
  });
  it("אימות קלט: בלי שם, תאריכים הפוכים, תדירות גדולה מ-4, שדה לא מוכר", async () => {
    assert.equal((await call("POST", "/api/me/series", a.token, body({ title: undefined }))).status, 400);
    assert.equal((await call("POST", "/api/me/series", a.token, body({ untilDate: D(1) }))).status, 400);
    assert.equal((await call("POST", "/api/me/series", a.token, body({ everyWeeks: 5 }))).status, 400);
    assert.equal((await call("POST", "/api/me/series", a.token, body({ ids: [1] }))).status, 400);
    assert.equal((await call("POST", "/api/me/series", a.token, body({ activityId: 999999 }))).status, 404);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_series WHERE activity_id = 999999").get().c, 0);
  });
  it("סדרה של מדריך אחר לא נראית, לא נערכת ולא נמחקת", async () => {
    assert.equal((await call("GET", "/api/me/series", b.token)).body.length, 0);
    assert.equal((await call("PATCH", `/api/me/series/${sid}`, b.token, { time: "10:00" })).status, 404);
    assert.equal((await call("DELETE", `/api/me/series/${sid}`, b.token)).status, 404);
  });
  it("מחיקת סדרה: מוחקת מהיום והלאה, ומשאירה את מה שכבר עבר כאירועים רגילים", async () => {
    const r = await call("POST", "/api/me/series", a.token, { title: "סדרה עם עבר", startDate: D(-14), untilDate: D(14), time: "19:00" });
    assert.equal(r.status, 201);
    const s2 = r.body.seriesId;
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE series_id = ?").get(s2).c, 5);
    const d = await call("DELETE", `/api/me/series/${s2}`, a.token);
    assert.equal(d.body.removed, 3, "היום, +7, +14");
    const left = db.prepare("SELECT date, series_id FROM schedule WHERE title = 'סדרה עם עבר' ORDER BY date").all();
    assert.deepEqual(left.map((x) => x.date), [D(-14), D(-7)]);
    assert.ok(left.every((x) => x.series_id === null));
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_series WHERE id = ?").get(s2).c, 0);
  });
  it("סדרה שחוצה את מעבר שעון הקיץ שומרת את אותה שעה על הקיר בכל מופע", async () => {
    const y = Number(T.slice(0, 4)) + 1;
    const { start } = C.dstDays(y);
    const r = await call("POST", "/api/me/series", b.token, { title: "חוצה קיץ", startDate: C.addDays(start, -14), untilDate: C.addDays(start, 14), time: "17:00", durationMin: 60 });
    assert.equal(r.status, 201);
    const rows = db.prepare("SELECT date, time FROM schedule WHERE series_id = ? ORDER BY date").all(r.body.seriesId);
    assert.equal(rows.length, 5);
    assert.ok(rows.some((x) => x.date === start), "אחד המופעים הוא יום המעבר עצמו");
    assert.ok(rows.every((x) => x.time === "17:00"));
    // ובקובץ ה-ICS אותו הפרש אזור זמן: 17:00 מקומי בכל המופעים, ולא 17:00 לפני ו-18:00 אחרי
    const ics = (await call("GET", "/api/me/schedule.ics", b.token)).raw;
    assert.equal((ics.match(/DTSTART;TZID=Asia\/Jerusalem:\d{8}T170000/g) || []).length, 5);
    checkIcs(ics);
  });
});

describe("76י. חסימת תאריכים עם עקיפה מפורשת", () => {
  let blk;
  it("יצירת חסימה של טווח: מדווחת כמה אירועים כבר משובצים בתוכה", async () => {
    await post(c, { date: D(61) });
    const r = await call("POST", "/api/me/blocks", c.token, { dateFrom: D(60), dateTo: D(63), label: "חופשת סוכות", kind: "vacation" });
    assert.equal(r.status, 201);
    assert.equal(r.body.affected, 1);
    blk = r.body.id;
    assert.equal(r.body.scope, "mine");
  });
  it("שיבוץ בתאריך חסום נדחה עם הסיבה, ונשמר רק בעקיפה מפורשת (עם רישום ביומן האבטחה)", async () => {
    const before = count(c.id);
    const r = await post(c, { date: D(62) });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "DATE_BLOCKED");
    assert.match(r.body.error.message, /חופשת סוכות/);
    assert.equal(r.body.blocks[0].id, blk);
    assert.equal(count(c.id), before);
    assert.equal((await post(c, { date: D(62), overrideBlock: "כן" })).status, 400, "העקיפה חייבת להיות true מפורש");
    assert.equal((await post(c, { date: D(62), overrideBlock: true })).status, 201);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'schedule.override-block'").get());
    assert.equal((await post(c, { date: D(64) })).status, 201, "יום אחרי החסימה פנוי");
    assert.equal((await post(c, { date: D(59) })).status, 201, "יום לפני החסימה פנוי");
  });
  it("העברת אירוע לתוך חסימה נחסמת, אבל עריכת הערה באירוע שכבר חסום לא נחסמת", async () => {
    const free = (await post(c, { date: D(70) })).body;
    const move = await call("PATCH", `/api/me/schedule/${free.id}`, c.token, { date: D(61) });
    assert.equal(move.status, 409);
    assert.equal(move.body.error.code, "DATE_BLOCKED");
    assert.equal((await call("PATCH", `/api/me/schedule/${free.id}`, c.token, { date: D(61), overrideBlock: true })).status, 200);
    assert.equal((await call("PATCH", `/api/me/schedule/${free.id}`, c.token, { note: "הערה" })).status, 200);
  });
  it("חסימה אישית לא משפיעה על מדריך אחר, וחסימת שבט (אדמין בלבד) משפיעה על כולם", async () => {
    assert.equal((await post(a, { date: D(62) })).status, 201);
    const mine = await call("POST", "/api/me/blocks", a.token, { dateFrom: D(80), label: "חסימה לשבט", scope: "tribe" });
    assert.equal(mine.status, 403);
    const tribe = await call("POST", "/api/me/blocks", env.adminTok, { dateFrom: D(80), dateTo: D(81), label: "חופשת פסח לשבט", kind: "holiday", scope: "tribe" });
    assert.equal(tribe.status, 201);
    for (const u of [a, b, c]) assert.equal((await post(u, { date: D(80) })).body.error.code, "DATE_BLOCKED");
    assert.equal((await call("DELETE", `/api/me/blocks/${tribe.body.id}`, a.token)).status, 404, "משתמש רגיל לא מוחק חסימת שבט");
    assert.equal((await call("DELETE", `/api/me/blocks/${tribe.body.id}`, env.adminTok)).status, 200);
    assert.equal((await post(a, { date: D(80) })).status, 201);
  });
  it("חסימה של חגים: תשעה ימי חג לשנה, ושליחה חוזרת לא מכפילה", async () => {
    const y = Number(T.slice(0, 4)) + 1;
    const r1 = await call("POST", "/api/me/blocks/holidays", b.token, { year: y });
    assert.equal(r1.body.added, 9);
    assert.equal((await call("POST", "/api/me/blocks/holidays", b.token, { year: y })).body.added, 0);
    const rosh = C.holidaysForYear(y).find((h) => h.name === "ראש השנה").date;
    const blocked = await call("POST", "/api/me/schedule", b.token, { title: "פעולה בחג", date: rosh });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error.message, /ראש השנה/);
    assert.equal((await call("POST", "/api/me/blocks/holidays", a.token, { year: y, scope: "tribe" })).status, 403);
  });
  it("סדרה על חסימה: במצב ברירת מחדל לא נשמר כלום, ב'דלג' מדלגים, וב'עקוף' נשמר הכול", async () => {
    const start = D(58);
    const base = { title: "סדרה על חסימה", startDate: start, untilDate: D(72), time: "17:00" }; // D58, D65 (D65 מחוץ לחסימה), D72
    const before = count(c.id);
    // בחסימה D60–D63: שבוע D58, D65, D72 לא נופל בתוכה. מזיזים כך שאחד מהם כן
    const hit = { ...base, startDate: D(61), untilDate: D(75) }; // D61 (חסום), D68, D75
    const blocked = await call("POST", "/api/me/series", c.token, hit);
    assert.equal(blocked.status, 409);
    assert.equal(count(c.id), before);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_series WHERE title = 'סדרה על חסימה'").get().c, 0, "גם רשומת הסדרה לא נשארה");
    const skipped = await call("POST", "/api/me/series", c.token, { ...hit, onBlocked: "skip" });
    assert.equal(skipped.status, 201);
    assert.equal(skipped.body.created, 2);
    assert.equal(skipped.body.skipped[0].reason, "blocked");
    const over = await call("POST", "/api/me/series", c.token, { ...hit, title: "סדרה עוקפת", onBlocked: "override" });
    assert.equal(over.body.created, 3);
  });
  it("אימות קלט של חסימות", async () => {
    assert.equal((await call("POST", "/api/me/blocks", c.token, { dateFrom: D(5), dateTo: D(1), label: "הפוך" })).status, 400);
    assert.equal((await call("POST", "/api/me/blocks", c.token, { dateFrom: D(5), dateTo: D(500), label: "שנתיים" })).status, 400);
    assert.equal((await call("POST", "/api/me/blocks", c.token, { dateFrom: D(5), label: "א" })).status, 400);
    assert.equal((await call("POST", "/api/me/blocks", c.token, { dateFrom: D(5), label: "תקין", kind: "אחר" })).status, 400);
    assert.equal((await call("DELETE", `/api/me/blocks/${blk}`, b.token)).status, 404, "חסימה של אחר");
    assert.equal((await call("DELETE", `/api/me/blocks/${blk}`, c.token)).status, 200);
  });
});

describe("76יא. הערות ליום", () => {
  it("הוספה, רשימה, עד 5 ליום, מחיקה, ובידוד בין משתמשים", async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) {
      const r = await call("POST", "/api/me/day-notes", b.token, { date: D(9), text: `הערה ${i}` });
      assert.equal(r.status, 201);
      ids.push(r.body.id);
    }
    assert.equal((await call("POST", "/api/me/day-notes", b.token, { date: D(9), text: "שישית" })).status, 409);
    assert.equal((await call("POST", "/api/me/day-notes", b.token, { date: D(10), text: "יום אחר" })).status, 201);
    assert.equal((await call("GET", `/api/me/day-notes?from=${D(9)}&to=${D(9)}`, b.token)).body.length, 5);
    assert.equal((await call("GET", `/api/me/day-notes?from=${D(9)}&to=${D(9)}`, c.token)).body.length, 0);
    assert.equal((await call("DELETE", `/api/me/day-notes/${ids[0]}`, c.token)).status, 404);
    assert.equal((await call("DELETE", `/api/me/day-notes/${ids[0]}`, b.token)).status, 200);
    assert.equal((await call("POST", "/api/me/day-notes", b.token, { date: "לא", text: "x" })).status, 400);
    assert.equal((await call("POST", "/api/me/day-notes", b.token, { date: D(9), text: "" })).status, 400);
    assert.equal((await call("POST", "/api/me/day-notes", b.token, { date: D(9), text: "א".repeat(201) })).status, 400);
    assert.equal((await call("GET", `/api/me/day-notes?from=${D(0)}&to=${D(401)}`, b.token)).status, 400);
  });
});

describe("76יב. שיבוץ מדריכים, התנגשויות מדריכים ואישורי הגעה", () => {
  let ev;
  const day = D(20);
  it("רשימת מדריכים לשיבוץ: בלי עצמי ובלי משתמשים מושבתים", async () => {
    const r = await call("GET", "/api/guides", a.token);
    const names = r.body.map((x) => x.id);
    assert.ok(names.includes(b.id) && names.includes(c.id));
    assert.ok(!names.includes(a.id) && !names.includes(gone.id));
    assert.ok(r.body.every((x) => Object.keys(x).sort().join() === "id,name"), "רק מזהה ושם");
  });
  it("שיבוץ מדריך: נשמר, המדריך מקבל התראה, ורואה את האירוע ביומן שלו עם שם הבעלים", async () => {
    ev = (await post(a, { date: day, time: "17:00", durationMin: 60, title: "פעולה משותפת" })).body;
    const r = await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: b.id });
    assert.equal(r.status, 201);
    assert.deepEqual(r.body.guides.map((g) => [g.userId, g.status]), [[b.id, "pending"]]);
    const n = db.prepare("SELECT text, link FROM notifications WHERE user_id = ? AND kind = 'assign'").get(b.id);
    assert.match(n.text, /שיבצו אותך לפעולה "פעולה משותפת"/);
    assert.equal(n.link, "/calendar");
    const cal = (await call("GET", `/api/me/calendar?from=${day}&to=${day}`, b.token)).body.events;
    const mine = cal.find((e) => e.id === ev.id);
    assert.equal(mine.mine, false);
    assert.equal(mine.owner, a.name);
    assert.equal(mine.rsvp, "pending");
    const asg = (await call("GET", `/api/me/assignments?from=${day}&to=${day}`, b.token)).body;
    assert.equal(asg.length, 1);
    assert.equal(asg[0].owner, a.name);
    assert.equal((await call("GET", `/api/me/assignments?from=${day}&to=${day}`, c.token)).body.length, 0);
  });
  it("כפילות, שיבוץ עצמי, משתמש לא קיים או מושבת, ושיבוץ באירוע של אחר נדחים", async () => {
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: b.id })).status, 409);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: a.id })).status, 400);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: 99999 })).status, 404);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: gone.id })).status, 404);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, c.token, { userId: c.id })).status, 404, "האירוע של אלה");
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: "ב" })).status, 400);
  });
  it("התנגשות מדריך: מדריך שכבר משובץ באותן שעות (כבעלים) לא משובץ בלי אישור, ואחרי אישור נשמר עם סימון", async () => {
    await post(c, { date: day, time: "17:30", durationMin: 30, title: "פעולה של גיל" });
    const r = await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: c.id });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "GUIDE_CLASH");
    assert.match(r.body.error.message, /פעולה של גיל/);
    assert.equal(r.body.clashes[0].time, "17:30");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_guides WHERE user_id = ?").get(c.id).c, 0);
    const forced = await call("POST", `/api/me/schedule/${ev.id}/guides`, a.token, { userId: c.id, force: true });
    assert.equal(forced.status, 201);
    assert.equal(forced.body.forced, true);
    const asg = (await call("GET", `/api/me/assignments?from=${day}&to=${day}`, c.token)).body[0];
    assert.equal(asg.guideClashes.length, 1, "גם המדריך עצמו רואה את ההתנגשות");
  });
  it("אירוע בלי שעה, או שעות שרק נוגעות בקצה, לא נחשבים התנגשות מדריך", async () => {
    const d2 = D(21);
    const e1 = (await post(a, { date: d2, time: "17:00", durationMin: 60, title: "אחד" })).body;
    await post(b, { date: d2, time: "18:00", durationMin: 60, title: "בן אחרי" });
    await post(b, { date: d2, title: "בן בלי שעה" });
    assert.equal((await call("POST", `/api/me/schedule/${e1.id}/guides`, a.token, { userId: b.id })).status, 201);
  });
  it("אישור הגעה: כן, לא, אולי. הבעלים מקבל התראה ורואה את הסטטוס, וסירוב משחרר את המדריך מהתנגשות", async () => {
    assert.equal((await call("POST", `/api/me/assignments/${ev.id}/rsvp`, b.token, { status: "yes" })).status, 200);
    assert.match(db.prepare("SELECT text FROM notifications WHERE user_id = ? AND kind = 'rsvp' ORDER BY id DESC").get(a.id).text, /אישר\/ה הגעה/);
    const maybe = await call("POST", `/api/me/assignments/${ev.id}/rsvp`, c.token, { status: "maybe", note: "אולי אאחר" });
    assert.equal(maybe.body.guideClashes.length, 0, "אולי לא מחשב התנגשות");
    const guides = (await call("GET", `/api/me/calendar?from=${day}&to=${day}`, a.token)).body.events.find((e) => e.id === ev.id).guides;
    assert.deepEqual(guides.map((g) => [g.userId, g.status]).sort(), [[b.id, "yes"], [c.id, "maybe"]].sort());
    assert.equal(guides.find((g) => g.userId === c.id).note, "אולי אאחר");
    assert.equal((await call("POST", `/api/me/assignments/${ev.id}/rsvp`, c.token, { status: "no" })).status, 200);
    assert.equal((await call("GET", `/api/me/assignments?from=${day}&to=${day}`, c.token)).body[0].guideClashes.length, 0, "מי שסירב לא נחשב משובץ");
    const yes = await call("POST", `/api/me/assignments/${ev.id}/rsvp`, c.token, { status: "yes" });
    assert.equal(yes.body.guideClashes.length, 1, "אישור הגעה למי שיש לו אירוע חופף מחזיר אזהרה (בלי לחסום)");
  });
  it("אימות: סטטוס לא מוכר, מי שלא שובץ, הערה ארוכה", async () => {
    assert.equal((await call("POST", `/api/me/assignments/${ev.id}/rsvp`, b.token, { status: "pending" })).status, 400);
    assert.equal((await call("POST", `/api/me/assignments/${ev.id}/rsvp`, a.token, { status: "yes" })).status, 404, "הבעלים לא משובץ כמדריך נוסף");
    assert.equal((await call("POST", `/api/me/assignments/${ev.id}/rsvp`, b.token, { status: "yes", note: "א".repeat(121) })).status, 400);
  });
  it("הסרת מדריך, מחיקת אירוע מוחקת את השיבוצים, ומגבלה של 8 מדריכים", async () => {
    assert.equal((await call("DELETE", `/api/me/schedule/${ev.id}/guides/${c.id}`, a.token)).status, 200);
    assert.equal((await call("DELETE", `/api/me/schedule/${ev.id}/guides/${c.id}`, a.token)).status, 404);
    assert.equal((await call("DELETE", `/api/me/schedule/${ev.id}/guides/${b.id}`, c.token)).status, 404, "לא הבעלים");
    const d3 = (await post(a, { date: D(25), time: "10:00", title: "הרבה מדריכים" })).body;
    const many = [];
    for (let i = 0; i < 8; i++) {
      const u = await reg("מ" + i);
      many.push(u);
      assert.equal((await call("POST", `/api/me/schedule/${d3.id}/guides`, a.token, { userId: u.id })).status, 201);
    }
    assert.equal((await call("POST", `/api/me/schedule/${d3.id}/guides`, a.token, { userId: b.id })).status, 409);
    await call("DELETE", `/api/me/schedule/${d3.id}`, a.token);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_guides WHERE schedule_id = ?").get(d3.id).c, 0, "השיבוצים נמחקו עם האירוע");
  });
});

describe("76יג. הגדרות תזכורת: באתר ובוואטסאפ, 24 שעות לפני", () => {
  const inHours = (h) => {
    const p = ilParts(Date.now() + h * 3_600_000);
    return { date: p.date, time: p.time };
  };
  it("ברירת מחדל: הכול כבוי. אירוע בעוד 12 שעות לא מייצר תזכורת עד שמדליקים", async () => {
    const pref = await call("GET", "/api/me/cal-prefs", b.token);
    assert.deepEqual(pref.body, { remind24: false, wa24: false, waLinked: false });
    const at = inHours(12);
    const e = (await post(b, { ...at, title: "בעוד חצי יום", durationMin: 30 })).body;
    const none = (await call("GET", "/api/me/reminders", b.token)).body.items;
    assert.ok(!none.some((x) => x.id === e.id));
    assert.equal((await call("PUT", "/api/me/cal-prefs", b.token, { remind24: true })).body.remind24, true);
    const on = (await call("GET", "/api/me/reminders", b.token)).body.items.find((x) => x.id === e.id);
    assert.equal(on.type, "soon");
    assert.match(on.message, /^בעוד 1[12] שעות/);
  });
  it("אירוע מעבר ל-24 שעות או שכבר התחיל לא מקבל תזכורת", async () => {
    const far = inHours(30);
    const e = (await post(b, { ...far, title: "בעוד יום וחצי" })).body;
    const past = inHours(-2);
    const p = (await post(b, { ...past, title: "לפני שעתיים" })).body;
    const ids = (await call("GET", "/api/me/reminders", b.token)).body.items.map((x) => x.id);
    assert.ok(!ids.includes(e.id) && !ids.includes(p.id));
  });
  it("מדריך משובץ מקבל תזכורת על פעולה של אחר, בלי אפשרות 'הוכן'", async () => {
    await call("PUT", "/api/me/cal-prefs", c.token, { remind24: true });
    const e = (await post(a, { ...inHours(10), title: "משובצים לי", durationMin: 30 })).body;
    await call("POST", `/api/me/schedule/${e.id}/guides`, a.token, { userId: c.id });
    const it0 = (await call("GET", "/api/me/reminders", c.token)).body.items.find((x) => x.id === e.id);
    assert.equal(it0.assigned, true);
    assert.match(it0.message, /^שובצתם:/);
    assert.equal((await call("POST", `/api/me/reminders/${e.id}/dismiss`, c.token, {})).status, 404, "אי אפשר לסגור תזכורת של אירוע של אחר");
  });
  it("אימות הגדרות: שדה לא מוכר, או ערך לא בוליאני, נדחים", async () => {
    assert.equal((await call("PUT", "/api/me/cal-prefs", b.token, { sms: true })).status, 400);
    assert.equal((await call("PUT", "/api/me/cal-prefs", b.token, { wa24: "כן" })).status, 400);
    assert.equal((await call("PUT", "/api/me/cal-prefs", b.token, { wa24: true })).body.wa24, true);
    assert.equal((await call("GET", "/api/me/cal-prefs", c.token)).body.wa24, false, "ההגדרה אישית");
  });
});

describe("76יד. תזכורת וואטסאפ 24 שעות לפני (דרך תור המנוע הקיים)", () => {
  let u, contact, settings;
  const now = Date.now();
  const at = (h) => {
    const p = ilParts(now + h * 3_600_000);
    return { date: p.date, time: p.time };
  };
  const jobs = () => db.prepare("SELECT body, source, event_key AS ek FROM wa_jobs WHERE event_key LIKE 'cal24:%' ORDER BY id").all();
  before(async () => {
    u = await reg("וואטסאפ");
    const t = new Date().toISOString();
    contact = Number(db.prepare("INSERT INTO wa_contacts (kind, name, wa_id, audience, user_id, opted_out, bot_allowed, created_at, updated_at) VALUES ('person', 'מדריך וואטסאפ', '972501234567', 'guides', ?, 0, 0, ?, ?)").run(u.id, t, t).lastInsertRowid);
    settings = loadSettings(db);
  });
  const mk = async (hours, extra = {}) => {
    const e = (await post(u, { ...at(hours), title: `פעולה בעוד ${hours}`, durationMin: 30, ...extra })).body;
    // האירוע נוצר "לפני שלושה ימים", כדי שלא ייחשב כאירוע שהרגע שובץ
    db.prepare("UPDATE schedule SET created_at = ? WHERE id = ?").run(new Date(now - 3 * 86_400_000).toISOString(), e.id);
    return e;
  };
  it("כשההגדרה כבויה לא נוצרת הודעה", async () => {
    await mk(20);
    assert.equal(runDay24(db, settings, now), 0);
    assert.equal(jobs().length, 0);
  });
  it("כשההגדרה דלוקה: הודעה אחת לאירוע בטווח 24 שעות, עם שם הפעולה, ובלי כפילות בהרצה חוזרת", async () => {
    assert.equal((await call("GET", "/api/me/cal-prefs", u.token)).body.waLinked, true);
    await call("PUT", "/api/me/cal-prefs", u.token, { wa24: true });
    assert.equal(runDay24(db, settings, now), 1);
    assert.equal(jobs().length, 1);
    assert.match(jobs()[0].body, /^תזכורת: .* ב-\d\d:\d\d — פעולה בעוד 20/);
    assert.equal(jobs()[0].source, "reminder");
    assert.equal(runDay24(db, settings, now), 0, "מפתח כפילות");
    assert.equal(jobs().length, 1);
  });
  it("לא נשלחת הודעה לאירוע רחוק מ-24 שעות, לאירוע שכבר התחיל, ולאירוע שנוצר פחות מ-24 שעות לפני תחילתו", async () => {
    await mk(30);
    await mk(-1);
    const fresh = (await post(u, { ...at(5), title: "הרגע שובץ", durationMin: 30 })).body;
    assert.ok(fresh.id);
    assert.equal(runDay24(db, settings, now), 0);
    assert.equal(jobs().length, 1);
  });
  it("מדריך שהוסר מהרשימה לא מקבל, וכלל 'לפני פעולה' של האדמין בטווח 20 עד 28 שעות מונע כפילות", async () => {
    await mk(16);
    db.prepare("UPDATE wa_contacts SET opted_out = 1 WHERE id = ?").run(contact);
    assert.equal(runDay24(db, settings, now), 0);
    db.prepare("UPDATE wa_contacts SET opted_out = 0 WHERE id = ?").run(contact);
    const t = new Date().toISOString();
    db.prepare("INSERT INTO wa_rules (name, kind, enabled, config, created_by, created_at) VALUES ('לפני פעולה', 'before_activity', 1, ?, 'test', ?)").run(JSON.stringify({ hoursBefore: 24, body: "x" }), t);
    assert.equal(runDay24(db, settings, now), 0, "הכלל של האדמין מכסה");
    db.prepare("DELETE FROM wa_rules").run();
    assert.equal(runDay24(db, settings, now), 1, "בלי הכלל נשלחת");
  });
  it("מדריך משובץ (לא בעלים) מקבל, אבל מי שסירב לא", async () => {
    const owner = await reg("בעלים");
    const e = (await call("POST", "/api/me/schedule", owner.token, { ...at(8), title: "פעולה של בעלים", durationMin: 30 })).body;
    db.prepare("UPDATE schedule SET created_at = ? WHERE id = ?").run(new Date(now - 3 * 86_400_000).toISOString(), e.id);
    await call("POST", `/api/me/schedule/${e.id}/guides`, owner.token, { userId: u.id });
    assert.equal((await call("POST", `/api/me/assignments/${e.id}/rsvp`, u.token, { status: "no" })).status, 200);
    assert.equal(runDay24(db, settings, now), 0);
    await call("POST", `/api/me/assignments/${e.id}/rsvp`, u.token, { status: "maybe" });
    assert.equal(runDay24(db, settings, now), 1);
  });
});

describe("76טו. קישורים: צפייה בלבד למחליף ומנוי ICS", () => {
  let wk, sub, week, sh;
  before(async () => {
    sh = await reg("משתף");
    const start = C.weekStart(T);
    week = [C.addDays(start, 1), C.addDays(start, 8)];
    await post(sh, { title: "פעולה השבוע", date: week[0], time: "17:00", durationMin: 60, room: "חדר שמש", gear: ["ball"], note: "הערה אישית סודית" });
    await post(sh, { title: "פעולה בשבוע הבא", date: week[1], time: "17:00" });
    await call("POST", "/api/me/day-notes", sh.token, { date: week[0], text: "יום הולדת של חניך אורי" });
  });
  it("יצירת קישור: טוקן של 32 תווים מוצג פעם אחת, ובמסד נשמר רק גיבוב", async () => {
    const r = await call("POST", "/api/me/cal-links", sh.token, { kind: "week", label: "למחליף של יום שני" });
    assert.equal(r.status, 201);
    wk = r.body;
    assert.match(wk.token, /^[A-Za-z0-9_-]{32}$/);
    assert.equal(wk.path, `/sub/${wk.token}`);
    assert.ok(wk.expiresAt, "קישור צפייה פג תוקף");
    const row = db.prepare("SELECT token_hash FROM cal_links WHERE id = ?").get(wk.id);
    assert.match(row.token_hash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(db.prepare("SELECT * FROM cal_links").all()).includes(wk.token), "הטוקן לא נשמר גלוי");
    const list = (await call("GET", "/api/me/cal-links", sh.token)).body;
    assert.ok(!JSON.stringify(list).includes(wk.token), "הרשימה לא חושפת טוקן");
    assert.equal(list[0].active, true);
    assert.equal((await call("GET", "/api/me/cal-links", a.token)).body.length, 0);
  });
  it("הקישור הציבורי מציג את שבוע השיבוץ, בלי הערות אישיות, בלי הערות ליום ובלי נתוני משתמש", async () => {
    const r = await call("GET", `/api/share/week/${wk.token}?date=${week[0]}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.owner, sh.name);
    assert.equal(r.body.weekStart, C.weekStart(week[0]));
    assert.equal(r.body.days.length, 7);
    const evs = r.body.days.flatMap((d) => d.events);
    assert.equal(evs.length, 1);
    assert.deepEqual([evs[0].title, evs[0].time, evs[0].room, evs[0].gear], ["פעולה השבוע", "17:00", "חדר שמש", ["כדורים"]]);
    assert.ok(!r.raw.includes("סודית") && !r.raw.includes("אורי"), "הערות פרטיות לא נחשפות");
    assert.ok(!/token|password|email|username|userId/i.test(r.raw), "בלי שדות מזהים");
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.equal(r.headers.get("referrer-policy"), "no-referrer");
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal((await call("GET", `/api/share/week/${wk.token}?date=${week[1]}`)).body.days.flatMap((d) => d.events)[0].title, "פעולה בשבוע הבא");
    assert.equal((await call("GET", `/api/share/week/${wk.token}?date=לא`)).status, 200, "תאריך לא תקין חוזר לשבוע הנוכחי");
  });
  it("קישור שבוטל, שפג תוקפו, או של משתמש מושבת: 404. קישור צפייה לא פותח ICS ולהפך", async () => {
    const x = (await call("POST", "/api/me/cal-links", sh.token, { kind: "week" })).body;
    assert.equal((await call("GET", `/api/share/week/${x.token}`)).status, 200);
    assert.equal((await call("DELETE", `/api/me/cal-links/${x.id}`, sh.token)).status, 200);
    assert.equal((await call("GET", `/api/share/week/${x.token}`)).status, 404);
    assert.equal((await call("DELETE", `/api/me/cal-links/${x.id}`, sh.token)).status, 404);
    assert.equal((await call("DELETE", `/api/me/cal-links/${wk.id}`, a.token)).status, 404, "קישור של אחר");
    const y = (await call("POST", "/api/me/cal-links", sh.token, { kind: "week", days: 1 })).body;
    db.prepare("UPDATE cal_links SET expires_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), y.id);
    assert.equal((await call("GET", `/api/share/week/${y.token}`)).status, 404);
    assert.equal((await call("GET", `/api/cal/${wk.token}.ics`)).status, 404, "טוקן של צפייה לא פותח ICS");
    const z = (await call("POST", "/api/me/cal-links", c.token, { kind: "week" })).body;
    db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(c.id);
    assert.equal((await call("GET", `/api/share/week/${z.token}`)).status, 404, "הבעלים הושבת");
    db.prepare("UPDATE users SET disabled = 0 WHERE id = ?").run(c.id);
  });
  it("מנוי ICS: קובץ תקין לפי RFC 5545 עם אירועי המדריך, כותרות רענון, ובלי חשיפת הערות ליום", async () => {
    sub = (await call("POST", "/api/me/cal-links", sh.token, { kind: "ics", label: "הטלפון שלי" })).body;
    assert.equal(sub.path, `/api/cal/${sub.token}.ics`);
    assert.equal(sub.expiresAt, null);
    const r = await call("GET", sub.path);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /^text\/calendar/);
    assert.match(r.headers.get("x-robots-tag"), /noindex/);
    assert.ok(r.raw.includes("REFRESH-INTERVAL;VALUE=DURATION:PT1H"));
    const ev = checkIcs(r.raw);
    assert.ok(ev.some((e) => e.summary === "פעולה השבוע" && e.location === "חדר שמש"));
    assert.ok(!r.raw.includes("אורי"), "הערות ליום לא ביומן");
    assert.equal((await call("GET", `/api/cal/${sub.token.slice(0, 31)}.ics`)).status, 404);
    await call("DELETE", `/api/me/cal-links/${sub.id}`, sh.token);
    assert.equal((await call("GET", sub.path)).status, 404);
  });
  it("עד 10 קישורים פעילים למשתמש, ואימות קלט", async () => {
    const u = await reg("קישורים");
    for (let i = 0; i < 10; i++) assert.equal((await call("POST", "/api/me/cal-links", u.token, { kind: "ics" })).status, 201);
    assert.equal((await call("POST", "/api/me/cal-links", u.token, { kind: "ics" })).status, 409);
    assert.equal((await call("POST", "/api/me/cal-links", sh.token, { kind: "pdf" })).status, 400);
    assert.equal((await call("POST", "/api/me/cal-links", sh.token, { kind: "week", days: 500 })).status, 400);
    assert.equal((await call("POST", "/api/me/cal-links", sh.token, { kind: "week", isAdmin: true })).status, 400);
  });
  it("ICS האישי כולל גם אירועים שהמדריך משובץ אליהם, ובכל קובץ ה-UID שונים", async () => {
    const e = (await post(a, { title: "אירוע של אלה", date: D(40), time: "16:00", durationMin: 45 })).body;
    await call("POST", `/api/me/schedule/${e.id}/guides`, a.token, { userId: sh.id });
    const ics = (await call("GET", "/api/me/schedule.ics", sh.token)).raw;
    const ev = checkIcs(ics);
    assert.ok(ev.some((x) => x.summary === "אירוע של אלה"));
    await call("POST", `/api/me/assignments/${e.id}/rsvp`, sh.token, { status: "no" });
    assert.ok(!checkIcs((await call("GET", "/api/me/schedule.ics", sh.token)).raw).some((x) => x.summary === "אירוע של אלה"), "סירוב מוריד מהיומן");
  });
});

describe("76טז. תאריכים וקצה בשרת: שעון קיץ, שעה שלא קיימת ותקרת אירועים", () => {
  it("שעה שלא קיימת (02:30 ביום מעבר הקיץ) ושעה כפולה (01:30 ביום החזרה) מופיעות כאזהרה ביומן", async () => {
    const y = Number(T.slice(0, 4)) + 1;
    const { start, end } = C.dstDays(y);
    const u = await reg("שעוןקיץ");
    await call("POST", "/api/me/schedule", u.token, { title: "לילה בקפיצה", date: start, time: "02:30" });
    await call("POST", "/api/me/schedule", u.token, { title: "לילה בחזרה", date: end, time: "01:30" });
    await call("POST", "/api/me/schedule", u.token, { title: "בוקר רגיל", date: start, time: "08:00" });
    const w = (await call("GET", `/api/me/calendar/year?year=${y}`, u.token)).body.warnings;
    assert.equal(w.filter((x) => x.code === "dst-gap").length, 1);
    assert.equal(w.filter((x) => x.code === "dst-overlap").length, 1);
    assert.match(w.find((x) => x.code === "dst-gap").message, /02:30 לא קיימת/);
    assert.match(w.find((x) => x.code === "dst-overlap").message, /01:30 קיימת פעמיים/);
    const ics = (await call("GET", "/api/me/schedule.ics", u.token)).raw;
    checkIcs(ics);
    assert.ok(ics.includes(`DTSTART;TZID=Asia/Jerusalem:${start.replaceAll("-", "")}T080000`));
  });
  it("תקרת האירועים ביומן היא 1000, והודעת השגיאה מציינת אותה", async () => {
    const u = await reg("תקרה");
    db.exec("BEGIN");
    const ins = db.prepare("INSERT INTO schedule (user_id, title, date, dismissed, created_at) VALUES (?, 'x', ?, 0, ?)");
    for (let i = 0; i < 1000; i++) ins.run(u.id, D(100 + (i % 300)), new Date().toISOString());
    db.exec("COMMIT");
    const r = await call("POST", "/api/me/schedule", u.token, { title: "אחד יותר", date: D(5) });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "LIMIT");
    assert.match(r.body.error.message, /1000/);
    const batch = await call("POST", "/api/me/schedule/batch", u.token, { items: [{ title: "בתוך אצווה", date: D(5) }] });
    assert.equal(batch.status, 201);
    assert.equal(batch.body.skipped[0].reason, "limit");
  });
});
