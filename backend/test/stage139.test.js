// שלב 139: בדיקת איות בעברית לפעולות המוכנות (tools/spell) ותיקוני איות לפעולות שכבר קיימות במאגר.
import assert from "node:assert/strict";
import fs from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { TEXT_FIXES, applyTextFixes } = await import("../src/library/fixes.js");
const { SEED_ACTIVITIES } = await import("../src/seed.js");
const spell = await import("../../tools/spell/spell.mjs");
const { startEnv } = await import("./helpers/cal76-env.js");

const ALL = [...SEED_ACTIVITIES, ...LIBRARY, ...EXTRA];
const STATIC = await spell.staticTexts();
const textOf = (a) => [...a.stages.map((s) => s.content), a.equipment, a.safetyNotes].join("\n");

describe("שלב 139: פירוק טקסט למילים", () => {
  const { tokenize } = spell;

  it("רק מילים בעברית: בלי אותיות לטיניות ומספרים, ועם הפרדה במקף עברי", () => {
    assert.deepEqual(tokenize("שלום, world 123 עולם"), ["שלום", "עולם"]);
    assert.deepEqual(tokenize("באדן־פאוול ב-1907"), ["באדן", "פאוול"]);
  });

  it("תוויות שכבה וקיצורים עם גרש (ג', יא', דק') ואותיות בודדות אינן מילים", () => {
    assert.deepEqual(tokenize("ג': מסע (8 דק')"), ["מסע"]);
    assert.deepEqual(tokenize("יא' וגם ד' ו-א"), ["וגם"]);
  });

  it("מרכאה סוגרת נחתכת, ומרכאה פותחת אחרי תחילית נחתכת עם התחילית", () => {
    assert.deepEqual(tokenize("בין 'מסכים' ל'לא מסכים'"), ["בין", "מסכים", "לא", "מסכים"]);
    assert.deepEqual(tokenize("ל'מצרים' ו'מסכים'"), ["מצרים", "מסכים"]);
  });

  it("גרש וגרשיים בתוך מילה נשארים (מנכ\"ל, ג'אגלינג), גם בצורת הגרש העברית", () => {
    assert.deepEqual(tokenize("מנכ\"ל ג'אגלינג"), ['מנכ"ל', "ג'אגלינג"]);
    assert.deepEqual(tokenize("מנכ״ל ג׳אגלינג"), ['מנכ"ל', "ג'אגלינג"]);
  });
});

describe("שלב 139: בדיקת מילה מול מילון (מילון קטן לבדיקה, בלי תלות בהתקנה)", () => {
  // כמו קובצי hunspell של Hspell: בלי כללי סיומות, ועם דגלי תחיליות. a מתיר ה ו-ו, b מתיר רק ו.
  const aff = ["SET UTF-8", "PFX a N 2", "PFX a 0 ה [^ו]", "PFX a 0 ו .", "PFX b N 1", "PFX b 0 ו ."].join("\n");
  const dic = ["4", "בית/a", "ילד/b", "שולחן", "ווילון/a"].join("\n");
  const dict = spell.parseDictionary(aff, dic);
  const check = spell.makeChecker(dict, spell.parseAllow("# הערה\nפיוניריה  # שם מונח\n\nט״ו\n"));

  it("מילה במילון תקינה, וגם עם תחילית שהדגל שלה מתיר", () => {
    assert.ok(check.correct("בית"));
    assert.ok(check.correct("הבית"));
    assert.ok(check.correct("ובית"));
    assert.ok(check.correct("וילד"));
    assert.ok(check.correct("שולחן"));
  });

  it("תחילית שהדגל לא מתיר, או שהתנאי שלה לא מתקיים, נדחית", () => {
    assert.ok(!check.correct("הילד"), "לילד הדגל b מתיר רק ו");
    assert.ok(!check.correct("הווילון"), "ה לפני ו דורש כתיב אחר");
    assert.ok(!check.correct("שולחנות"));
    assert.ok(!check.correct("בתים"));
  });

  it("רשימת המותרות מקבלת גם עד שלוש תחיליות, אבל לא אותיות שאינן תחילית", () => {
    assert.ok(check.correct("פיוניריה"));
    assert.ok(check.correct("לפיוניריה"));
    assert.ok(check.correct("והפיוניריה"));
    assert.ok(check.correct('בט"ו'));
    assert.ok(!check.correct("אפיוניריה"));
    assert.ok(!check.correct("פיונירה"));
  });

  it("קריאת הרשימה מדלגת על הערות ושורות ריקות ומאחדת גרשיים", () => {
    assert.deepEqual(spell.parseAllow("# א\nבבב  # ב\n\n  גגג  \nט״ו\n"), ["בבב", "גגג", 'ט"ו']);
  });

  it("הדיווח מציג מילה לא מוכרת עם כמות ומקום, ומילים תקינות לא מדווחות", () => {
    const acts = [{ title: "בית", stages: [{ content: "בית ובית ילדדד" }], safetyNotes: "שולחן", equipment: "", leadingValue: "בית", tags: [], methods: [] }];
    const r = spell.checkActivities(acts, check);
    assert.deepEqual(r.unknown, [{ word: "ילדדד", count: 1, where: ["בית › שלב 1"] }]);
    assert.ok(r.tokens >= 5);
  });
});

