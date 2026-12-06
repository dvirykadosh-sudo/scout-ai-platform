// שלב 150: סורק הבטיחות מזהה סיכון לפי מילה שלמה ולא לפי רצף אותיות.
// כרטיס "בריאות התוכן" הראה שהפעולות שדורגו הכי נמוך נפגעו מאזהרות שווא: "מראש" נתפסה כאש, "חוזרים" כזרים, "מסורת" כמסור,
// "שכולם" כשכול ו"הרצפה" כריצה. כאן בודקים שמילים אמיתיות (ריצה, מדורה, מסור) עדיין נתפסות, שהמילים שרק מכילות אותן לא נתפסות,
// ושהמאגר האמיתי (226 פעולות) מקבל פחות אזהרות שווא בלי לאבד אזהרה אמיתית.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { rowToActivity } = await import("../src/activities.js");
const { RISKS, hw, rx, safetyReview, safetyAddition } = await import("../src/care.js");
const { RISKS_EXT, safetyScan } = await import("../src/lab74.js");
const { qualitySummary } = await import("../src/content-health.js");
const { safetyScan: docScan } = await import("../src/routes-write-v39.js");

const RE = new Map([...RISKS, ...RISKS_EXT].map((r) => [r.id, r.re]));

/** לכל כלל שהוחלף: מילים שחייבות להיתפס (סכנה אמיתית, גם עם אותיות יחס וחיבור), ומילים שאסור שייתפסו. */
const CASES = {
  running: {
    yes: ["רצים", "ורצים", "בריצה", "ריצה", "מרוץ", "מירוץ", "במרדף", "תופסת", "קופצים", "לרוץ", "רצות", "נרוץ"],
    no: ["הרצפה", "ברצפה", "רצפה", "רצוי", "רציתם", "רצינו", "פרצוף", "ברצף", "הרצל", "רציניות"],
  },
  fire: {
    yes: ["מדורה", "המדורה", "מהמדורה", "מדורת", "נרות", "הנרות", "נר", "הנר", "גפרורים", "גפרור", "האש", "באש", "כשהאש", "מהאש", "אש", "הלהבה", "להבה"],
    no: ["מראש", "בראש", "ראש", "שבראש", "מתייאש", "אשר", "אשכול"],
  },
  height: {
    yes: ["מטפסים", "לטפס", "טיפוס", "הגג", "גג", "סולם", "סולמות", "בגובה", "גובה", "עץ", "על עץ", "בעץ"],
    no: ["חוגגים", "נחגג", "תגובה", "ולהתייעץ", "טפסים", "מעץ", "טיפוסי"],
  },
  sharp: {
    yes: ["מסור", "המסור", "במסור", "מסורים", "סכין", "סכינים", "פטיש", "גרזן", "מחט"],
    no: ["מסורת", "המסורת", "למסור", "מסורתי"],
  },
  sensitive: {
    yes: ["שכול", "השכול", "משפחות שכולות", "בריונות", "מוות", "משפחה", "התעללות"],
    no: ["שכולם", "כשכולם", "שכולנו"],
  },
  cold: {
    yes: ["קור", "הקור", "בקור", "מהקור", "גשם", "בגשם", "בוץ", "חורף"],
    no: ["קורה", "קוראים", "קורא", "ביקורת", "למקור", "המקורי", "מקור", "לקורס"],
  },
  online: {
    yes: ["זרים", "אנשים זרים", "לזרים", "אינטרנט", "אפליקציה"],
    no: ["חוזרים", "וחוזרים", "עוזרים", "מפוזרים", "נעזרים"],
  },
  trip: {
    yes: ["בור", "הבור", "בורות", "מדרגות", "סלעים", "שיפוע"],
    no: ["דיבור", "לעבור", "חיבור", "גבורה", "חבורה", "הגיבורים", "עבורנו"],
  },
  animals: {
    yes: ["נחש", "הנחש", "נחשים", "חיות", "החיות", "בעלי חיים", "כלבים", "חתול", "סוסים"],
    no: ["מנחשים", "לנחש", "מנחשת", "מנחש", "הנחיות", "לחיות", "צלוחיות", "נחשף"],
  },
  sun: {
    yes: ["שמש", "השמש", "בשמש", "מהשמש", "קיץ", "צהריים"],
    no: ["משמשים", "שמשחק", "שמשתתף", "שמשאירים"],
  },
  glass: {
    yes: ["מראה", "המראה", "מראות", "זכוכית", "צלחות"],
    no: ["מראה חיצוני"],
  },
  vehicles: {
    yes: ["רכב", "ברכבים", "אופניים", "אוטובוס", "כביש"],
    no: ["מורכב", "מורכבת"],
  },
  chemicals: {
    yes: ["דלק", "בדלק", "בנזין", "זיקוקים"],
    no: ["הדלקה", "מדליקים"],
  },
  exposure: {
    yes: ["סוד", "סודות", "הסוד", "חושפים", "מספרים על עצמם"],
    no: ["מסודרים", "ומסודר"],
  },
};

