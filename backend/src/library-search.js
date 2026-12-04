// שלב 143: חיפוש במאגר לפי התאמה, בעברית.
//
// עד שלב 142 כל מילה בחיפוש הייתה צריכה להופיע כתת-מחרוזת באחת העמודות, התוצאות מוינו מהחדשה לישנה,
// ושאלה חופשית כמו "פעולה על אחריות לכיתה ז" לא החזירה דבר, כי "על" ו"לכיתה" לא הופיעו בטקסט.
//
// המנוע כאן שומר על כל מה שעבד (כל מילה שהחזירה פעולה בגלל תת-מחרוזת באורך סביר עדיין מחזירה אותה), ומוסיף:
//  1. נרמול: ניקוד, גרשיים, כתיב מלא וחסר ("היכרות" = "הכרות"), קידומות (ה, ו, ב, כ, ל, מ, ש).
//  2. ריבוי וסמיכות ("משחקים" = "משחק", "מדורות" = "מדורה", "מדורת").
//  3. נרדפות (רק בשם, בערך, בתגיות ובשיטות, כדי לא להציף).
//  4. התעלמות ממילות קישור ושאלה ("פעולה על", "איזה רעיון יש לי").
//  5. זיהוי כיתה ומשך מתוך המשפט ("לכיתה ז", "20 דקות"): הם מקדמים פעולות מתאימות ולא מסננים החוצה.
//  6. דירוג לפי המקום שבו המילה נמצאה: שם > ערך > תגית > שיטה > מחבר > תוכן, וביטוי שלם בשם מקבל בונוס.
//  7. כשכל המילים לא נמצאות יחד: מוותרים על מילה שלא נמצאת בשום מקום, ואחר כך על המילה הנפוצה ביותר, ומסמנים זאת.
//  8. הצעת תיקון כתיב ("האם התכוונתם") ופירוק לחיפושים קצרים כשאין תוצאות.
import { norm, skeleton, lev, rootOf, synonymsExact, synonymsOf } from "./smart-search.js";
import { GRADES } from "./shared/constants.js";

export const MAX_TERMS = 8;
/** משקל כל שדה: מילה בשם הפעולה שווה פי חמישה ממילה בתוכן. */
export const FIELD_WEIGHTS = { title: 10, value: 6, tags: 5, methods: 3, author: 2, rest: 2 };
const FIELDS = Object.keys(FIELD_WEIGHTS);
const SHORT = new Set(["title", "value", "tags", "methods", "author"]);

// קידומות שמזהים בטקסט (אחרי הקידומת בא המשך המילה), וקידומות שמסירים ממילת החיפוש
const PFX = ["וה", "וב", "ול", "ומ", "וכ", "וש", "הת", "מת", "ה", "ו", "ב", "כ", "ל", "מ", "ש"];
const STRIP = ["וה", "וב", "ול", "ומ", "וכ", "הת", "מת", "ה", "ו", "ב", "כ", "ל", "מ"];
const PFX_RE = PFX.join("|");
const INFL_RE = "ים|ות|ה|ת|י|ו|נו|ך|כם|הם|ן|ם";
// בכתיב חסר האותיות ו, י נעלמות מתוך המילה, ולכן "ים" הופכת ל"ם" ו"ות" ל"ת"
const SK_INFL_RE = "ם|ת|ה|ך|כם|הם|ן|נ";
// מילים שהן גזע לגיטימי של מילה ארוכה יותר, אבל לא הקשר: "אחריות" אינה "אחרי"
const PROTECT = new Set(["אחרי", "אחר", "לפני", "מול", "בין", "יחד", "כמו", "בלי", "עוד", "אצל"]);

/**
 * מעל כמה תוצאות מפעילים סף רלוונטיות, כמה תמיד נשארות, ומה היחס המינימלי לתוצאה הטובה ביותר.
 * "שירה" מזכירה פעולה אחת בשם ועוד כמה עשרות פעולות שבהן יש "שיר" פעם בתוכן: ההתאמות החזקות וכמה מהחלשות נשארות, והשאר מאחורי "הצגת גם אותן".
 */
const MIN_TRIM = 12;
const MIN_KEEP = 8;
const TRIM_RATIO = 0.25;

