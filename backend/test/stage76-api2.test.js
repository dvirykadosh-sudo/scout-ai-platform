// שלב 76 (חלק ג): כיסוי, החלפת פעולה, שכפול, ייבוא CSV, תכנון אחורה, שיבוץ מרוכז, טיוטות להורים,
// ובדיקות רגרסיה לנעילת ההתנגשויות של שלב 71 דרך כל נקודת כניסה חדשה (פריט 20). התאריכים יחסיים להיום.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg } = env;
const C = await import("../src/cal76-core.js");
const O = await import("../src/organizer.js");

const T = O.israelToday();
const D = (n) => C.addDays(T, n);
const post = (u, body) => call("POST", "/api/me/schedule", u.token, { title: "פעולה", date: D(5), ...body });
const count = (uid) => db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE user_id = ?").get(uid).c;
const nowIso = () => new Date().toISOString();
const mkAct = (o) =>
  Number(
    db
      .prepare("INSERT INTO activities (title, duration_min, age_group, leading_value, equipment, safety_notes, stages_json, methods_json, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(o.title, o.dur ?? 45, o.age ?? "שכבת בדיקה", o.value ?? "אחריות", o.equipment ?? "אין ציוד", "בטיחות", "[]", JSON.stringify(o.methods ?? []), o.status ?? "PUBLISHED", nowIso(), nowIso()).lastInsertRowid,
  );
const notifs = (uid, kind) => db.prepare("SELECT text FROM notifications WHERE user_id = ? AND kind = ?").all(uid, kind);

let gone;
before(async () => {
  gone = await reg("מושבת");
  db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(gone.id);
});
after(() => env.close());

describe("76כא. מד כיסוי עם יעדים", () => {
  let u, a1, a2, a3;
  before(async () => {
    u = await reg("כיסוי");
    a1 = mkAct({ title: "כיסוי א", value: "אחריות", methods: ["משחק"] });
    a2 = mkAct({ title: "כיסוי ב", value: "אחריות", methods: ["דיון"] });
    a3 = mkAct({ title: "כיסוי ג", value: "חברות", methods: ["משחק"] });
    await post(u, { activityId: a1, date: T });
    await post(u, { activityId: a2, date: D(10) });
    await post(u, { activityId: a3, date: D(24) });
    await post(u, { title: "אירוע מותאם בלי פעולה במאגר", date: D(12) });
    db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at) VALUES (?,?,?,?)").run(a1, u.id, T, nowIso());
  });
  it("הגדרת יעדים: נשמרים, יעד 0 מוסר, ואימות קלט", async () => {
    const put = (targets) => call("PUT", "/api/me/coverage/targets", u.token, { targets });
    assert.deepEqual((await put([{ dim: "value", key: "אחריות", target: 4 }, { dim: "method", key: "משחק", target: 2 }, { dim: "value", key: "חברות", target: 1 }, { dim: "value", key: "ערך ישן", target: 0 }])).body, { ok: true, count: 3 });
    assert.equal((await put([{ dim: "value", key: "אחריות", target: 1 }, { dim: "value", key: " אחריות ", target: 2 }])).status, 400, "אותו יעד פעמיים");
    assert.equal((await put([{ dim: "אחר", key: "א", target: 1 }])).status, 400);
    assert.equal((await put([{ dim: "value", key: "א", target: 101 }])).status, 400);
    assert.equal((await put([{ dim: "value", key: "א", target: -1 }])).status, 400);
    assert.equal((await put([{ dim: "value", key: "", target: 1 }])).status, 400);
    assert.equal((await put(Array.from({ length: 61 }, (_, i) => ({ dim: "value", key: "ערך" + i, target: 1 })))).status, 400);
    assert.equal((await call("PUT", "/api/me/coverage/targets", u.token, { targets: [], admin: true })).status, 400);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM cal_targets WHERE user_id = ?").get(u.id).c, 3, "בקשה פסולה לא משנה כלום");
  });
  it("הדוח סופר מה שהופעל (runs) ומה שמתוכנן, בלי לספור פעמיים אירוע שכבר תועד, ובלי אירועים בלי פעולה במאגר", async () => {
    const r = (await call("GET", `/api/me/coverage?end=${D(60)}`, u.token)).body;
    assert.equal(r.end, D(60));
    assert.equal(r.weeksLeft, 9);
    const row = (dim, key) => r.rows.find((x) => x.dim === dim && x.key === key);
    assert.deepEqual([row("value", "אחריות").done, row("value", "אחריות").planned, row("value", "אחריות").missing, row("value", "אחריות").status], [1, 1, 2, "open"]);
    assert.equal(row("value", "אחריות").perWeek, 0.2);
    assert.deepEqual([row("method", "משחק").done, row("method", "משחק").planned, row("method", "משחק").status], [1, 1, "met"], "אירוע של היום שכבר הופעל לא נספר פעמיים");
    assert.deepEqual([row("value", "חברות").planned, row("value", "חברות").status], [1, "met"]);
    assert.deepEqual(r.untargeted, [{ dim: "method", key: "דיון", have: 1 }]);
    assert.ok(r.catalog.value.includes("אחריות") && r.catalog.method.includes("משחק"), "הצעות לפי המאגר");
  });
  it("יעד שאי אפשר להשיג בזמן שנשאר מסומן impossible, ותאריך סיום לא תקין חוזר לסוף שנת הפעילות", async () => {
    await call("PUT", "/api/me/coverage/targets", u.token, { targets: [{ dim: "value", key: "אחריות", target: 10 }] });
    const r = (await call("GET", `/api/me/coverage?end=${D(14)}`, u.token)).body;
    assert.equal(r.weeksLeft, 3);
    assert.equal(r.rows[0].status, "impossible");
    const bad = (await call("GET", "/api/me/coverage?end=לא", u.token)).body;
    assert.equal(bad.end, C.scoutYear(T).to);
    assert.equal((await call("GET", `/api/me/coverage?end=${D(-1)}`, u.token)).body.end, C.scoutYear(T).to, "סוף בעבר לא מתקבל");
  });
  it("היעדים אישיים: מדריך אחר לא רואה יעדים או ספירה", async () => {
    const o = await reg("אחר");
    const r = (await call("GET", `/api/me/coverage?end=${D(60)}`, o.token)).body;
    assert.deepEqual([r.rows, r.untargeted], [[], []]);
  });
});