const REAL = spell.dictionaryInstalled();
describe("שלב 139: כל הטקסטים במאגר מול המילון האמיתי של Hspell", { skip: REAL ? false : "המילון לא מותקן (npm run spell:setup)" }, () => {
  const checker = REAL ? spell.loadChecker() : null;

  it("המילון תופס את שגיאות הכתיב שנמצאו בשלב 139 ומקבל את התיקון שלהן", () => {
    for (const bad of ["שיילך", "להשבוע", "שהתנחש", "הלעגה", "פתילייות", "נייטרליים", "זכרון"]) assert.ok(!checker.correct(bad), `${bad} צריכה להיתפס`);
    for (const good of ["שילך", "לשבוע", "שניחש", "לעג", "פתיליות", "ניטרליים", "זיכרון", "שגרה", "והמוזיאון", "לפיוניריה"]) assert.ok(checker.correct(good), `${good} צריכה להתקבל`);
  });

  it("בכל הפעולות (כולל פעולות הדוגמה הראשונות) ובטקסטים הקבועים של המערכת אין מילה שלא במילון ולא ברשימת המותרות", () => {
    assert.ok(STATIC.length > 100, "הטקסטים הקבועים נאספו");
    const r = spell.checkActivities(ALL, checker, STATIC);
    assert.ok(r.tokens > 30000, `נבדקו ${r.tokens} מילים`);
    assert.deepEqual(r.unknown, [], r.unknown.map((u) => `${u.word} (${u.where[0]})`).join(", "));
  });

  it("רשימת המותרות נקייה: בלי כפילויות, בלי אותיות לטיניות ובלי מילה שהמילון כבר מכיר", () => {
    const allow = spell.parseAllow(fs.readFileSync(spell.ALLOW_FILE, "utf8"));
    assert.ok(allow.length >= 20);
    assert.equal(new Set(allow).size, allow.length, "יש כפילות");
    for (const w of allow) {
      assert.ok(!/[A-Za-z]/.test(w), `${w}: אותיות לטיניות`);
      assert.ok(!checker.inDictionary(w), `${w}: המילון כבר מכיר, מוציאים מהרשימה`);
    }
  });
});

describe("שלב 139: תיקוני איות לפעולות קיימות (library/fixes.js)", () => {
  const byTitle = (t) => ALL.find((a) => a.title === t);

  it("כל תיקון מתייחס לפעולה קיימת, והקוד כבר מכיל את הנוסח המתוקן ולא את הישן", () => {
    assert.ok(TEXT_FIXES.length >= 12);
    for (const { title, from, to } of TEXT_FIXES) {
      const a = byTitle(title);
      assert.ok(a, `אין פעולה בשם ${title}`);
      assert.ok(!textOf(a).includes(from), `${title}: הנוסח הישן עדיין בקוד (${from})`);
      assert.ok(textOf(a).includes(to), `${title}: הנוסח המתוקן חסר בקוד (${to})`);
      assert.notEqual(from, to);
    }
  });

  it("שמות השיטות הם מפתחות קבועים: אף תיקון לא נוגע בהם", () => {
    for (const { from } of TEXT_FIXES) assert.ok(!/משחק הדמיי?ה/.test(from), from);
  });
});

const env = await startEnv();
ensureLibrary(env.db);
after(() => env.close());