const STOP = new Set(
  (
    "של על את עם אל מן כל גם או אם לא כי זה זו זאת אלה אלו הוא היא הם הן אני אנחנו אתה אתם אתן לי לנו לו לה להם יש " +
    "צריך צריכה צריכים רוצה רוצים רוצות אפשר בבקשה מחפש מחפשת מחפשים מחפשות תן תני תנו הצעה הצעות איזה איזו מה מי איך כמה האם " +
    "פעולה פעולות פעולת רעיון רעיונות כיתה כיתות כיתת שכבה שכבות שכבת לכיתה בכיתה לשכבה בשכבה לשכבת בשכבת דקות דקה דק " +
    "לכם לך לכן שלכם שלנו שלי שלך שלהם בשביל עבור לגבי בנושא ממש קצת מאוד"
  ).split(" "),
);
// מילות קישור עם קידומת ("לפעולה", "בכיתה") נחשבות כמו המילה בלעדיה
const STOP_STEMS = new Set(["פעולה", "פעולות", "רעיון", "רעיונות", "כיתה", "כיתות", "שכבה", "שכבות", "דקות"]);
const isStop = (w) => STOP.has(w) || (/^(וה|ול|וב|ה|ל|ב|כ|מ|ש)/.test(w) && STOP_STEMS.has(w.slice(/^(וה|ול|וב)/.test(w) ? 2 : 1)));
const GRADE_WORD = new Set(["כיתה", "כיתת", "כיתות", "לכיתה", "בכיתה", "שכבה", "שכבת", "שכבות", "לשכבה", "לשכבת", "בשכבה", "בשכבת"]);
const GRADE_LET = new Set(["ג", "ד", "ה", "ו", "ז", "ח", "ט", "י", "יא", "יב"]);
// "כיתה 7" כמו "כיתה ז"
const GRADE_NUM = { 3: "ג", 4: "ד", 5: "ה", 6: "ו", 7: "ז", 8: "ח", 9: "ט", 10: "י", 11: "יא", 12: "יב" };
const gradeLetter = (x) => (GRADE_LET.has(x) ? x : GRADE_NUM[x] || null);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "ל20", "כיתה7" (קידומת או מילת כיתה צמודה למספר) ו"20דקות" הן שתי מילים. מילה אחרת עם ספרות ("ייחודית74") נשארת שלמה, כי כך היא כתובה בשם של פעולה
const GLUED_NUM = /^([בכלמהוש]{1,2}|כיתה|כיתת|בכיתה|לכיתה|שכבה|שכבת|בשכבה|לשכבה)(\d{1,3})$/;
const GLUED_MIN = /^(\d{1,3})(דקות|דקה|דק)$/;
const unglue = (w) => {
  const m = GLUED_NUM.exec(w) || GLUED_MIN.exec(w);
  return m ? [m[1], m[2]] : [w];
};

// משך בדקות מתוך המשפט: "20 דקות", "עשרים דקות", "עשרים וחמש דקות", "חמש עשרה דקות", "חצי שעה", "שעה וחצי", "שעתיים"
const TENS = { עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, תשעים: 90 };
const UNITS = { חמש: 5, חמישה: 5, עשר: 10, עשרה: 10 };
const isMinWord = (w) => w === "דקות" || w === "דקה" || w === "דק";
/** ביטוי משך שמתחיל במילה i: { minutes, len } (len = כמה מילים הוא תופס), או null. */
function minutesAt(words, i) {
  const w = words[i];
  const n1 = words[i + 1];
  const n2 = words[i + 2];
  if (/^\d{1,3}$/.test(w)) return isMinWord(n1) && Number(w) >= 1 && Number(w) <= 300 ? { minutes: Number(w), len: 2 } : null;
  if ((w === "חצי" || w === "רבע") && n1 === "שעה") return { minutes: w === "חצי" ? 30 : 15, len: 2 };
  if (w === "שעה" && (n1 === "וחצי" || n1 === "ורבע")) return { minutes: n1 === "וחצי" ? 90 : 75, len: 2 };
  if (w === "שעתיים") return { minutes: 120, len: 1 };
  if (TENS[w] && (n1 === "וחמש" || n1 === "וחמישה") && isMinWord(n2)) return { minutes: TENS[w] + 5, len: 3 };
  if (TENS[w] && isMinWord(n1)) return { minutes: TENS[w], len: 2 };
  if ((w === "חמש" || w === "חמישה") && (n1 === "עשרה" || n1 === "עשר") && isMinWord(n2)) return { minutes: 15, len: 3 };
  if (UNITS[w] && isMinWord(n1)) return { minutes: UNITS[w], len: 2 };
  return null;
}