describe("76כב. החלפת פעולה ביום, עם הצעות לפי זמן וציוד", () => {
  let u, cur, s1, s2, draft, ev;
  before(async () => {
    u = await reg("החלפה");
    cur = mkAct({ title: "ה-נוכחית", age: "שכבת החלפה", dur: 45, equipment: "כדור" });
    s1 = mkAct({ title: "ה-קצרה עם כדור", age: "שכבת החלפה", dur: 30, equipment: "כדור" });
    s2 = mkAct({ title: "ה-עם חבלים", age: "שכבת החלפה", dur: 40, equipment: "חבלים" });
    mkAct({ title: "ה-בלי ציוד", age: "שכבת החלפה", dur: 45, equipment: "אין ציוד" });
    mkAct({ title: "ה-ארוכה מדי", age: "שכבת החלפה", dur: 120 });
    draft = mkAct({ title: "ה-טיוטה", age: "שכבת החלפה", dur: 30, status: "DRAFT" });
    ev = (await post(u, { activityId: cur, date: D(14), time: "17:00", gear: ["ball"] })).body;
  });
  it("הצעות: בלי הפעולה הנוכחית, בלי ארוכות מהחלון, בלי טיוטות, מסודרות לפי התאמה, עם נימוק וציוד חסר", async () => {
    const r = await call("GET", `/api/me/schedule/${ev.id}/swap`, u.token);
    assert.equal(r.status, 200);
    assert.equal(r.body.window, 45);
    const titles = r.body.suggestions.map((s) => s.title);
    assert.deepEqual(titles.slice(0, 3), ["ה-בלי ציוד", "ה-קצרה עם כדור", "ה-עם חבלים"]);
    for (const bad of ["ה-נוכחית", "ה-ארוכה מדי", "ה-טיוטה"]) assert.ok(!titles.includes(bad), bad);
    assert.ok(r.body.suggestions.length <= 6);
    const by = Object.fromEntries(r.body.suggestions.map((s) => [s.title, s]));
    assert.deepEqual(by["ה-קצרה עם כדור"].missing, [], "הכדור כבר שוריין באירוע");
    assert.deepEqual(by["ה-עם חבלים"].missing, ["חבלים"]);
    assert.ok(by["ה-בלי ציוד"].reasons.includes("בלי ציוד בכלל"));
    assert.ok(by["ה-קצרה עם כדור"].reasons.includes("הציוד כבר מכוסה"));
    assert.ok(by["ה-עם חבלים"].reasons.some((x) => x.startsWith("חסר ציוד")));
    const have = (await call("GET", `/api/me/schedule/${ev.id}/swap?have=rope,לא-קיים`, u.token)).body.suggestions.find((s) => s.title === "ה-עם חבלים");
    assert.deepEqual(have.missing, [], "מה שיש בארון מוריד חסרים. ערך לא מוכר נתעלם ממנו");
  });
  it("אירוע של אחר, או אירוע שלא קיים: 404", async () => {
    const o = await reg("אחר2");
    assert.equal((await call("GET", `/api/me/schedule/${ev.id}/swap`, o.token)).status, 404);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/swap`, o.token, { activityId: s1 })).status, 404);
    assert.equal((await call("GET", "/api/me/schedule/999999/swap", u.token)).status, 404);
  });
  it("החלפה: הפעולה מתחלפת, משך מותאם אישית חוזר לברירת המחדל, ומתועד ביומן האבטחה", async () => {
    db.prepare("UPDATE schedule SET duration_min = 90 WHERE id = ?").run(ev.id);
    const r = await call("POST", `/api/me/schedule/${ev.id}/swap`, u.token, { activityId: s1 });
    assert.equal(r.status, 200);
    const row = db.prepare("SELECT activity_id, duration_min, time, room, gear_json FROM schedule WHERE id = ?").get(ev.id);
    assert.deepEqual([row.activity_id, row.duration_min, row.time], [s1, null, "17:00"]);
    assert.deepEqual(JSON.parse(row.gear_json), ["ball"], "שעה וציוד שנקבעו נשארים");
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'schedule.swap'").get());
  });
  it("אימות: פעולה לא קיימת, טיוטה, שדה לא מוכר", async () => {
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/swap`, u.token, { activityId: 999999 })).status, 404);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/swap`, u.token, { activityId: draft })).status, 404);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/swap`, u.token, { activityId: s2, userId: 1 })).status, 400);
    assert.equal((await call("POST", `/api/me/schedule/${ev.id}/swap`, u.token, { activityId: "x" })).status, 400);
    assert.equal(db.prepare("SELECT activity_id FROM schedule WHERE id = ?").get(ev.id).activity_id, s1);
  });
  it("רגרסיה שלב 71: החלפה לפעולה ארוכה יותר יוצרת חפיפה בחדר, ולכן נחסמת. 'בכל זאת' שומר", async () => {
    const other = await reg("שכן");
    const e2 = (await post(u, { activityId: s1, date: D(20), time: "17:00", room: "חדר החלפה" })).body; // 17:00–17:30
    await post(other, { title: "של השכן", date: D(20), time: "17:40", durationMin: 30, room: "חדר החלפה" });
    const r = await call("POST", `/api/me/schedule/${e2.id}/swap`, u.token, { activityId: cur }); // 45 דקות: 17:00–17:45
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "RESOURCE_CLASH");
    assert.match(r.body.error.message, /החדר "חדר החלפה" כבר משובץ אצל/);
    assert.equal(db.prepare("SELECT activity_id FROM schedule WHERE id = ?").get(e2.id).activity_id, s1, "לא השתנה");
    assert.equal((await call("POST", `/api/me/schedule/${e2.id}/swap`, u.token, { activityId: cur, force: true })).status, 200);
    assert.equal(db.prepare("SELECT activity_id FROM schedule WHERE id = ?").get(e2.id).activity_id, cur);
  });
});

