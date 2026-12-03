// שלב 81 (ליבה): תקופות, מונים, מגמה, מפת חום, מה עובד, עומס, נושאים חוזרים, נוכחות, השוואות, תובנות שבועיות, CSV ודוח.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as C from "../src/ins81-core.js";

const T = "2026-12-02";
const ev = (o = {}) => ({ date: T, time: null, key: Math.random().toString(36), source: "run", title: "פעולה", value: "אחריות", methods: [], minutes: 45, rating: null, engagement: null, kids: null, group: "", authored: false, ...o });

describe("81א. תקופות", () => {
  it("ברירת מחדל: 30 הימים האחרונים", () => {
    const p = C.resolvePeriod({}, T);
    assert.deepEqual([p.from, p.to, p.days, p.preset], ["2026-11-03", T, 30, "month"]);
  });
  it("שבוע, רבעון, שנה ושנת צופים", () => {
    assert.equal(C.resolvePeriod({ preset: "week" }, T).days, 7);
    assert.equal(C.resolvePeriod({ preset: "quarter" }, T).days, 91);
    assert.equal(C.resolvePeriod({ preset: "year" }, T).days, 365);
    const s = C.resolvePeriod({ preset: "scout" }, T);
    assert.deepEqual([s.from, s.to], ["2026-09-01", T]);
    assert.deepEqual([C.resolvePeriod({ preset: "scout" }, "2026-03-10").from], ["2025-09-01"]);
  });
  it("טווח חופשי: תקין, הפוך, ארוך מדי, תאריך לא קיים", () => {
    assert.equal(C.resolvePeriod({ from: "2026-01-01", to: "2026-01-31" }, T).days, 31);
    assert.ok(C.resolvePeriod({ from: "2026-02-01", to: "2026-01-01" }, T).error);
    assert.ok(C.resolvePeriod({ from: "2020-01-01", to: "2026-01-01" }, T).error);
    assert.ok(C.resolvePeriod({ from: "2026-02-30", to: "2026-03-01" }, T).error);
    assert.ok(C.resolvePeriod({ preset: "custom" }, T).error);
  });
});

describe("81ב. מונים, מגמה ומפת חום", () => {
  const list = [
    ev({ date: "2026-11-01", methods: ["שיתוף", "משחק תחרות"], rating: 5 }),
    ev({ date: "2026-11-01", value: "שייכות", methods: ["שיתוף"], engagement: 3 }),
    ev({ date: "2026-11-15", value: "", methods: [], minutes: 30, authored: true }),
  ];
  it("סופר פעולות, דקות, ימים, ערכים ומתודות", () => {
    const s = C.summarize(list);
    assert.equal(s.count, 3);
    assert.equal(s.minutes, 120);
    assert.equal(s.activeDays, 2);
    assert.equal(s.distinctValues, 2);
    assert.equal(s.distinctMethods, 2);
    assert.equal(s.methods[0].label, "שיתוף");
    assert.equal(s.rated, 2);
    assert.equal(s.avgScore, 4.8);
    assert.equal(s.authored, 1);
  });
  it("תקופה ריקה: אפסים ולא שגיאה", () => {
    const s = C.summarize([]);
    assert.equal(s.count, 0);
    assert.equal(s.avgScore, null);
    const tr = C.trend([], "2026-01-01", "2026-12-31");
    assert.equal(tr.unit, "month");
    assert.equal(tr.buckets.length, 12);
    assert.ok(tr.buckets.every((b) => b.n === 0));
    assert.equal(C.heatmap([], "2026-11-01", "2026-11-30").max, 0);
  });
  it("מגמה שבועית לתקופה קצרה, חודשית לארוכה", () => {
    const w = C.trend(list, "2026-11-01", "2026-11-30");
    assert.equal(w.unit, "week");
    assert.equal(w.buckets[0].n, 2);
    assert.equal(C.trend(list, "2026-01-01", "2026-12-31").buckets[10].n, 3);
  });
  it("מפת חום לפי יום בשבוע", () => {
    const h = C.heatmap(list, "2026-11-01", "2026-11-30");
    assert.equal(h.byWeekday[0].n, 3); // 1.11 ו-15.11 הם ימי ראשון
    assert.equal(h.max, 2);
  });
});

