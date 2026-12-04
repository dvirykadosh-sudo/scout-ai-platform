// שלב 136: מועדי השנה. כל חג מרכזי מגיע ל-3 פעולות מוכנות לפחות, מסוגים שונים.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { HOLIDAYS } = await import("../src/library/holidays.js");
const { openDb } = await import("../src/db.js");
const { withReadyActivities } = await import("../src/library-ref.js");
const { suggestTopics } = await import("../src/topics.js");

describe("שלב 136: 28 פעולות למועדי השנה", () => {
  it("28 פעולות בחלוקה לסוגים לפי התכנון, בשמות ייחודיים", () => {
    assert.equal(HOLIDAYS.length, 28);
    const c = {};
    for (const a of HOLIDAYS) c[a.kind] = (c[a.kind] || 0) + 1;
    assert.deepEqual(c, { peak: 7, social: 8, content: 3, value: 6, summary: 3, field: 1 });
    const others = new Set([...LIBRARY, ...EXTRA.filter((a) => !HOLIDAYS.includes(a))].map((a) => a.title));
    for (const a of HOLIDAYS) assert.ok(!others.has(a.title), `${a.title}: שם קיים כבר`);
    assert.equal(new Set(HOLIDAYS.map((a) => a.title)).size, 28);
  });

  it("בין 40 ל-60 דקות, חמישה שלבים עם חלק בכל שלב, תגית חג והערת בטיחות", () => {
    for (const a of HOLIDAYS) {
      assert.ok(a.durationMin >= 40 && a.durationMin <= 60, `${a.title}: ${a.durationMin}`);
      for (const s of a.stages) assert.ok(s.content.startsWith("חלק "), `${a.title}: שלב ריק`);
      assert.ok(a.safetyNotes.length >= 40, `${a.title}: בטיחות`);
      assert.ok(a.tags.includes("חג") || a.tags.includes("יום הזיכרון לשואה") || a.tags.includes("יום הזיכרון"), `${a.title}: תגית חג`);
    }
  });

  it("נושאים רגישים (שואה, יום הזיכרון) כוללים הוראת רגישות: בלי חובת שיתוף ובלי תיאורים קשים, ובשכבות ח' ומעלה", () => {
    const grade = (a) => a.ageGroup.match(/כיתה (\S+) /)[1];
    const sensitive = HOLIDAYS.filter((a) => a.title.startsWith("יום הזיכרון"));
    assert.equal(sensitive.length, 4);
    for (const a of sensitive) {
      assert.ok(["ח'", "ט'", "י'", "יא'", "יב'"].includes(grade(a)), `${a.title}: ${grade(a)}`);
      assert.match(a.safetyNotes, /רגיש|שואל|משתתף|מדריך|חניך/, a.title);
    }
    for (const a of HOLIDAYS.filter((x) => x.title.startsWith("יום הזיכרון לשואה"))) {
      assert.match(a.safetyNotes + a.stages[0].content, /יד ושם|אין תמונות|בלי תיאורי|נרות/, a.title);
    }
  });

  it("פעולת מדורה (ל\"ג בעומר) כוללת הוראות אש מלאות וחלופה בלי אש", () => {
    const fire = HOLIDAYS.find((a) => a.title === `ל"ג בעומר: מדורת השבט`);
    assert.ok(fire);
    for (const w of ["היתר", "דלי מים", "חומר דליק", "בלי אש"]) assert.ok(fire.safetyNotes.includes(w), w);
    const noFire = HOLIDAYS.find((a) => a.title === `ל"ג בעומר: אש שמחממת`);
    assert.match(noFire.safetyNotes, /בלי אש/);
  });
});

describe("שלב 136: כל חג שבדף הבית מקבל לפחות 3 פעולות מוכנות", () => {
  const db = openDb(":memory:");
  ensureLibrary(db);
  // כל שמות החגים שהמערכת מציעה לאורך שנה שלמה
  const names = new Set();
  for (let d = 0; d < 400; d += 20) for (const e of suggestTopics(new Date(Date.UTC(2026, 8, 1) + d * 86400000), 25).events) names.add(e.name);

  it("מוצאים את כל החגים המרכזיים לאורך השנה", () => {
    for (const n of ["ראש השנה", "יום כיפור", "סוכות", "שמחת תורה", "חנוכה", `ט"ו בשבט`, "פורים", "פסח", "יום השואה", "יום הזיכרון", "יום העצמאות", `ל"ג בעומר`, "יום ירושלים", "שבועות", `ט"ו באב`]) assert.ok(names.has(n), n);
  });

  it("לכל חג לפחות 3 פעולות, ובשני סוגים שונים לפחות", () => {
    const out = withReadyActivities(db, { events: [...names].map((name) => ({ name, date: "2026-01-01", inDays: 0, suggestions: [] })), seasonal: [], evergreen: [] });
    for (const e of out.events) {
      assert.ok(e.ready.length >= 3, `${e.name}: ${e.ready.length}`);
      assert.ok(new Set(e.ready.map((r) => r.kind)).size >= 2, `${e.name}: סוג אחד בלבד`);
    }
  });
});
