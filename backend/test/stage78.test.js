// שלב 78 (יחידות שרת): תאריכי מחיקה, ניקוי קלט, התראות צוות בחדר, ובדיקה שהסכמה לא מכילה שדה רפואי.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRooms, ALERT_KINDS } from "../src/field-rooms.js";
import { F78_SCHEMA, F78_SENSITIVE_TABLES } from "../src/field78-schema.js";
import { LIMITS, TOKEN_RE, cleanText, deleteOn, formOpen, newToken, roundCoord, validPhone } from "../src/field78-core.js";
import { openDb } from "../src/db.js";

describe("78א. תאריך מחיקה של הצהרות", () => {
  it("תאריך הפעילות + מספר הימים, כולל מעבר חודש ושנה", () => {
    assert.equal(deleteOn("2026-12-01", 7), "2026-12-08");
    assert.equal(deleteOn("2026-12-28", 7), "2027-01-04");
    assert.equal(deleteOn("2028-02-27", 3), "2028-03-01", "שנה מעוברת");
  });
  it("מספר הימים מוגבל בין 1 ל-60", () => {
    assert.equal(deleteOn("2026-12-01", 0), "2026-12-02");
    assert.equal(deleteOn("2026-12-01", -5), "2026-12-02");
    assert.equal(deleteOn("2026-12-01", 999), deleteOn("2026-12-01", LIMITS.keepDaysMax));
    assert.equal(deleteOn("2026-12-01", "abc"), "2026-12-02");
  });
  it("תאריך לא תקין מחזיר null", () => {
    assert.equal(deleteOn("2026-02-30", 7), null);
    assert.equal(deleteOn("nope", 7), null);
    assert.equal(deleteOn("", 7), null);
  });
  it("formOpen: פתוח עד תאריך הפעילות כולל, ולא כשסגור", () => {
    const f = { closed: 0, event_date: "2026-12-05" };
    assert.equal(formOpen(f, "2026-12-04"), true);
    assert.equal(formOpen(f, "2026-12-05"), true);
    assert.equal(formOpen(f, "2026-12-06"), false);
    assert.equal(formOpen({ ...f, closed: 1 }, "2026-12-01"), false);
  });
});

describe("78ב. ניקוי קלט ואסימונים", () => {
  it("cleanText מסיר תווי בקרה וסוגריים משולשים ומכווץ רווחים", () => {
    assert.equal(cleanText("  דני \u0000  <b>כהן</b>\n\t ", 40), "דני b כהן /b");
    assert.equal(cleanText("x".repeat(100), 10), "x".repeat(10));
    assert.equal(cleanText(null, 10), "");
  });
  it("validPhone: ספרות, פלוס, מקפים ורווחים; לפחות 7 ספרות", () => {
    for (const p of ["050-1234567", "+972 50 123 4567", "03-5551234", "(050) 1234567"]) assert.equal(validPhone(p), true, p);
    for (const p of ["", "12345", "abc-defg-hij", "050-123<script>", "1".repeat(21), "---------"]) assert.equal(validPhone(p), false, p);
  });
  it("אסימון: 24 תווים בטוחים ל-URL, וכל אחד שונה", () => {
    const set = new Set(Array.from({ length: 500 }, newToken));
    assert.equal(set.size, 500);
    for (const t of set) assert.match(t, TOKEN_RE);
    assert.equal(TOKEN_RE.test("short"), false);
    assert.equal(TOKEN_RE.test("a".repeat(23) + "/"), false);
  });
  it("roundCoord: חמש ספרות אחרי הנקודה", () => {
    assert.equal(roundCoord(31.9730049999), 31.973);
    assert.equal(roundCoord(34.789123456), 34.78912);
  });
});

const fakeRes = () => {
  const w = [];
  return { w, write: (s) => (w.push(s), true), end() { this.ended = true; }, ended: false };
};
const A = "a1".repeat(8);
const B = "b2".repeat(8);
const C = "c3".repeat(8);

