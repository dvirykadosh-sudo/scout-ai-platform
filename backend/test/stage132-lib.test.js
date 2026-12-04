// שלב 132: בדיקות יחידה למודולי עזר של הממשק שלא היו מכוסים (frontend/src/lib), כולל בדיקות התאמה בין הממשק לשרת.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { diffSnapshots } = await import("../../frontend/src/lib/diff.ts");
const { canSee, effectiveStaffOf, STAFF_LABEL } = await import("../../frontend/src/lib/staff.ts");
const { helpFor, TOUR } = await import("../../frontend/src/lib/help96.ts");
const { tokenExp, toastMs, plainHe } = await import("../../frontend/src/lib/a86.ts");
const { describeActivity, siteUrl, PRIVATE_PATHS } = await import("../../frontend/src/lib/seo.ts");
const { KIND_LABELS } = await import("../../frontend/src/lib/kind-labels.ts");
const { staffMayDo, STAFF_KEYS } = await import("../src/accounts.js");
const { KINDS } = await import("../src/kinds.js");

const snap = (over = {}) => ({
  title: "פעולה",
  ageGroup: "כיתה ו' - מעורב",
  groupSize: 20,
  leadingValue: "אחריות",
  equipment: "דפים",
  safetyNotes: "זהירות",
  conclusionNote: null,
  tags: ["א", "ב"],
  durationMin: 60,
  stages: [
    { name: "פתיחה", minutes: 10, layer: "הכרות", content: "שלום" },
    { name: "סיכום", minutes: 5, layer: "סגירה", content: "להתראות" },
  ],
  ...over,
});

describe("132א. diffSnapshots", () => {
  it("אותו תוכן: בלי שינויים", () => {
    assert.deepEqual(diffSnapshots(snap(), snap()), []);
  });

  it("שדות פשוטים מדווחים עם תווית בעברית", () => {
    const d = diffSnapshots(snap(), snap({ title: "חדש", groupSize: 25 }));
    assert.deepEqual(d.map((c) => c.label), ["שם הפעולה", "גודל קבוצה"]);
    assert.equal(d[1].before, "20");
    assert.equal(d[1].after, "25");
  });

  it("null ו-undefined נחשבים ריקים, ולכן אין שינוי בין conclusionNote ריק למחרוזת ריקה", () => {
    assert.deepEqual(diffSnapshots(snap({ conclusionNote: null }), snap({ conclusionNote: "" })), []);
  });

  it("טקסט ארוך נחתך ל-220 תווים עם שלוש נקודות", () => {
    const long = "א".repeat(500);
    const [c] = diffSnapshots(snap({ equipment: "" }), snap({ equipment: long }));
    assert.equal(c.after.length, 221);
    assert.ok(c.after.endsWith("…"));
  });

  it("תגיות: השוואה לפי הרשימה", () => {
    const [c] = diffSnapshots(snap(), snap({ tags: ["א", "ג"] }));
    assert.equal(c.label, "תגיות");
    assert.equal(c.after, "א, ג");
  });

  it("שלבים: דקות, שכבה ותוכן מדווחים לפי שם השלב", () => {
    const to = snap({ stages: [{ name: "פתיחה", minutes: 12, layer: "אחר", content: "שלום לכולם" }, snap().stages[1]] });
    const d = diffSnapshots(snap(), to);
    assert.deepEqual(d.map((c) => c.label), ["פתיחה: דקות", "פתיחה: שכבה חינוכית", "פתיחה: תוכן"]);
  });

  it("שלב שנמחק בגרסה החדשה לא מפיל את ההשוואה", () => {
    const to = snap({ stages: [snap().stages[0]] });
    assert.deepEqual(diffSnapshots(snap(), to), []);
  });
});

describe("132ב. תפקידי צוות: הממשק מתאים לשרת", () => {
  const sections = [
    ["stats", "GET", "/api/admin/stats"],
    ["content", "GET", "/api/admin/activities"],
    ["contentEdit", "POST", "/api/admin/activities"],
    ["users", "GET", "/api/admin/users"],
    ["audit", "GET", "/api/admin/audit"],
    ["backups", "GET", "/api/admin/backups"],
    ["visitors", "GET", "/api/admin/visitors"],
  ];

  it("לכל תפקיד, מה שהממשק מציג הוא בדיוק מה שהשרת מתיר", () => {
    for (const staff of STAFF_KEYS) {
      for (const [section, method, path] of sections) {
        assert.equal(canSee(staff, section), staffMayDo(staff, method, path), `${staff} / ${section}`);
      }
    }
  });

  it("בלי תפקיד מוגדר נחשב אדמין ראשי, ולכל תפקיד יש תווית", () => {
    assert.equal(effectiveStaffOf(null), "SUPER");
    assert.equal(effectiveStaffOf(undefined), "SUPER");
    assert.equal(effectiveStaffOf("VIEWER"), "VIEWER");
    assert.deepEqual(Object.keys(STAFF_LABEL).sort(), [...STAFF_KEYS].sort());
  });

  it("תפקיד לא מוכר לא רואה כלום", () => {
    for (const [section] of sections) assert.equal(canSee("HACKER", section), false);
  });
});