describe("76כג. שכפול שבוע או חודש (גם לשנה הבאה)", () => {
  let u, src;
  const from = D(10);
  const to = D(16);
  before(async () => {
    u = await reg("שכפול");
    src = [
      (await post(u, { title: "פתיחה", date: D(10), time: "17:00", durationMin: 60, room: "חדר ש1", gear: ["ball"], note: "הערה", groupLabel: "ו׳" })).body,
      (await post(u, { title: "אמצע", date: D(12), time: "18:00", durationMin: 45, room: "חדר ש2" })).body,
      (await post(u, { title: "סוף בלי שעה", date: D(16) })).body,
    ];
  });
  it("תצוגה מקדימה לא שומרת כלום ומדווחת כמה ייווצרו", async () => {
    const before = count(u.id);
    const r = await call("POST", "/api/me/schedule/copy", u.token, { from, to, preset: "year", preview: true });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.preview, r.body.source, r.body.created, r.body.shiftDays], [true, 3, 3, 364]);
    assert.equal(count(u.id), before);
  });
  it("שכפול לשנה הבאה: 364 יום (אותו יום בשבוע), כל השדות מועתקים, והמקור לא משתנה", async () => {
    const r = await call("POST", "/api/me/schedule/copy", u.token, { from, to, preset: "year" });
    assert.equal(r.status, 201);
    assert.equal(r.body.created, 3);
    const copies = db.prepare("SELECT * FROM schedule WHERE user_id = ? AND date >= ? ORDER BY date").all(u.id, D(370));
    assert.deepEqual(copies.map((c) => c.date), [D(374), D(376), D(380)]);
    assert.ok(copies.every((c, i) => C.weekdayOf(c.date) === C.weekdayOf(C.addDays(c.date, -364))));
    const first = copies[0];
    assert.deepEqual([first.title, first.time, first.duration_min, first.room, first.group_label, first.note, JSON.parse(first.gear_json)], ["פתיחה", "17:00", 60, "חדר ש1", "ו׳", "הערה", ["ball"]]);
    assert.equal(first.series_id, null);
    assert.equal(count(u.id), 6);
    assert.equal(db.prepare("SELECT date FROM schedule WHERE id = ?").get(src[0].id).date, D(10));
  });
  it("שכפול חוזר באותו יעד נחסם בגלל התנגשות עם עצמי (אותו חדר ושעה), ובמצב 'דלג' מדלגים עליהם", async () => {
    const blocked = await call("POST", "/api/me/schedule/copy", u.token, { from, to, preset: "year" });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, "RESOURCE_CLASH");
    assert.equal(count(u.id), 6);
    const skip = await call("POST", "/api/me/schedule/copy", u.token, { from, to, preset: "year", onClash: "skip" });
    assert.equal(skip.status, 201);
    assert.equal(skip.body.created, 1, "רק האירוע בלי חדר ובלי שעה מועתק שוב");
    assert.equal(skip.body.skipped.filter((s) => s.reason === "clash").length, 2);
  });
  it("תאריך יעד חסום: נחסם, ובמצב 'דלג' מדלגים. שבוע קדימה מועתק עם shiftDays", async () => {
    await call("POST", "/api/me/blocks", u.token, { dateFrom: D(17), label: "חג" });
    assert.equal((await call("POST", "/api/me/schedule/copy", u.token, { from, to, shiftDays: 7 })).status, 409);
    const r = await call("POST", "/api/me/schedule/copy", u.token, { from, to, shiftDays: 7, onBlocked: "skip" });
    assert.equal(r.status, 201);
    assert.equal(r.body.skipped.find((s) => s.reason === "blocked").date, D(17));
    assert.equal(r.body.created, 2);
  });
  it("שכפול עם מדריכים: משבץ מחדש (בהמתנה) רק מדריכים פעילים", async () => {
    const g = await reg("מדריךשכפול");
    const e = (await post(u, { title: "עם מדריכים", date: D(30), time: "09:00" })).body;
    await call("POST", `/api/me/schedule/${e.id}/guides`, u.token, { userId: g.id });
    db.prepare("INSERT INTO schedule_guides (schedule_id, user_id, status, assigned_by, created_at) VALUES (?,?, 'yes', ?, ?)").run(e.id, gone.id, u.id, nowIso());
    await call("POST", `/api/me/assignments/${e.id}/rsvp`, g.token, { status: "yes" });
    const plain = await call("POST", "/api/me/schedule/copy", u.token, { from: D(30), to: D(30), shiftDays: 7 });
    assert.equal(plain.body.guidesCopied, 0);
    const r = await call("POST", "/api/me/schedule/copy", u.token, { from: D(30), to: D(30), shiftDays: 14, withGuides: true });
    assert.equal(r.body.guidesCopied, 1);
    const newId = db.prepare("SELECT id FROM schedule WHERE user_id = ? AND date = ? AND title = 'עם מדריכים'").get(u.id, D(44)).id;
    assert.deepEqual(db.prepare("SELECT user_id, status FROM schedule_guides WHERE schedule_id = ?").all(newId).map((x) => [x.user_id, x.status]), [[g.id, "pending"]], "הסטטוס מתחיל מחדש, והמושבת לא הועתק");
  });
  it("אימות: טווח הפוך, ארוך מ-62 יום, בלי הזזה, טווח ריק, שדה לא מוכר. ומדריך אחר לא משכפל את האירועים שלי", async () => {
    const x = (b) => call("POST", "/api/me/schedule/copy", u.token, b);
    assert.equal((await x({ from: to, to: from, preset: "week" })).status, 400);
    assert.equal((await x({ from, to: D(80), preset: "week" })).status, 400);
    assert.equal((await x({ from, to })).status, 400);
    assert.equal((await x({ from: D(200), to: D(201), preset: "week" })).body.error.code, "EMPTY");
    assert.equal((await x({ from, to, preset: "decade" })).status, 400);
    assert.equal((await x({ from, to, preset: "week", userId: 1 })).status, 400);
    assert.equal((await x({ from, to, shiftDays: 1.5 })).status, 400);
    const o = await reg("מעתיק");
    assert.equal((await call("POST", "/api/me/schedule/copy", o.token, { from, to, preset: "week" })).body.error.code, "EMPTY");
  });
});