/* ───────────────────────── ניתוח השאילתה ───────────────────────── */

/**
 * מפרק משפט חיפוש. מחזיר את המילים שמחפשים (terms), את המילים שהתעלמנו מהן (ignored),
 * כיתה ומשך שזוהו (grade, minutes), וביטויים לבונוס שם (phrases).
 * empty: אין בשאילתה שום דבר שאפשר לחפש (למשל רק סימני פיסוק).
 */
export function parseQuery(raw) {
  const pieces = String(raw ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 24);
  let grade = null;
  const words = [];
  for (const piece of pieces) {
    // "ז'" לבד (עם גרש) היא כיתה. בלי גרש זו אות רגילה
    const g = /^(יא|יב|[גדהוזחטי])['׳]$/.exec(piece);
    if (g && !grade) {
      grade = `${g[1]}'`;
      continue;
    }
    for (const w of norm(piece).split(" ").flatMap(unglue)) if (w) words.push(w);
  }
  // ביטויים שמשמעותם מילה אחת במאגר
  for (let i = 0; i < words.length - 1; i++) {
    if (/^שוברי?$/.test(words[i]) && words[i + 1] === "קרח") words.splice(i, 2, "היכרות");
  }
  const rawWords = [...words];
  let minutes = null;
  const rest = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const nx = words[i + 1];
    const gl = !grade && GRADE_WORD.has(w) && nx ? gradeLetter(nx) : null;
    if (gl) {
      grade = `${gl}'`;
      i++;
      continue;
    }
    const m = minutes === null ? minutesAt(words, i) : null;
    if (m) {
      minutes = m.minutes;
      i += m.len - 1;
      continue;
    }
    rest.push(w);
  }
  const uniq = [...new Set(rest)];
  const content = [];
  const ignored = [];
  // אות עברית בודדת ("ל", "ב", "כ" שנשארו מ"ל-20") היא קידומת ולא מילה. ספרה בודדת כן נשארת
  const prefixLetter = (w) => /^[א-ת]$/.test(w) && (uniq.length > 1 || grade !== null || minutes !== null);
  for (const w of uniq) (isStop(w) || prefixLetter(w) ? ignored : content).push(w);
  let terms = content.slice(0, MAX_TERMS);
  let dropped = ignored;
  // רק מילות קישור ("מה יש"): מחפשים אותן כמו שהן, אלא אם זוהתה כיתה או משך
  if (!terms.length && !grade && minutes === null) {
    terms = uniq.slice(0, MAX_TERMS);
    dropped = [];
  }
  const phrases = [];
  if (rest.length >= 2) phrases.push(rest.join(" "));
  if (terms.length >= 2 && terms.join(" ") !== phrases[0]) phrases.push(terms.join(" "));
  return { raw: String(raw ?? ""), rawWords, terms, ignored: dropped, grade, minutes, phrases, empty: !terms.length && !grade && minutes === null };
}

/* ───────────────────────── מילת חיפוש → צורות ───────────────────────── */

function makeVariant(s, kind, bf) {
  const sk = skeleton(s);
  const e = escapeRe(s);
  const ek = escapeRe(sk);
  const pre = `(?:^| )(${PFX_RE})?`;
  return {
    s,
    sk,
    kind,
    bf,
    len: s.length,
    word: new RegExp(`${pre}${e}(?= |$)`),
    infl: new RegExp(`${pre}${e}(?:${INFL_RE})?(?= |$)`),
    start: new RegExp(`${pre}${e}`),
    skWord: new RegExp(`${pre}${ek}(?= |$)`),
    skInfl: new RegExp(`${pre}${ek}(?:${SK_INFL_RE})?(?= |$)`),
  };
}

/** מסיר סיומת ריבוי או נקבה אחת, הארוכה ביותר שמתאימה ("ות" ולא "ת"), ומשאיר לפחות 3 אותיות. */
function stripSuffix(w) {
  for (const sfx of ["ים", "ות"]) if (w.endsWith(sfx) && w.length - sfx.length >= 3) return w.slice(0, -2);
  for (const sfx of ["ה", "ת"]) if (w.endsWith(sfx) && w.length - 1 >= 3) return w.slice(0, -1);
  return null;
}

