// שלב 83 (ליבה): כינוי, תגובות, תוכן רגיש, ניקוד תרומה, פעולת השבוע, המלצות, חבילת שיתוף בין שבטים ודירוג הוגן.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as C from "../src/c83-core.js";

describe("83א. כינוי", () => {
  it("מקבל עברית, לטינית, ספרות, נקודה וקו תחתון", () => {
    assert.equal(C.checkNick("דביר_המדריך").nick, "דביר_המדריך");
    assert.equal(C.checkNick("  guide.7 ").nick, "guide.7");
  });
  it("דוחה קצר, ארוך, רווחים וסימנים", () => {
    for (const n of ["ab", "x".repeat(25), "שני שמות", "a@b.co", "<b>"]) assert.ok(C.checkNick(n).error, n);
  });
  it("דוחה מספר טלפון ושמות שמורים", () => {
    assert.ok(C.checkNick("0501234567").error);
    assert.ok(C.checkNick("050.123.4567").error);
    assert.ok(C.checkNick("Admin").error);
    assert.ok(C.checkNick("מנהל").error);
  });
});

describe("83ב. תגובות", () => {
  it("מנקה תווי כיווניות ורווחים", () => {
    assert.equal(C.cleanComment("  עבד   ‮מעולה  ").text, "עבד מעולה");
  });
  it("דוחה קצר, ארוך וקישורים", () => {
    assert.ok(C.cleanComment("א").error);
    assert.ok(C.cleanComment("א".repeat(601)).error);
    assert.ok(C.cleanComment("ראו https://x.com").error);
    assert.ok(C.cleanComment("www.site.co.il").error);
  });
  it("סיבות דיווח וסף הסתרה", () => {
    assert.equal(C.AUTO_HIDE_REPORTS, 3);
    assert.ok(C.REPORT_REASONS.privacy);
  });
});

describe("83ג. תוכן רגיש", () => {
  it("מזהה נושאים בשם, בשלבים ובתגיות", () => {
    assert.deepEqual(C.detectSensitive({ title: "יום הזיכרון", stages: [] }), ["loss"]);
    assert.deepEqual(C.detectSensitive({ title: "פעולה", stages: [{ name: "פתיחה", content: "שיחה על חרם בכיתה" }] }), ["bullying"]);
    assert.deepEqual(C.detectSensitive({ title: "x", tags: ["מלחמה"], stages: [] }), ["conflict"]);
  });
  it("פעולה רגילה בלי תגית", () => {
    assert.deepEqual(C.detectSensitive({ title: "משחק אמון", leadingValue: "אחריות", stages: [{ name: "a", content: "משחק" }] }), []);
  });
});

describe("83ד. ניקוד תרומה", () => {
  it("רמות לפי נקודות, עם היעד הבא", () => {
    assert.deepEqual(C.contribution({}), { points: 0, level: "מתחילים לשתף", next: { at: 10, label: "משתפים" } });
    const r = C.contribution({ posts: 4, comments: 5, forks: 2 });
    assert.equal(r.points, 31);
    assert.equal(r.level, "תורמים לקהילה");
    assert.equal(C.contribution({ posts: 20 }).next, null);
  });
  it("תגובות מוגבלות ל-50 נקודות", () => {
    assert.equal(C.contribution({ comments: 500 }).points, 50);
  });
});

describe("83ה. פעולת השבוע", () => {
  it("בוחרת את הציון הגבוה ומתעלמת מקהילה שקטה", () => {
    assert.equal(C.pickOfWeek([{ id: 1, reactions: 2 }]), null);
    assert.equal(C.pickOfWeek([{ id: 1, saves: 1 }, { id: 2, forks: 1, comments: 1 }]).id, 2);
  });
  it("דירוג נחשב רק משני מדרגים", () => {
    assert.equal(C.weekScore({ ratingN: 1, ratingAvg: 5 }), 0);
    assert.equal(C.weekScore({ ratingN: 2, ratingAvg: 5 }), 4);
  });
});

describe("83ו. הוצע לך", () => {
  const cands = [
    { id: 1, value: "אחריות", methods: ["משחק"] },
    { id: 2, value: "סובלנות", methods: ["דיון"] },
    { id: 3, value: "אחריות", methods: ["דיון"] },
  ];
  it("בלי היסטוריה אין המלצות", () => assert.deepEqual(C.recommend([], cands), []));
  it("מדרג לפי ערכים ומתודות שעבדו, ומסביר למה", () => {
    const r = C.recommend([{ value: "אחריות", methods: ["משחק"], score: 5 }], cands);
    assert.equal(r[0].id, 1);
    assert.match(r[0].why, /אחריות/);
    assert.ok(!r.some((x) => x.id === 2));
  });
  it("דירוג נמוך לא ממליץ, ופעולות שהורצו מוחרגות", () => {
    assert.deepEqual(C.recommend([{ value: "אחריות", methods: ["משחק"], score: 1 }], cands), []);
    assert.ok(!C.recommend([{ value: "אחריות", methods: [], score: null }], cands, { exclude: new Set([1]) }).some((x) => x.id === 1));
  });
});

describe("83ז. חבילת שיתוף בין שבטים", () => {
  const a = { id: 9, ownerId: 4, title: "פעולה", durationMin: 45, ageGroup: "ז'", groupSize: 20, leadingValue: "אחריות", equipment: "", safetyNotes: "", tags: ["t"], methods: ["משחק"], stages: [{ name: "פתיחה", minutes: 10, content: "שלום" }] };
  it("החבילה בלי מזהים ובעלים, וחוזרת לפעולה", () => {
    const p = C.toPackage(a, { nick: "dvir", tribe: "שבט מעוז" });
    assert.equal(p.kind, "maoz-activity");
    assert.equal(p.id, undefined);
    assert.equal(p.ownerId, undefined);
    const r = C.fromPackage(JSON.parse(JSON.stringify(p)));
    assert.equal(r.activity.title, "פעולה");
    assert.equal(r.credit, "dvir (שבט מעוז)");
    assert.equal(r.activity.author, "dvir (שבט מעוז)");
  });
  it("דוחה חבילה זרה או פגומה", () => {
    assert.ok(C.fromPackage(null).error);
    assert.ok(C.fromPackage({ kind: "x" }).error);
    assert.ok(C.fromPackage({ kind: "maoz-activity", v: 1, title: "x", stages: [], durationMin: 45 }).error);
    assert.ok(C.fromPackage({ ...C.toPackage(a), durationMin: 9999 }).error);
  });
  it("חותך שדות ארוכים", () => {
    const r = C.fromPackage({ ...C.toPackage(a), title: "א".repeat(500) });
    assert.equal(r.activity.title.length, 120);
  });
});

describe("83ח. דירוג הוגן", () => {
  it("ממוצע מעוגל ומספר מדרגים", () => {
    assert.deepEqual(C.fairAverage([]), { avg: null, n: 0 });
    assert.deepEqual(C.fairAverage([{ stars: 5 }, { stars: 4 }, { stars: 4 }]), { avg: 4.3, n: 3 });
  });
});
