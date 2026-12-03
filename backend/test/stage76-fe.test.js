// שלב 76 (בדיקות קצה לתאריכים בצד הלקוח): אותו קובץ עזר שהדפדפן טוען, בלי תלות באזור הזמן של המכשיר.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as L from "../../frontend/src/lib/cal76.ts";

describe("76טז. תאריכי היומן בלקוח: שעון קיץ ו-Asia/Jerusalem", () => {
  it("israelToday: חוצה חצות לפי שעון ישראל ולא לפי UTC (חורף +2, קיץ +3)", () => {
    assert.equal(L.israelToday(new Date("2026-11-24T21:59:00Z")), "2026-11-24");
    assert.equal(L.israelToday(new Date("2026-11-24T22:00:00Z")), "2026-11-25");
    assert.equal(L.israelToday(new Date("2026-07-01T20:59:00Z")), "2026-07-01");
    assert.equal(L.israelToday(new Date("2026-07-01T21:00:00Z")), "2026-07-02");
  });
  it("israelToday בלילות המעבר: 01:30 בישראל ביום הקפיצה, ושעה שחוזרת פעמיים בחזרה לחורף", () => {
    // 2026-03-27 02:00 -> 03:00 (קיץ). 23:30 UTC ב-26.3 הוא 01:30 ב-27.3
    assert.equal(L.israelToday(new Date("2026-03-26T23:30:00Z")), "2026-03-27");
    // 2026-10-25 02:00 -> 01:00 (חורף). 22:30Z ב-24.10 הוא 01:30 ב-25.10 (שעון קיץ), ו-23:30Z הוא 01:30 שוב (שעון חורף)
    assert.equal(L.israelToday(new Date("2026-10-24T22:30:00Z")), "2026-10-25");
    assert.equal(L.israelToday(new Date("2026-10-24T23:30:00Z")), "2026-10-25");
    assert.equal(L.israelToday(new Date("2026-10-25T21:59:00Z")), "2026-10-25");
    assert.equal(L.israelToday(new Date("2026-10-25T22:00:00Z")), "2026-10-26");
  });
  it("addDays ו-weekStart לא מושפעים ממעברי שעון, ושומרים סדר עולה בכל השנה", () => {
    assert.equal(L.addDays("2026-03-26", 1), "2026-03-27");
    assert.equal(L.addDays("2026-10-24", 2), "2026-10-26");
    assert.equal(L.addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(L.addDays("2028-02-28", 1), "2028-02-29");
    let d = "2026-01-01";
    for (let i = 0; i < 730; i++) {
      const n = L.addDays(d, 1);
      assert.equal(L.daysBetween(d, n), 1, d);
      assert.equal(L.weekdayOf(n), (L.weekdayOf(d) + 1) % 7, d);
      d = n;
    }
    assert.equal(L.weekdayOf("2026-11-25"), 3);
    assert.equal(L.weekStart("2026-11-25"), "2026-11-22");
    assert.equal(L.weekStart("2026-11-22"), "2026-11-22");
    assert.equal(L.weekStart("2026-11-28"), "2026-11-22");
  });
  it("תאריכים לא קיימים נדחים, ו-addDays לא מזיז אותם", () => {
    for (const bad of ["2027-02-30", "2027-13-01", "2027-00-10", "27-1-1", "", "2027-1-01"]) assert.equal(L.isIso(bad), false, bad);
    assert.equal(L.isIso("2028-02-29"), true);
    assert.equal(L.isIso("2027-02-29"), false);
    assert.equal(L.addDays("לא תאריך", 3), "לא תאריך");
  });
  it("monthGrid: ראשון עד שבת, מספר שורות נכון, ותאים ריקים רק בקצוות (גם בחודשי מעבר שעון)", () => {
    for (const [y, m] of [[2026, 9], [2026, 10], [2027, 1], [2027, 2], [2028, 1]]) {
      const g = L.monthGrid(y, m);
      const days = g.flat().filter(Boolean);
      assert.equal(days.length, L.lastDayOfMonth(y, m));
      assert.ok(g.every((w) => w.length === 7));
      assert.equal(days[0], L.isoOf(y, m, 1));
      assert.equal(g[0].findIndex(Boolean), L.weekdayOf(L.isoOf(y, m, 1)));
      assert.deepEqual(days, [...days].sort());
    }
    assert.equal(L.monthGrid(2026, 10).length, 5, "נובמבר 2026 מתחיל ביום ראשון");
    assert.equal(L.monthGrid(2027, 1).length, 5, "פברואר 2027 מתחיל בשני ויש בו 28 יום");
    assert.equal(L.lastDayOfMonth(2028, 1), 29);
  });
  it("shiftMonth עובר גבולות שנה לשני הכיוונים, ו-monthRange מדויק", () => {
    assert.deepEqual(L.shiftMonth(2026, 0, -1), { year: 2025, month: 11 });
    assert.deepEqual(L.shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
    assert.deepEqual(L.shiftMonth(2026, 5, -17), { year: 2025, month: 0 });
    assert.deepEqual(L.shiftMonth(2026, 5, 30), { year: 2028, month: 11 });
    assert.deepEqual(L.monthRange(2028, 1), { from: "2028-02-01", to: "2028-02-29" });
  });
  it("שנת פעילות מסתיימת ב-31 באוגוסט", () => {
    assert.equal(L.scoutYearEnd("2026-08-31"), "2026-08-31");
    assert.equal(L.scoutYearEnd("2026-09-01"), "2027-08-31");
    assert.equal(L.scoutYearEnd("2026-11-25"), "2027-08-31");
  });
  it("תוויות: יום בשבוע ותאריך, טווח שבוע", () => {
    assert.equal(L.dayLabel("2026-11-05"), "יום חמישי, 5.11");
    assert.equal(L.dayShort("2026-11-22"), "א׳ 22.11");
    assert.equal(L.weekLabel("2026-11-22"), "22.11 – 28.11");
  });
});

describe("76ז. גרירה, חסימות וקישורים בלקוח", () => {
  it("decodeDrag מקבל רק מטען תקין", () => {
    assert.deepEqual(L.decodeDrag(L.encodeDrag({ kind: "activity", id: 5, title: "משחק" })), { kind: "activity", id: 5, title: "משחק" });
    assert.deepEqual(L.decodeDrag(L.encodeDrag({ kind: "event", id: 9 })), { kind: "event", id: 9 });
    for (const bad of ["", "משחק", "{}", "null", '{"kind":"activity","id":"5","title":"x"}', '{"kind":"activity","id":0,"title":"x"}', '{"kind":"activity","id":1.5,"title":"x"}', '{"kind":"event","id":-1}', '{"kind":"admin","id":1}', '{"kind":"activity","id":2}', "<script>"]) assert.equal(L.decodeDrag(bad), null, bad);
    assert.equal(L.decodeDrag(JSON.stringify({ kind: "activity", id: 1, title: "א".repeat(500) })).title.length, 120);
  });
  it("blockMap: מרחיב טווח לימים, חותך לטווח התצוגה, ולא נתקע על טווח ענק", () => {
    const b = (id, a, z) => ({ id, dateFrom: a, dateTo: z, label: "חופשה" + id, kind: "vacation", scope: "mine" });
    const m = L.blockMap([b(1, "2026-11-30", "2026-12-03"), b(2, "2020-01-01", "2090-01-01")], "2026-12-01", "2026-12-31");
    assert.equal(m.get("2026-12-01").id, 1);
    assert.equal(m.get("2026-12-03").id, 1);
    assert.equal(m.get("2026-12-04").id, 2, "החסימה הענקית מכסה רק את מה שנשאר, עד 400 ימים");
    assert.equal(m.get("2026-11-30"), undefined);
    assert.ok(m.size <= 31);
  });
  it("קישורי מנוי: webcal, גוגל וכתובת מלאה", () => {
    assert.equal(L.webcalUrl("https://x.example/api/cal/abc.ics"), "webcal://x.example/api/cal/abc.ics");
    assert.equal(L.googleSubscribeUrl("http://x.example/c.ics"), "https://calendar.google.com/calendar/r?cid=webcal%3A%2F%2Fx.example%2Fc.ics");
    assert.equal(L.absoluteUrl("https://x.example/", "/sub/t"), "https://x.example/sub/t");
    assert.equal(L.absoluteUrl("https://x.example", "sub/t"), "https://x.example/sub/t");
  });
  it("groupByDate ושכבת חום", () => {
    const g = L.groupByDate([{ date: "a", n: 1 }, { date: "b", n: 2 }, { date: "a", n: 3 }]);
    assert.deepEqual(g.get("a").map((x) => x.n), [1, 3]);
    assert.deepEqual([0, 1, 2, 3, 9].map(L.heatLevel), [0, 1, 2, 3, 3]);
  });
  it("תבנית ה-CSV שמורידים עוברת את הניתוח בשרת בלי שגיאות", async () => {
    const C = await import("../src/cal76-core.js");
    const r = C.mapScheduleCsv(C.parseCsv(L.CSV_TEMPLATE));
    assert.deepEqual(r.errors, []);
    assert.equal(r.items.length, 1);
  });
});