describe("76כד. ייבוא לוח זמנים מ-CSV", () => {
  let u, lib;
  const head = "תאריך,שעה,שם,משך,קבוצה,חדר,הערה";
  const imp = (body, user = u) => call("POST", "/api/me/schedule/import", user.token, body);
  before(async () => {
    u = await reg("ייבוא");
    lib = mkAct({ title: "פעולת ייבוא ממאגר", dur: 50, equipment: "כדור" });
  });
  it("תצוגה מקדימה: מנתחת, מתאימה פעולה מהמאגר לפי שם, ולא שומרת", async () => {
    const csv = [head, `${D(40)},17:00,פעולת ייבוא ממאגר,50,ו׳,חדר י1,הערה א`, `${D(41)},,פעולה חופשית,,,,`].join("\n");
    const r = await imp({ csv, preview: true });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.parsed, r.body.matched, r.body.errors.length, r.body.delimiter], [2, 1, 0, ","]);
    assert.equal(count(u.id), 0);
  });
  it("ייבוא: נוצרים אירועים, אחד מהם מחובר לפעולה במאגר (כך שמקבלים ציוד וערכים)", async () => {
    const csv = `﻿${[head, `${D(40)},17:00,פעולת ייבוא ממאגר,50,ו׳,חדר י1,הערה א`, `${D(41)},,פעולה חופשית,,,,`].join("\r\n")}`;
    const r = await imp({ csv });
    assert.equal(r.status, 201);
    assert.equal(r.body.created, 2);
    const rows = db.prepare("SELECT title, activity_id, time, duration_min, group_label, room, note FROM schedule WHERE user_id = ? ORDER BY date").all(u.id);
    assert.deepEqual([rows[0].activity_id, rows[0].time, rows[0].room, rows[0].group_label, rows[0].note], [lib, "17:00", "חדר י1", "ו׳", "הערה א"]);
    assert.equal(rows[1].activity_id, null);
  });
  it("נקודה-פסיק ופורמטי תאריך ישראליים (D.M.YY, D/M/YYYY)", async () => {
    const d1 = D(50).split("-").reverse().map(Number);
    const d2 = D(51).split("-").reverse().map(Number);
    const csv = ["תאריך;שעה;שם", `${d1[0]}.${d1[1]}.${String(d1[2]).slice(2)};18:00;אחת`, `${d2[0]}/${d2[1]}/${d2[2]};19:15;שתיים`].join("\n");
    const r = await imp({ csv });
    assert.equal(r.body.delimiter, ";");
    assert.deepEqual(db.prepare("SELECT date, time FROM schedule WHERE title IN ('אחת','שתיים') AND user_id = ? ORDER BY date").all(u.id).map((x) => [x.date, x.time]), [[D(50), "18:00"], [D(51), "19:15"]]);
  });
  it("שורות לא תקינות: הכול נדחה עם מספר השורה בגיליון. עם ייבוא חלקי רק התקינות נשמרות", async () => {
    const csv = [head, `${D(60)},17:00,תקינה,,,,`, `לא-תאריך,17:00,פגומה א,,,,`, `${D(61)},25:99,פגומה ב,,,,`, `${D(62)},17:00,א,,,,`].join("\n");
    const r = await imp({ csv });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, "CSV_ERRORS");
    assert.deepEqual(r.body.errors.map((e) => e.row), [3, 4, 5]);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE title = 'תקינה'").get().c, 0, "לא נשמר כלום");
    const prev = await imp({ csv, preview: true });
    assert.equal(prev.status, 200, "תצוגה מקדימה מציגה את השגיאות במקום לכשול");
    assert.equal(prev.body.errors.length, 3);
    const part = await imp({ csv, partial: true });
    assert.equal(part.status, 201);
    assert.equal(part.body.created, 1);
    assert.equal(part.body.errors.length, 3);
  });
  it("חסרות עמודות חובה, קובץ ריק, קובץ גדול מדי ושדות לא מוכרים", async () => {
    const noCols = await imp({ csv: "א,ב\n1,2" });
    assert.equal(noCols.status, 400);
    assert.equal(noCols.body.errors[0].row, 1);
    assert.equal((await imp({ csv: "" })).status, 400);
    assert.equal((await imp({ csv: head })).body.error.code, "CSV_EMPTY");
    assert.equal((await imp({ csv: "א".repeat(60_001) })).status, 400);
    assert.equal((await imp({ csv: head, x: 1 })).status, 400);
    const many = [head, ...Array.from({ length: 301 }, (_, i) => `${D(100 + (i % 200))},,שורה ${i},,,,`)].join("\n");
    assert.equal((await imp({ csv: many })).status, 400, "מעל 300 שורות");
  });
  it("רגרסיה שלב 71: שורה שחופפת בחדר לאירוע קיים נחסמת עם מספר השורה, ולא נשמר דבר", async () => {
    await post(u, { title: "קיים", date: D(70), time: "17:00", durationMin: 60, room: "חדר י9" });
    const before = count(u.id);
    const csv = [head, `${D(71)},17:00,חופשי,,,חדר י9,`, `${D(70)},17:30,חופף,30,,חדר י9,`].join("\n");
    const r = await imp({ csv });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "RESOURCE_CLASH");
    assert.deepEqual(r.body.clashes.map((c) => c.row), [3]);
    assert.equal(count(u.id), before);
    const skip = await imp({ csv, onClash: "skip" });
    assert.equal(skip.body.created, 1);
    assert.equal(skip.body.skipped[0].row, 3);
  });
  it("תאריך חסום בייבוא נחסם עם מספר שורה", async () => {
    await call("POST", "/api/me/blocks", u.token, { dateFrom: D(90), label: "חופשה" });
    const r = await imp({ csv: [head, `${D(90)},,ביום חסום,,,,`].join("\n") });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "DATE_BLOCKED");
    assert.equal(r.body.blocked[0].row, 2);
  });
  it("גם מירכאות, פסיקים בתוך שדה וירידת שורה בתוך שדה מטופלים, ותוכן מסוכן נשמר כטקסט", async () => {
    const csv = `${head}\n${D(95)},10:00,"שם, עם פסיק",,,,"שורה א\nשורה ב"\n${D(96)},,<script>alert(1)</script>'; DROP TABLE schedule;--,,,,`;
    assert.equal((await imp({ csv })).status, 201);
    assert.equal(db.prepare("SELECT note FROM schedule WHERE title = 'שם, עם פסיק'").get().note, "שורה א\nשורה ב");
    assert.ok(db.prepare("SELECT 1 FROM schedule WHERE title LIKE '<script>%'").get());
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM schedule").get().c > 5, "הטבלה קיימת");
  });
});

