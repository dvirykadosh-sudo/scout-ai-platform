// שלב 82 (ליבה): תפקידים, יכולות, שכבות, ייבוא CSV, מכסות, הגדרות שבט, חלון תחזוקה ואישור כפול.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as C from "../src/t82-core.js";

const guide = { role: "INSTRUCTOR", tribeRole: "guide" };
const gl = { role: "INSTRUCTOR", tribeRole: "grade_lead", grades: ["ז'", "ח'"] };
const tl = { role: "INSTRUCTOR", tribeRole: "tribe_lead" };
const admin = (staff) => ({ role: "ADMIN", staff });

describe("82א. שכבות", () => {
  it("שכבה מתוך קבוצת גיל, כולל יא' ויב'", () => {
    assert.equal(C.gradeOf("כיתה ז' - מעורב"), "ז'");
    assert.equal(C.gradeOf("כיתה יא' - בנים"), "יא'");
    assert.equal(C.gradeOf("כיתה יב׳ - בנות"), "יב'");
    assert.equal(C.gradeOf("גיל 12"), null);
    assert.equal(C.gradeOf(null), null);
  });
  it("ניקוי רשימת שכבות: בלי כפילויות ובלי ערכים זרים", () => {
    assert.deepEqual(C.cleanGrades(["ז", "ז'", "יא׳", "xx", 5]), ["ז'", "יא'"]);
    assert.deepEqual(C.cleanGrades("ז'"), []);
  });
});

describe("82ב. יכולות לפי תפקיד", () => {
  const can = (u) => Object.fromEntries(C.capabilities(u).items.map((i) => [i.key, i.allowed]));
  it("מדריך: רק הפעולות שלו ובקשה", () => {
    const c = can(guide);
    assert.equal(c.own && c.calendar && c.request, true);
    assert.equal(c.grade_view || c.grade_approve || c.requests || c.users || c.settings, false);
  });
  it("רכז שכבה: רואה ומאשר בשכבות שלו בלבד; בלי שכבות אין אישור", () => {
    assert.equal(can(gl).grade_approve, true);
    assert.equal(can(gl).all_grades, false);
    assert.equal(can(gl).requests, false);
    assert.equal(can({ ...gl, grades: [] }).grade_approve, false);
    assert.match(C.capabilities({ ...gl, grades: [] }).items.find((i) => i.key === "grade_view").why, /עוד לא הוגדרו/);
  });
  it("רכז שבט: כל השכבות, בקשות ודוח, בלי ניהול חשבונות", () => {
    const c = can(tl);
    assert.equal(c.all_grades && c.requests && c.guides_report, true);
    assert.equal(c.users || c.settings, false);
  });
  it("אדמין לפי תפקיד צוות", () => {
    assert.equal(can(admin("SUPER")).settings, true);
    assert.equal(can(admin("USERS")).users, true);
    assert.equal(can(admin("USERS")).grade_approve, false, "מנהל משתמשים לא מאשר תוכן");
    assert.equal(can(admin("CONTENT")).grade_approve, true);
    assert.equal(can(admin("CONTENT")).users, false);
    assert.equal(can(admin("CONTENT")).guides_report, false);
    assert.equal(can(admin("VIEWER")).grade_approve, false);
    assert.equal(can(admin("SUPER")).request, false);
  });
  it("תפקיד לא מוכר נחשב מדריך", () => {
    assert.equal(C.capabilities({ role: "INSTRUCTOR", tribeRole: "king" }).tribeRole, "guide");
  });
  it("טבלת ההרשאות: עמודה לכל תפקיד ושורה לכל יכולת, ומונוטונית", () => {
    const m = C.permissionMatrix();
    assert.equal(m.columns.length, 4);
    assert.equal(m.rows.length, C.CAPABILITIES.length);
    for (const r of m.rows.filter((r) => r.key !== "request")) for (let i = 1; i < 4; i++) assert.ok(!r.allowed[i - 1] || r.allowed[i], `${r.key}: תפקיד גבוה לא מאבד יכולת`);
  });
  it("החלטה לפי שכבה", () => {
    assert.equal(C.mayDecideGrade(gl, "כיתה ז' - בנים"), true);
    assert.equal(C.mayDecideGrade(gl, "כיתה ט' - בנים"), false);
    assert.equal(C.mayDecideGrade(gl, "לא ידוע"), false);
    assert.equal(C.mayDecideGrade(tl, "כיתה ט' - בנים"), true);
    assert.equal(C.mayDecideGrade(guide, "כיתה ז' - בנים"), false);
  });
});

describe("82ג. השעיה ואישור כפול", () => {
  it("מושעה עד תאריך בעתיד; אחרי התאריך ההשעיה נגמרה", () => {
    const now = Date.parse("2026-12-02T10:00:00Z");
    assert.equal(C.isSuspended({ suspended_until: "2026-12-05T00:00:00Z" }, now), true);
    assert.equal(C.suspensionOver({ suspended_until: "2026-12-01T00:00:00Z" }, now), true);
    assert.equal(C.isSuspended({}, now), false);
  });
  it("משפט האישור כולל את המספר, ורווחים לא משנים", () => {
    assert.equal(C.confirmPhrase("השעיה", 3), "השעיה 3");
    assert.equal(C.confirmed(" השעיה   3 ", "השעיה", 3), true);
    assert.equal(C.confirmed("השעיה 2", "השעיה", 3), false);
    assert.equal(C.confirmed(undefined, "השעיה", 3), false);
  });
});