describe("150.1 מילים שלמות: אמיתיות נתפסות, מילים שמכילות אותן לא", () => {
  for (const [id, { yes, no }] of Object.entries(CASES)) {
    it(`${id}: ${yes.length} מילים אמיתיות נתפסות, ${no.length} מילים מטעות לא`, () => {
      const re = RE.get(id);
      assert.ok(re, `אין כלל ${id}`);
      for (const w of yes) assert.ok(re.test(`החניכים עושים ${w} ביחד`), `לא נתפסה: ${w}`);
      for (const w of no) assert.ok(!re.test(`החניכים עושים ${w} ביחד`), `נתפסה בטעות: ${w}`);
    });
  }

  it("hw: אות עברית צמודה לפני או אחרי המילה פוסלת, ועד שלוש אותיות יחס מותרות", () => {
    const re = new RegExp(hw("אש"));
    assert.ok(re.test("אש") && re.test("האש") && re.test("כשהאש") && re.test("ובאש") && re.test("(אש)"));
    assert.ok(!re.test("מראש") && !re.test("אשר") && !re.test("תאש") && !re.test("ראש"));
    assert.ok(new RegExp(hw("אש", "")).test("אש") && !new RegExp(hw("אש", "")).test("האש"), "בלי אותיות יחס רק המילה עצמה");
    assert.equal(rx("א", "ב").source, "א|ב");
  });

  it("כללים שלא הוחלפו נשארו: מגע, כיסוי עיניים, מים, חושך, יציאה, צילום ואוכל", () => {
    const keep = { contact: "חיבוק", blindfold: "כיסוי עיניים", water: "בריכה", dark: "בחושך", outside: "יוצאים", photos: "מצלמים", food: "אוכלים" };
    for (const [id, w] of Object.entries(keep)) assert.ok(RE.get(id).test(`עושים ${w} כאן`), id);
  });

  it("אין כלל שנתפס בתוך מילה אחרת בארבע המילים שהוצגו כשגיאה בכרטיס בריאות התוכן", () => {
    // "מראש" (אש), "הרצפה" (ריצה), "שכולם" (שכול), "מסורת" (מסור)
    const t = "מראש מכינים את הרצפה כשכולם בוחרים מסורת של השבט";
    for (const id of ["fire", "running", "sensitive", "sharp"]) assert.ok(!RE.get(id).test(t), id);
  });
});

const db = openDb(":memory:");
ensureLibrary(db);
const acts = db.prepare("SELECT * FROM activities ORDER BY id").all().map(rowToActivity);
const byTitle = (t) => acts.find((a) => a.title === t);
const ids = (a) => safetyScan(a).risks.map((r) => r.id);