describe("76כה. תכנון אחורה מאירוע מרכזי, ושיבוץ מרוכז", () => {
  let u, hint;
  const plan = (b, user = u) => call("POST", "/api/me/plan-backward", user.token, b);
  before(async () => {
    u = await reg("תכנון");
    hint = mkAct({ title: "פעולת היכרות עם המחנה", dur: 40 });
  });
  it("מחנה: שבועות ההכנה אחורה מהאירוע, כולם ביום השבוע הקבוע ולא אחרי האירוע, עם הצעות מהמאגר", async () => {
    const ev = D(84);
    const r = await plan({ eventDate: ev, kind: "camp", title: "מחנה חורף", weekday: 2 });
    assert.equal(r.status, 200);
    assert.equal(r.body.weeksAvailable, 12);
    const steps = r.body.steps;
    assert.equal(steps.length, 8);
    assert.equal(steps.at(-1).main, true);
    assert.deepEqual([steps.at(-1).date, steps.at(-1).title], [ev, "מחנה חורף"]);
    assert.ok(steps.every((s) => s.date <= ev));
    assert.deepEqual(steps.map((s) => s.date), [...steps.map((s) => s.date)].sort());
    assert.ok(steps.filter((s) => !s.main).every((s) => C.weekdayOf(s.date) === 2 && s.status === "ok"));
    assert.deepEqual(steps.find((s) => s.search === "מחנה").suggestions.map((x) => x.id), [hint]);
    assert.deepEqual(r.body.warnings, []);
    assert.ok(r.body.kinds.some((k) => k.id === "trip"));
  });
  it("חסימה בתאריך של שלב מזיזה אותו שבוע אחורה, ורק חסימות של המדריך עצמו נחשבות", async () => {
    const ev = D(84);
    const first = (await plan({ eventDate: ev, kind: "trip", weekday: 4 })).body.steps[0];
    const o = await reg("תכננאחר");
    await call("POST", "/api/me/blocks", o.token, { dateFrom: first.date, label: "של אחר" });
    assert.equal((await plan({ eventDate: ev, kind: "trip", weekday: 4 })).body.steps[0].date, first.date);
    await call("POST", "/api/me/blocks", u.token, { dateFrom: first.date, label: "שלי" });
    const moved = (await plan({ eventDate: ev, kind: "trip", weekday: 4 })).body.steps[0];
    assert.equal(moved.date, C.addDays(first.date, -7));
    assert.equal(moved.status, "moved-from-block");
  });
  it("אירוע קרוב מצמצם שלבים לשבוע הקרוב עם אזהרה, ואירוע שעבר מזהיר", async () => {
    const near = (await plan({ eventDate: D(10), kind: "camp" })).body;
    assert.ok(near.steps.some((s) => s.status === "compressed" || s.status === "no-time"));
    assert.match(near.warnings[0], /נשארו 1 שבועות בלבד/);
    assert.ok(near.steps.every((s) => s.date >= T || s.main || s.status === "no-time"));
    assert.match((await plan({ eventDate: D(-3), kind: "general" })).body.warnings[0], /כבר התחיל או עבר/);
  });
  it("אימות קלט", async () => {
    assert.equal((await plan({ kind: "camp" })).status, 400);
    assert.equal((await plan({ eventDate: D(30), kind: "מחנה" })).status, 400);
    assert.equal((await plan({ eventDate: D(30), weekday: 7 })).status, 400);
    assert.equal((await plan({ eventDate: "2027-02-31" })).status, 400);
    assert.equal((await plan({ eventDate: D(30), admin: 1 })).status, 400);
  });
  it("שיבוץ מרוכז של השלבים: נוצרים כולם, ותצוגה מקדימה לא שומרת", async () => {
    const steps = (await plan({ eventDate: D(120), kind: "trip", weekday: 1 })).body.steps;
    const items = steps.map((s) => ({ title: s.title, date: s.date, note: s.hint }));
    const prev = await call("POST", "/api/me/schedule/batch", u.token, { items, preview: true });
    assert.equal(prev.status, 200);
    assert.equal(prev.body.created.length, items.length);
    assert.equal(count(u.id), 0);
    const r = await call("POST", "/api/me/schedule/batch", u.token, { items });
    assert.equal(r.status, 201);
    assert.equal(r.body.created.length, items.length);
    assert.equal(count(u.id), items.length);
  });
  it("מגבלות: 0 פריטים, 121 פריטים, תאריך לא תקין, שדה לא מוכר, ופריט בלי שם מדולג", async () => {
    const b = (items, extra = {}) => call("POST", "/api/me/schedule/batch", u.token, { items, ...extra });
    assert.equal((await b([])).status, 400);
    assert.equal((await b(Array.from({ length: 121 }, () => ({ title: "פריט", date: D(5) })))).status, 400);
    assert.equal((await b([{ title: "פריט", date: "2027-13-01" }])).status, 400);
    assert.equal((await b([{ title: "פריט", date: D(5) }], { admin: true })).status, 400);
    assert.equal((await b([{ title: "פריט", date: D(5), userId: 9 }])).status, 400);
    const r = await b([{ title: "תקין", date: D(200) }, { title: "", date: D(201) }, { activityId: 999999, date: D(202) }]);
    assert.equal(r.body.created.length, 1);
    assert.deepEqual(r.body.skipped.map((s) => s.reason), ["invalid", "invalid"]);
  });
});