/**
 * כל הצורות שמחפשים עבור מילה אחת: המילה, בלי קידומת, בלי סיומת ריבוי, נרדפות ושורש.
 * known (לא חובה): כל המילים שמופיעות במאגר. בעזרתו מדלגים על קידומת שאחריה לא באה מילה אמיתית ("הכרות" אינה "ה" + "כרות"),
 * ועל כתיב מלא/חסר כשהמילה שהוקלדה היא מילה אמיתית במאגר ("שירה" אינה "שורה").
 */
export function prepTerm(t, known = null) {
  const variants = [];
  const seen = new Set();
  const add = (s, kind, bf) => {
    if (!s || seen.has(s)) return;
    if (kind !== "own" && PROTECT.has(s)) return;
    seen.add(s);
    const v = makeVariant(s, kind, bf);
    // כתיב מלא/חסר: רק למילה שלא מופיעה בכתיב הזה במאגר, ורק לצורות שלה עצמה ("שירה" היא מילה במאגר, ולכן אינה "שורה")
    v.skOk = (kind === "own" || kind === "stem") && (!known || !known.has(t));
    variants.push(v);
  };
  add(t, "own", 1);
  const own = [t];
  for (const p of STRIP) {
    if (t.startsWith(p) && t.length - p.length >= 3) {
      const s = t.slice(p.length);
      if (known && !known.has(s)) continue;
      add(s, "own", 0.95);
      own.push(s);
    }
  }
  const stemForms = [];
  for (const o of own) {
    const s = stripSuffix(o);
    // גזע של שלוש אותיות נוצר בקלות בטעות ("הכרות" ← "הכר", שמתאים ל"הכרת תודה" ול"הכרמים"), ולכן נדרשת מילה כזו במאגר
    if (s && !(s.length === 3 && known && !known.has(s))) {
      add(s, "stem", 0.8);
      if (!PROTECT.has(s)) stemForms.push(s);
    }
  }
  for (const o of [...own, ...stemForms]) {
    // מילה שקיימת במאגר בכתיב הזה מקבלת רק את הנרדפות שלה עצמה. בלי זה "שורה" הייתה מקבלת את הקבוצה של "שירה" (אותו שלד באותיות)
    for (const syn of known && known.has(o) ? synonymsExact(o) : synonymsOf(o)) {
      if (syn === o) continue;
      // אותה מילה בכתיב אחר ("הכרות" ו"היכרות") היא לא נרדפת אלא וריאנט, וקרובה למדויקת
      if (skeleton(syn) === skeleton(o)) add(syn, "spell", 0.9);
      else add(syn, "syn", 0.55);
    }
  }
  // שורש (למשל "מתנדבים" ← "התנדבות"): רק כהתאמה חלשה בשדות הקצרים
  if (t.length >= 5) {
    const r = rootOf(t);
    if (r) add(r, "root", 0.45);
  }
  return { t, variants };
}

/* ───────────────────────── אינדקס ───────────────────────── */

function mk(s) {
  const text = norm(s);
  const sk = text ? text.split(" ").map(skeleton).join(" ") : "";
  return { text: ` ${text} `, sk: ` ${sk} `, empty: !text };
}
const gradeOf = (ageGroup) => /^כיתה (\S+)/.exec(String(ageGroup || ""))?.[1] ?? null;
const flatStage = (s) => (s && typeof s === "object" ? [s.content, s.text, s.description, ...(Array.isArray(s.steps) ? s.steps : [])].filter((x) => typeof x === "string").join(" ") : "");

/** רשומת חיפוש לפעולה אחת. שמות השלבים ושכבותיהם לא נכללים: הם זהים בכל הפעולות ולא מבדילים. */
export function entryOf(a) {
  const stageText = (a.stages || []).map(flatStage).join(" ");
  return {
    id: a.id,
    grade: gradeOf(a.ageGroup),
    minutes: a.durationMin,
    created: a.createdAt || "",
    f: {
      title: mk(a.title),
      value: mk(a.leadingValue),
      tags: mk((a.tags || []).join(" ")),
      methods: mk((a.methods || []).join(" ")),
      author: mk([a.author, a.instructor].filter(Boolean).join(" ")),
      rest: mk([stageText, a.equipment, a.safetyNotes, a.conclusionNote].filter(Boolean).join(" ")),
    },
  };
}