describe("150.2 המאגר האמיתי: פחות אזהרות שווא, בלי לאבד אזהרה אמיתית", () => {
  it("226 פעולות נבדקות", () => assert.equal(acts.length, 226));

  it("ליל הכוכבים לא מוזהרת על כלים חדים בגלל המילה 'מסורת', והקמת אוהל לא מוזהרת על גובה בגלל 'חוגגים' או הגג", () => {
    assert.ok(!ids(byTitle("ליל הכוכבים")).includes("sharp"));
    assert.ok(!safetyReview(byTitle("סיכום פרויקט")).risks.some((r) => r.id === "height"), "'חוגגים' אינה גג");
  });

  it("סיכום שנה: 'הרצפה' אינה ריצה, ושלוש מילים לסיום: 'שכולם' אינה שכול", () => {
    assert.ok(!safetyReview(byTitle("סיכום שנה: מה עברנו")).risks.some((r) => r.id === "running"));
    assert.ok(!safetyReview(byTitle("שלוש מילים לסיום")).risks.some((r) => r.id === "sensitive"));
  });

  it("אזהרה אמיתית נשארת: פעולות עם מדורה, נרות וגפרורים עדיין מסומנות באש", () => {
    const text = (a) => [...a.stages.map((s) => s.content), a.equipment || ""].join(" ").split(/[^א-ת]+/);
    let checked = 0;
    for (const a of acts) {
      const words = new Set(text(a));
      if (["מדורה", "המדורה", "נרות", "הנרות", "גפרורים", "הלהבה"].some((w) => words.has(w))) {
        checked += 1;
        assert.ok(safetyReview(a).risks.some((r) => r.id === "fire"), `${a.title}: אש חסרה`);
      }
      if (["רצים", "ריצה", "בריצה", "במרדף", "תופסת", "מירוץ"].some((w) => words.has(w))) {
        assert.ok(safetyReview(a).risks.some((r) => r.id === "running"), `${a.title}: ריצה חסרה`);
      }
    }
    assert.ok(checked >= 10, `נבדקו רק ${checked} פעולות עם אש`);
  });

  it("סריקה מורחבת: לפני 395 זיהויים בכל המאגר, עכשיו פחות מ-250, ורמת 'גבוה' ירדה מ-22 לפחות מ-12", () => {
    const scans = acts.map(safetyScan);
    const total = scans.reduce((s, x) => s + x.risks.length, 0);
    assert.ok(total < 250, `${total}`);
    assert.ok(scans.filter((x) => x.level === "high").length < 12);
    assert.ok(scans.filter((x) => x.level === "ok").length > 120, "רוב המאגר בלי אזהרה פתוחה");
  });

  it("בריאות התוכן: הציון הממוצע לפחות 70, ופעולות 'דורשת עבודה' לא יותר מ-5 (היו 8)", () => {
    const s = qualitySummary(acts);
    assert.ok(s.average >= 70, `${s.average}`);
    assert.ok(s.grades.find((g) => g.label === "דורשת עבודה").count <= 5);
    const safety = s.dimensions.find((d) => d.key === "safety");
    assert.ok(safety.average >= 65, `בטיחות ${safety.average}`);
  });

  it("הצעת הטקסט להערות הבטיחות לא מוסיפה הנחיות על סכנות שאין", () => {
    const a = byTitle("ליל הכוכבים");
    assert.ok(!/כלים חדים/.test(safetyAddition(a)));
    assert.ok(!/כלים חדים/.test(safetyScan(a).addition));
  });
});

describe("150.3 עורך הכתיבה משתמש באותו סורק", () => {
  const doc = (text) => ({ meta: {}, blocks: [{ kind: "text", title: "פתיחה", text }] });

  it("טקסט עם 'מראש', 'מסורת' ו'שכולם' לא מזהיר", () => {
    const r = docScan(doc("מכינים מראש את הציוד, ושכולם מכירים את המסורת של השבט."));
    assert.deepEqual(r.risks.map((x) => x.id), []);
  });

  it("טקסט עם מדורה, ריצה ומסור מזהיר על שלושתם", () => {
    const r = docScan(doc("סביב המדורה רצים במעגל, ואחד המדריכים חותך עם המסור."));
    for (const id of ["fire", "running", "sharp"]) assert.ok(r.risks.some((x) => x.id === id), id);
  });
});

