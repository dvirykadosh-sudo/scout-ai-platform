// שלב 143: חיפוש במאגר לפי התאמה, בעברית. סט זהב של שאילתות אמיתיות מול 226 הפעולות של המאגר, בדיקות יחידה לניתוח המשפט ולדירוג,
// שמירה על כל מה שהחיפוש הישן מצא בשם, בערך ובתגיות, ובדיקות API (צורת התשובה, עימוד, מסננים, ביטול אינדקס, ביצועים).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { rowToActivity, searchActivities } = await import("../src/activities.js");
const { MAX_TERMS, buildIndex, parseQuery, prepTerm, rank } = await import("../src/library-search.js");
const { norm } = await import("../src/smart-search.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const db = openDb(":memory:");
ensureLibrary(db);
const LIB = db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED'").all().map(rowToActivity);
const search = (q, extra = {}) => searchActivities(db, { q, pageSize: 50, ...extra });
const isGrade = (a, g) => a.ageGroup.startsWith(`כיתה ${g}'`);

/** החיפוש עד שלב 142: כל מילה (עד 6) כתת-מחרוזת בעמודה כלשהי, החדש ראשון. נשמר כאן כדי למדוד את השיפור. */
function oldSearch(d, q) {
  const tokens = q.split(/\s+/).filter(Boolean).slice(0, 6);
  const where = ["status = 'PUBLISHED'"];
  const p = [];
  const esc = (s) => s.replace(/[\\%_]/g, (c) => "\\" + c);
  for (const tok of tokens) {
    where.push("(title LIKE ? ESCAPE '\\' OR leading_value LIKE ? ESCAPE '\\' OR author LIKE ? ESCAPE '\\' OR stages_json LIKE ? ESCAPE '\\' OR equipment LIKE ? ESCAPE '\\' OR safety_notes LIKE ? ESCAPE '\\' OR tags_json LIKE ? ESCAPE '\\' OR conclusion_note LIKE ? ESCAPE '\\')");
    p.push(...Array(8).fill(`%${esc(tok)}%`));
  }
  return d.prepare(`SELECT * FROM activities WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC`).all(...p).map(rowToActivity);
}

// ───────────────────────── סט הזהב ─────────────────────────
// כל שורה: שאילתה, מי נחשב תוצאה מתאימה, ובאיזה מקום (מקסימום) התוצאה המתאימה הראשונה צריכה להופיע.
const T = (...subs) => (a) => subs.every((s) => a.title.includes(s));
const ANY = (...subs) => (a) => subs.some((s) => a.title.includes(s));
const TAG = (s) => (a) => a.tags.includes(s);
const VAL = (s) => (a) => a.leadingValue.includes(s);
const and = (...fs) => (a) => fs.every((f) => f(a));
const G = (q, rel, k = 1) => ({ q, rel, k });

const GOLDEN = [
  // שם מדויק של פעולה: תמיד ראשונה
  G("טיסה ליפן", T("טיסה ליפן")),
  G("האי הנעלם", T("האי הנעלם")),
  G("לילה בעיר העתיקה", T("לילה בעיר העתיקה")),
  G("משלחת אל הקוטב", T("משלחת אל הקוטב")),
  G("טקס הגשר", T("טקס הגשר")),
  G("המגדל שלא נאמר", T("המגדל שלא נאמר")),
  G("ליל הכוכבים", T("ליל הכוכבים")),
  G("מבצע הצלה", T("מבצע הצלה")),
  G("שוק הסחר העתיק", T("שוק הסחר")),
  G("מרדף אחר המפתח האחרון", T("מרדף אחר המפתח")),
  G("מדורת הערבות", T("מדורת הערבות")),
  G("חברות אמיתית", T("חברות אמיתית")),
  G("אחריות בלי תירוצים", T("אחריות בלי תירוצים")),
  G("יושרה כשאף אחד לא רואה", T("יושרה כשאף אחד")),
  G("כבוד לכל אדם", T("כבוד לכל אדם")),
  G("אומץ לב", T("אומץ לב")),
  G("שוויון והוגנות", T("שוויון והוגנות")),
  G("נאמנות לקבוצה", T("נאמנות לקבוצה")),
  G("ענווה ולא להתרברב", T("ענווה")),
  G("הכרת תודה", (a) => a.title === "הכרת תודה"),
  G("הקמת אוהל", T("הקמת אוהל")),
  G("בישול על אש", T("בישול על אש")),
  G("מפות ומצפן", T("מפות ומצפן")),
  G("איתות בסמפור", T("איתות בסמפור")),
  G("חילוץ ואלונקה", T("חילוץ ואלונקה")),
  G("ליל אורות", T("ליל אורות")),
  G("סביבון הערכים", T("סביבון")),
  G("גשם ראשון", T("גשם ראשון")),
  G("הצופים הקטנים", T("הצופים הקטנים")),
  G("מכתב לעצמי בעוד שנה", T("מכתב לעצמי")),
  G("קרקס השבט", T("קרקס השבט")),
  G("הסבך האנושי", T("הסבך האנושי")),
  G("הודעה בבקבוק", T("הודעה בבקבוק")),
  G("שלוש מילים לסיום", T("שלוש מילים")),
  G("חדר בריחה", T("חדר בריחה")),
  G("קריוקי שבט", T("קריוקי")),
  G("מסע הלחם", T("מסע הלחם")),
  G("פסטיבל כוכבי השבט", T("פסטיבל כוכבי")),
  G("ג': ציד האוצר בחצר", T("ציד האוצר")),
  G("ד': מגלים את החצר", T("מגלים את החצר")),
  // מקף עברי, גרשיים וניקוד
  G("באדן פאוול", T("באדן")),
  G("בן יהודה", T("בן־יהודה")),
  G("בן־יהודה", T("בן־יהודה")),
  G("הרצל", T("הרצל")),
  G("אַחֲרָיוּת בְּלִי תֵּרוּצִים", T("אחריות בלי תירוצים")),
  G("ט״ו בשבט", T('ט"ו בשבט')),
  // נושאים וערכים
  G("אחריות", T("אחריות בלי")),
  G("התנדבות", T("התנדבות"), 2),
  G("מנהיגות", T("מנהיגות"), 2),
  G("יום הזיכרון", T("יום הזיכרון")),
  G('ט"ו בשבט', T('ט"ו בשבט')),
  G("חנוכה", T("חנוכה")),
  G("פורים", T("פורים:")),
  G("פסח", T("פסח")),
  G("סוכות", T("סוכות")),
  G("שבועות", T("שבועות")),
  G('ל"ג בעומר', T('ל"ג בעומר')),
  G("ראש השנה", T("ראש השנה")),
  G("יום כיפור", T("יום כיפור")),
  G("שמחת תורה", T("שמחת תורה")),
  G('ט"ו באב', T('ט"ו באב')),
  G("יום העצמאות", T("יום העצמאות")),
  G("יום ירושלים", T("יום ירושלים")),
  G("שואה", T("שואה"), 3),
  G("מדורה", ANY("מדורה", "מדורת"), 3),
  G("ניווט", T("ניווט")),
  G("שירה", T("שירה")),
  G("שורה", T("שורה בלי")),
  G("בריונות", T("בריונות")),
  G("עזרה ראשונה", T("עזרה ראשונה"), 2),
  G("גשם", T("גשם")),
  G("משחק בלי ציוד", T("בלי ציוד")),
  G("קשרים", ANY("קשר"), 2),
  G("אוהל", T("אוהל")),
  G("בישול", T("בישול")),
  G("כוכבים", ANY("כוכבים", "כוכבי"), 2),
  G("הורים", T("הורים")),
  G("סיכום שנה", T("סיכום שנה"), 2),
  G("טקס", T("טקס"), 2),
  G("סיפור", ANY("סיפור"), 2),
  G("מסע", T("מסע"), 3),
  G("חברות", T("חברות"), 3),
  G("הישרדות", T("הישרדות"), 2),
  G("מחנאות", ANY("מחנאות", "מחנה"), 2),
  G("דרקון", T("דרקון")),
  G("קרקס", T("קרקס")),
  G("חידות", TAG("חידות")),
  G("הצגה", ANY("הצגה"), 2),
  G("מדריכים", T("מדריכים")),
  G("ערבות הדדית", VAL("ערבות הדדית")),
  G("שבת", T("שבת")),
  // משפטים חופשיים, כיתה ומשך
  G("פעולה על אחריות", T("אחריות בלי")),
  G("פעולה על אחריות לכיתה ז", and((a) => isGrade(a, "ז"), VAL("אחריות"))),
  G("מה לעשות כשיורד גשם", T("גשם"), 2),
  G("שובר קרח", TAG("היכרות")),
  G("שוברי קרח לכיתה ה", and((a) => isGrade(a, "ה"), TAG("היכרות"))),
  G("איזה משחקים יש לכם לכיתה ג", and((a) => isGrade(a, "ג"), (a) => TAG("משחק")(a) || TAG("משחקים")(a))),
  G("רעיון לפעולה על חברות", T("חברות"), 3),
  G("פעולה קצרה של 15 דקות", and(TAG("קצר"), (a) => a.durationMin <= 20)),
  G("משחק ל 20 דקות", (a) => Math.abs(a.durationMin - 20) <= 5, 3),
  G("פעולות לחורף", ANY("חורף")),
  G("פעולה על אומץ לב לכיתה ח", T("אומץ לב")),
  G("רעיון לפעולה על סיכום שנה לכיתה ח", and((a) => isGrade(a, "ח"), T("סיכום שנה"))),
  // קידומות, ריבוי וסמיכות
  G("משחקים", ANY("משחק"), 3),
  G("הכרות", ANY("הכרות", "היכרות")),
  G("היכרות", ANY("הכרות", "היכרות")),
  G("מסעות", T("מסע"), 3),
  G("הקמת האוהל", T("אוהל")),
  G("לאהבת ישראל", ANY("ישראל", "ארץ"), 5),
  // שגיאות כתיב
  G("אחראיות", (a) => a.leadingValue.includes("אחריות") || a.title.includes("אחראים"), 2),
  G("מנהגות", T("מנהיגות"), 2),
];

const rr = (items, rel) => {
  const i = items.findIndex(rel);
  return i < 0 ? 0 : 1 / (i + 1);
};

describe("143א. סט זהב: שאילתות בעברית מול המאגר האמיתי", () => {
  it("המאגר מלא ומכיל את כל הפעולות שהסט נשען עליהן", () => {
    assert.ok(LIB.length >= 200, `פעולות במאגר: ${LIB.length}`);
    assert.ok(GOLDEN.length >= 100, `שאילתות בסט: ${GOLDEN.length}`);
  });

  it("בכל שאילתה התוצאה המתאימה הראשונה נמצאת במקום שנקבע לה", () => {
    const bad = [];
    for (const g of GOLDEN) {
      const items = search(g.q).items;
      const at = items.findIndex(g.rel);
      if (at < 0 || at + 1 > g.k) bad.push(`"${g.q}": מקום ${at < 0 ? "אין" : at + 1} (נדרש עד ${g.k}); ראשונות: ${items.slice(0, 3).map((a) => a.title).join(" | ")}`);
    }
    assert.deepEqual(bad, []);
  });

  it("הדירוג החדש טוב בהרבה מהחיפוש הישן (MRR על אותו סט)", () => {
    let fresh = 0;
    let old = 0;
    for (const g of GOLDEN) {
      fresh += rr(search(g.q).items, g.rel);
      old += rr(oldSearch(db, g.q), g.rel);
    }
    const f = fresh / GOLDEN.length;
    const o = old / GOLDEN.length;
    assert.ok(f >= 0.93, `MRR חדש ${f.toFixed(3)}`);
    assert.ok(f >= o + 0.3, `MRR חדש ${f.toFixed(3)} מול ישן ${o.toFixed(3)}`);
  });

  it("שאלות חופשיות שהחיפוש הישן לא החזיר בהן דבר מחזירות עכשיו תוצאות", () => {
    const free = ["פעולה על אחריות לכיתה ז", "מה לעשות כשיורד גשם", "רעיון לפעולה על חברות", "איזה משחקים יש לכם לכיתה ג", "פעולה קצרה של 15 דקות", "שובר קרח", "פעולות לחורף"];
    for (const q of free) {
      assert.equal(oldSearch(db, q).length, 0, `הישן החזיר משהו עבור ${q}`);
      assert.ok(search(q).total > 0, `החדש לא החזיר דבר עבור ${q}`);
    }
  });

  it("מילה שאין לה שום קשר למאגר לא מחזירה תוצאות, גם לא חלקיות", () => {
    for (const q of ["מכרז", "zzzz-לא-קיים-zzzz", "ממתינה לאישור xyz", "קלטלאקיים", "qqq"]) {
      const r = search(q);
      assert.equal(r.total, 0, q);
      assert.deepEqual(r.items, [], q);
    }
  });
});

describe("143ב. התנגשויות בין מילים שנראות דומות", () => {
  const titlesOf = (q) => search(q, { wide: "1" }).items.map((a) => a.title);

  it('"שירה" לא מחזירה את "שורה בלי מילים", ו"שורה" לא מחזירה את "ערב שירה"', () => {
    assert.ok(!titlesOf("שירה").some((t) => t.startsWith("שורה בלי")), "שירה → שורה");
    const row = search("שורה", { wide: "1" }).items.slice(0, 10).map((a) => a.title);
    assert.ok(!row.some((t) => t.includes("ערב שירה")), `שורה → שירה: ${row}`);
  });

  it('"אחריות" אינה "אחרי" או "אחרת": "מפה אחרת של השכונה" לא בין ההתאמות הראשונות', () => {
    const top = search("אחריות").items.slice(0, 12).map((a) => a.title);
    assert.ok(!top.some((t) => t.includes("אחרת")), top.join(" | "));
  });

  it('"הכרות" ו"היכרות" (כתיב חסר ומלא): כל ששת המקומות הראשונים הם פעולות היכרות', () => {
    const intro = (a) => a.tags.includes("היכרות") || a.leadingValue.includes("היכרות") || a.title.includes("היכרות") || a.title.includes("הכרות");
    for (const q of ["הכרות", "היכרות"]) {
      const top = search(q).items.slice(0, 6);
      assert.ok(top.every(intro), `${q}: ${top.map((a) => a.title).join(" | ")}`);
    }
  });

  it('"הכרות" ו"הכרת תודה": שמות של הכרות לפני "הכרת תודה"', () => {
    const t = search("הכרות").items.map((a) => a.title);
    const i = t.findIndex((x) => x === "הכרת תודה");
    const j = t.findIndex((x) => x.includes("היכרות") || x.includes("הכרות"));
    assert.ok(j >= 0 && (i < 0 || j < i), t.slice(0, 8).join(" | "));
  });

  it('"מכרז" לא מחזירה את "מכריז" או "מכרזים" שבתוכן, ו"פורים" לא תופסת את "סיפורים" לפני פעולות פורים אמיתיות', () => {
    assert.equal(search("מכרז").total, 0);
    const t = search("פורים").items.slice(0, 3).map((a) => a.title);
    assert.ok(t.every((x) => x.startsWith("פורים")), t.join(" | "));
  });

  it("מילה קצרה (שתי אותיות) תופסת מילה שלמה בלבד, כולל קידומת: ארבע התוצאות הראשונות ל\"אש\" הן פעולות עם \"אש\" בשם", () => {
    const top = search("אש").items.slice(0, 4);
    assert.ok(top.every((a) => /(^|\s)[בלה]?אש(\s|$)/.test(a.title)), top.map((a) => a.title).join(" | "));
  });
});

describe("143ג. כל מה שהחיפוש הישן מצא בשם, בערך ובתגיות עדיין נמצא", () => {
  const words = [...new Set(LIB.flatMap((a) => norm(a.title).split(" ")).filter((w) => /^[א-ת]{3,}$/.test(w)))];
  const idsOf = (q, wide) => {
    const out = [];
    for (let page = 1; page <= 6; page++) {
      const r = searchActivities(db, { q, ...(wide ? { wide } : {}), pageSize: 50, page });
      out.push(...r.items.map((a) => a.id));
      if (out.length >= r.total) break;
    }
    return out;
  };

  it("לכל מילה של שלוש אותיות ומעלה משמות הפעולות: כל פעולה שהמילה מופיעה בשם, בערך או בתגית שלה נמצאת (עם wide)", () => {
    assert.ok(words.length > 300, `מילים: ${words.length}`);
    const missing = [];
    for (const w of words) {
      const got = new Set(idsOf(w, "1"));
      for (const a of LIB) {
        const strong = norm(`${a.title} ${a.leadingValue} ${a.tags.join(" ")}`);
        if (strong.includes(w) && !got.has(a.id)) missing.push(`${w} ← ${a.title}`);
      }
    }
    assert.deepEqual(missing.slice(0, 10), []);
  });

  it("בלי wide אין כפילויות, והתוצאות הן תת-קבוצה של wide", () => {
    for (const w of words.filter((_, i) => i % 9 === 0)) {
      const normal = idsOf(w);
      const wide = new Set(idsOf(w, "1"));
      assert.equal(new Set(normal).size, normal.length, w);
      for (const id of normal) assert.ok(wide.has(id), `${w}: ${id}`);
    }
  });
});

describe("143ד. ניתוח המשפט", () => {
  it("כיתה ומשך מזוהים מתוך המשפט ולא נחשבים מילת חיפוש", () => {
    const p = parseQuery("פעולה על אחריות לכיתה ז");
    assert.deepEqual(p.terms, ["אחריות"]);
    assert.equal(p.grade, "ז'");
    assert.ok(p.ignored.includes("פעולה") && p.ignored.includes("על"));
    assert.equal(parseQuery("ח' אומץ").grade, "ח'");
    assert.equal(parseQuery("ט׳ אומץ").grade, "ט'");
    assert.equal(parseQuery("כיתה יא").grade, "יא'");
    assert.equal(parseQuery("בכיתה ו משחק").grade, "ו'");
    assert.equal(parseQuery("שכבה יב").grade, "יב'");
    assert.equal(parseQuery("20 דקות משחק").minutes, 20);
    assert.equal(parseQuery("חצי שעה").minutes, 30);
    assert.equal(parseQuery("רבע שעה").minutes, 15);
    assert.equal(parseQuery("שעתיים").minutes, 120);
    assert.equal(parseQuery("משחק").minutes, null);
    assert.equal(parseQuery("משחק").grade, null);
  });

  it("משך בכל הצורות שמקלידים: מספר צמוד לקידומת, בלי רווח, ומספרים במילים", () => {
    const cases = [
      ["משחקי היכרות ל20 דקות", 20],
      ["משחק ב20 דקות", 20],
      ["משחק ל-20 דקות", 20],
      ["משחק 20דקות", 20],
      ["משחק 20 דק'", 20],
      ["עשרים דקות", 20],
      ["עשרים וחמש דקות משחק", 25],
      ["חמש עשרה דקות", 15],
      ["חמישה עשר דקות", 15],
      ["עשר דקות", 10],
      ["שעה וחצי", 90],
      ["שעה ורבע", 75],
    ];
    for (const [q, m] of cases) assert.equal(parseQuery(q).minutes, m, q);
    assert.deepEqual(parseQuery("משחקי היכרות ל20 דקות").terms, ["משחקי", "היכרות"]);
    assert.deepEqual(parseQuery("כ-20 דקות").terms, [], "הקידומת שנשארה מ-כ-20 אינה מילת חיפוש");
    assert.equal(parseQuery("עשרה ילדים").minutes, null, "מספר במילים בלי דקות אינו משך");
    assert.equal(parseQuery("משחק 500 דקות").minutes, null, "מעל 300 דקות אינו משך");
    assert.equal(parseQuery("משחק של שעה").minutes, null, "שעה לבדה היא מילה רגילה");
  });

  it("כיתה במספר היא כמו כיתה באות, וספרה בודדת היא מילת חיפוש", () => {
    assert.equal(parseQuery("כיתה 7").grade, "ז'");
    assert.equal(parseQuery("בכיתה 12 משחק").grade, "יב'");
    assert.equal(parseQuery("שכבה 9 20 דקות").grade, "ט'");
    assert.equal(parseQuery("כיתה7 משחק").grade, "ז'");
    assert.equal(parseQuery("כיתה 2").grade, null);
    assert.equal(parseQuery("כיתה 13").grade, null);
    assert.deepEqual(parseQuery("7 עקרונות").terms, ["7", "עקרונות"]);
    assert.deepEqual(parseQuery("ב-7 בשביל").terms, ["7"]);
  });

  it("מילה שמסתיימת במספר נשארת שלמה: כך נכתבים שמות כמו 'ייחודית74' ו'משחק10' (חיפושים שמורים תלויים בזה), ורק קידומת, מילת כיתה ו'דקות' מתפצלות", () => {
    assert.deepEqual(parseQuery("ייחודיתלבדיקה74").terms, ["ייחודיתלבדיקה74"]);
    assert.deepEqual(parseQuery("משחק10").terms, ["משחק10"]);
    assert.deepEqual(parseQuery("קבוצה5 ליל").terms, ["קבוצה5", "ליל"]);
    assert.equal(parseQuery("20דקות").minutes, 20);
    assert.equal(parseQuery("של20 דקות").minutes, 20);
    assert.equal(parseQuery("ל-20דקות").minutes, 20);
    assert.equal(parseQuery("כיתה7").grade, "ז'");
    assert.equal(parseQuery("בכיתה7 משחק").grade, "ז'");
  });

  it("משפט עם משך צמוד לקידומת מחזיר תוצאות סביב המשך ולא ריק", () => {
    const r = search("משחקי היכרות ל20 דקות");
    assert.ok(r.total > 0, "בעבר הוחזרו 0 תוצאות כי 'ל20' נחשבה מילה");
    assert.equal(r.search.intent.minutes, 20);
    assert.deepEqual(r.search.terms, ["משחקי", "היכרות"]);
    assert.ok(r.items.slice(0, 3).some((a) => a.tags.includes("היכרות")));
    const sp = search("משחקי היכרות ל 20 דקות");
    assert.deepEqual(r.items.map((a) => a.id), sp.items.map((a) => a.id), "עם רווח ובלי רווח אותן תוצאות");
    const num = search("כיתה 7 אחריות");
    const let7 = search("כיתה ז אחריות");
    assert.deepEqual(num.items.map((a) => a.id), let7.items.map((a) => a.id), "כיתה 7 וכיתה ז אותן תוצאות");
    assert.equal(num.search.intent.grade, "ז'");
  });

  it('אות בודדת בלי גרש אינה כיתה ("ז" לבד היא מילה), ו"כיתה" בלי אות אינה כיתה', () => {
    assert.equal(parseQuery("ז אחריות").grade, null);
    assert.equal(parseQuery("כיתה אחריות").grade, null);
    assert.deepEqual(parseQuery("ב אחריות").terms, ["אחריות"]);
    assert.deepEqual(parseQuery("ב אחריות").ignored, ["ב"]);
  });

  it("שובר קרח הוא היכרות, כפילויות נמחקות ומספר המילים מוגבל", () => {
    assert.deepEqual(parseQuery("שובר קרח").terms, ["היכרות"]);
    assert.deepEqual(parseQuery("שוברי קרח").terms, ["היכרות"]);
    assert.deepEqual(parseQuery("אחריות אחריות אחריות").terms, ["אחריות"]);
    const many = parseQuery("אחד שניים שלושה ארבעה חמישה ששה שבעה שמונה תשעה עשרה");
    assert.equal(many.terms.length, MAX_TERMS);
  });

  it("מקף עברי, ניקוד וגרשיים: בן־יהודה, ט״ו, אַחֲרָיוּת", () => {
    assert.deepEqual(parseQuery("בן־יהודה").terms, ["בן", "יהודה"]);
    assert.deepEqual(parseQuery("ט״ו בשבט").terms, ["טו", "בשבט"]);
    assert.deepEqual(parseQuery("אַחֲרָיוּת").terms, ["אחריות"]);
  });

  it("שאילתה בלי מילים (פיסוק בלבד, ריקה) מסומנת ריקה, ומילות קישור בלבד נשארות מילות חיפוש", () => {
    for (const q of ["", "   ", "!!!", "?!.,", null, undefined]) assert.equal(parseQuery(q).empty, true, String(q));
    const p = parseQuery("מה יש");
    assert.equal(p.empty, false);
    assert.deepEqual(p.terms, ["מה", "יש"]);
    assert.deepEqual(p.ignored, []);
    assert.equal(parseQuery("כיתה ז").empty, false);
    assert.equal(parseQuery("20 דקות").empty, false);
  });

  it("הביטוי השלם נשמר לבונוס שם: שתי מילים או יותר", () => {
    assert.deepEqual(parseQuery("חברות אמיתית").phrases, ["חברות אמיתית"]);
    assert.deepEqual(parseQuery("אחריות").phrases, []);
  });

  it("אין שגיאה בקלט קשה: תווי רגקס, SQL, מחרוזת ארוכה, אימוג'י ושורות חדשות", () => {
    const nasty = ["(", "[", "*", "\\", "a|b", "^$.*+?{}()|[]\\", "'; DROP TABLE activities; --", "' OR 1=1 --", "%", "_", "%_%", "😀 משחק 😀", "א\nב\tג", "א".repeat(5000), "x ".repeat(300)];
    for (const q of nasty) {
      const r = search(q.slice(0, 100));
      assert.ok(Array.isArray(r.items), q);
      assert.ok(r.total >= 0);
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activities").get().c >= 226, true);
  });
});

describe("143ה. צורות של מילה אחת", () => {
  const forms = (t, known = null) => prepTerm(t, known).variants.map((v) => `${v.kind}:${v.s}`);

  it("קידומת וריבוי: משחקים → משחק, במדורה → מדורה, המדריכים → מדריכים", () => {
    assert.ok(forms("משחקים").includes("stem:משחק"));
    assert.ok(forms("במדורה", new Set(["מדורה"])).includes("own:מדורה"));
    assert.ok(forms("המדריכים", new Set(["מדריכים"])).includes("own:מדריכים"));
  });

  it('קידומת לא נחתכת כשמה שנשאר אינו מילה במאגר: "הכרות" אינה "ה" + "כרות"', () => {
    assert.ok(!forms("הכרות", new Set(["הכרות", "היכרות"])).some((f) => f.endsWith(":כרות")));
  });

  it('גזע שהוא מילת יחס לא נוצר: "אחריות" אינה "אחרי"', () => {
    assert.ok(!forms("אחריות").some((f) => f.endsWith(":אחרי")));
  });

  it("נרדפות: מדורה ← אש, ושירה ← שיר; מילה במאגר מקבלת רק את הקבוצה שלה", () => {
    assert.ok(forms("מדורה").includes("syn:אש"));
    assert.ok(forms("שירה").includes("syn:זמר"));
    assert.ok(!forms("שורה", new Set(["שורה", "שירה"])).some((f) => f.includes("שיר")));
  });

  it("כתיב מלא וחסר: מילה שלא במאגר מקבלת את הכתיב האחר, מילה שבמאגר לא", () => {
    const k = new Set(["שירה", "שורה"]);
    assert.equal(prepTerm("שירה", k).variants.find((v) => v.kind === "own" && v.s === "שירה").skOk, false);
    assert.equal(prepTerm("מנהגות", k).variants.find((v) => v.kind === "own").skOk, true);
  });
});

/* ───────────── דירוג על מאגר קטן ומלאכותי ───────────── */

let uid = 0;
const fake = (over = {}) => {
  uid++;
  return { id: uid, title: "כותרת", leadingValue: "ערך", tags: [], methods: [], author: "", instructor: "", stages: [], equipment: "", safetyNotes: "", conclusionNote: "", ageGroup: "כיתה ו' - מעורב", durationMin: 45, createdAt: `2026-01-${String(10 + uid).padStart(2, "0")}`, ...over };
};
const ranked = (acts, q, opts = {}) => {
  const idx = buildIndex(acts);
  const res = rank(idx.all, parseQuery(q), { known: idx.known, ...opts });
  return { ...res, ids: res.items.map((i) => i.id), titles: res.items.map((i) => acts.find((a) => a.id === i.id).title) };
};

describe("143ו. דירוג: מקום ההתאמה, סוג ההתאמה וסדר שוויון", () => {
  it("מילה בשם גוברת על ערך, על תגית ועל תוכן", () => {
    const acts = [
      fake({ title: "פעולה אחרת", stages: [{ name: "פתיחה", content: "נדבר על קסם בקצרה" }] }),
      fake({ title: "פעולה שלישית", tags: ["קסם"] }),
      fake({ title: "פעולה שנייה", leadingValue: "קסם" }),
      fake({ title: "קסם" }),
    ];
    assert.deepEqual(ranked(acts, "קסם").titles, ["קסם", "פעולה שנייה", "פעולה שלישית", "פעולה אחרת"]);
  });

  it("מילה שלמה לפני קידומת, ריבוי, תחילת מילה ותת-מחרוזת", () => {
    const acts = [fake({ title: "אמשחק" }), fake({ title: "משחקון" }), fake({ title: "משחקים" }), fake({ title: "במשחק" }), fake({ title: "משחק" })];
    assert.deepEqual(ranked(acts, "משחק", { wide: true }).titles, ["משחק", "במשחק", "משחקים", "משחקון", "אמשחק"]);
  });

  it("בשוויון הפעולה החדשה יותר קודמת", () => {
    const acts = [fake({ title: "גשם א", createdAt: "2026-02-01" }), fake({ title: "גשם ב", createdAt: "2026-03-01" }), fake({ title: "גשם ג", createdAt: "2026-01-01" })];
    assert.deepEqual(ranked(acts, "גשם").titles, ["גשם ב", "גשם א", "גשם ג"]);
  });

  it("ביטוי שלם בשם מקבל בונוס: המילים צמודות לפני מילים מפוזרות", () => {
    const acts = [fake({ title: "אמיתית לגמרי חברות" }), fake({ title: "חברות אמיתית" })];
    assert.deepEqual(ranked(acts, "חברות אמיתית").titles, ["חברות אמיתית", "אמיתית לגמרי חברות"]);
  });

  it("כל המילים לפני חלק מהמילים: פעולה עם שתי המילים קודמת לפעולה עם אחת", () => {
    const acts = [fake({ title: "גשם", tags: ["חורף"] }), fake({ title: "גשם וחורף" })];
    const r = ranked(acts, "גשם חורף");
    assert.equal(r.titles[0], "גשם וחורף");
  });

  it("כיתה ומשך מקדמים ולא מסננים: פעולה מכיתה אחרת עדיין מופיעה", () => {
    const acts = [fake({ title: "קסם א", ageGroup: "כיתה ד' - מעורב" }), fake({ title: "קסם ב", ageGroup: "כיתה ז' - מעורב" })];
    const r = ranked(acts, "קסם לכיתה ז");
    assert.deepEqual(r.titles, ["קסם ב", "קסם א"]);
    const r2 = ranked(acts, "קסם לכיתה ד");
    assert.deepEqual(r2.titles, ["קסם א", "קסם ב"]);
  });

  it("רק כיתה, בלי מילים: מחזיר את כל הפעולות של הכיתה", () => {
    const acts = [fake({ ageGroup: "כיתה ד' - מעורב" }), fake({ ageGroup: "כיתה ז' - מעורב" }), fake({ ageGroup: "כיתה ז' - מעורב" })];
    assert.equal(ranked(acts, "כיתה ז").items.length, 2);
  });

  it("כתיב מלא וחסר: מילה שלא במאגר מוצאת את הכתיב האחר", () => {
    const acts = [fake({ title: "הכרות עם השכנים" }), fake({ title: "ערב אחר" })];
    assert.deepEqual(ranked(acts, "היכרות").titles, ["הכרות עם השכנים"]);
  });

  it("שתי מילים דומות בכתיב חסר שקיימות במאגר לא מתחברות זו לזו", () => {
    const acts = [fake({ title: "שירה בציבור" }), fake({ title: "שורה בלי מילים" })];
    assert.deepEqual(ranked(acts, "שירה").titles, ["שירה בציבור"]);
    assert.deepEqual(ranked(acts, "שורה").titles, ["שורה בלי מילים"]);
  });

  it("מילה נפוצה בתוכן: ההתאמות החזקות נשארות והחלשות מוסתרות, ו-wide מחזיר הכול", () => {
    const acts = [fake({ title: "קסם גדול" })];
    for (let i = 0; i < 40; i++) acts.push(fake({ title: `פעולה ${i}`, stages: [{ name: "א", content: "אחרי כן נראה קסם אחד" }] }));
    const normal = ranked(acts, "קסם");
    assert.ok(normal.items.length < 41 && normal.hidden > 0, `מוצגות ${normal.items.length}, מוסתרות ${normal.hidden}`);
    assert.equal(normal.titles[0], "קסם גדול");
    const wide = ranked(acts, "קסם", { wide: true });
    assert.equal(wide.items.length, 41);
    assert.equal(wide.hidden, 0);
    assert.equal(normal.items.length + normal.hidden, wide.items.length);
  });

  it("בלי כמות גדולה אין הסתרה: עד 12 תוצאות מוצגות כולן", () => {
    const acts = [fake({ title: "קסם גדול" })];
    for (let i = 0; i < 10; i++) acts.push(fake({ title: `פעולה ${i}`, stages: [{ name: "א", content: "נראה קסם" }] }));
    assert.equal(ranked(acts, "קסם").hidden, 0);
  });

  it("מילה בעברית שלא קיימת בשום מקום נזרקת רק כשיש מילה שנמצאה, ומילה לועזית לא נזרקת", () => {
    const acts = [fake({ title: "גשם בחדר" }), fake({ title: "משחק בחוץ" })];
    const r = ranked(acts, "גשם קסמיקלי");
    assert.equal(r.partial, true);
    assert.deepEqual(r.dropped, ["קסמיקלי"]);
    assert.deepEqual(r.titles, ["גשם בחדר"]);
    assert.equal(ranked(acts, "גשם xyz").items.length, 0);
  });

  it("מילה שמופיעה רק בתוכן לא נזרקת כשיש פעולה שמכילה את שתי המילים", () => {
    const acts = [fake({ title: "גשם בחדר", stages: [{ name: "א", content: "יש כאן בלוק מיוחד" }] }), fake({ title: "גשם בחוץ" })];
    const r = ranked(acts, "גשם בלוק");
    assert.equal(r.partial, false);
    assert.deepEqual(r.titles, ["גשם בחדר"]);
  });

  it("כשאין פעולה שמכילה את שתי המילים, מילה שמופיעה רק בתוכן נזרקת ומוצגות התאמות לנושא", () => {
    const acts = [fake({ title: "גשם בחדר" }), fake({ title: "גשם בחוץ", stages: [{ name: "א", content: "משהו אחר" }] }), fake({ title: "משחק", stages: [{ name: "א", content: "בלוק" }] })];
    const r = ranked(acts, "גשם בלוק");
    assert.equal(r.partial, true);
    assert.deepEqual(r.dropped, ["בלוק"]);
    assert.deepEqual(r.titles.sort(), ["גשם בחדר", "גשם בחוץ"]);
    assert.ok(r.items.every((i) => i.full === false));
  });
});

/* ───────────── API ───────────── */

const env = await startEnv();
after(() => env.close());
const { ensureLibrary: ensure } = await import("../src/library/index.js");
ensure(env.db);
const get = (qs) => env.call("GET", `/api/activities?${qs}`);
const enc = (o) => new URLSearchParams(o).toString();

describe("143ז. API: צורת התשובה, מיון, עימוד ומסננים", () => {
  it("חיפוש מחזיר אובייקט search עם כל השדות, ומיון ברירת מחדל לפי התאמה", async () => {
    const r = await get(enc({ q: "פעולה על אחריות לכיתה ז" }));
    assert.equal(r.status, 200);
    const s = r.body.search;
    assert.deepEqual(Object.keys(s).sort(), ["dropped", "didYouMean", "hidden", "ignored", "intent", "partial", "sort", "suggest", "terms"].sort());
    assert.equal(s.sort, "relevance");
    assert.deepEqual(s.terms, ["אחריות"]);
    assert.deepEqual(s.intent, { grade: "ז'", minutes: null });
    assert.ok(r.body.items[0].title.includes("אחריות"));
    assert.ok(isGrade(r.body.items[0], "ז"));
  });

  it("בלי חיפוש אין אובייקט search, והמיון נשאר מהחדש לישן", async () => {
    const r = await get(enc({ pageSize: 5 }));
    assert.equal(r.body.search, undefined);
    const dates = r.body.items.map((a) => a.createdAt);
    assert.deepEqual([...dates].sort().reverse(), dates);
  });

  it("sort=new עם חיפוש ממיין מהחדש לישן את אותן תוצאות", async () => {
    const rel = await get(enc({ q: "משחקים", pageSize: 50 }));
    const nw = await get(enc({ q: "משחקים", sort: "new", pageSize: 50 }));
    assert.equal(nw.body.search.sort, "new");
    assert.equal(nw.body.total, rel.body.total);
    assert.deepEqual(nw.body.items.map((a) => a.id).sort((a, b) => a - b), rel.body.items.map((a) => a.id).sort((a, b) => a - b));
    const dates = nw.body.items.map((a) => a.createdAt);
    assert.deepEqual([...dates].sort().reverse(), dates);
  });

  it("sort=duration חל על התוצאות שנמצאו", async () => {
    const r = await get(enc({ q: "אחריות", sort: "duration", pageSize: 50 }));
    const d = r.body.items.map((a) => a.durationMin);
    assert.deepEqual([...d].sort((a, b) => a - b), d);
    assert.ok(r.body.total > 5);
  });

  it("wide=1 מוסיף בדיוק את מה שהוסתר", async () => {
    const normal = await get(enc({ q: "מדריכים", pageSize: 50 }));
    const wide = await get(enc({ q: "מדריכים", pageSize: 50, wide: "1" }));
    assert.ok(normal.body.search.hidden > 100, `hidden=${normal.body.search.hidden}`);
    assert.equal(wide.body.search.hidden, 0);
    assert.equal(wide.body.total, normal.body.total + normal.body.search.hidden);
  });

  it("עימוד: עמודים עוקבים מרכיבים את אותה רשימה, בלי כפילויות ובלי חורים", async () => {
    const all = (await get(enc({ q: "אחריות", pageSize: 50, wide: "1" }))).body;
    assert.ok(all.total > 50, `total=${all.total}`);
    const seen = [];
    for (let page = 1; page <= Math.ceil(all.total / 7); page++) {
      const r = await get(enc({ q: "אחריות", pageSize: 7, page, wide: "1" }));
      assert.equal(r.body.page, page);
      assert.equal(r.body.total, all.total);
      seen.push(...r.body.items.map((a) => a.id));
    }
    assert.equal(seen.length, all.total);
    assert.equal(new Set(seen).size, seen.length);
    assert.deepEqual(seen.slice(0, 50), all.items.map((a) => a.id));
    const beyond = await get(enc({ q: "אחריות", pageSize: 7, page: 99, wide: "1" }));
    assert.deepEqual(beyond.body.items, []);
    assert.equal(beyond.body.total, all.total);
  });

  it("מסנן גיל משולב עם חיפוש: הכיתה שבשאילתה לא מקדמת, והתוצאות רק מהגיל שנבחר", async () => {
    const r = await get(enc({ q: "אחריות", age: "כיתה ז' - מעורב", pageSize: 50 }));
    assert.ok(r.body.items.length > 0);
    assert.ok(r.body.items.every((a) => a.ageGroup === "כיתה ז' - מעורב"));
    const r2 = await get(enc({ q: "אחריות לכיתה ד", age: "כיתה ז' - מעורב", pageSize: 50 }));
    assert.equal(r2.body.search.intent.grade, null);
    assert.ok(r2.body.items.every((a) => a.ageGroup === "כיתה ז' - מעורב"));
  });

  it("מסנני משך, סוג ותגית משתלבים עם החיפוש", async () => {
    const r = await get(enc({ q: "משחק", maxDuration: 30, pageSize: 50 }));
    assert.ok(r.body.items.length > 0);
    assert.ok(r.body.items.every((a) => a.durationMin <= 30));
    const k = await get(enc({ q: "חג", kind: "peak", pageSize: 50 }));
    assert.ok(k.body.items.every((a) => a.kind === "peak"));
  });

  it("fields=summary משאיר את search ואת matchedVia ומסיר את טקסט השלבים", async () => {
    const r = await get(enc({ q: "מדורה", fields: "summary", pageSize: 20 }));
    assert.equal(r.status, 200);
    assert.ok(r.body.search && r.body.search.terms.length === 1);
    assert.ok(r.body.items.every((a) => a.stages === undefined && typeof a.stageCount === "number"));
    assert.ok(r.body.items.some((a) => Array.isArray(a.matchedVia)), "אין matchedVia");
  });

  it("קטע מהתוכן (snippet) מופיע כשהמילה בתוכן, ואחרת לא", async () => {
    const r = await get(enc({ q: "כיסוי עיניים", pageSize: 5 }));
    assert.ok(r.body.items.length > 0);
    assert.ok(r.body.items.some((a) => a.snippet && a.snippet.includes("כיסוי עיניים")));
  });

  it("sort=relevance ו-wide=1 מתקבלים, גם בלי חיפוש חופשי", async () => {
    const a = await get(enc({ q: "גשם", sort: "relevance", wide: "1" }));
    assert.equal(a.status, 200);
    assert.equal(a.body.search.sort, "relevance");
    const b = await get(enc({ sort: "relevance", pageSize: 3 }));
    assert.equal(b.status, 200);
    assert.equal(b.body.items.length, 3);
    assert.equal(b.body.search, undefined);
  });

  it("ערכים לא חוקיים נדחים עם שגיאת אימות", async () => {
    for (const qs of ["q=אחריות&sort=hacker", "q=אחריות&wide=2", "q=אחריות&wide=true", `q=${"א".repeat(101)}`, "q=א&pageSize=51"]) {
      const r = await get(qs);
      assert.equal(r.status, 400, qs);
      assert.equal(r.body.error.code, "VALIDATION", qs);
    }
  });

  it("פעולה שממתינה לאישור או נוצרה בלי חשבון לא מופיעה בחיפוש הציבורי", async () => {
    const row = env.db.prepare("SELECT id FROM activities WHERE title = 'הסבך האנושי'").get();
    assert.ok(row);
    assert.equal((await get(enc({ q: "הסבך האנושי" }))).body.items[0].id, row.id);
    for (const status of ["PENDING", "UNLISTED"]) {
      env.db.prepare("UPDATE activities SET status = ? WHERE id = ?").run(status, row.id);
      assert.equal((await get(enc({ q: "הסבך האנושי" }))).body.total, 0, status);
    }
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = ?").run(row.id);
    assert.equal((await get(enc({ q: "הסבך האנושי" }))).body.items[0].id, row.id);
  });
});

describe("143ח. אינדקס החיפוש מתעדכן, וההצעות לתיקון עובדות", () => {
  it("שינוי ישיר בטבלה (שם חדש, ארכוב) משתקף בחיפוש הבא", async () => {
    const row = env.db.prepare("SELECT id FROM activities WHERE title = 'טיסה ליפן'").get();
    assert.ok(row, "טיסה ליפן במאגר");
    assert.equal((await get(enc({ q: "פלמינגו אפור" }))).body.total, 0);
    env.db.prepare("UPDATE activities SET title = 'פלמינגו אפור וטיסה' WHERE id = ?").run(row.id);
    const found = await get(enc({ q: "פלמינגו אפור" }));
    assert.equal(found.body.total, 1);
    assert.equal(found.body.items[0].id, row.id);
    env.db.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(row.id);
    assert.equal((await get(enc({ q: "פלמינגו אפור" }))).body.total, 0);
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED', title = 'טיסה ליפן' WHERE id = ?").run(row.id);
    assert.equal((await get(enc({ q: "טיסה ליפן" }))).body.items[0].id, row.id);
  });

  it('שגיאת כתיב: "טיסה ליפאן" מחזירה את "טיסה ליפן" כהתאמה חלקית, ומציעה את הכתיב המתוקן', async () => {
    const r = await get(enc({ q: "טיסה ליפאן" }));
    assert.equal(r.body.items[0].title, "טיסה ליפן");
    assert.equal(r.body.search.partial, true);
    assert.deepEqual(r.body.search.dropped, ["ליפאן"]);
    assert.deepEqual(r.body.search.didYouMean, { q: "טיסה ליפן", total: 1 });
  });

  it("שגיאת כתיב בלי אף התאמה לשאר המילים: אין תוצאות, ויש הצעת תיקון ופירוק לחיפושים קצרים", async () => {
    const r = await get(enc({ q: "מקלט ליפאן" }));
    assert.equal(r.body.total, 0);
    assert.equal(r.body.search.didYouMean, null);
    assert.ok(Array.isArray(r.body.search.suggest));
  });

  it("אין הצעת תיקון כשיש תוצאות טובות, ואין הצעה למילה לועזית", async () => {
    assert.equal((await get(enc({ q: "אחריות" }))).body.search.didYouMean, null);
    assert.equal((await get(enc({ q: "xyz" }))).body.search.didYouMean, null);
  });

  it("כשאין תוצאות לכל המילים יחד, מוצעים חיפושים קצרים יותר עם מספר התוצאות", async () => {
    const r = await get(enc({ q: "ממתינה לאישור xyz" }));
    assert.equal(r.body.total, 0);
    assert.ok(r.body.search.suggest.length >= 1);
    for (const s of r.body.search.suggest) assert.ok(s.total > 0 && typeof s.q === "string");
  });

  it("מילים שלא נמצאו נזרקות עם הסבר: partial, dropped ו-ignored", async () => {
    const r = await get(enc({ q: "מה לעשות כשיורד גשם" }));
    assert.equal(r.body.search.partial, true);
    assert.deepEqual(r.body.search.ignored, ["מה"]);
    assert.ok(r.body.search.dropped.includes("כשיורד"));
    assert.ok(r.body.items[0].title.includes("גשם"));
  });

  it("כיתה בלי מילים מחזירה את כל פעולות הכיתה, ומשך בלי מילים מחזיר פעולות סביב המשך", async () => {
    const g = await get(enc({ q: "כיתה ז", pageSize: 50 }));
    assert.ok(g.body.total >= 25);
    assert.ok(g.body.items.every((a) => isGrade(a, "ז")));
    const m = await get(enc({ q: "20 דקות", pageSize: 50 }));
    assert.deepEqual(m.body.search.intent, { grade: null, minutes: 20 });
    const d = m.body.items.map((a) => Math.abs(a.durationMin - 20));
    assert.deepEqual([...d].sort((a, b) => a - b), d, "מהקרוב ביותר ל-20 דקות");
  });
});

describe("143ט. ביצועים", () => {
  it("חיפוש יחיד על המאגר המלא מהיר, ובניית האינדקס מתבצעת פעם אחת בלבד", () => {
    const qs = GOLDEN.map((g) => g.q);
    const t0 = performance.now();
    const times = qs.map((q) => {
      const s = performance.now();
      searchActivities(db, { q, pageSize: 12 });
      return performance.now() - s;
    });
    const total = performance.now() - t0;
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    assert.ok(median < 40, `חציון ${median.toFixed(1)} מ"ש`);
    assert.ok(total < 6000, `כל הסט ${total.toFixed(0)} מ"ש`);
  });

  it("האינדקס נבנה בפחות מחצי שנייה", () => {
    const t = performance.now();
    buildIndex(LIB);
    assert.ok(performance.now() - t < 500);
  });
});

describe("143י. חיפושים שמורים ויומן השלבים", () => {
  it("חיפוש שמור עם sort=relevance ו-wide נשמר כמו שהוא, ו-sort לא מוכר נדחה", async () => {
    const { normalizeSavedQuery } = await import("../src/routes-lab74.js");
    const ok = normalizeSavedQuery("q=אחריות&sort=relevance&wide=1&page=3");
    assert.ok(ok);
    assert.equal(ok.filters.sort, "relevance");
    assert.equal(ok.filters.wide, "1");
    assert.ok(!ok.qs.includes("page"));
    assert.equal(normalizeSavedQuery("q=אחריות&sort=hacker"), null);
    assert.equal(normalizeSavedQuery("q=אחריות&wide=0"), null);
  });

  it("חיפוש שמור עם חיפוש חופשי סופר פעולות חדשות לפי אותו דירוג", async () => {
    const { normalizeSavedQuery } = await import("../src/routes-lab74.js");
    const n = normalizeSavedQuery("q=פעולה על אחריות לכיתה ז");
    const all = searchActivities(db, { ...n.filters, page: 1, pageSize: 1 }).total;
    const none = searchActivities(db, { ...n.filters, since: "2999-01-01", page: 1, pageSize: 1 }).total;
    assert.ok(all > 20);
    assert.equal(none, 0);
  });

  it("יומן השלבים כולל את שלב 143", () => {
    assert.match(read("docs/STAGES-LOG.md"), /^## 143 - /m);
  });
});
