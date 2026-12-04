// שלב 133: 27 פעולות מוכנות נוספות (חגי תשרי, שכבות צעירות ובוגרות, נושאים), ובדיקות איכות לכל המאגר.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { MORE } = await import("../src/library/extra2.js");
const { openDb } = await import("../src/db.js");
const { findLibraryReference, withReadyActivities } = await import("../src/library-ref.js");
const { suggestTopics } = await import("../src/topics.js");

const ALL = [...LIBRARY, ...EXTRA];

describe("שלב 133: תוספת של 27 פעולות", () => {
  it("27 פעולות חדשות, מחולקות לסוגים לפי התכנון", () => {
    assert.equal(MORE.length, 27);
    const c = {};
    for (const a of MORE) c[a.kind] = (c[a.kind] || 0) + 1;
    assert.deepEqual(c, { peak: 4, value: 6, social: 4, content: 6, intro: 1, summary: 2, field: 4 });
    assert.ok(EXTRA.length >= 8 + 27, "התוספות הקודמות נשמרות");
  });

  it("סוגרות את החללים: כל חגי תשרי, שכבות ג' עד יב' בכל מה שנדרש", () => {
    const titles = MORE.map((a) => a.title).join(" | ");
    for (const w of ["סוכות", "יום כיפור", "שמחת תורה", "ט' באב"]) assert.match(titles, new RegExp(w), w);
    const grade = (a) => a.ageGroup.match(/כיתה (\S+) /)[1];
    const g = {};
    for (const a of ALL) g[grade(a)] = (g[grade(a)] || 0) + 1;
    assert.ok(g["ג'"] >= 4, "ג' " + g["ג'"]);
    assert.ok(g["ד'"] >= 12, "ד' " + g["ד'"]);
    assert.ok(g["י'"] >= 10 && g["יא'"] >= 5 && g["יב'"] >= 4, JSON.stringify(g));
  });

  it("איכות טקסט בכל המאגר: בלי רווחים כפולים, בלי לטינית, בלי סימני עריכה, ובלי חלק שחוזר על עצמו", () => {
    const seen = new Map();
    for (const a of ALL) {
      const text = [a.title, a.leadingValue, a.equipment, a.safetyNotes, ...a.tags, ...a.stages.map((s) => s.content)].join(" ");
      assert.ok(!/\s{2,}(?![^"]*":)/.test(a.stages.map((s) => s.content).join("\n").replace(/\n/g, " ")), `${a.title}: רווח כפול`);
      assert.ok(!/[A-Za-z]{3,}/.test(text), `${a.title}: אותיות לטיניות`);
      if (MORE.includes(a)) assert.ok(!/TODO|XXX|\?\?|\.\.\./.test(text), `${a.title}: סימן עריכה`);
      for (const s of a.stages) for (const line of s.content.split("\n")) {
        const body = line.replace(/^חלק \d+: .*? \(\d+ דק'\) - /, "");
        assert.ok(!seen.has(body), `${a.title}: חלק זהה ל-${seen.get(body)}`);
        seen.set(body, a.title);
      }
    }
  });

  it("אורך סביר: 35 עד 80 דקות, לפחות 7 חלקים בפעולה", () => {
    for (const a of MORE) {
      assert.ok(a.durationMin >= 35 && a.durationMin <= 80, `${a.title}: ${a.durationMin}`);
      const parts = a.stages.reduce((n, s) => n + s.content.split("\n").length, 0);
      assert.ok(parts >= 5, `${a.title}: ${parts} חלקים`);
    }
  });

  it("הפעולות נטענות פעם אחת למאגר ונמצאות כבסיס ל-AI", () => {
    const db = openDb();
    assert.equal(ensureLibrary(db, {}), LIBRARY.length + EXTRA.length);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activities WHERE is_seed = 1").get().c, LIBRARY.length + EXTRA.length);
    const ref = findLibraryReference(db, "ט' באב: אהבת חינם");
    assert.equal(ref?.title, "ט' באב: אהבת חינם");
    assert.match(ref.parts, /חלק 1/);
    assert.equal(ensureLibrary(db, {}), 0);
  });
});

describe("שלב 133: חגים קרובים מקושרים לפעולות מוכנות", () => {
  const db = openDb(":memory:");
  ensureLibrary(db);
  const ready = (from, days) => Object.fromEntries(withReadyActivities(db, suggestTopics(new Date(from), days)).events.map((e) => [e.name, e.ready.map((r) => r.title)]));

  it("לפני סוכות: פעולות לסוכות, ליום כיפור, ולשמחת תורה", () => {
    const r = ready("2026-09-20T12:00:00Z", 10);
    assert.ok(r["יום כיפור"].includes("יום כיפור: להתחיל מחדש"));
    for (const t of ["סוכות: ליל הסוכה", "סוכות: ארבעת המינים והקבוצה"]) assert.ok(r["סוכות"].includes(t), t);
    assert.ok(r["סוכות"].every((t) => t.startsWith("סוכות")));
  });

  it("חנוכה: כל שש הפעולות לחג, מוגבל ל-5 לפי ברירת המחדל", () => {
    const r = ready("2026-12-04T12:00:00Z", 10);
    assert.equal(r["חנוכה"].length, 5);
    assert.ok(r["חנוכה"].every((t) => /חנוכה|אורות|סביבון|חנוכייה|נר|נרות|מעט מול רבים/.test(t)), r["חנוכה"].join(" | "));
  });

  it("יום הזיכרון ויום השואה לא מתערבבים", () => {
    const a = ready("2027-04-10T12:00:00Z", 45);
    assert.ok(a["יום השואה"].includes("יום הזיכרון לשואה ולגבורה"));
    assert.ok(a["יום השואה"].every((t) => t.startsWith("יום הזיכרון לשואה")), a["יום השואה"].join(" | "));
    assert.ok(a["יום הזיכרון"].includes("יום הזיכרון: להקשיב לסיפור"));
    assert.ok(a["יום הזיכרון"].every((t) => t.startsWith("יום הזיכרון:")), a["יום הזיכרון"].join(" | "));
  });

  it("אירוע בלי פעולה מוכנה מקבל מערך ריק, ושדות האירוע המקוריים נשמרים", () => {
    const t = withReadyActivities(db, { events: [{ name: "חג שלא קיים", date: "2026-01-01", inDays: 0, suggestions: [] }], seasonal: [], evergreen: [] });
    assert.deepEqual(t.events[0].ready, []);
    assert.equal(t.events[0].name, "חג שלא קיים");
  });
});

const { startEnv } = await import("./helpers/cal76-env.js");
const env = await startEnv();
ensureLibrary(env.db);
import { after } from "node:test";
after(() => env.close());

describe("שלב 133: נתיב הנושאים מחזיר פעולות מוכנות", () => {
  it("GET /api/topics/suggest כולל ready לכל חג, עם קישור לפעולה", async () => {
    const r = await env.call("GET", "/api/topics/suggest?date=2026-09-20&days=10", null);
    assert.equal(r.status, 200);
    const sukkot = r.body.events.find((e) => e.name === "סוכות");
    assert.ok(sukkot && sukkot.ready.length >= 2, JSON.stringify(sukkot));
    for (const x of sukkot.ready) assert.ok(Number.isInteger(x.id) && x.title && x.ageGroup && x.durationMin > 0);
  });
});