describe("132ג. עזרה בהקשר (help96)", () => {
  it("ההתאמה הארוכה ביותר מנצחת", () => {
    assert.equal(helpFor("/").key, "home");
    assert.equal(helpFor("/library").key, "library");
    assert.equal(helpFor("/library/42").key, "activity");
    assert.equal(helpFor("/write/7").key, "write");
  });

  it("כתובת דומה אבל לא זהה לא תופסת: /writer אינו /write", () => {
    assert.equal(helpFor("/writer").key, "general");
    assert.equal(helpFor("/zzz").key, "general");
  });

  it("הסיור: כל צעד עם כותרת וטקסט, וקישורים פנימיים בלבד", () => {
    assert.ok(TOUR.length >= 3);
    for (const t of TOUR) {
      assert.ok(t.title && t.text);
      if (t.href) assert.ok(t.href.startsWith("/"), t.href);
    }
  });
});

describe("132ד. a86: אסימון והודעות", () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");

  it("tokenExp קורא פקיעה במילישניות, ומחזיר null לכל דבר פגום", () => {
    assert.equal(tokenExp(`x.${b64({ exp: 1_800_000_000 })}.y`), 1_800_000_000_000);
    assert.equal(tokenExp(`x.${b64({ sub: 1 })}.y`), null);
    assert.equal(tokenExp("לא-אסימון"), null);
    assert.equal(tokenExp(null), null);
    assert.equal(tokenExp(undefined), null);
    assert.equal(tokenExp("a.b.c"), null);
  });

  it("toastMs: לפחות 6 שניות (10 עם כפתור), ולכל היותר 20", () => {
    assert.equal(toastMs("קצר"), 6000);
    assert.equal(toastMs("קצר", true), 10_000);
    assert.equal(toastMs("א".repeat(1000)), 20_000);
    const mid = toastMs("א".repeat(100));
    assert.ok(mid > 6000 && mid < 20_000, String(mid));
  });

  it("plainHe בלי דפדפן מחזיר את הטקסט כמות שהוא", () => {
    assert.equal(plainHe("נשמר בהצלחה. עוד משפט."), "נשמר בהצלחה. עוד משפט.");
  });
});

describe("132ה. seo ותוויות סוגים", () => {
  it("describeActivity: משפט קצר, עד 200 תווים, בלי רווחים כפולים", () => {
    const d = describeActivity({ ageGroup: "כיתה ו'", leadingValue: "אחריות", durationMin: 45, stages: [{ description: "פותחים\n\n  במעגל " }] });
    assert.equal(d, "פעולה בנושא אחריות לבני כיתה ו', 45 דקות. פותחים במעגל");
    assert.ok(describeActivity({ ageGroup: "א", leadingValue: "ב", durationMin: 1, stages: [{ text: "ד".repeat(999) }] }).length <= 200);
    assert.ok(describeActivity({ ageGroup: "א", leadingValue: "ב", durationMin: 1, stages: [] }).startsWith("פעולה בנושא ב"));
  });

  it("siteUrl מנקה לוכסנים בסוף", () => {
    const keep = [process.env.PUBLIC_URL, process.env.RENDER_EXTERNAL_URL];
    process.env.PUBLIC_URL = "https://example.org///";
    assert.equal(siteUrl(), "https://example.org");
    [process.env.PUBLIC_URL, process.env.RENDER_EXTERNAL_URL] = keep.map((v) => v ?? "");
    if (!keep[0]) delete process.env.PUBLIC_URL;
    if (!keep[1]) delete process.env.RENDER_EXTERNAL_URL;
  });

  it("נתיבים פרטיים מוסתרים ממנועי חיפוש, כולל ה-API והאדמין", () => {
    for (const p of ["/api/", "/admin", "/write/view/", "/sub/"]) assert.ok(PRIVATE_PATHS.includes(p), p);
  });

  it("לכל סוג פעולה בשרת יש תווית בממשק, ואין תוויות עודפות", () => {
    assert.deepEqual(Object.keys(KIND_LABELS).sort(), Object.keys(KINDS).sort());
    for (const v of Object.values(KIND_LABELS)) assert.ok(v.length > 3);
  });
});
