// שלב 140: דוגמאות מוצלחות מהמאגר ל-AI (few-shot).
// כשה-AI כותב פעולה על נושא חדש הוא מקבל עד שתי פעולות מוכנות מאותו סוג, קרובות לשכבת הגיל ולמשך, כדי ללמוד מהן את רמת
// הפירוט. הדוגמאות נשלחות רק למודל (ולפרומפט החיצוני), לא נשמרות בפעולה, ולא באות כשיש בסיס מלא באותו נושא (שלב 131).
import assert from "node:assert/strict";
import { after, describe, it, mock } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { insertActivity } = await import("../src/activities.js");
const { EXEMPLAR_CHARS, MAX_EXEMPLARS, MIN_SCORE, pickExemplars, scoreExemplar, trimTo, withExemplars } = await import("../src/library-exemplars.js");
const { buildExternalPrompt, exemplarText } = await import("../src/ai.js");
const { setSharedRouter } = await import("../src/ai-router.js");
const { KINDS } = await import("../src/kinds.js");
const { STAGE_NAMES } = await import("../src/shared/constants.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const MARK = ' הסיכום מחבר בין "';
const METHODS = [{ name: "משחק תחרות", minutes: 20 }, { name: "חשיבה משותפת", minutes: 15 }];
const AGE = "כיתה ז' - מעורב";
const req = (over = {}) => ({ topic: "שמירה על המים בקיץ", kind: "value", ageGroup: AGE, methods: METHODS, ...over });

const db = openDb(":memory:");
ensureLibrary(db);

describe("140א. קיצור טקסט", () => {
  it("טקסט קצר נשאר כמו שהוא, ורווחים כפולים מתכווצים", () => {
    assert.equal(trimTo("קצר", 50), "קצר");
    assert.equal(trimTo("א   ב", 50), "א ב");
    assert.equal(trimTo(null, 50), "");
    assert.equal(trimTo(undefined, 50), "");
  });

  it("טקסט ארוך נחתך בסוף מילה או משפט, לא באמצע מילה, ומסתיים בשלוש נקודות", () => {
    const text = "מחלקים את החניכים לשלוש קבוצות ומסבירים את החוקים בקצרה. כל קבוצה מקבלת עשר דקות להכין תשובה משותפת ולהציג אותה לאחרים בלי לקרוא מדף.";
    for (const n of [30, 45, 60, 90]) {
      const out = trimTo(text, n);
      assert.ok(out.endsWith("…"), out);
      assert.ok(out.length <= n + 1, `${out.length} > ${n + 1}`);
      const body = out.slice(0, -1);
      assert.ok(text.startsWith(body), "החיתוך חייב להיות תחילת הטקסט");
      assert.ok(/\s/.test(text[body.length] ?? " ") || body.endsWith("."), `נחתך באמצע מילה: ${out}`);
    }
  });
});

describe("140ב. ציון התאמה", () => {
  const row = (over = {}) => ({ title: "גשר מחבלים", kind: "field", age_group: AGE, duration_min: 45, leading_value: "שיתוף פעולה", tags_json: "[]", verified_at: null, ...over });
  const base = { kind: "field", ageGroup: AGE, topic: "", total: 45 };

  it("סוג זהה מוסיף 12", () => {
    assert.equal(scoreExemplar(row(), base) - scoreExemplar(row({ kind: "value" }), base), 12);
  });

  it("קרבה בשכבת הגיל: אותה כיתה 8, כל כיתה רחוקה מורידה 3, ולא יורד מתחת לאפס", () => {
    const at = (age) => scoreExemplar(row({ age_group: age }), { ...base, kind: "none" }) - scoreExemplar(row(), { ...base, kind: "none" });
    assert.equal(at("כיתה ז' - בנים"), 0, "אותה כיתה");
    assert.equal(at("כיתה ח' - מעורב"), -3);
    assert.equal(at("כיתה ט' - מעורב"), -6);
    assert.equal(at("כיתה י' - מעורב"), -8, "תקרת ההפחתה היא 8");
    assert.equal(at("כיתה יב' - מעורב"), -8);
  });

  it("קרבה במשך: זהה 6, וכל 8 דקות הפרש מורידות נקודה", () => {
    const sc = (min) => scoreExemplar(row({ duration_min: min }), { ...base, kind: "none", ageGroup: undefined });
    assert.equal(sc(45), 6);
    assert.equal(sc(53), 5);
    assert.equal(sc(29), 4);
    assert.equal(sc(145), 0, "מרחק גדול לא יורד מתחת לאפס");
  });

  it("מילים משותפות עם הנושא: 3 לכל מילה, עד 9", () => {
    const noTopic = scoreExemplar(row(), base);
    assert.equal(scoreExemplar(row(), { ...base, topic: "גשר" }) - noTopic, 3);
    assert.equal(scoreExemplar(row(), { ...base, topic: "גשר חבלים" }) - noTopic, 6);
    assert.equal(scoreExemplar(row({ title: "גשר חבלים מעל נחל קטן בשטח" }), { ...base, topic: "גשר חבלים מעל נחל קטן בשטח" }) - noTopic, 9, "תקרה של 9");
  });

  it("פעולה שנבדקה בשטח מקבלת בונוס של 2", () => {
    assert.equal(scoreExemplar(row({ verified_at: "2026-01-01T00:00:00.000Z" }), base) - scoreExemplar(row(), base), 2);
  });

  it("התאמת סוג לבדה לא מספיקה כדי לעבור את הסף", () => {
    const farAway = scoreExemplar(row({ age_group: "כיתה יב' - מעורב", duration_min: 140 }), base);
    assert.ok(farAway < MIN_SCORE, `ציון ${farAway}`);
    assert.ok(12 < MIN_SCORE);
  });
});

describe("140ג. בחירת דוגמאות מהמאגר האמיתי", () => {
  it("לכל אחד משבעת הסוגים מוחזרות שתי דוגמאות מאותו סוג, בשכבת הגיל המבוקשת או קרוב אליה", () => {
    for (const kind of Object.keys(KINDS)) {
      const ex = pickExemplars(db, req({ kind }));
      assert.equal(ex.length, MAX_EXEMPLARS, `${kind}: ${ex.length}`);
      for (const e of ex) {
        assert.equal(e.kind, kind);
        assert.equal(e.kindLabel, KINDS[kind].label);
        assert.match(e.ageGroup, /^כיתה /);
        assert.ok(e.durationMin >= 15 && e.durationMin <= 150, `משך ${e.durationMin}`);
      }
      assert.notEqual(ex[0].title, ex[1].title);
    }
  });

  it("כל דוגמה היא חמישה שלבים בסדר הנכון, עם דקות ותוכן", () => {
    for (const e of pickExemplars(db, req())) {
      assert.deepEqual(e.stages.map((s) => s.name), STAGE_NAMES);
      for (const s of e.stages) {
        assert.ok(s.minutes > 0);
        assert.ok(s.content.length >= 20, `${e.title} / ${s.name}`);
      }
    }
  });

  it("התקציב נשמר: התוכן של כל הדוגמאות יחד לא עובר את התקרה, וציוד ובטיחות מקוצרים", () => {
    for (const kind of Object.keys(KINDS)) {
      const ex = pickExemplars(db, req({ kind }));
      const chars = ex.reduce((sum, e) => sum + e.stages.reduce((s, st) => s + st.content.length, 0), 0);
      assert.ok(chars <= EXEMPLAR_CHARS, `${kind}: ${chars}`);
      for (const e of ex) {
        assert.ok(e.equipment.length <= 161, e.equipment.length);
        assert.ok(e.safetyNotes.length <= 241, e.safetyNotes.length);
      }
    }
  });

  it("משפט הסיכום האוטומטי של פעולות הזרע לא נשלח שוב למודל", () => {
    for (const kind of Object.keys(KINDS)) {
      const text = JSON.stringify(pickExemplars(db, req({ kind })));
      assert.ok(!text.includes(MARK), kind);
    }
  });

  it("הבחירה קבועה לאותו נושא ומשתנה בין נושאים", () => {
    assert.deepEqual(pickExemplars(db, req()), pickExemplars(db, req()));
    const firsts = new Set();
    for (const topic of ["שמירה על המים", "כבוד הדדי", "חברות בקבוצה", "מורשת", "לקיחת אחריות", "אומץ", "הקשבה", "נתינה", "סבלנות", "יושרה", "התמדה", "ציון דרך"]) {
      firsts.add(pickExemplars(db, req({ topic }))[0].title);
    }
    assert.ok(firsts.size >= 2, `כל הנושאים קיבלו אותה דוגמה: ${[...firsts]}`);
  });

  it("שם הפעולה לא חוזר לעצמו: נושא שזהה לשם פעולה במאגר, או שם ברשימת ההחרגה", () => {
    const first = pickExemplars(db, req())[0].title;
    const same = pickExemplars(db, req({ topic: first }));
    assert.ok(same.every((e) => e.title !== first));
    const spaced = pickExemplars(db, req({ topic: `  ${first}!! ` }));
    assert.ok(spaced.every((e) => e.title !== first), "סימני פיסוק ורווחים לא משנים");
    const ex = pickExemplars(db, req(), { exclude: [first] });
    assert.ok(ex.every((e) => e.title !== first));
  });

  it("בלי סוג, בלי שכבת גיל ובלי משך אין התאמה מספקת ולכן אין דוגמאות", () => {
    assert.deepEqual(pickExemplars(db, { topic: "נושא כלשהו", methods: [{ name: "משחק תחרות", minutes: 20 }] }), []);
  });

  it("מסד בלי פעולות מוכנות מחזיר רשימה ריקה", () => {
    assert.deepEqual(pickExemplars(openDb(":memory:"), req()), []);
  });

  it("רק פעולות זרע מפורסמות משמשות דוגמה: פעולה של מדריך או פעולה ממתינה לא נבחרות גם כשהן התאמה מושלמת", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    const lib = d.prepare("SELECT stages_json FROM activities WHERE is_seed = 1 LIMIT 1").get();
    const stages = JSON.parse(lib.stages_json);
    const mk = (title, extra) => insertActivity(d, { title, durationMin: 35, author: "בודק", instructor: "בודק", instructorRole: "מדריך", tribe: "שבט מעוז", battalion: "", ageGroup: AGE, groupSize: 20, leadingValue: "אחריות", equipment: "דפים", safetyNotes: "זהירות", conclusionNote: "", activeScouting: false, energeticMode: false, kind: "value", tags: ["אחריות"], methods: METHODS, stages, ...extra });
    mk("שמירה על המים בקיץ: גרסת מדריך", { isSeed: false });
    mk("שמירה על המים בקיץ: ממתינה", { isSeed: true, status: "PENDING" });
    const titles = pickExemplars(d, req()).map((e) => e.title);
    assert.ok(titles.length > 0);
    assert.ok(!titles.some((t) => t.includes("שמירה על המים")), titles.join(" | "));
  });
});