describe("78ג. התראות צוות בחדר שטח", () => {
  it("סוגי ההתראה קבועים, בלי טקסט חופשי", () => {
    assert.deepEqual(ALERT_KINDS, ["incident", "all_clear", "headcount_mismatch", "departed"]);
  });
  it("התראה מגיעה לכל האחרים ולא לשולח, עם סוג וזמן בלבד", () => {
    const t = 5_000_000;
    const rooms = createRooms({ timers: false, now: () => t });
    const { code } = rooms.create({ activityId: 1, ownerId: 1 });
    const a = fakeRes(), b = fakeRes(), c = fakeRes();
    rooms.join(code, A, a);
    rooms.join(code, B, b);
    rooms.join(code, C, c);
    assert.equal(rooms.alert(code, A, "incident"), 3);
    for (const r of [b, c]) {
      const m = r.w.find((x) => x.startsWith("event: incident"));
      assert.ok(m, "המדריכים האחרים קיבלו");
      assert.deepEqual(JSON.parse(m.split("data: ")[1]), { kind: "incident", at: t, members: 3 });
    }
    assert.ok(!a.w.some((x) => x.startsWith("event: incident")), "השולח לא מקבל הד");
    rooms.shutdown();
  });
  it("אירוע נשאר דלוק עד סיום, ומדריך שמצטרף באיחור מקבל אותו ב-hello", () => {
    let t = 1_000;
    const rooms = createRooms({ timers: false, now: () => t });
    const { code } = rooms.create({ activityId: 1, ownerId: 1 });
    rooms.join(code, A, fakeRes());
    rooms.alert(code, A, "incident");
    t = 9_000;
    const late = fakeRes();
    rooms.join(code, B, late);
    const hello = JSON.parse(late.w[0].split("data: ")[1]);
    assert.deepEqual(hello.alert, { kind: "incident", at: 1_000 });
    rooms.alert(code, A, "all_clear");
    const later = fakeRes();
    rooms.join(code, C, later);
    assert.equal("alert" in JSON.parse(later.w[0].split("data: ")[1]), false, "אחרי סיום אירוע אין התראה פתוחה");
    rooms.shutdown();
  });
  it("ספירה לא תואמת ו'יצאנו' משודרות אבל לא נשארות דלוקות", () => {
    const rooms = createRooms({ timers: false });
    const { code } = rooms.create({ activityId: 1, ownerId: 1 });
    rooms.join(code, A, fakeRes());
    const b = fakeRes();
    rooms.join(code, B, b);
    assert.equal(rooms.alert(code, A, "headcount_mismatch"), 2);
    assert.equal(rooms.alert(code, A, "departed"), 2);
    assert.equal(b.w.filter((x) => x.startsWith("event: incident")).length, 2);
    const late = fakeRes();
    rooms.join(code, C, late);
    assert.equal("alert" in JSON.parse(late.w[0].split("data: ")[1]), false);
    rooms.shutdown();
  });
  it("סוג לא מוכר, חיבור שלא קיים וחדר שלא קיים נדחים", () => {
    const rooms = createRooms({ timers: false });
    const { code } = rooms.create({ activityId: 1, ownerId: 1 });
    rooms.join(code, A, fakeRes());
    assert.equal(rooms.alert(code, A, "hack"), false);
    assert.equal(rooms.alert(code, A, "<script>"), false);
    assert.equal(rooms.alert(code, B, "incident"), false, "לא מחובר");
    assert.equal(rooms.alert("ZZZZZZ", A, "incident"), false);
    rooms.shutdown();
  });
});

describe("78ד. בסכמה אין שדה רפואי ואין שדה קשר חירום", () => {
  const db = openDb(":memory:");
  const cols = F78_SENSITIVE_TABLES.flatMap((t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => `${t}.${c.name}`));
  it("הטבלאות הרגישות קיימות", () => {
    // שלב 80 הוסיף לרשימה את כינויי השחקנים, תשובותיהם ודירוגי הכיף של משחק החידונים, כדי שלא ייכנסו לגיבויים
    assert.deepEqual([...F78_SENSITIVE_TABLES].sort(), ["f78_answers", "f78_forms", "f78_locs", "qz_answers", "qz_fun", "qz_players"]);
    assert.ok(cols.length >= 20);
  });
  it("אף עמודה לא מרמזת על מידע רפואי", () => {
    const bad = cols.filter((c) => /medic|health|allerg|diagn|drug|pill|illness|disease|condition|symptom|blood|doctor|רפוא|בריא|אלרג|תרופ|מחל/i.test(c));
    assert.deepEqual(bad, []);
  });
  it("אין עמודת טקסט חופשי בהצהרת ההורה מלבד שמות וטלפון (אין 'הערות')", () => {
    const ans = db.prepare("PRAGMA table_info(f78_answers)").all().map((c) => c.name);
    assert.deepEqual(ans, ["id", "form_id", "child_name", "parent_name", "phone", "pickup_name", "created_at"]);
  });
  it("הסכמה מוגדרת בבטחה להרצה חוזרת", () => {
    assert.match(F78_SCHEMA, /CREATE TABLE IF NOT EXISTS f78_forms/);
    assert.doesNotThrow(() => db.exec(F78_SCHEMA));
  });
});
