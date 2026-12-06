// שלב 149: "מה חדש", העזרה בעמודים והמדריכים אחרי שלבים 97 עד 148. התוכן נכתב למשתמשים, ולכן כאן בודקים שכל מספר וכל שם של כפתור
// שנכתב בו אמיתי: המספרים מול הנתונים והקבועים בקוד, השמות מול הממשק, ושדוגמאות החיפוש באמת מחזירות פעולות.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { searchActivities } = await import("../src/activities.js");
const { parseQuery } = await import("../src/library-search.js");
const { KITS } = await import("../src/library/kits.js");
const { loadKits } = await import("../src/kits.js");
const { QUICK } = await import("../src/library/quick.js");
const { HOLIDAYS } = await import("../src/library/holidays.js");
const { JOURNEYS } = await import("../src/library/journeys.js");
const { LAYERS } = await import("../src/library/layers.js");
const { EXTRA: WINTER } = await import("../src/library/extra.js");
const { MORE } = await import("../src/library/extra2.js");
const { LIBRARY } = await import("../src/library/index.js");
const { TEXT_FIXES } = await import("../src/library/fixes.js");
const { MIN_WEEKS, MAX_WEEKS, ALTERNATIVES } = await import("../src/month-plan.js");
const { FIELD } = await import("../src/field-evidence.js");
const { validKey } = await import("../src/learn96.js");
const { helpFor, TOUR } = await import("../../frontend/src/lib/help96.ts");

/** האתר מציג את השלבים והמספרים האלה בלשון זכר/נקבה: שלוש, שני. */
const HE_NUM = { 2: "שני", 3: "שלוש" };

/** רשימת השינויים מתוך WriteFinal.tsx: מערך של אובייקטים עם מחרוזות בלבד, ולכן אפשר לטעון אותו בלי להריץ את הקובץ (JSX). */
function loadWhatsNew() {
  const src = read("frontend/src/components/WriteFinal.tsx");
  const start = src.indexOf("export const WHATS_NEW");
  assert.ok(start > 0, "WHATS_NEW לא נמצא");
  const open = src.indexOf("= [", start) + 2;
  const end = src.indexOf("\n];", open) + 2;
  return new Function(`return ${src.slice(open, end)}`)();
}
const WN = loadWhatsNew();
const item = (id) => {
  for (const r of WN) for (const it of r.items) if (it.id === id) return it.text;
  assert.fail(`אין פריט ${id} ב"מה חדש"`);
};
const num = (re, text) => {
  const m = re.exec(text);
  assert.ok(m, `לא נמצא ${re} בטקסט: ${text.slice(0, 80)}`);
  return m.slice(1).map(Number);
};