describe("81ג. ציון ומה עובד", () => {
  it("סדר המקורות: דירוג, השתתפות, משוב חניכים (רק מ-3)", () => {
    assert.deepEqual(C.scoreOf(ev({ rating: 4, engagement: 1 })), { score: 4, basis: "rating" });
    assert.deepEqual(C.scoreOf(ev({ engagement: 2 })), { score: 3, basis: "engagement" });
    assert.equal(C.scoreOf(ev({ kids: { n: 2, avg: 5 } })), null);
    assert.equal(C.scoreOf(ev({ kids: { n: 3, avg: 4.2 } })).basis, "kids");
    assert.equal(C.scoreOf(ev()), null);
  });
  it("מה עובד: רק קבוצות עם שני מדורגים, ממוין לפי ציון", () => {
    const w = C.whatWorks([
      ev({ methods: ["סיפור"], rating: 5, time: "17:30", date: "2026-11-01" }),
      ev({ methods: ["סיפור"], rating: 4, time: "18:00", date: "2026-11-08" }),
      ev({ methods: ["הסבר"], rating: 2, time: "10:00", date: "2026-11-02" }),
      ev({ methods: ["הסבר"], rating: 2, time: "09:00", date: "2026-11-03" }),
      ev({ methods: ["יחיד"], rating: 5 }),
    ]);
    assert.equal(w.methods[0].label, "סיפור");
    assert.equal(w.methods[0].avg, 4.5);
    assert.ok(!w.methods.some((m) => m.label === "יחיד"));
    assert.equal(w.slots[0].label, "ערב");
    assert.equal(w.lowData, false);
    assert.equal(C.whatWorks([ev({ rating: 3 })]).lowData, true);
  });
});

describe("81ד. עומס, חזרות ונוכחות", () => {
  it("מדד עומס לפי הנוסחה הגלויה", () => {
    const l = C.loadIndex([ev({ minutes: 60, authored: true }), ev({ minutes: 60 })], 7);
    assert.equal(l.runMinutes, 120);
    assert.equal(l.prepMinutes, 48);
    assert.equal(l.perWeekMinutes, 168);
    assert.equal(l.level, "low");
    assert.equal(C.loadIndex([], 30).ratio, 0);
  });
  it("נושא חוזר לפי כותרת מנורמלת, וערך שולט", () => {
    const r = C.repeatedTopics([ev({ title: "מעגל אמון" }), ev({ title: "מעגל אמון!" }), ev({ title: "מַעגל   אמון" }), ev({ title: "אחר" }), ev({ title: "עוד" }), ev({ title: "שונה" })]);
    assert.equal(r.find((x) => x.kind === "title").n, 3);
    assert.ok(r.some((x) => x.kind === "value" && x.label === "אחריות"));
    assert.deepEqual(C.repeatedTopics([]), []);
  });
  it("נוכחות: אחוז לפי חודש, בלי שמות, ומוגבל ל-100%", () => {
    const e = C.engagementIndex(
      [
        { date: "2026-11-01", total: 10, came: 8 },
        { date: "2026-11-08", total: 10, came: 6 },
        { date: "2026-10-01", total: 5, came: 9 },
        { date: "2026-11-09", total: 0, came: 0 },
      ],
      "2026-09-01",
      T,
    );
    assert.equal(e.sessions, 3);
    assert.equal(e.series.find((s) => s.month === "2026-11").rate, 70);
    assert.equal(e.series.find((s) => s.month === "2026-10").rate, 100);
    assert.equal(C.engagementIndex([], "2026-01-01", T).rate, null);
  });
});

describe("81ה. השוואות", () => {
  it("שתי תקופות: הפרשים וערכים שקיימים רק באחת", () => {
    const c = C.compare([ev({ value: "טבע" })], [ev(), ev()]);
    assert.equal(c.metrics.find((m) => m.key === "count").diff, 1);
    assert.deepEqual(c.onlyA, ["טבע"]);
    assert.deepEqual(c.onlyB, ["אחריות"]);
  });
  it("שבט: מוסתר מתחת לשלושה מדריכים, ובלי מזהים", () => {
    const mine = C.summarize([ev(), ev()]);
    assert.equal(C.tribeCompare(mine, [{ count: 1 }, { count: 1 }]).hidden, true);
    const t = C.tribeCompare(mine, [
      { count: 1, minutes: 45, distinctValues: 1, distinctMethods: 0, avgScore: null },
      { count: 1, minutes: 45, distinctValues: 1, distinctMethods: 0, avgScore: null },
      { count: 2, minutes: 90, distinctValues: 1, distinctMethods: 0, avgScore: null },
    ]);
    assert.equal(t.hidden, false);
    assert.equal(t.guides, 4);
    assert.equal(t.rows.find((r) => r.key === "count").pos, "above");
    assert.equal(t.rows.find((r) => r.key === "avgScore").pos, "na");
    assert.ok(!/"(id|userId|username|name)"/.test(JSON.stringify(t)), "אין מזהים או שמות בתוצאה");
  });
});