/** אינדקס לכל הפעולות: רשומות לפי מזהה, ואוצר מילים מהשם, הערך, התגיות והשיטות (להצעת תיקון). */
export function buildIndex(activities) {
  const byId = new Map();
  const vocab = new Map();
  const known = new Set();
  for (const a of activities) {
    const e = entryOf(a);
    byId.set(a.id, e);
    for (const name of FIELDS) {
      for (const w of e.f[name].text.split(" ")) {
        if (!w) continue;
        known.add(w);
        if (w.length >= 3 && name !== "rest" && name !== "author") vocab.set(w, (vocab.get(w) || 0) + 1);
      }
    }
  }
  return { byId, all: [...byId.values()], vocab, known };
}

/* ───────────────────────── התאמה ───────────────────────── */

/** איכות ההתאמה של צורה אחת בשדה אחד: 1 מדויקת, פחות להתאמות רופפות, 0 אין התאמה. */
function matchField(F, v, short) {
  const raw = F.text.includes(v.s);
  // שורש: רק תת-מחרוזת בשדה קצר
  if (v.kind === "root") return raw && short ? 0.55 : 0;
  // כתיב מלא/חסר רק בשדות הקצרים: בתוכן ארוך הוא מתחבר בטעות למילים אחרות ("מכרז" ו"מכריז")
  const sk = short && v.skOk && F.sk.includes(v.sk);
  if (!raw && !sk) return 0;
  let m = raw ? v.word.exec(F.text) : null;
  if (m) return m[1] ? 0.97 : 1;
  if (sk) {
    m = v.skWord.exec(F.sk);
    if (m) return m[1] ? 0.9 : 0.92;
  }
  if (v.len >= 3) {
    m = raw ? v.infl.exec(F.text) : null;
    if (m) return m[1] ? 0.88 : 0.9;
    if (sk && v.skInfl.test(F.sk)) return 0.85;
  }
  const min = short ? 3 : 4;
  if (v.kind !== "syn" && v.kind !== "spell" && v.len >= min) {
    if (raw && v.start.test(F.text)) return 0.78;
    if (v.kind === "own") return raw ? 0.55 : 0;
  }
  return 0;
}

function countIn(text, s, cap = 4) {
  let n = 0;
  let i = -1;
  while (n < cap && (i = text.indexOf(s, i + 1)) !== -1) n++;
  return n;
}

/** ציון של מילה אחת בפעולה אחת: ההתאמה הטובה ביותר, ועוד רבע מהשנייה בשדה אחר. */
function scoreTerm(e, term) {
  let top = 0;
  let second = 0;
  let via = "";
  let strong = false;
  for (const name of FIELDS) {
    const F = e.f[name];
    if (F.empty) continue;
    const short = SHORT.has(name);
    let best = 0;
    let bv = null;
    for (const v of term.variants) {
      if ((v.kind === "syn" || v.kind === "root") && !short) continue;
      if (v.bf <= best) continue;
      const q = matchField(F, v, short) * v.bf;
      if (q > best) {
        best = q;
        bv = v;
        if (best >= 1) break;
      }
    }
    if (!best) continue;
    if (short) strong = true;
    let s = FIELD_WEIGHTS[name] * best;
    // בתוכן ארוך, מילה שחוזרת כמה פעמים חשובה יותר מאזכור יחיד
    if (name === "rest" && best >= 0.7) s *= 1 + 0.15 * (countIn(F.text, bv.s) - 1);
    if (s > top) {
      second = top;
      top = s;
      via = bv.kind === "syn" ? bv.s : "";
    } else if (s > second) second = s;
  }
  return { score: top ? top + 0.25 * second : 0, via, strong };
}

const gradeIdx = (g) => GRADES.indexOf(g);

/**
 * מדרג רשומות לפי שאילתה מנותחת. מחזיר { items: [{ id, score, matched, full, via }], partial, counts }.
 * items ממוין: כל המילים נמצאו > ציון > חדש יותר. partial: חלק מהמילים לא נמצאו, והפעולות הן ההתאמה הקרובה ביותר.
 */