describe("140ד. שילוב הדוגמאות בקלט", () => {
  it("מוסיף exemplars בלי לשנות את הקלט המקורי", () => {
    const input = req();
    const out = withExemplars(db, input);
    assert.ok(out !== input);
    assert.ok(out.exemplars.length >= 1 && out.exemplars.length <= MAX_EXEMPLARS);
    assert.ok(!("exemplars" in input), "הקלט המקורי לא משתנה");
    assert.equal(out.topic, input.topic);
  });

  it("כשיש בסיס מלא מהמאגר (reference) לא מוסיף דוגמאות", () => {
    const input = req();
    assert.equal(withExemplars(db, input, { reference: { title: "טיסה ליפן", parts: "..." } }), input);
  });

  it("בלי התאמה מחזיר את אותו קלט", () => {
    const input = { topic: "נושא כלשהו", methods: METHODS };
    assert.equal(withExemplars(db, input), input);
  });

  it("כשל במסד לא עוצר את היצירה: מחזיר את הקלט ורושם אזהרה", () => {
    const warn = mock.method(console, "warn", () => {});
    try {
      const input = req();
      const broken = { prepare() { throw new Error("boom"); } };
      assert.equal(withExemplars(broken, input), input);
      assert.equal(warn.mock.callCount(), 1);
      assert.match(String(warn.mock.calls[0].arguments[0]), /\[מאגר\].*boom/);
    } finally {
      warn.mock.restore();
    }
  });
});