describe("76כו. סיכום חודשי להורים: טיוטה בלבד, ואישור לפני כל שימוש", () => {
  let u, ym, d;
  before(async () => {
    u = await reg("הורים");
    ym = D(40).slice(0, 7);
    const act = mkAct({ title: "פעולה לסיכום", value: "אחריות", equipment: "כדור, חבלים" });
    await post(u, { activityId: act, date: `${ym}-10`, time: "17:00", groupLabel: "ו׳", note: "הערה פנימית סודית" });
    await post(u, { title: "פעולה אחרת", date: `${ym}-17`, groupLabel: "ז׳" });
    await post(u, { title: "פעולה בחודש הבא", date: `${C.addMonths(ym, 1)}-05`, groupLabel: "ו׳" });
  });
  it("יצירת טיוטה: מכילה את הפעולות והערך, בלי הערות פנימיות, ולא נשלחת או נכנסת לתור הוואטסאפ", async () => {
    const jobs = db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c;
    const mails = db.prepare("SELECT COUNT(*) AS c FROM notifications").get().c;
    const r = await call("POST", "/api/me/parent-drafts", u.token, { month: ym });
    assert.equal(r.status, 201);
    d = r.body;
    assert.equal(d.status, "draft");
    assert.equal(d.approvedAt, null);
    assert.equal(d.events, 2);
    assert.equal(d.next, 1);
    assert.match(d.text, /פעולה לסיכום/);
    assert.match(d.text, /פעולה אחרת/);
    assert.match(d.text, /אחריות/);
    assert.ok(!d.text.includes("סודית"), "הערות פנימיות לא נכנסות לטקסט להורים");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c, jobs);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM notifications").get().c, mails);
  });
  it("סינון לפי קבוצה: רק פעולות של אותה קבוצה", async () => {
    const r = await call("POST", "/api/me/parent-drafts", u.token, { month: ym, groupLabel: "ז׳" });
    assert.equal(r.body.events, 1);
    assert.match(r.body.text, /פעולה אחרת/);
    assert.ok(!r.body.text.includes("פעולה לסיכום"));
    assert.equal(r.body.groupLabel, "ז׳");
  });
  it("עריכה, אישור, ועריכה אחרי אישור מחזירה לטיוטה (האישור חל רק על הנוסח שאושר)", async () => {
    const edit = await call("PATCH", `/api/me/parent-drafts/${d.id}`, u.token, { text: "שלום להורים, זה נוסח ערוך וחדש של הסיכום החודשי." });
    assert.equal(edit.body.status, "draft");
    const ok = await call("POST", `/api/me/parent-drafts/${d.id}/approve`, u.token, {});
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, "approved");
    assert.ok(ok.body.approvedAt);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'parent-draft.approve'").get());
    const again = await call("PATCH", `/api/me/parent-drafts/${d.id}`, u.token, { text: "נוסח שונה אחרי האישור, ולכן שוב טיוטה." });
    assert.deepEqual([again.body.status, again.body.approvedAt], ["draft", null]);
    assert.equal((await call("PATCH", `/api/me/parent-drafts/${d.id}`, u.token, { text: "קצר" })).status, 400);
    assert.equal((await call("PATCH", `/api/me/parent-drafts/${d.id}`, u.token, { text: "טקסט ארוך מספיק", status: "approved" })).status, 400, "אי אפשר לאשר דרך עריכה");
  });
  it("בדיקת פרטיות לפני אישור: טלפון, מייל או קישור בטקסט חוסמים, ואפשר לאשר בכל זאת במפורש", async () => {
    await call("PATCH", `/api/me/parent-drafts/${d.id}`, u.token, { text: "לשאלות התקשרו אליי 050-1234567 או כתבו ל-dana@example.com בבקשה." });
    const r = await call("POST", `/api/me/parent-drafts/${d.id}/approve`, u.token, {});
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "PRIVACY");
    assert.ok(r.body.findings.length >= 1);
    assert.equal(db.prepare("SELECT status FROM parent_drafts WHERE id = ?").get(d.id).status, "draft");
    assert.equal((await call("POST", `/api/me/parent-drafts/${d.id}/approve`, u.token, { ignoreWarnings: "כן" })).status, 409, "רק true מפורש");
    assert.equal((await call("POST", `/api/me/parent-drafts/${d.id}/approve`, u.token, { ignoreWarnings: true })).body.status, "approved");
  });
  it("רשימה ומחיקה אישיות, ובידוד בין מדריכים", async () => {
    const o = await reg("הוריםאחר");
    assert.equal((await call("GET", "/api/me/parent-drafts", o.token)).body.length, 0);
    for (const [m, p, b] of [["PATCH", "", { text: "ניסיון עריכה של אחר" }], ["POST", "/approve", {}], ["DELETE", "", undefined]]) assert.equal((await call(m, `/api/me/parent-drafts/${d.id}${p}`, o.token, b)).status, 404, m + p);
    assert.equal((await call("GET", "/api/me/parent-drafts", u.token)).body.length, 2);
    assert.equal((await call("DELETE", `/api/me/parent-drafts/${d.id}`, u.token)).status, 200);
    assert.equal((await call("DELETE", `/api/me/parent-drafts/${d.id}`, u.token)).status, 404);
  });
  it("אימות: חודש לא תקין, שדה לא מוכר, ותקרה של 40 טיוטות", async () => {
    assert.equal((await call("POST", "/api/me/parent-drafts", u.token, { month: "2027-13" })).status, 400);
    assert.equal((await call("POST", "/api/me/parent-drafts", u.token, { month: "2027-3" })).status, 400);
    assert.equal((await call("POST", "/api/me/parent-drafts", u.token, { month: ym, send: true })).status, 400);
    const o = await reg("הוריםתקרה");
    const ins = db.prepare("INSERT INTO parent_drafts (user_id, month, text, status, created_at, updated_at) VALUES (?,?,?, 'draft', ?, ?)");
    for (let i = 0; i < 40; i++) ins.run(o.id, "2027-01", "טיוטה", nowIso(), nowIso());
    const r = await call("POST", "/api/me/parent-drafts", o.token, { month: "2027-02" });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "LIMIT");
  });
});