export function rank(entries, parsed, { grade = parsed.grade, known = null, wide = false } = {}) {
  const terms = parsed.terms.map((t) => prepTerm(t, known));
  const n = terms.length;
  const counts = new Array(n).fill(0);
  // בכמה פעולות המילה נמצאה בשם, בערך, בתגית, בשיטה או במחבר (ולא רק בתוכן)
  const strong = new Array(n).fill(0);
  const rows = [];
  for (const e of entries) {
    const ts = new Array(n).fill(0);
    let matched = 0;
    const via = [];
    let strongAny = false;
    for (let i = 0; i < n; i++) {
      const r = scoreTerm(e, terms[i]);
      if (!r.score) continue;
      matched++;
      counts[i]++;
      if (r.strong) {
        strong[i]++;
        strongAny = true;
      }
      ts[i] = r.score;
      if (r.via && !via.includes(r.via)) via.push(r.via);
    }
    if (n && !matched) continue;
    rows.push({ e, id: e.id, ts, total: 0, matched, via, tier: 0, strongAny });
  }
  // מילה נדירה בין התוצאות מבדילה יותר ממילה שנמצאת כמעט בכל פעולה
  const idf = counts.map((df) => Math.log(1 + (entries.length + 1) / (df + 1)));
  const mean = idf.reduce((a, b) => a + b, 0) / (n || 1);
  const wt = idf.map((x) => Math.min(1.6, Math.max(0.6, x / (mean || 1))));
  for (const r of rows) {
    r.total = r.ts.reduce((sum, x, i) => sum + x * wt[i], 0);
    for (const ph of parsed.phrases) {
      if (r.e.f.title.text.includes(` ${ph} `)) r.total += ph === parsed.phrases[0] ? 14 : 10;
      else if (r.e.f.title.text.includes(ph)) r.total += 6;
      if (r.e.f.value.text.includes(` ${ph} `)) r.total += 5;
      if (r.e.f.rest.text.includes(` ${ph} `)) r.total += 3;
    }
  }
  // כיתה ומשך הם העדפה ולא מסנן. כשהפעולה גם עוסקת בנושא (שם, ערך, תגית), ההעדפה חזקה יותר מהפרש בין התאמות בשדות שונים
  const boost = (r) => {
    if (grade && r.e.grade) {
      const d = Math.abs(gradeIdx(r.e.grade) - gradeIdx(grade));
      if (d === 0) r.total += r.strongAny ? 10 : 4;
      else if (d === 1) r.total += r.strongAny ? 3 : 1.5;
    }
    if (parsed.minutes !== null) {
      const d = Math.abs(r.e.minutes - parsed.minutes);
      if (d <= 5) r.total += r.strongAny ? 6 : 3;
      else if (d <= 10) r.total += r.strongAny ? 3 : 1.5;
    }
  };
  const order = (a, b) => a.tier - b.tier || b.total - a.total || (a.e.created < b.e.created ? 1 : a.e.created > b.e.created ? -1 : 0) || b.id - a.id;
  let list;
  let partial = false;
  let dropped = [];
  let hidden = 0;
  if (!n) {
    // רק כיתה ו/או משך ("כיתה ז", "20 דקות"): אלה המסננים היחידים
    list = entries.map((e) => ({ e, id: e.id, ts: [], total: 0, matched: 0, via: [], tier: 0 }));
    if (grade) list = list.filter((r) => r.e.grade === grade);
    if (parsed.minutes !== null) {
      const near = list.filter((r) => Math.abs(r.e.minutes - parsed.minutes) <= 10);
      list = near.length >= 6 ? near : [...list].sort((a, b) => Math.abs(a.e.minutes - parsed.minutes) - Math.abs(b.e.minutes - parsed.minutes) || b.id - a.id).slice(0, 12);
      for (const r of list) r.total += 10 - Math.min(10, Math.abs(r.e.minutes - parsed.minutes));
    }
  } else {
    const all = rows.filter((r) => r.matched === n);
    list = all;
    if (n >= 2 && !all.length) {
      // אין פעולה שמכילה את כל המילים. מוותרים בסדר הזה:
      //  א. על מילה שלא נמצאת בשום מקום, כשרוב המילים כן נמצאות
      //  ב. על מילה שמופיעה רק בתוכן ("לילדים", "לחניכים"), כשיש מילה אחרת שמופיעה בשם, בערך או בתגית: היא תיאור ולא נושא
      //  ג. על המילה הנפוצה ביותר, כל עוד אין פעולה שמכילה את כל מה שנשאר
      // רק מילים בעברית נזרקות. מילה לועזית ("xyz", שם מוצר) היא כנראה מכוונת, ואם היא לא נמצאת אין תוצאות
      const heb = (i) => /^[א-ת]+$/.test(parsed.terms[i]);
      let sel = [...counts.keys()];
      const unknown = sel.filter((i) => counts[i] === 0 && heb(i));
      if (unknown.length && sel.length - unknown.length > unknown.length) sel = sel.filter((i) => !unknown.includes(i));
      const topical = sel.filter((i) => strong[i] > 0 || !heb(i));
      if (topical.length && topical.length < sel.length) sel = topical;
      while (sel.length > 1 && !rows.some((r) => sel.every((i) => r.ts[i] > 0))) {
        const dfs = sel.map((i) => counts[i]);
        const mx = Math.max(...dfs);
        const mn = Math.min(...dfs.filter((x) => x > 0), mx);
        if (mx < 4 * mn) break;
        const next = sel.filter((i) => !(counts[i] === mx && heb(i)));
        if (next.length === sel.length) break;
        sel = next;
      }
      if (sel.length < n && sel.every((i) => counts[i] > 0)) {
        const rest = rows.filter((r) => r.matched < n && sel.every((i) => r.ts[i] > 0));
        for (const r of rest) r.tier = 1;
        list = [...all, ...rest];
        partial = rest.length > 0;
        if (partial) dropped = parsed.terms.filter((_, i) => !sel.includes(i));
      }
    }
    for (const r of list) boost(r);
  }
  list.sort(order);
  // מילה נפוצה: כשיש הרבה התאמות טובות, התאמות חלשות בהרבה (אזכור בודד בתוכן) לא מוצגות, אלא אם ביקשו הכול
  if (n && !wide && list.length > MIN_TRIM) {
    const top = Math.max(...list.map((r) => r.total));
    const keep = list.filter((r, i) => i < MIN_KEEP || r.total >= top * TRIM_RATIO);
    if (keep.length < list.length) {
      hidden = list.length - keep.length;
      list = keep;
    }
  }
  return { items: list.map((r) => ({ id: r.id, score: Math.round(r.total * 10) / 10, matched: r.matched, full: r.tier === 0, via: r.via })), partial, dropped, hidden, counts };
}

