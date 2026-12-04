// שלב 138: 31 פעולות לשכבות שהיו דלילות (ג', יא', יב'), וסגירת כל התאים הריקים בטבלת סוג x שכבה.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { LIBRARY, EXTRA, ensureLibrary } = await import("../src/library/index.js");
const { LAYERS } = await import("../src/library/layers.js");
const { coverage, gradeOf, GRADES } = await import("../../tools/audit/coverage.mjs");
const { startEnv } = await import("./helpers/cal76-env.js");

const count = (list, f) => {
  const c = {};
  for (const a of list) c[f(a)] = (c[f(a)] || 0) + 1;
  return c;
};
const text = (a) => a.stages.map((s) => s.content).join("\n") + "\n" + a.safetyNotes + "\n" + a.equipment;
const byTitle = (t) => LAYERS.find((a) => a.title.startsWith(t));
const partLines = (a) => a.stages.flatMap((s) => s.content.split("\n"));

describe("שלב 138: 31 פעולות לשכבות דלילות", () => {
  it("31 פעולות, בחלוקה לשכבות ולסוגים לפי התכנון, בשמות ייחודיים", () => {
    assert.equal(LAYERS.length, 31);
    assert.deepEqual(count(LAYERS, gradeOf), { "ג'": 10, "ד'": 1, "ט'": 2, "י'": 2, "יא'": 8, "יב'": 8 });
    assert.deepEqual(count(LAYERS, (a) => a.kind), { peak: 7, content: 4, value: 5, intro: 2, summary: 5, social: 4, field: 4 });
    const others = new Set([...LIBRARY, ...EXTRA.filter((a) => !LAYERS.includes(a))].map((a) => a.title));
    for (const a of LAYERS) assert.ok(!others.has(a.title), `${a.title}: שם קיים כבר`);
    assert.equal(new Set(LAYERS.map((a) => a.title)).size, 31);
  });

  it("אורך מתאים לגיל: כיתה ג' עד 55 דקות וחלקים של עד 14 דקות, שאר השכבות 40 עד 70", () => {
    for (const a of LAYERS) {
      if (gradeOf(a) === "ג'") {
        assert.ok(a.durationMin >= 35 && a.durationMin <= 55, `${a.title}: ${a.durationMin}`);
        for (const line of partLines(a)) {
          const m = Number(/\((\d+) דק'\)/.exec(line)[1]);
          assert.ok(m <= 14, `${a.title}: חלק ארוך מדי לגיל הזה (${m} דקות)`);
        }
      } else {
        assert.ok(a.durationMin >= 40 && a.durationMin <= 70, `${a.title}: ${a.durationMin}`);
      }
      assert.equal(a.durationMin, a.stages.reduce((n, s) => n + s.minutes, 0), a.title);
    }
  });

  it("חמישה שלבים עם חלק בכל שלב, לפחות 5 חלקים, הערת בטיחות וציוד", () => {
    for (const a of LAYERS) {
      assert.equal(a.stages.length, 5, a.title);
      for (const s of a.stages) assert.ok(s.content.startsWith("חלק "), `${a.title}: שלב ריק`);
      assert.ok(partLines(a).length >= 5, `${a.title}: מעט חלקים`);
      assert.ok(a.safetyNotes.length >= 60, `${a.title}: בטיחות קצרה (${a.safetyNotes.length})`);
      assert.ok(a.equipment.length > 0, a.title);
    }
  });

  it("איכות טקסט: בלי כתב לטיני, רווחים כפולים, חלקים כפולים או חלקים קצרים מדי", () => {
    const seen = new Set();
    for (const a of LAYERS) {
      assert.ok(!/[A-Za-z]{3,}/.test(text(a)), `${a.title}: אותיות לטיניות`);
      assert.ok(!/ {2}/.test(text(a)), `${a.title}: רווח כפול`);
      assert.ok(!/https?:|www\./.test(text(a)), `${a.title}: קישור`);
      for (const line of partLines(a)) {
        const body = line.replace(/^חלק \d+: .*? \(\d+ דק'\) - /, "");
        assert.ok(body.length >= 60, `${a.title}: חלק קצר מדי: ${line.slice(0, 40)}`);
        assert.ok(!seen.has(body), `${a.title}: חלק כפול`);
        seen.add(body);
      }
    }
  });

  it("כל תא בטבלת סוג x שכבה (ג' עד יב') מכיל לפחות פעולה אחת, והתאים שהיו ריקים נסגרו על ידי השלב", () => {
    const c = coverage([...LIBRARY, ...EXTRA]);
    for (const [kind, row] of Object.entries(c.grid)) for (const g of GRADES) assert.ok(row[g] >= 1, `חסר: ${kind} ${g}`);
    const was = [
      ["value", "ג'"], ["summary", "ג'"], ["social", "ג'"], ["field", "ג'"], ["summary", "ד'"],
      ["content", "יא'"], ["summary", "יא'"], ["peak", "יב'"], ["value", "יב'"], ["intro", "יב'"], ["field", "יב'"],
    ];
    for (const [kind, g] of was) assert.ok(LAYERS.some((a) => a.kind === kind && gradeOf(a) === g), `השלב לא סגר: ${kind} ${g}`);
  });

  it("השכבות הדלילות הגיעו לכמות סבירה: ג' 14, יא' 14, יב' 12 לפחות", () => {
    const c = coverage([...LIBRARY, ...EXTRA]);
    assert.ok(c.perGrade["ג'"] >= 14 && c.perGrade["יא'"] >= 14 && c.perGrade["יב'"] >= 12, JSON.stringify(c.perGrade));
  });
});

describe("שלב 138: בטיחות ורגישות לפי סוג הפעולה", () => {
  it("בחירה אחרי התיכון: כל ששת המסלולים באותה חשיבות, בלי חובת שיתוף", () => {
    const a = byTitle("יא': בצומת");
    for (const w of ["שירות צבאי", "שירות לאומי", "שנת שירות", "לימודים", "עבודה", "טיול"]) assert.ok(text(a).includes(w), w);
    assert.match(a.safetyNotes, /אין חובה/);
    assert.match(a.safetyNotes, /לא דוחפים/);
    const b = byTitle("יב': מה אני חייב");
    assert.match(b.safetyNotes, /אין חובה/);
    assert.match(b.safetyNotes, /לא מעודדים ולא מבקרים/);
  });

  it("מדורת הבוגרים: כל כללי האש, חלופה בלי אש והתנדבות בסיפור אישי", () => {
    const a = byTitle("יב': מדורת הבוגרים");
    for (const w of ["היתר", "דלי מים", "חומר דליק", "בלי אש", "מבוגר אחראי"]) assert.ok(a.safetyNotes.includes(w), w);
    assert.match(a.safetyNotes, /בהתנדבות/);
  });

  it("ארוחת שבט בשטח: גזיות מאושרות, מרחק מהאש, אלרגיות וחלופה למי שלא אוכל", () => {
    const a = byTitle("יא': ארוחת שבט");
    for (const w of ["גזיות", "שלושה מטרים", "אלרגיות", "מדריך בוגר", "אזהרת שריפות"]) assert.ok(a.safetyNotes.includes(w), w);
    assert.match(text(a), /חלופה/);
  });

  it("חדר בריחה לא נועל אף אחד, וליל שיחות שומר על פרטיות ועל חופש לא לענות", () => {
    const e = byTitle("ט': חדר בריחה");
    assert.match(e.safetyNotes, /לא נועלים אף אחד/);
    assert.match(e.safetyNotes, /רמז/);
    const n = byTitle("יא': ליל שיחות");
    for (const w of ["טלפונים", "אין חובה לענות", "מדריך נשאר לשיחה"]) assert.ok(n.safetyNotes.includes(w), w);
  });

  it("פעולות שטח: הליכת חושים בפארק ושעה שקטה בטבע כוללות טווח ראייה או מדריך, שעת חזרה ומים", () => {
    const p = byTitle("ג': הליכת חושים");
    for (const w of ["מדריך לכל חמישה", "שעת חזרה", "לא קוטפים"]) assert.ok(p.safetyNotes.includes(w), w);
    const q = byTitle("יב': שעה שקטה");
    for (const w of ["טווח ראייה", "מים", "עשרים דקות", "אם חם מאוד"]) assert.ok(q.safetyNotes.includes(w), w);
    const t = byTitle("י': מחנה בחצר");
    for (const w of ["אין אש", "כפפות", "מאושר"]) assert.ok(t.safetyNotes.includes(w), w);
  });

  it("כיתה ג': בלי נושאים רגישים, חבלים קצרים וקשרים, ואלרגיות כשיש מאכל", () => {
    const k = byTitle("ג': קשר ראשון");
    assert.match(k.safetyNotes, /עד מטר אחד/);
    assert.match(k.safetyNotes, /לא קושרים על צוואר/);
    const s = byTitle("ג': שותפים בחלוקה");
    assert.match(s.safetyNotes, /אלרגיות/);
    const t = byTitle("ג': ציד האוצר");
    assert.match(t.safetyNotes, /אלרגיות/);
    for (const a of LAYERS.filter((x) => gradeOf(x) === "ג'")) {
      assert.ok(!/(?<![א-ת])(מוות|אלימות|מלחמה|שואה|שכול)(?![א-ת])/.test(text(a)), `${a.title}: נושא כבד לגיל`);
    }
  });
});

const env = await startEnv();
ensureLibrary(env.db);
after(() => env.close());

describe("שלב 138: הפעולות החדשות נמצאות בספרייה ומסוננות לפי שכבה", () => {
  const listBy = async (age) => {
    const r = await env.call("GET", `/api/activities?age=${encodeURIComponent(age)}&pageSize=50&fields=summary`, null);
    assert.equal(r.status, 200);
    return r.body.items || r.body.activities || r.body;
  };

  it("סינון כיתה ג' מחזיר את כל פעולות כיתה ג' (לפחות 14), ובהן 10 החדשות", async () => {
    const items = await listBy("כיתה ג' - מעורב");
    assert.ok(items.length >= 14, `נמצאו ${items.length}`);
    const titles = new Set(items.map((a) => a.title));
    for (const a of LAYERS.filter((x) => gradeOf(x) === "ג'")) assert.ok(titles.has(a.title), a.title);
  });

  it("סינון כיתה יב' מחזיר לפחות 12 פעולות, כולל המדורה והמורשת", async () => {
    const items = await listBy("כיתה יב' - מעורב");
    assert.ok(items.length >= 12, `נמצאו ${items.length}`);
    const titles = new Set(items.map((a) => a.title));
    assert.ok(titles.has("יב': ליל המורשת"));
    assert.ok([...titles].some((t) => t.startsWith("יב': מדורת הבוגרים")));
  });
});

describe("שלב 138: רשימת הפעולות לא גולשת מהמסך בגלל שורת ציוד ארוכה", () => {
  // בסריקת הנגישות נתגלתה גלישה אופקית לסירוגין בדף הספרייה: הרשימה היא רשת בעמודה אחת, והעמודה
  // התרחבה ל-1170 פיקסלים כשבכרטיס הייתה שורת ציוד ארוכה. התיקון הוא ב-CSS, והבדיקה שומרת עליו.
  const css = readFileSync(new URL("../../frontend/src/app/globals.css", import.meta.url), "utf8");

  it("עמודת הרשימה לא גדלה מעבר להורה, וכרטיס בתוכה יכול להצטמצם", () => {
    assert.match(css, /\n\.list\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    assert.match(css, /\n\.list\s*>\s*li\s*\{[^}]*min-width:\s*0/);
  });

  it("תא הציוד במבט מהיר נחתך לשתי שורות, והציוד המלא נשאר בדף הפעולה", () => {
    assert.match(css, /\.glance-cell dd\s*\{[^}]*-webkit-line-clamp:\s*2/);
    assert.match(css, /\.glance-cell\s*\{[^}]*min-width:\s*0/);
  });
});