describe("76כז. רגרסיה לנעילת ההתנגשויות של שלב 71 דרך כל נקודת כניסה חדשה", () => {
  let owner, u;
  const ROOM = "חדר נעול";
  before(async () => {
    owner = await reg("בעלחדר");
    u = await reg("מתנגש");
    await post(owner, { title: "של הבעלים", date: D(30), time: "17:00", durationMin: 60, room: ROOM, gear: ["ball"] }); // 17:00–18:00
    db.prepare("INSERT INTO schedule (user_id, title, date, time, duration_min, room, dismissed, created_at) VALUES (?, 'של מושבת', ?, '17:00', 60, 'חדר מושבת', 0, ?)").run(gone.id, D(31), nowIso());
  });
  it("שיבוץ מרוכז: פריט חופף נחסם, כל הקבוצה נדחית, ולא נשמר אף פריט", async () => {
    const r = await call("POST", "/api/me/schedule/batch", u.token, { items: [{ title: "נקי", date: D(32) }, { title: "חופף", date: D(30), time: "17:30", durationMin: 30, room: ROOM }] });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "RESOURCE_CLASH");
    assert.deepEqual(r.body.clashes.map((c) => c.index), [1]);
    assert.match(r.body.clashes[0].text, /החדר "חדר נעול" כבר משובץ אצל/);
    assert.equal(count(u.id), 0);
  });
  it("סדרה שבועית: מופע ראשון חופף חוסם את הכול (גם רשומת הסדרה), 'דלג' שומר את השאר, 'בכל זאת' שומר הכול ומודיע לבעלים", async () => {
    const s = { title: "סדרה חופפת", startDate: D(30), untilDate: D(44), time: "17:30", durationMin: 30, room: ROOM };
    const blocked = await call("POST", "/api/me/series", u.token, s);
    assert.equal(blocked.status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule_series WHERE user_id = ?").get(u.id).c, 0);
    const skip = await call("POST", "/api/me/series", u.token, { ...s, onClash: "skip" });
    assert.deepEqual([skip.body.created, skip.body.skipped.length, skip.body.skipped[0].reason], [2, 1, "clash"]);
    db.prepare("DELETE FROM schedule WHERE user_id = ?").run(u.id);
    db.prepare("DELETE FROM schedule_series WHERE user_id = ?").run(u.id);
    const force = await call("POST", "/api/me/series", u.token, { ...s, onClash: "force" });
    assert.equal(force.body.created, 3);
    assert.match(notifs(owner.id, "clash")[0].text, /שיבצו גם את החדר "חדר נעול"/);
    assert.equal(notifs(owner.id, "clash").length, 1, "הודעה אחת לבעלים, לא לכל מופע");
    db.prepare("DELETE FROM schedule WHERE user_id = ?").run(u.id);
    db.prepare("DELETE FROM schedule_series WHERE user_id = ?").run(u.id);
  });
  it("עריכת סדרה: שינוי שעה שיוצר חפיפה במופע עתידי נחסם עם רשימת התאריכים, ובכל זאת שומר", async () => {
    const mine = (await call("POST", "/api/me/series", u.token, { title: "סדרה שלי", startDate: D(40), untilDate: D(54), time: "09:00", durationMin: 30, room: ROOM })).body;
    await post(owner, { title: "בעלים בשבוע השני", date: D(47), time: "18:30", durationMin: 30, room: ROOM });
    const patch = (b) => call("PATCH", `/api/me/series/${mine.seriesId}`, u.token, b);
    const r = await patch({ time: "18:30" });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "RESOURCE_CLASH");
    assert.deepEqual(r.body.clashes.map((c) => c.date), [D(47)]);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE series_id = ? AND time = '18:30'").get(mine.seriesId).c, 0, "אף מופע לא עודכן");
    assert.equal((await patch({ time: "18:30", force: true })).body.updated, 3);
    assert.equal((await patch({ note: "רק הערה, בלי בדיקת התנגשות" })).status, 200);
  });
  it("שכפול: העתקה לתאריך שבו הבעלים תופס את החדר נחסמת, ו'בכל זאת' שומרת ומודיעה", async () => {
    const mine = (await post(u, { title: "להעתקה", date: D(20), time: "17:15", durationMin: 30, room: ROOM })).body;
    assert.ok(mine.id);
    const r = await call("POST", "/api/me/schedule/copy", u.token, { from: D(20), to: D(20), shiftDays: 10 });
    assert.equal(r.status, 409);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE user_id = ? AND date = ?").get(u.id, D(30)).c, 0);
    const before = notifs(owner.id, "clash").length;
    assert.equal((await call("POST", "/api/me/schedule/copy", u.token, { from: D(20), to: D(20), shiftDays: 10, onClash: "force" })).body.created, 1);
    assert.equal(notifs(owner.id, "clash").length, before + 1);
  });
  it("תצוגה מקדימה לא נכשלת בהתנגשות: 200 עם הפירוט (ללא שמירה), ושמירה אמיתית באותם נתונים נכשלת ב-409", async () => {
    const items = [{ title: "חופף בתצוגה", date: D(30), time: "17:30", durationMin: 30, room: ROOM }];
    const before = count(u.id);
    const prev = await call("POST", "/api/me/schedule/batch", u.token, { items, preview: true });
    assert.equal(prev.status, 200);
    assert.deepEqual([prev.body.preview, prev.body.conflict, prev.body.created, prev.body.clashes.length], [true, true, 0, 1]);
    assert.match(prev.body.message, /1 התנגשויות/);
    const csv = await call("POST", "/api/me/schedule/import", u.token, { csv: `תאריך,שעה,שם,משך,חדר\n${D(30)},17:30,חופף,30,${ROOM}`, preview: true });
    assert.equal(csv.status, 200);
    assert.equal(csv.body.clashes[0].row, 2);
    const copy = await call("POST", "/api/me/series", u.token, { title: "סדרה בתצוגה", startDate: D(30), untilDate: D(30), time: "17:30", durationMin: 30, room: ROOM, preview: true });
    assert.equal(copy.status, 200);
    assert.equal(copy.body.conflict, true);
    assert.equal(count(u.id), before);
    assert.equal((await call("POST", "/api/me/schedule/batch", u.token, { items })).status, 409);
  });
  it("ציוד (ולא רק חדר): אותו ציוד באותה שעה חוסם גם בשיבוץ מרוכז", async () => {
    const r = await call("POST", "/api/me/schedule/batch", u.token, { items: [{ title: "אותם כדורים", date: D(30), time: "17:45", durationMin: 30, gear: ["ball"] }] });
    assert.equal(r.status, 409);
    assert.match(r.body.clashes[0].text, /הציוד "כדורים"/);
  });
  it("מה שלא נחשב התנגשות: קצה נוגע בקצה, אירוע בלי שעה, יום אחר, חדר שונה, ומדריך מושבת", async () => {
    const ok = await call("POST", "/api/me/schedule/batch", u.token, {
      items: [
        { title: "מיד אחרי", date: D(30), time: "18:00", durationMin: 30, room: ROOM },
        { title: "מיד לפני", date: D(30), time: "16:30", durationMin: 30, room: ROOM },
        { title: "בלי שעה", date: D(30), room: ROOM },
        { title: "יום אחר", date: D(33), time: "17:00", room: ROOM },
        { title: "חדר אחר", date: D(30), time: "17:00", room: "חדר שונה לגמרי" },
        { title: "מול מושבת", date: D(31), time: "17:00", room: "חדר מושבת" },
      ],
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.created.length, 6);
    assert.equal((await call("POST", "/api/me/schedule/batch", u.token, { items: [{ title: "שם חדר בגרשיים אחרים", date: D(30), time: "17:10", durationMin: 10, room: " חדר  נעול " }] })).status, 409, "נורמליזציה של שם החדר");
  });
  it("תאריכים חסומים: אין מעקף שקט בשום נקודת כניסה (שיבוץ, סדרה, שכפול, ייבוא)", async () => {
    const z = await reg("חסום");
    await call("POST", "/api/me/blocks", z.token, { dateFrom: D(100), label: "חופשת קיץ" });
    for (const [path, body] of [
      ["/api/me/schedule", { title: "בחסום", date: D(100) }],
      ["/api/me/schedule/batch", { items: [{ title: "בחסום", date: D(100) }] }],
      ["/api/me/series", { title: "בחסום", startDate: D(100), untilDate: D(100) }],
      ["/api/me/schedule/import", { csv: `תאריך,שם\n${D(100)},בחסום` }],
    ]) {
      const r = await call("POST", path, z.token, body);
      assert.equal(r.status, 409, path);
      assert.equal(r.body.error.code, "DATE_BLOCKED", path);
    }
    assert.equal(count(z.id), 0);
    await post(z, { title: "מועתק", date: D(90) });
    assert.equal((await call("POST", "/api/me/schedule/copy", z.token, { from: D(90), to: D(90), shiftDays: 10 })).status, 409);
    assert.equal(count(z.id), 1);
  });
});