/* ───────────────────────── עזרים לתשובה ───────────────────────── */

/**
 * הצעת תיקון: מילים שאינן מופיעות בשום מקום במאגר מוחלפות במילה הקרובה ביותר מאוצר המילים.
 * מחזיר את המשפט המתוקן, או null אם אין מה לתקן.
 */
export function fixedQuery(index, parsed) {
  const fixes = new Map();
  for (const t of parsed.terms) {
    if (t.length < 3) continue;
    const probe = { ...parsed, terms: [t], phrases: [], grade: null, minutes: null };
    if (rank(index.all, probe, { grade: null, known: index.known }).items.length) continue;
    const cands = [t, ...prepTerm(t).variants.filter((v) => v.kind === "own").map((v) => v.s)];
    let best = null;
    let bd = 99;
    let bc = 0;
    for (const c of new Set(cands)) {
      const max = c.length > 5 ? 2 : 1;
      for (const [w, cnt] of index.vocab) {
        const d = lev(c, w, max);
        if (d <= max && (d < bd || (d === bd && cnt > bc))) {
          best = w;
          bd = d;
          bc = cnt;
        }
      }
    }
    if (best) fixes.set(t, best);
  }
  if (!fixes.size) return null;
  return parsed.rawWords.map((w) => fixes.get(w) ?? w).join(" ");
}

/** מונחים להצגת קטע מהטקסט: הביטוי השלם, המילים, ואותן מילים בלי קידומת וסיומת. */
export function snippetTerms(parsed) {
  const out = [];
  const add = (s) => {
    if (s && s.length >= 2 && !out.includes(s)) out.push(s);
  };
  for (const ph of parsed.phrases) add(ph);
  for (const t of parsed.terms) {
    add(t);
    for (const v of prepTerm(t).variants) if (v.kind !== "syn" && v.len >= 3) add(v.s);
  }
  return out.slice(0, 16);
}