describe("150.4 'מה חדש': הטקסט למשתמשים אמיתי, והגרסאות הישנות מקופלות", () => {
  const src = read("frontend/src/components/WriteFinal.tsx");
  const item = (id) => new RegExp(`id: "${id}", text: "([^"]+)"`).exec(src)?.[1] ?? assert.fail(`אין פריט ${id}`);

  it("הפריט על האזהרות מונה מילים שבאמת כבר לא מפעילות אזהרה, ומילים שנשארו באמת מפעילות", () => {
    const t = item("safety150");
    const dropped = { מראש: "fire", מסורת: "sharp", חוזרים: "online", הרצפה: "running" };
    for (const [w, id] of Object.entries(dropped)) {
      assert.ok(t.includes(w), w);
      assert.ok(!RE.get(id).test(`עושים ${w} ביחד`), `${w} עדיין מפעילה ${id}`);
    }
    for (const [w, id] of Object.entries({ מדורה: "fire", נרות: "fire", ריצה: "running", מסור: "sharp" })) {
      assert.ok(t.includes(w), w);
      assert.ok(RE.get(id).test(`עושים ${w} ביחד`), `${w} כבר לא מפעילה ${id}`);
    }
  });

  it("שתי הגרסאות האחרונות פתוחות והישנות בתוך details עם הכותרת בתוך summary", () => {
    assert.match(src, /export const OPEN_VERSIONS = 2;/);
    assert.match(src, /<details key=\{r\.v\} className="card whats-old">\s*<summary>\s*<h2 id=\{`wn-\$\{r\.v\}`\}/);
    assert.match(read("frontend/src/app/globals.css"), /\.whats-old summary \{[^}]*min-height: 44px/);
  });

  it("הגרסאות המקופלות נשענות על חץ הפתיחה הכללי של האתר, בלי חץ נוסף שמכפיל אותו ומזיז את הכותרת", () => {
    assert.match(read("frontend/src/styles/upgrade127.css"), /details > summary::before \{ content: "◂"/);
    assert.doesNotMatch(read("frontend/src/app/globals.css"), /\.whats-old[^{]*::(before|after)/);
  });
});

describe("150.5 כלי הסריקה לא נתקע על עמוד אחד", () => {
  const tool = read("e2e/e2e-round-bq.mjs");

  it("לכל עמוד שעון עצר: עמוד שלא סיים נחתך ונרשם כשגיאה עם הפעולה האחרונה, והסריקה ממשיכה", () => {
    assert.match(tool, /const HARD = BUDGET \+ Number\(process\.env\.SWEEP_HARD_EXTRA_MS \|\| 150_000\)/);
    assert.match(tool, /Promise\.race\(\[work, hung\]\)/);
    assert.match(tool, /errors\.add\(`sweep \$\{where\}: העמוד לא סיים תוך/);
    assert.match(tool, /lastAct\.set\(where, /);
  });

  it("אחרי כל עמוד נדפסת שורת התקדמות, כי התוצאות המלאות מודפסות רק בסוף הריצה", () => {
    assert.match(tool, /console\.log\(`עמוד \$\{where\}: \$\{r\} מצבים/);
  });

  it("ההקשר נסגר גם כשהדפדפן לא מגיב: סגירה עם הגבלת זמן", () => {
    assert.match(tool, /Promise\.race\(\[c\.close\(\)\.catch\(\(\) => \{\}\), new Promise\(\(r\) => setTimeout\(r, 15_000\)\)\]\)/);
  });
});

describe("150.6 ממצאי הביקורת הסופית: ציר הזמן, חלונות שגוללים וכלי הסריקה", () => {
  it("רשימת ההערות על ציר הזמן אינה מקבלת בעצמה את התפקיד status (אחרת הפריטים בה אינם פריטי רשימה). התפקיד על עוטף", () => {
    const src = read("frontend/src/components/Lab74.tsx");
    assert.match(src, /<div role="status">\s*<ul className="tl-warn">/);
    assert.doesNotMatch(src, /<ul className="tl-warn" role="status"/);
  });

  it("הערת הסיום הקצר אומרת 'דקה אחת' ולא '1 דקות'", async () => {
    const T = await import("../../frontend/src/lib/lab74.ts");
    const five = (mins) => mins.map((minutes, i) => ({ name: `שלב ${i + 1}`, minutes }));
    const text = (mins) => T.timelineCheck(five(mins), 50).warnings.find((w) => w.id === "short-closing")?.text;
    assert.match(text([5, 15, 15, 14, 1]), /^הסיום קצר \(דקה אחת\)\./);
    assert.match(text([5, 15, 15, 13, 2]), /^הסיום קצר \(2 דקות\)\./);
    assert.equal(T.minutesLabel(1), "דקה אחת");
    assert.equal(T.minutesLabel(0), "0 דקות");
    assert.equal(T.minutesLabel(45), "45 דקות");
  });

  it("חלון שהתוכן שלו גולל מקבל מיקוד מקלדת ושם מכותרת החלון, ורק כשהוא גולל", () => {
    const src = read("frontend/src/components/ui.tsx");
    assert.match(src, /setScrolls\(el\.scrollHeight > el\.clientHeight \+ 1\)/);
    assert.match(src, /\{\.\.\.\(scrolls \? \{ tabIndex: 0, role: "region", "aria-labelledby": titleId \} : \{\}\)\}/);
  });

  it("כלי הסריקה לא לוחץ על 'פרסום כתבנית שבט' (חלון אישור שמפרסם לכל מדריכי השבט), ולא חוסם כפתורים רגילים", () => {
    const m = read("e2e/e2e-round-bq.mjs").match(/export const DENY = \/(.+)\/(\w*);/);
    assert.ok(m, "DENY מוגדר");
    const deny = new RegExp(m[1], m[2]);
    assert.ok(deny.test("פרסום כתבנית שבט"));
    for (const good of ["שתף", "הסיפור שלי", "תצוגת ערימה", "קריאה נוחה"]) assert.ok(!deny.test(good), `${good} חייב להיבדק`);
  });

  it("כלי הסריקה מדפיס את הסבר axe לכל ממצא (למה גודל המטרה נכשל, למשל), לא רק את שם הכלל", () => {
    const tool = read("e2e/e2e-round-bq.mjs");
    assert.match(tool, /msg: \(n\.any\.concat\(n\.all\)\[0\]\?\.message/);
    assert.match(tool, /\$\{f\.msg \? "\\n {6}" \+ f\.msg : ""\}/);
  });

  it("הודעת שגיאה (טוסט) לא מקבלת רקע כהה קבוע: בערכת נושא בהירה הטקסט הכהה נעלם עליו (ניגודיות 1.1)", () => {
    const css = read("frontend/src/app/globals.css");
    const block = css.match(/\.toast-error \{[^}]*\}/)[0];
    assert.ok(!/#3a0f27/i.test(block), "אין רקע קבוע");
    assert.match(block, /background: color-mix\(in srgb, var\(--danger\) 16%, var\(--panel\)\)/);
  });

  it("כרטיסי 'תצוגת כרטיסים' גבוהים כמו הצד הארוך שלהם ואינם גוללים בפנים (גלילה בתוך כפתור לא נגישה במקלדת)", () => {
    const css = read("frontend/src/app/globals.css");
    const face = css.match(/\.flip-face \{[^}]*\}/)[0];
    assert.ok(!/overflow:\s*auto/.test(face) && !/position:\s*absolute/.test(face), "אין גלילה פנימית ואין מיקום מוחלט");
    assert.match(face, /grid-area: 1 \/ 1/);
    assert.match(css.match(/\.flip-card \{[^}]*\}/)[0], /display: grid/);
  });
});
