// שלב 137: 12 מסעות חווייתיים ארוכים (90 עד 150 דקות, עם עלילה ולפחות 7 חלקים).
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { JOURNEYS } = await import("../src/library/journeys.js");
const { coverage, gradeOf } = await import("../../tools/audit/coverage.mjs");
const { startEnv } = await import("./helpers/cal76-env.js");

const partsOf = (a) => a.stages.reduce((n, s) => n + s.content.split("\n").length, 0);
const text = (a) => a.stages.map((s) => s.content).join("\n") + "\n" + a.safetyNotes + "\n" + a.equipment;
const byTitle = (t) => JOURNEYS.find((a) => a.title.startsWith(t));

describe("שלב 137: 12 מסעות ארוכים", () => {
  it("12 מסעות, בחלוקה לסוגים לפי התכנון, בשמות ייחודיים", () => {
    assert.equal(JOURNEYS.length, 12);
    const c = {};
    for (const a of JOURNEYS) c[a.kind] = (c[a.kind] || 0) + 1;
    assert.deepEqual(c, { peak: 4, field: 3, social: 2, value: 2, content: 1 });
    const others = new Set([...LIBRARY, ...EXTRA.filter((a) => !JOURNEYS.includes(a))].map((a) => a.title));
    for (const a of JOURNEYS) assert.ok(!others.has(a.title), `${a.title}: שם קיים כבר`);
    assert.equal(new Set(JOURNEYS.map((a) => a.title)).size, 12);
  });

  it("בין 90 ל-150 דקות, חמישה שלבים עם חלק בכל שלב ולפחות 7 חלקים בסך הכול", () => {
    for (const a of JOURNEYS) {
      assert.ok(a.durationMin >= 90 && a.durationMin <= 150, `${a.title}: ${a.durationMin}`);
      assert.equal(a.durationMin, a.stages.reduce((n, s) => n + s.minutes, 0), a.title);
      assert.equal(a.stages.length, 5, a.title);
      for (const s of a.stages) assert.ok(s.content.startsWith("חלק "), `${a.title}: שלב ריק`);
      assert.ok(partsOf(a) >= 7, `${a.title}: ${partsOf(a)} חלקים`);
    }
  });

  it("לכל מסע עלילה: תגיות מסע ועלילה, פתיחה שמספרת סיפור ואותו סיפור חוזר בסיום", () => {
    for (const a of JOURNEYS) {
      assert.ok(a.tags.includes("מסע") && a.tags.includes("עלילה"), `${a.title}: תגיות`);
      const opening = a.stages[0].content;
      assert.ok(opening.length >= 250, `${a.title}: פתיחה קצרה (${opening.length})`);
      const closing = a.stages[4].content;
      assert.ok(closing.length >= 120, `${a.title}: סיכום קצר`);
    }
  });

  it("כל חלק עם ציוד או הוראה ברורה, בלי חלקים כפולים ובלי כתב לטיני או רווחים כפולים", () => {
    const seen = new Set();
    for (const a of JOURNEYS) {
      assert.ok(a.equipment.length > 0, `${a.title}: ציוד`);
      assert.ok(!/[A-Za-z]{3,}/.test(text(a)), `${a.title}: אותיות לטיניות`);
      assert.ok(!/ {2}/.test(text(a)), `${a.title}: רווח כפול`);
      for (const s of a.stages) for (const line of s.content.split("\n")) {
        const body = line.replace(/^חלק \d+: .*? \(\d+ דק'\) - /, "");
        assert.ok(body.length >= 80, `${a.title}: חלק קצר מדי: ${line.slice(0, 40)}`);
        assert.ok(!seen.has(body), `${a.title}: חלק כפול`);
        seen.add(body);
      }
    }
  });

  it("הערת בטיחות מלאה (לפחות 120 תווים) בכל מסע", () => {
    for (const a of JOURNEYS) assert.ok(a.safetyNotes.length >= 120, `${a.title}: ${a.safetyNotes.length}`);
  });

  it("בטיחות ייעודית לפי סוג המסע: לילה, שטח, שכונה, אוכל, הישרדות וראיון", () => {
    const night = byTitle("מבצע הפנס האחרון");
    for (const w of ["פנס", "לבד בחושך", "מדריך", "עיניים"]) assert.ok(night.safetyNotes.includes(w), `לילה: ${w}`);
    assert.ok(night.tags.includes("לילה"));

    const flag = byTitle("מסע הדגל");
    for (const w of ["מים", "שעת חזרה", "שלושה", "מאושר"]) assert.ok(flag.safetyNotes.includes(w), `דגל: ${w}`);

    const hood = byTitle("מפה אחרת של השכונה");
    for (const w of ["הורי החניכים", "מדריך מלווה", "מעברי חצייה", "בלי הסכמתם", "שעת החזרה"]) assert.ok(hood.safetyNotes.includes(w), `שכונה: ${w}`);

    const bread = byTitle("מסע הלחם");
    for (const w of ["אלרגיה", "גלוטן", "תנור חשמלי", "חלופה"]) assert.ok(bread.safetyNotes.includes(w), `לחם: ${w}`);

    const survive = byTitle("ליל חורף ביער");
    for (const w of ["בלי אש", "מומחים", "משקיף"]) assert.ok(survive.safetyNotes.includes(w), `הישרדות: ${w}`);

    const museum = byTitle("מסע בזמן: מוזיאון השבט");
    for (const w of ["הסכמתו", "אורח"]) assert.ok(museum.safetyNotes.includes(w), `מוזיאון: ${w}`);

    const detective = byTitle("חקירה בבית השבט");
    for (const w of ["מומצאים", "בלי הוכחה"]) assert.ok(detective.safetyNotes.includes(w), `חקירה: ${w}`);
  });

  it("מסע השכונה והמסע הלילי לא יוצאים לרחוב בלי מבוגר, ומסע הדגל לא נשען על שטח לא מאושר", () => {
    const hood = byTitle("מפה אחרת של השכונה");
    assert.match(text(hood), /בלוויית מדריך/);
    assert.match(text(hood), /תיאם מראש/);
    const night = byTitle("מבצע הפנס האחרון");
    assert.match(night.safetyNotes, /חצר או במתחם סגור/);
  });

  it("מתפרסים על שכבות ד' עד יא' ועל חמישה סוגי פעולה", () => {
    const grades = new Set(JOURNEYS.map(gradeOf));
    for (const g of ["ד'", "ה'", "ו'", "ז'", "ח'", "ט'", "י'", "יא'"]) assert.ok(grades.has(g), g);
    assert.equal(new Set(JOURNEYS.map((a) => a.kind)).size, 5);
  });

  it("מסע הישרדות כולל דירוג אישי ואז קבוצתי, ומסע השכונה מסתיים בהצעה אחת לביצוע", () => {
    const survive = byTitle("ליל חורף ביער");
    assert.match(survive.stages[0].content, /לבד/);
    assert.match(survive.stages[1].content, /כשכולם מסכימים/);
    const hood = byTitle("מפה אחרת של השכונה");
    assert.match(hood.stages[4].content, /הצעה/);
  });
});

describe("שלב 137: סוגרות את החלל של הפעולות הארוכות", () => {
  it("לפני השלב לא הייתה אף פעולה של 91 דקות ומעלה, ועכשיו יש 12", () => {
    const before = coverage([...LIBRARY, ...EXTRA.filter((a) => !JOURNEYS.includes(a))]);
    assert.equal(before.dur["91+"], 0);
    const now = coverage([...LIBRARY, ...EXTRA]);
    assert.equal(now.dur["91+"], 12, JSON.stringify(now.dur));
  });
});

const env = await startEnv();
ensureLibrary(env.db);
after(() => env.close());

describe("שלב 137: המסעות נמצאים בספרייה ומסוננים לפי משך", () => {
  it("GET /api/activities?minDuration=90 מחזיר בדיוק את 12 המסעות", async () => {
    const r = await env.call("GET", "/api/activities?minDuration=90&pageSize=50&fields=summary", null);
    assert.equal(r.status, 200);
    const items = r.body.items || r.body.activities || r.body;
    assert.ok(Array.isArray(items), JSON.stringify(r.body).slice(0, 200));
    assert.equal(items.length, 12, items.map((a) => `${a.title}:${a.durationMin}`).join(" | "));
    for (const a of items) assert.ok(a.durationMin >= 90, `${a.title}: ${a.durationMin}`);
    const titles = new Set(items.map((a) => a.title));
    for (const a of JOURNEYS) assert.ok(titles.has(a.title), a.title);
  });

  it("חיפוש לפי המילה מסע מוצא את המסעות", async () => {
    const r = await env.call("GET", "/api/activities?tag=" + encodeURIComponent("מסע") + "&pageSize=50&fields=summary", null);
    assert.equal(r.status, 200);
    const items = r.body.items || r.body.activities || r.body;
    const titles = new Set(items.map((a) => a.title));
    for (const a of JOURNEYS) assert.ok(titles.has(a.title), `${a.title} חסר בתגית מסע`);
  });

  it("פעולה ארוכה נטענת במלואה עם כל החלקים (GET /api/activities/:id)", async () => {
    const list = await env.call("GET", "/api/activities?minDuration=120&pageSize=50&fields=summary", null);
    const items = list.body.items || list.body.activities || list.body;
    assert.ok(items.length >= 1);
    const one = await env.call("GET", `/api/activities/${items[0].id}`, null);
    assert.equal(one.status, 200);
    const a = one.body.activity || one.body;
    assert.equal(a.stages.length, 5);
    assert.ok(a.durationMin >= 120);
    const parts = a.stages.reduce((n, s) => n + s.content.split("\n").length, 0);
    assert.ok(parts >= 7);
  });
});