describe("76כח. אבטחה: שדות לא מוכרים, מזהים חריגים ותוכן זדוני", () => {
  let u;
  before(async () => {
    u = await reg("אבטחה");
  });
  it("כל נתיב כתיבה חדש דוחה שדות לא מוכרים (strict)", async () => {
    const ev = (await post(u, { title: "לבדיקת אבטחה", date: D(5) })).body;
    const cases = [
      ["POST", "/api/me/series", { title: "סדרה", startDate: D(5), untilDate: D(20), role: "ADMIN" }],
      ["POST", "/api/me/blocks", { dateFrom: D(5), label: "חסימה", userId: 1 }],
      ["POST", "/api/me/blocks/holidays", { year: 2027, scope: "mine", admin: true }],
      ["POST", "/api/me/day-notes", { date: D(5), text: "הערה", userId: 2 }],
      ["PUT", "/api/me/cal-prefs", { remind24: true, __proto__x: 1 }],
      ["POST", "/api/me/schedule/batch", { items: [{ title: "ab", date: D(5) }], x: 1 }],
      ["POST", `/api/me/schedule/${ev.id}/guides`, { userId: 1, role: "owner" }],
      ["POST", `/api/me/assignments/${ev.id}/rsvp`, { status: "yes", userId: 1 }],
      ["POST", "/api/me/cal-links", { kind: "ics", userId: 1 }],
      ["PUT", "/api/me/coverage/targets", { targets: [], x: 1 }],
      ["POST", `/api/me/schedule/${ev.id}/swap`, { activityId: 1, x: 1 }],
      ["POST", "/api/me/parent-drafts", { month: "2027-01", send: true }],
    ];
    for (const [m, p, b] of cases) assert.equal((await call(m, p, u.token, b)).status, 400, `${m} ${p}`);
  });
  it("מזהים שאינם מספרים או גדולים מדי מחזירים 404, לא 500", async () => {
    for (const [m, p] of [["GET", "/api/me/series/abc"], ["PATCH", "/api/me/series/1e99"], ["DELETE", "/api/me/blocks/NaN"], ["DELETE", "/api/me/day-notes/-1"], ["GET", "/api/me/schedule/abc/swap"], ["POST", "/api/me/assignments/x/rsvp"], ["DELETE", "/api/me/cal-links/0"], ["DELETE", "/api/me/parent-drafts/9999999999999999999"]]) {
      const r = await call(m, p, u.token, m === "GET" || m === "DELETE" ? undefined : { status: "yes", targets: [] });
      assert.ok([404, 400, 405].includes(r.status), `${m} ${p} -> ${r.status}`);
    }
  });
  it("הזרקת סקריפט ו-SQL בשדות טקסט נשמרת כטקסט, ובקישור הציבורי חוזרת כ-JSON בלבד (לא HTML)", async () => {
    const evil = `<img src=x onerror=alert(1)>'); DROP TABLE schedule;--`;
    const e = await post(u, { title: evil, date: T, note: evil, room: evil.slice(0, 55) });
    assert.equal(e.status, 201);
    const link = (await call("POST", "/api/me/cal-links", u.token, { kind: "week" })).body;
    const r = await call("GET", `/api/share/week/${link.token}`);
    assert.match(r.headers.get("content-type"), /^application\/json/);
    assert.equal(r.body.days.flatMap((d) => d.events).find((x) => x.title === evil).title, evil);
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM schedule").get().c > 3, "הטבלה קיימת");
    const ics = (await call("GET", "/api/me/schedule.ics", u.token)).raw;
    assert.ok(!ics.includes("\n<img"), "ירידת שורה לא הוזרקה ל-ICS");
    assert.ok(ics.includes("SUMMARY:<img src=x onerror=alert(1)>'\\); DROP TABLE schedule;--") || ics.includes("SUMMARY:<img"), "הטקסט הוברח בתוך שדה אחד");
  });
  it("ירידות שורה בכותרת לא יכולות להוסיף שדות ל-ICS (הזרקת כותרת)", async () => {
    const e = await post(u, { title: "אחת\r\nBEGIN:VALARM\r\nACTION:EMAIL", date: D(6), time: "10:00" });
    assert.equal(e.status, 201);
    const ics = (await call("GET", "/api/me/schedule.ics", u.token)).raw;
    assert.ok(!/^BEGIN:VALARM\r?\nACTION:EMAIL/m.test(ics), "השורה לא הפכה לשדה");
    assert.ok(!ics.split("\r\n").includes("ACTION:EMAIL"));
  });
  it("הרשאות: מדריך רגיל לא יכול ליצור חסימת שבט ולא להשבית משתמש דרך שום נתיב חדש", async () => {
    assert.equal((await call("POST", "/api/me/blocks", u.token, { dateFrom: D(5), label: "של שבט", scope: "tribe" })).status, 403);
    assert.equal((await call("POST", "/api/me/blocks/holidays", u.token, { year: 2028, scope: "tribe" })).status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM users WHERE disabled = 1 AND id <> ?").get(gone.id).c, 0);
  });
});