describe("140ה. הפרומפט החיצוני", () => {
  const input = { topic: "שמירה על המים בקיץ", value: "אחריות", ageGroup: AGE, participants: 20, tribe: "שבט מעוז", battalion: "", instructor: "בודק", role: "מדריך", methods: METHODS, kind: "value" };

  it("בלי דוגמאות הפרומפט נשאר כפי שהיה", () => {
    const p = buildExternalPrompt(input);
    assert.ok(!p.includes("דוגמה לרמת הפירוט"));
    assert.ok(p.includes("מבנה חובה"));
  });

  it("עם דוגמאות מופיעה דוגמה אחת, לפני מבנה החובה, במבנה שמבקשים בתשובה", () => {
    const withEx = withExemplars(db, input);
    const p = buildExternalPrompt(withEx);
    const [first, second] = withEx.exemplars;
    assert.ok(p.includes("דוגמה לרמת הפירוט"));
    assert.ok(p.includes(`כותרת: ${first.title}`));
    assert.ok(!p.includes(second.title), "רק הדוגמה הראשונה נכנסת לפרומפט הידני");
    assert.ok(p.indexOf("דוגמה לרמת הפירוט") < p.indexOf("מבנה חובה"));
    assert.ok(p.includes(`### ${STAGE_NAMES[0]} (${first.stages[0].minutes} דקות)`));
    assert.ok(p.includes(`ציוד: ${first.equipment}`));
    assert.ok(p.includes(`בטיחות: ${first.safetyNotes}`));
    assert.ok(p.length - buildExternalPrompt(input).length < 3500, "הדוגמה לא מנפחת את הפרומפט");
  });

  it("exemplarText: כותרת עם סוג, גיל ומשך, חמישה שלבים, ציוד ובטיחות", () => {
    const e = pickExemplars(db, req())[0];
    const t = exemplarText(e);
    assert.ok(t.startsWith(`כותרת: ${e.title} (${e.kindLabel}, ${e.ageGroup}, ${e.durationMin} דקות)`));
    assert.equal(t.split("\n").filter((l) => l.startsWith("### ")).length, 5);
    assert.ok(t.includes("\nציוד: "));
    assert.ok(t.includes("\nבטיחות: "));
  });
});