describe("81ו. DNA, תובנות שבועיות ויעדים", () => {
  it("שינויים ב-DNA כמשפטים", () => {
    const base = { ready: true, energy: { pref: "calm" }, winMethods: [{ name: "סיפור" }], weakMethods: [], timing: "ok", rated: 4, confidence: "low" };
    const ch = C.dnaChanges(base, { ...base, energy: { pref: "high" }, winMethods: [{ name: "משחק" }], rated: 7, confidence: "medium" });
    assert.ok(ch.some((s) => s.includes("אנרגטיות")));
    assert.ok(ch.some((s) => s.includes("משחק")));
    assert.ok(ch.some((s) => s.includes("סיפור")));
    assert.ok(ch.some((s) => s.includes("3")));
    assert.deepEqual(C.dnaChanges(null, { ready: false }), []);
    assert.equal(C.dnaChanges({ ready: false }, base).length, 1);
  });
  it("מעט נתונים: תובנה אחת שאומרת זאת במפורש", () => {
    const r = C.weeklyInsights({ last30: [], last90: [ev()] });
    assert.equal(r.length, 1);
    assert.equal(r[0].id, "low");
  });
  it("חסרה פעולה שקטה, יעד פתוח ויומן ריק", () => {
    const loud = [ev({ methods: ["משחק תחרות"] }), ev({ methods: ["משחק תחרות"] }), ev({ methods: ["עשייה"] }), ev({ methods: ["עשייה"] })];
    const r = C.weeklyInsights({ last30: loud, last90: loud, upcoming: [], coverage: [{ dim: "value", key: "טבע", target: 3, done: 0, planned: 0, missing: 3 }], repeated: [], streak: 5 });
    const ids = r.map((x) => x.id);
    assert.ok(ids.includes("quiet"));
    assert.ok(ids.includes("goal"));
    assert.ok(ids.includes("empty"));
    assert.ok(r.length <= 4);
    assert.equal(r[0].tone, "warn");
    assert.ok(r.every((x) => x.why));
  });
  it("התקדמות ביעד: אוטומטית לפי ערך, או ידנית", () => {
    assert.deepEqual(C.goalProgress({ value: "אחריות", target: 2 }, [ev(), ev(), ev({ value: "טבע" })]), { done: 2, pct: 100, met: true });
    assert.deepEqual(C.goalProgress({ value: "", target: 4, manual_done: 1 }, []), { done: 1, pct: 25, met: false });
  });
});

describe("81ז. CSV, דוח ובדיקת פרטיות", () => {
  it("CSV עם BOM, כותרות בעברית וחסימת נוסחאות", () => {
    const csv = C.eventsCsv([ev({ title: "=HYPERLINK(1)", methods: ["שיתוף"], rating: 4 }), ev({ title: 'שם "עם" מרכאות, ופסיק' })]);
    assert.ok(csv.startsWith("﻿תאריך,"));
    assert.ok(csv.includes("'=HYPERLINK(1)"));
    assert.ok(csv.includes('"שם ""עם"" מרכאות, ופסיק"'));
    assert.equal(C.eventsCsv([]).split("\r\n").filter(Boolean).length, 1);
  });
  it("טיוטת דוח חודשי: מונים בלבד", () => {
    const t = C.monthlyReportText({ month: "2026-11", scope: "tribe", guides: 4, s: C.summarize([ev(), ev({ methods: ["שיתוף"], rating: 4 })]) });
    assert.ok(t.includes("נובמבר 2026"));
    assert.ok(t.includes("מדריכים פעילים: 4"));
    assert.ok(t.includes("שיתוף (1)"));
    assert.ok(t.includes("בלי שמות"));
  });
  it("סורק שמות מרשימת נוכחות, טלפון ומייל", () => {
    assert.deepEqual(C.scanReport("הכול טוב", ["נועה"]), []);
    assert.equal(C.scanReport("נועה הגיעה מאוחר", ["נועה"]).length, 1);
    assert.equal(C.scanReport("הנועזים ניצחו", ["נועה"]).length, 0, "לא תופס שם בתוך מילה");
    assert.equal(C.scanReport("טלפון 050-1234567", []).length, 1);
    assert.equal(C.scanReport("a@b.co", []).length, 1);
  });
});
