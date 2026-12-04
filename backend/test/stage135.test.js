// שלב 135: 20 פעולות רבע שעה (15 עד 30 דקות) וכלי מפת הכיסוי.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { QUICK } = await import("../src/library/quick.js");
const { coverage, GRADES, gradeOf } = await import("../../tools/audit/coverage.mjs");
const { startEnv } = await import("./helpers/cal76-env.js");

describe("שלב 135: פעולות רבע שעה", () => {
  it("20 פעולות, בחלוקה לסוגים לפי התכנון, בשמות ייחודיים", () => {
    assert.equal(QUICK.length, 20);
    const c = {};
    for (const a of QUICK) c[a.kind] = (c[a.kind] || 0) + 1;
    assert.deepEqual(c, { intro: 3, social: 5, value: 3, content: 4, peak: 2, summary: 2, field: 1 });
    const others = new Set([...LIBRARY, ...EXTRA.filter((a) => !QUICK.includes(a))].map((a) => a.title));
    for (const a of QUICK) assert.ok(!others.has(a.title), `${a.title}: שם קיים כבר`);
    assert.equal(new Set(QUICK.map((a) => a.title)).size, 20);
  });

  it("כולן בין 15 ל-30 דקות, חמישה שלבים עם חלק בכל שלב, והערת בטיחות", () => {
    for (const a of QUICK) {
      assert.ok(a.durationMin >= 15 && a.durationMin <= 30, `${a.title}: ${a.durationMin}`);
      assert.equal(a.stages.length, 5, a.title);
      for (const s of a.stages) assert.ok(s.content.startsWith("חלק "), `${a.title}: שלב ריק`);
      assert.ok(a.safetyNotes.length >= 25, `${a.title}: בטיחות`);
      assert.ok(a.tags.includes("קצר"), `${a.title}: תגית קצר`);
      assert.equal(a.durationMin, a.stages.reduce((n, s) => n + s.minutes, 0));
    }
  });

  it("סוגרות את החלל: לפני השלב לא הייתה אף פעולה עד 30 דקות, ועכשיו לפחות 20", () => {
    const before = coverage(LIBRARY);
    assert.equal(before.dur["עד 30"], 0);
    const now = coverage([...LIBRARY, ...EXTRA]);
    assert.ok(now.dur["עד 30"] >= 20, JSON.stringify(now.dur));
  });

  it("מתאימות לכל קבוצות הגיל ד' עד י', ויש לפחות אחת לגשם בלי ציוד", () => {
    const grades = new Set(QUICK.map(gradeOf));
    for (const g of ["ד'", "ה'", "ו'", "ז'", "ח'", "ט'", "י'"]) assert.ok(grades.has(g), g);
    assert.ok(QUICK.some((a) => a.tags.includes("גשם") && a.tags.includes("בלי ציוד")));
  });
});

describe("שלב 135: כלי מפת הכיסוי", () => {
  it("coverage סופר נכון: סוג x שכבה, משך ותגיות", () => {
    const c = coverage([...LIBRARY, ...EXTRA]);
    assert.equal(c.total, LIBRARY.length + EXTRA.length);
    assert.equal(Object.keys(c.perGrade).length, GRADES.length);
    assert.equal(Object.values(c.perGrade).reduce((a, b) => a + b, 0), c.total);
    assert.equal(Object.values(c.dur).reduce((a, b) => a + b, 0), c.total);
    assert.ok(c.tags["קצר"] >= 20);
  });
});

const env = await startEnv();
ensureLibrary(env.db);
after(() => env.close());

describe("שלב 135: הסינון לפי משך מוצא אותן", () => {
  it("GET /api/activities?maxDuration=30 מחזיר רק פעולות עד 30 דקות, ובהן כל הפעולות הקצרות", async () => {
    const r = await env.call("GET", "/api/activities?maxDuration=30&pageSize=50&fields=summary", null);
    assert.equal(r.status, 200);
    const items = r.body.items || r.body.activities || r.body;
    assert.ok(Array.isArray(items), JSON.stringify(r.body).slice(0, 200));
    assert.ok(items.length >= 20, `נמצאו ${items.length}`);
    for (const a of items) assert.ok(a.durationMin <= 30, `${a.title}: ${a.durationMin}`);
  });
});