// ───────────── הנתיבים: נתב AI מדומה שלוכד מה נשלח למודל ─────────────
const env = await startEnv();
ensureLibrary(env.db);
const { call } = env;
const calls = [];
let failChat = false;
const goodDraft = {
  title: "פעולה לבדיקה",
  leadingValue: "אחריות",
  equipment: "דפים וטושים",
  safetyNotes: "לשמור על מרחק בטוח בין הקבוצות",
  conclusionNote: "מידה ד' ומידה ח'",
  stages: STAGE_NAMES.map((name, i) => ({ name, minutes: 7, layer: ["פתיחה", "משחק", "צופיות", "דיון", "סיכום"][i], content: `תוכן השלב ${name}: מסבירים ועושים יחד. ${i === 4 ? "קושרים למידה ד' ולמידה ח'." : ""}` })),
};
setSharedRouter({
  ready: () => true,
  configured: () => true,
  status: () => [],
  async chat(o) {
    calls.push(o);
    if (failChat) throw new Error("ספק לא זמין");
    return { text: JSON.stringify(goodDraft), provider: "fake" };
  },
});
after(() => {
  setSharedRouter(null);
  env.close();
});

const body = (over = {}) => ({ topic: "שמירה על המים בקיץ", ageGroup: AGE, participants: 20, instructor: "בודק", methods: METHODS, kind: "value", ...over });
const lastPayload = () => JSON.parse(calls.at(-1).user);