describe("82ד. ייבוא CSV", () => {
  it("עם כותרות בעברית, תפקידים ושכבות", () => {
    const p = C.parseUsersCsv("שם,מייל,תפקיד,שכבות\nנועה לוי,noa@example.com,רכזת שכבה,ז'|ח'\nאיתי כהן,,מדריך,\n");
    assert.equal(p.ok, 2);
    assert.equal(p.rows[0].tribeRole, "grade_lead");
    assert.deepEqual(p.rows[0].grades, ["ז'", "ח'"]);
    assert.equal(p.rows[0].username, "נועה.לוי");
    assert.equal(p.rows[1].line, 3);
  });
  it("בלי כותרות: סדר ברירת מחדל", () => {
    const p = C.parseUsersCsv("דנה,dana1,dana@example.com");
    assert.equal(p.rows[0].username, "dana1");
    assert.equal(p.rows[0].email, "dana@example.com");
  });
  it("שגיאות: שם קצר, מייל שגוי, מייל כפול, תפקיד לא מוכר, טלפון כשם משתמש", () => {
    const p = C.parseUsersCsv("שם,שם משתמש,מייל,תפקיד\nא,,,\nבני,bennyy,bad-mail,\nגיל,gil1,taken@x.com,\nדור,dor1,d@x.com,מלך\nהדר,050-1234567,,", { usernames: new Set(), emails: new Set(["taken@x.com"]) });
    assert.equal(p.ok, 0);
    assert.ok(p.rows[0].errors.some((e) => e.includes("חסר שם")));
    assert.ok(p.rows[1].errors.some((e) => e.includes("מייל")));
    assert.ok(p.rows[2].errors.some((e) => e.includes("קיים")));
    assert.ok(p.rows[3].errors.some((e) => e.includes("תפקיד")));
    assert.ok(p.rows[4].errors.some((e) => e.includes("טלפון")));
  });
  it("אזהרות: שם משתמש תפוס או כפול בקובץ", () => {
    const p = C.parseUsersCsv("שם,שם משתמש\nאבי,avi\nאבי ב,avi", { usernames: new Set(["avi"]), emails: new Set() });
    assert.equal(p.ok, 2);
    assert.ok(p.rows[0].warnings.length && p.rows[1].warnings.length);
  });
  it("ריק, בלי עמודת שם, ויותר מדי שורות", () => {
    assert.ok(C.parseUsersCsv("").error);
    assert.ok(C.parseUsersCsv("מייל,תפקיד\na@b.co,מדריך").error);
    assert.ok(C.parseUsersCsv(["שם", ...Array.from({ length: 101 }, (_, i) => `משתמש ${i}`)].join("\n")).error);
  });
  it("מרכאות ופסיקים בתוך תא", () => {
    const p = C.parseUsersCsv('שם,מייל\n"כהן, יעל",yael@example.com');
    assert.equal(p.rows[0].displayName, "כהן, יעל");
  });
});

describe("82ה. מכסות, הגדרות שבט ותחזוקה", () => {
  it("מכסה לפי תפקיד, 0 = בלי הגבלה, וערכים לא חוקיים חוזרים לברירת המחדל", () => {
    const q = C.cleanQuotas({ guide: { ai: 5, create: -1 }, admin: { ai: 0 } });
    assert.equal(q.guide.ai, 5);
    assert.equal(q.guide.create, C.DEFAULT_QUOTAS.guide.create);
    assert.equal(C.quotaFor(q, guide, "ai"), 5);
    assert.equal(C.quotaFor(q, admin("SUPER"), "ai"), 0);
    assert.equal(C.quotaFor(q, tl, "create"), C.DEFAULT_QUOTAS.tribe_lead.create);
  });
  it("הגדרות שבט: צבע, מייל וטלפון נבדקים, ותווים מסוכנים מוסרים", () => {
    assert.deepEqual(C.cleanTribeSettings({ printColor: "red" }).errors, ["צבע לא תקין (צריך ‎#RRGGBB)"]);
    assert.equal(C.cleanTribeSettings({ name: "<b>שבט</b> מעוז" }).value.name, "bשבט/b מעוז");
    assert.ok(C.cleanTribeSettings({ contactEmail: "x" }).errors.length);
    assert.equal(C.cleanTribeSettings({ printColor: "#AABBCC" }).value.printColor, "#aabbcc");
  });
  it("חלון תחזוקה: מתוזמן, הודעה מוקדמת (72 שעות), פעיל ועבר", () => {
    const now = Date.parse("2026-12-02T10:00:00Z");
    const w = (sH, eH) => ({ startsAt: new Date(now + sH * 3600_000).toISOString(), endsAt: new Date(now + eH * 3600_000).toISOString() });
    assert.equal(C.maintenanceWindow(w(100, 102), now).state, "scheduled");
    assert.equal(C.maintenanceWindow(w(10, 12), now).state, "before");
    assert.equal(C.maintenanceWindow(w(-1, 1), now).state, "active");
    assert.equal(C.maintenanceWindow(w(-3, -1), now).state, "none");
    assert.equal(C.maintenanceWindow(null, now).state, "none");
  });
  it("תוויות קריאות ליומן", () => {
    assert.equal(C.auditLabel("login.success"), "כניסה");
    assert.equal(C.auditLabel("t82.role"), "שינוי תפקיד בשבט");
    assert.equal(C.auditLabel("x.y"), null);
  });
});