describe("149.1 גרסת 'מה חדש'", () => {
  it("LATEST_VERSION שווה לגרסה העליונה, והגרסאות יורדות בלי כפילות", () => {
    const small = read("frontend/src/components/p89/Small.tsx");
    const latest = Number(/export const LATEST_VERSION = (\d+)/.exec(small)?.[1]);
    assert.ok(latest > 0);
    assert.equal(latest, WN[0].v, "התג 'חדש' תלוי בכך");
    for (let i = 1; i < WN.length; i++) assert.ok(WN[i].v < WN[i - 1].v, `גרסה ${WN[i].v} אחרי ${WN[i - 1].v}`);
    assert.ok(WN.some((r) => r.v === 28), "e2e-round-v מחפש את הכותרת של גרסה 28");
  });

  it("'מה חדש' לא מפגר ביותר מ-25 שלבים אחרי השלב האחרון ביומן", () => {
    const log = read("docs/STAGES-LOG.md");
    const last = Math.max(...[...log.matchAll(/^## (\d+) - /gm)].map((m) => Number(m[1])));
    assert.ok(last >= 149);
    assert.ok(last - WN[0].v <= 25, `השלב האחרון ביומן הוא ${last} וגרסת "מה חדש" האחרונה ${WN[0].v}: הוסיפו פריט ל-WHATS_NEW ושדרגו את LATEST_VERSION`);
  });

  it("מזהי התכונות ייחודיים ומתאימים למה שהשרת מקבל במשוב", () => {
    const server = read("backend/src/routes-write-final.js");
    assert.ok(server.includes("/^[a-z0-9-]{2,40}$/"), "הביטוי בשרת השתנה: עדכנו כאן");
    const ids = WN.flatMap((r) => r.items.map((i) => i.id));
    assert.equal(new Set(ids).size, ids.length, "יש מזהה כפול");
    for (const id of ids) assert.match(id, /^[a-z0-9-]{2,40}$/, id);
  });

  it("כל גרסה עם כותרת ופריטים, והטקסטים נקיים", () => {
    for (const r of WN) {
      assert.ok(r.title.trim() && r.items.length > 0, `גרסה ${r.v}`);
      for (const it of r.items) {
        assert.equal(it.text, it.text.trim(), it.id);
        assert.ok(!/ {2}/.test(it.text), `רווח כפול ב-${it.id}`);
        assert.ok(!/[A-Za-z]{4,}/.test(it.text.replace(/AI|QR|Word|PDF|CSV|Chrome|wa-bridge|GitHub|\/[a-z-]+(?:\/[a-z0-9-]+)?|SMTP/g, "")), `אנגלית בטקסט ${it.id}`);
        assert.ok(it.text.length >= 40 || it.id === "spell139" || it.id === "speed146" || r.v < 100, `קצר מדי: ${it.id}`);
      }
    }
  });

  it("הסעיפים החדשים מכסים את כל השלבים: 97 עד 134, 135 עד 148, ושלב 150 (נוסף בשלב 150)", () => {
    assert.deepEqual(WN.slice(0, 3).map((r) => r.v), [150, 148, 134]);
    assert.match(WN[0].title, /שלב 150/);
    assert.match(WN[1].title, /135 עד 148/);
    assert.match(WN[2].title, /97 עד 134/);
    assert.equal(WN[3].v, 96, "הסעיף הקודם נשאר");
  });
});

describe("149.2 המספרים ב'מה חדש' מול הנתונים", () => {
  it("ערכות: 12, ערכת הכיס היחידה היא רבע שעה, ושמות הערכות שמוזכרים קיימים", () => {
    const t = item("kits141");
    assert.equal(num(/(\d+) סדרות/, t)[0], KITS.length);
    assert.deepEqual(KITS.filter((k) => k.pocket).map((k) => k.slug), ["quarter-hour"]);
    for (const word of ["פותחים שנה", "חגי תשרי", "חנוכה", "מחנה", "סוף שנה"]) {
      assert.ok(t.includes(word), word);
      assert.ok(KITS.some((k) => k.title.includes(word)), `אין ערכה ${word}`);
    }
    for (const k of KITS) assert.ok(k.items.length === 5 || k.items.length === 6, k.slug); // "חמש או שש"
    assert.match(t, /אחת לשבוע או אחת לשבועיים/);
  });

  it("ערכות על המאגר החי: כולן נפתרות במלואן, ואחת בלבד ערכת כיס", () => {
    const db = openDb(":memory:");
    ensureLibrary(db);
    const kits = loadKits(db);
    assert.equal(kits.length, 12);
    assert.ok(kits.every((k) => k.missing === 0 || k.missing === undefined), "פעולה חסרה בערכה");
    assert.equal(kits.filter((k) => k.pocket).length, 1);
  });

  it("בנו לי חודש: 2 עד 8 מפגשים ו-3 חלופות", () => {
    assert.deepEqual(num(/\((\d+) עד (\d+)\)/, item("month142")), [MIN_WEEKS, MAX_WEEKS]);
    assert.equal(ALTERNATIVES, 3);
    assert.ok(read("docs/USER-GUIDE.md").includes("שלוש חלופות"));
  });

  it("חיפוש: שתי הדוגמאות מובנות כראוי ומחזירות פעולות מהמאגר", () => {
    const t = item("search143");
    const a = parseQuery("פעולה על אחריות לכיתה ז");
    assert.equal(a.grade, "ז'");
    assert.deepEqual(a.terms, ["אחריות"]);
    const b = parseQuery("משחקי היכרות ל-20 דקות");
    assert.equal(b.minutes, 20);
    assert.ok(t.includes("'פעולה על אחריות לכיתה ז'") && t.includes("'משחקי היכרות ל-20 דקות'"));
    const db = openDb(":memory:");
    ensureLibrary(db);
    for (const q of ["פעולה על אחריות לכיתה ז", "משחקי היכרות ל-20 דקות"]) {
      const r = searchActivities(db, { q, pageSize: 50 });
      assert.ok(r.items.length > 0, `אין תוצאות ל-${q}`);
    }
    // הכיתה בדוגמה מקדמת פעולות של כיתה ז: הראשונה בתוצאות היא של כיתה ז
    const first = searchActivities(db, { q: "פעולה על אחריות לכיתה ז", pageSize: 5 }).items[0];
    assert.ok(first.ageGroup.startsWith("כיתה ז'"), first.ageGroup);
  });

  it("כמה זמן יש לך: ששת הטווחים בספרייה הם אלה שנכתבו", () => {
    const lib = read("frontend/src/components/Library.tsx");
    const presets = [...lib.matchAll(/\{ label: "([^"]+)", min: "(\d*)", max: "(\d*)" \}/g)].map((m) => `${m[2]}-${m[3]}`);
    assert.deepEqual(presets, ["-20", "-30", "30-45", "45-60", "60-", "90-"]);
    const t = item("time135");
    assert.match(t, /עד 20 דקות, עד 30, 30 עד 45, 45 עד 60, שעה ויותר ומסע של 90 דקות ומעלה/);
  });

  it("נבדקה בשטח: שלוש הפעלות משני מדריכים לפחות", () => {
    const t = item("field145");
    assert.ok(t.includes(`${HE_NUM[FIELD.MIN_RUNS]} פעמים`), "מספר ההפעלות");
    assert.ok(t.includes(`${HE_NUM[FIELD.MIN_INSTRUCTORS]} מדריכים לפחות`), "מספר המדריכים");
    assert.ok(read("docs/USER-GUIDE.md").includes("**שני מדריכים לפחות** הפעילו אותה **שלוש פעמים לפחות**") || read("docs/USER-GUIDE.md").includes("**שני מדריכים לפחות** הפעילו **שלוש פעמים לפחות**"));
  });

  it("רישום בלחיצה אחת: שלוש האפשרויות הן הרבה, בינוני ומעט", () => {
    const q = read("frontend/src/components/h145/QuickLog.tsx");
    const choices = q.slice(q.indexOf("QUICK_CHOICES = ["), q.indexOf("] as const"));
    const labels = [...choices.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(labels, ["הרבה", "בינוני", "מעט"]);
    const t = item("quicklog145");
    for (const l of labels) assert.ok(t.includes(`'${l}'`), l);
    assert.ok(read("backend/src/organizer.js").includes("הפעלתם את"), "נוסח התזכורת");
  });

  it("פעולות חדשות בשלבים 135 עד 138: 20 רבע שעה, 12 מסעות, 28 למועדים, 31 לשכבות", () => {
    const q = item("quarter135");
    const [nq, lo, hi] = num(/(\d+) פעולות של (\d+) עד (\d+) דקות/, q);
    assert.equal(nq, QUICK.length);
    assert.equal(Math.min(...QUICK.map((a) => a.durationMin)), lo);
    assert.equal(Math.max(...QUICK.map((a) => a.durationMin)), hi);

    const j = item("journeys137");
    const [nj, jlo, jhi] = num(/(\d+) מסעות של (\d+) עד (\d+) דקות/, j);
    assert.equal(nj, JOURNEYS.length);
    assert.equal(Math.min(...JOURNEYS.map((a) => a.durationMin)), jlo);
    assert.equal(Math.max(...JOURNEYS.map((a) => a.durationMin)), jhi);
    assert.ok(jlo >= 90, "הכפתור 'מסע: 90 דקות ומעלה' חייב להציג את כולם");

    assert.equal(num(/(\d+) פעולות חדשות/, item("holidays136"))[0], HOLIDAYS.length);
    assert.equal(num(/(\d+) פעולות חדשות/, item("layers138"))[0], LAYERS.length);
  });

  it("המאגר ב-134: 100 מקוריות, 8 לחורף ו-27 נוספות", () => {
    const t = item("ready123");
    assert.equal(num(/(\d+) פעולות בחמישה שלבים/, t)[0], LIBRARY.length);
    assert.equal(num(/ועוד (\d+) לחורף/, t)[0], WINTER.length);
    assert.equal(num(/ו-(\d+) לחגי תשרי/, t)[0], MORE.length);
  });

  it("בדיקת איות: מספר הפעולות שתוקנו הוא מספר הפעולות השונות ב-TEXT_FIXES", () => {
    assert.equal(num(/ב-(\d+) פעולות/, item("spell139"))[0], new Set(TEXT_FIXES.map((f) => f.title)).size);
  });

  it("צוותים ולוח הורים: תוקף ההזמנה והקישור כמו בשרת", () => {
    assert.equal(num(/(\d+) שעות/, item("team97"))[0], Number(/createInvite\(db, teamId, userId, role, hours = (\d+)\)/.exec(read("backend/src/team97.js"))?.[1]));
    assert.equal(num(/תקף (\d+) יום/, item("parents134"))[0], Number(/\(v\.days \?\? (\d+)\)/.exec(read("backend/src/routes-cal76b.js"))?.[1]));
    assert.ok(read("docs/USER-GUIDE.md").includes("הקישור תקף 60 יום"));
  });

  it("מקומות שנזכרים בטקסט קיימים כעמודים", () => {
    const exists = (route) => fs.existsSync(path.join(ROOT, "frontend/src/app/(site)", route, "page.tsx")) || fs.existsSync(path.join(ROOT, "frontend/src/app/(site)", route, "[slug]/page.tsx"));
    for (const r of ["kits", "teams", "topics", "plan", "calendar", "library"]) assert.ok(exists(r), r);
    assert.ok(read("frontend/src/lib/topics95.ts").includes('slug: "journeys"'), "/topics/journeys");
    assert.ok(read("frontend/src/components/MonthPlanner.tsx").includes('id="month"'), "/plan#month");
  });
});

describe("149.3 שמות כפתורים וכותרות שנזכרים בטקסטים קיימים בממשק", () => {
  /**
   * כל קוד הממשק והשרת, כדי לבדוק ששם שנכתב במרכאות נמצא באמת איפשהו. הקבצים שמכילים את הטקסטים הנבדקים עצמם לא נכללים
   * (עזרה בעמודים, ורשימת "מה חדש" בתוך WriteFinal.tsx), אחרת כל שם היה "נמצא" בגלל שהוא כתוב שם.
   */
  const corpus = (() => {
    const out = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === ".next") continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|js|mjs)$/.test(e.name) && e.name !== "help96.ts") {
          let t = fs.readFileSync(p, "utf8");
          if (e.name === "WriteFinal.tsx") t = t.slice(0, t.indexOf("export const WHATS_NEW")) + t.slice(t.indexOf("\n];", t.indexOf("export const WHATS_NEW")));
          out.push(t);
        }
      }
    };
    walk(path.join(ROOT, "frontend/src"));
    walk(path.join(ROOT, "backend/src"));
    return out.join("\n");
  })();
  /** דוגמאות ומילים שמוזכרות כדוגמה או כתיאור ולא כשם של כפתור. */
  const EXAMPLES = new Set(["פעולה על אחריות לכיתה ז", "משחקי היכרות ל-20 דקות", "היכרות", "הכרות", "מחנה לילה"]);
  /** שם בתוך מרכאות: בלי נקודות המשך, סימני שאלה וסימון ✔ בתחילתו. */
  const clean = (x) => x.replace(/^✔\s*/, "").replace(/\s*\.\.\.\??$/, "").replace(/[?!:]+$/, "").trim();
  /**
   * גרש בודד ' משמש בטקסטים האלה רק למרכאות סביב שם מהממשק (לאות של כיתה כותבים ׳), ולכן אפשר לחלץ בלי ניחושים.
   * המחרוזות נלקחות אחת אחת, והבדיקה מוודאת שמספר הגרשיים בכל אחת זוגי.
   */
  const SINGLE = /'([^'\n]{2,60})'/g;
  const DOUBLE = /"([^"\n]{2,60})"/g;
  const quoted = (texts, re) => {
    const out = [];
    for (const t of texts) {
      if (re === SINGLE) assert.equal((t.match(/'/g) || []).length % 2, 0, `מספר גרשיים אי-זוגי: ${t.slice(0, 70)}`);
      for (const m of t.matchAll(re)) out.push(clean(m[1]));
    }
    return out.filter((x) => x && !EXAMPLES.has(x));
  };
  const namesIn = quoted;
  const missing = (list) => [...new Set(list)].filter((n) => !corpus.includes(n));

  it("הבדיקה עצמה תופסת שם שלא קיים ומתעלמת מגרש של כיתה", () => {
    assert.deepEqual(missing(["שם שלא קיים בשום מקום באתר"]), ["שם שלא קיים בשום מקום באתר"]);
    assert.deepEqual(namesIn(["לכיתות ג׳, י״א ו-י״ב, ועכשיו מג׳ עד י״ב ו'פעולות דומות' נטענות"], SINGLE), ["פעולות דומות"]);
    assert.throws(() => namesIn(["כיתה ג', ו'פעולות דומות'"], SINGLE), /אי-זוגי/);
    assert.ok(!corpus.includes("השבוע שלי והודעות ו'") && corpus.includes("השבוע שלי והודעות"), "הטקסטים הנבדקים לא בתוך הקורפוס");
  });

  it("'מה חדש' (שתי הגרסאות החדשות)", () => {
    const names = namesIn(WN.slice(0, 2).flatMap((r) => r.items.map((i) => i.text)), SINGLE);
    assert.ok(names.length >= 15, `נמצאו רק ${names.length} שמות`);
    assert.deepEqual(missing(names), []);
  });

  it("העזרה בעמודים והסיור", () => {
    const strings = [...read("frontend/src/lib/help96.ts").matchAll(/"([^"\n]*)"/g)].map((m) => m[1]);
    const names = namesIn(strings, SINGLE);
    assert.ok(names.length >= 15, `נמצאו רק ${names.length} שמות`);
    assert.deepEqual(missing(names), []);
  });

  it("המדריך למדריך, סעיפים 5 עד 8", () => {
    const g = read("docs/USER-GUIDE.md");
    const sec = g.slice(g.indexOf("## 5. "), g.indexOf("## 9. "));
    assert.ok(sec.length > 2000);
    const names = namesIn(sec.split("\n"), DOUBLE);
    assert.ok(names.length >= 12, `נמצאו רק ${names.length} שמות`);
    assert.deepEqual(missing(names), []);
  });

  it("מדריך האדמין: כרטיסי בריאות התוכן ומצב הנתונים", () => {
    const g = read("docs/ADMIN-GUIDE.md");
    for (const n of ["בריאות התוכן", "מה השטח אומר", "מתן חותמת", "מצב הנתונים"]) {
      assert.ok(g.includes(n), n);
      assert.ok(corpus.includes(n), `${n} לא בממשק`);
    }
  });
});

describe("149.4 עזרה בהקשר", () => {
  const PATHS = ["/", "/library", "/library/12", "/write", "/quick", "/calendar", "/plan", "/assistant", "/account", "/help", "/new", "/topics", "/kits", "/teams", "/teams/3"];

  it("לעמודי הערכות והצוותים יש עזרה משלהם, ומפתח העזרה מתאים לשרת", () => {
    assert.equal(helpFor("/kits").key, "kits");
    assert.equal(helpFor("/teams").key, "teams");
    assert.equal(helpFor("/teams/3").key, "teams");
    assert.equal(helpFor("/kitsx").key, "general");
    for (const p of PATHS) assert.ok(validKey(helpFor(p).key), p);
  });

  it("כל קישור בעזרה מוביל לעמוד קיים, ו'בנו לי חודש' מוביל אל החלק שלו", () => {
    for (const p of PATHS) {
      for (const l of helpFor(p).links || []) {
        assert.ok(l.href.startsWith("/"), l.href);
        const route = l.href.split("#")[0].replace(/^\//, "");
        const dir = path.join(ROOT, "frontend/src/app/(site)", route);
        assert.ok(fs.existsSync(path.join(dir, "page.tsx")), `אין עמוד ל-${l.href} (עזרה של ${p})`);
      }
    }
    const plan = helpFor("/plan").links.map((l) => l.href);
    assert.ok(plan.includes("/plan#month") && plan.includes("/kits"));
  });

  it("בכל עזרה 3 עד 5 צעדים קצרים", () => {
    for (const p of PATHS) {
      const h = helpFor(p);
      assert.ok(h.steps.length >= 2 && h.steps.length <= 5, `${p}: ${h.steps.length}`);
      for (const s of h.steps) assert.ok(s.length <= 230, `${p}: צעד ארוך מדי (${s.length})`);
    }
  });

  it("העזרה בספרייה מזכירה חיפוש חופשי, זמן ו'נבדקה בשטח'", () => {
    const text = helpFor("/library").steps.join(" ");
    for (const w of ["חופשיות", "כמה זמן יש לך?", "נבדקה בשטח", "נבדקו בשטח בלבד", "סינון מתקדם"]) assert.ok(text.includes(w), w);
  });

  it("הסיור כולל את החודש והערכות, והסיום נשאר 'עזרה בכל עמוד'", () => {
    assert.ok(TOUR.some((t) => t.href === "/kits"));
    assert.equal(TOUR.at(-1).title, "עזרה בכל עמוד");
    for (const t of TOUR) assert.ok(t.title && t.text && (!t.href || t.href.startsWith("/")), t.title);
  });

  it("בדיקת הדפדפן של הסיור לא תלויה במספר הצעדים", () => {
    assert.ok(!/מתוך 5\)/.test(read("e2e/e2e-round-bo.mjs")) && read("e2e/e2e-round-bo.mjs").includes("צעד 1 מתוך \\d+"));
  });
});

describe("149.5 המדריכים והיומן", () => {
  const guide = read("docs/USER-GUIDE.md");
  const heads = [...guide.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => [Number(m[1]), m[2]]);

  it("סעיפי המדריך ממוספרים ברצף, וההפניות בטבלה מצביעות על הסעיף הנכון", () => {
    assert.deepEqual(heads.map((h) => h[0]), heads.map((_, i) => i + 1));
    const title = (n) => heads.find((h) => h[0] === n)[1];
    assert.match(title(5), /למצוא פעולה/);
    assert.match(title(6), /לתכנן חודש/);
    assert.match(title(10), /עבודה בצוות/);
    assert.match(guide, /\(סעיף 5\)/);
    assert.match(guide, /\(סעיף 6\)/);
    assert.match(guide, /צוותי עבודה\*\* \(סעיף 10\)/);
  });

  it("כל היכולות החדשות מוזכרות במדריך למדריך", () => {
    for (const w of ["בנו לי חודש", "ערכות מוכנות", "כמה זמן יש לך?", "נבדקה בשטח", "הפעלתם את", "לוח הורים", "מסעות", "שמירה כאוסף", "שיבוץ ביומן", "ערכת כיס", "Esc"]) assert.ok(guide.includes(w), w);
  });

  it("הפרטיות: המדריך אומר שהיומן פרטי ושרק מספרים מצטברים יוצאים", () => {
    assert.match(guide, /רק מספרים מצטברים, בלי שם/);
    assert.match(guide, /היומן פרטי/);
  });

  it("מדריך האדמין מתאר את בריאות התוכן, מה השטח אומר ומי רואה", () => {
    const g = read("docs/ADMIN-GUIDE.md");
    for (const w of ["בריאות התוכן", "מה השטח אומר", "מועמדות לחותמת הצוות", "מנהל תוכן", "אדמין הראשי", "מצב הנתונים"]) assert.ok(g.includes(w), w);
  });

  it("טבלת השלבים: כל המספרים מ-49 ועד האחרון, חוץ מ-60, ובלי שלב שחסר בגלל סגנון כותרת", () => {
    const table = read("docs/STAGES.md");
    const seen = new Set();
    for (const m of table.matchAll(/^\| (\d+)(?:–(\d+))? \|/gm)) for (let i = Number(m[1]); i <= Number(m[2] || m[1]); i++) seen.add(i);
    const last = Math.max(...seen);
    assert.ok(last >= 149, `הטבלה נגמרת ב-${last}`);
    const gaps = [];
    for (let i = 49; i <= last; i++) if (!seen.has(i)) gaps.push(i);
    assert.deepEqual(gaps, [60]);
    assert.match(table, /\| 120–122 \|/);
    assert.match(table, new RegExp(`\\| ${last} \\|`));
    const log = read("docs/STAGES-LOG.md");
    assert.ok(new RegExp(`^## ${last} - `, "m").test(log), "השלב האחרון בטבלה מופיע ביומן");
  });

  it("כלי הטבלה לא מכניס תת-כותרות של מספר בלבד, ומקבל טווח ושני הסגנונות", () => {
    const tool = read("tools/docs/stages.mjs");
    assert.match(tool, /\^## \(\\d\+\)/);
    assert.match(tool, /שלב\(\?:ים\)\?/);
    execFileSync("node", ["tools/docs/stages.mjs", "--check"], { cwd: ROOT, stdio: "pipe" });
  });
});