describe("שלב 139: התיקונים מוחלים על מאגר חי", () => {
  const rowOf = (title, seed = 1) => env.db.prepare("SELECT * FROM activities WHERE title = ? AND is_seed = ?").get(title, seed);
  const plant = (title, from, to) => {
    const r = rowOf(title);
    const stages = JSON.parse(r.stages_json);
    for (const s of stages) s.content = s.content.split(to).join(from);
    env.db.prepare("UPDATE activities SET stages_json = ?, equipment = ?, safety_notes = ? WHERE id = ?").run(JSON.stringify(stages), r.equipment.split(to).join(from), r.safety_notes.split(to).join(from), r.id);
    return r.id;
  };
  const stored = (title) => {
    const r = rowOf(title);
    return JSON.parse(r.stages_json).map((s) => s.content).join("\n") + "\n" + r.equipment + "\n" + r.safety_notes;
  };

  it("במאגר חדש אין מה לתקן: הפעולות נכנסות עם הנוסח המתוקן", () => {
    assert.equal(applyTextFixes(env.db), 0);
  });

  it("פעולה ישנה עם שגיאת כתיב מתוקנת, גם בשלבים וגם בציוד ובבטיחות, ולא נוגעים בשאר הטקסט", () => {
    const fixes = [
      ["יושרה כשאף אחד לא רואה", "שיילך איתו", "שילך איתו"],
      ["יא': ארוחת שבט בשטח", "גזיות או פתילייות", "גזיות או פתיליות"],
      ["שבועות: רות ונעמי", "שיבולות נייר", "שיבולי נייר"],
    ];
    const before = Object.fromEntries(fixes.map(([t]) => [t, stored(t)]));
    for (const [t, from, to] of fixes) plant(t, from, to);
    for (const [t, from] of fixes) assert.ok(stored(t).includes(from), `${t}: ההשתלה נכשלה`);
    assert.equal(applyTextFixes(env.db), 3);
    for (const [t, from, to] of fixes) {
      assert.ok(!stored(t).includes(from), `${t}: הישן נשאר`);
      assert.equal(stored(t), before[t], `${t}: אחרי התיקון הטקסט חוזר בדיוק למקור`);
      assert.ok(stored(t).includes(to));
    }
    assert.equal(applyTextFixes(env.db), 0, "הרצה שנייה לא משנה כלום");
  });

  it("ensureLibrary מחיל את התיקונים באתחול, והפעולה המתוקנת מוצגת ב-API", async () => {
    const id = plant("חריצות והתמדה", "יעד קטן להשבוע", "יעד קטן לשבוע");
    assert.ok(stored("חריצות והתמדה").includes("להשבוע"));
    assert.equal(ensureLibrary(env.db), 0, "לא נוספו פעולות");
    assert.ok(!stored("חריצות והתמדה").includes("להשבוע"));
    const r = await env.call("GET", `/api/activities/${id}`, null);
    assert.equal(r.status, 200);
    const a = r.body.activity || r.body;
    assert.ok(a.stages.some((s) => s.content.includes("יעד קטן לשבוע")));
  });

  it("לא נוגעים בפעולה שאינה פעולת זרע, ולא בטקסט שמישהו כבר ערך", () => {
    const id = plant("סיכום חג", "חידון זכרון", "חידון זיכרון");
    env.db.prepare("UPDATE activities SET is_seed = 0 WHERE id = ?").run(id);
    assert.equal(applyTextFixes(env.db), 0, "פעולה של משתמש נשארת כמו שהיא");
    assert.ok(rowOf("סיכום חג", 0).stages_json.includes("זכרון"));
    env.db.prepare("UPDATE activities SET is_seed = 1 WHERE id = ?").run(id);
    const r = rowOf("סיכום חג");
    const edited = JSON.parse(r.stages_json).map((s) => ({ ...s, content: s.content.split("חידון זכרון").join("חידון זיכרון משלנו") }));
    env.db.prepare("UPDATE activities SET stages_json = ? WHERE id = ?").run(JSON.stringify(edited), id);
    assert.equal(applyTextFixes(env.db), 0, "הנוסח הישן כבר לא קיים, אין מה להחליף");
    assert.ok(rowOf("סיכום חג").stages_json.includes("זיכרון משלנו"));
  });
});

describe("שלב 139: הכלי זמין להרצה", () => {
  it("package.json מגדיר spell ו-spell:setup, ולכלי יש README ורשימת מותרות", () => {
    const pkg = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    assert.equal(pkg.scripts.spell, "node tools/spell/spell.mjs");
    assert.equal(pkg.scripts["spell:setup"], "npm install --prefix tools/spell");
    assert.ok(fs.existsSync(spell.ALLOW_FILE));
    assert.ok(fs.existsSync(new URL("../../tools/spell/README.md", import.meta.url)));
    const tool = JSON.parse(fs.readFileSync(new URL("../../tools/spell/package.json", import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(tool.devDependencies), ["dictionary-he"]);
  });
});