describe("140ו. הנתיבים שולחים דוגמאות למודל", () => {
  it("יצירה בנושא חדש: המודל מקבל עד שתי דוגמאות מאותו סוג, וכללי המערכת מסבירים מה לעשות בהן", async () => {
    calls.length = 0;
    const r = await call("POST", "/api/activities/generate", null, body());
    assert.equal(r.status, 201, r.raw.slice(0, 300));
    assert.equal(calls.length, 1);
    const p = lastPayload();
    assert.ok(Array.isArray(p.exemplars) && p.exemplars.length >= 1 && p.exemplars.length <= MAX_EXEMPLARS);
    assert.ok(p.exemplars.every((e) => e.kind === "value" && e.stages.length === 5));
    assert.ok(!("reference" in p));
    assert.ok(calls[0].system.includes("exemplars"), "הוראת המערכת מסבירה את הדוגמאות");
    assert.ok(calls[0].system.includes("אל תעתיק"), "ומזהירה מהעתקת תוכן");
  });

  it("הדוגמאות לא נשמרות בפעולה ולא חוזרות ללקוח", async () => {
    const r = await call("POST", "/api/activities/generate", null, body({ topic: "הכרת הטוב בקבוצה" }));
    assert.equal(r.status, 201);
    assert.equal(r.body.source, "ai");
    assert.ok(!r.raw.includes("exemplars"));
    const again = await call("GET", `/api/activities/${r.body.id}`);
    assert.equal(again.status, 200);
    assert.ok(!again.raw.includes("exemplars"));
    const stored = env.db.prepare("SELECT * FROM activities WHERE id = ?").get(r.body.id);
    assert.ok(!JSON.stringify(stored).includes("exemplars"));
    assert.ok(!stored.stages_json.includes("כותרת:"), "גם לא טקסט של דוגמה");
  });

  it("נושא ששמו כשם פעולה במאגר מקבל בסיס מלא (reference) ולא דוגמאות", async () => {
    calls.length = 0;
    const r = await call("POST", "/api/activities/generate", null, body({ topic: "טיסה ליפן", kind: "peak" }));
    assert.equal(r.status, 201, r.raw.slice(0, 300));
    const p = lastPayload();
    assert.ok(p.reference, "יש בסיס");
    assert.ok(!("exemplars" in p), "ואין דוגמאות");
  });

  it("יצירה מהירה לפי סוג: הדוגמאות באותו סוג", async () => {
    calls.length = 0;
    const r = await call("POST", "/api/activities/quick", null, { topic: "קפיצה למים", kind: "peak", ageGroup: AGE, participants: 20, instructor: "בודק" });
    assert.equal(r.status, 201, r.raw.slice(0, 300));
    const p = lastPayload();
    assert.ok(p.exemplars?.length >= 1, "יש דוגמאות");
    assert.ok(p.exemplars.every((e) => e.kind === "peak"));
    assert.ok(!r.raw.includes("exemplars"));
  });

  it("'פעולה כמו זו': הדוגמאות מאותו סוג, בלי הפעולה שממנה מתחילים", async () => {
    const src = env.db.prepare("SELECT id, title, kind FROM activities WHERE is_seed = 1 AND kind = 'social' ORDER BY id LIMIT 1").get();
    assert.ok(src, "פעולת מקור");
    calls.length = 0;
    const r = await call("POST", `/api/activities/${src.id}/similar`, null, { topic: "לחץ חברתי ברשת" });
    assert.equal(r.status, 201, r.raw.slice(0, 300));
    const p = lastPayload();
    assert.ok(p.exemplars?.length >= 1);
    assert.ok(p.exemplars.every((e) => e.title !== src.title), "הפעולה המקורית לא חוזרת כדוגמה");
    assert.ok(!r.raw.includes("exemplars"));
  });

  it("הפרומפט החיצוני כולל דוגמה", async () => {
    const r = await call("POST", "/api/activities/prompt", null, body());
    assert.equal(r.status, 200, r.raw.slice(0, 300));
    assert.ok(r.body.prompt.includes("דוגמה לרמת הפירוט"));
    assert.ok(r.body.prompt.includes("מבנה חובה"));
  });

  it("כשהמודל נכשל היצירה ממשיכה במחולל המקומי בלי שגיאה", async () => {
    failChat = true;
    const warn = mock.method(console, "warn", () => {});
    try {
      const r = await call("POST", "/api/activities/generate", null, body({ topic: "עבודת צוות בשטח" }));
      assert.equal(r.status, 201, r.raw.slice(0, 300));
      assert.equal(r.body.source, "fallback");
      assert.ok(!r.raw.includes("exemplars"));
    } finally {
      failChat = false;
      warn.mock.restore();
    }
  });
});
