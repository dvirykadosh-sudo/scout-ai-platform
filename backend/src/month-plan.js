// שלב 142: תכנון חודש אוטומטי מהמאגר. בוחרים כיתה, כמה מפגשים ומתי מתחילים, והמערכת בונה סדרה מאוזנת של פעולות קיימות:
// מקצב קבוע של סוגי פעולה (פתיחה בערך, חברתית, שטח, שיא), פעולת חג כשחג חל באותו שבוע, בלי פעולות שהמדריך כבר שיבץ או העביר,
// ותאריכים שמדלגים על חסימות היומן. לכל מפגש יש הסבר קצר ושלוש חלופות להחלפה. השיבוץ עצמו עובר ב-scheduleSeries (מנוע שלב 76).
import { GRADES } from "./shared/constants.js";
import { KINDS } from "./kinds.js";
import { addDays, holidaysForYear } from "./cal76-core.js";
import { gradeOf, kitDates } from "./kits.js";

export const MIN_WEEKS = 2;
export const MAX_WEEKS = 8;
export const MAX_VARIANT = 9;
export const ALTERNATIVES = 3;
/** כמה פעולות אפשר לבקש להימנע מהן ב"תכנון אחר" (כל מה שהוצג עד עכשיו). */
export const MAX_AVOID = 60;
/** מחיר פעולה שכבר הוצגה בתוכנית קודמת: יקר מכיתה סמוכה (40) וזול מסוג פעולה לא קשור (60), כך שהמקצב נשמר. */
const AVOID_PENALTY = 50;

/** סוג הפעולה בכל מפגש. ערך פותח, שיא באמצע ובסוף, חברתית ושטח לגיוון, סיכום כשיש מספיק מפגשים. */
export const RHYTHMS = {
  2: ["value", "peak"],
  3: ["value", "content", "peak"],
  4: ["value", "content", "social", "peak"],
  5: ["value", "content", "social", "content", "peak"],
  6: ["value", "content", "social", "peak", "field", "summary"],
  7: ["value", "content", "social", "peak", "content", "field", "summary"],
  8: ["value", "content", "social", "peak", "content", "field", "value", "summary"],
};

/** כשאין פעולה פנויה מהסוג המבוקש בכיתה: אילו סוגים מתאימים הכי קרוב, לפי הסדר. */
const FALLBACK = {
  peak: ["social", "field", "content"],
  value: ["content", "intro", "summary"],
  content: ["value", "social", "intro"],
  social: ["field", "peak", "content"],
  field: ["social", "peak", "content"],
  intro: ["value", "social", "content"],
  summary: ["value", "content", "intro"],
};

/** משפט קצר לכל סוג: למה הוא נמצא במקום הזה בחודש. */
export const KIND_WHY = {
  value: "פעולת ערך: פותחת את החודש בשיחה על ערך אחד.",
  content: "פעולת תוכן: מרחיבה ידע ומחשבה.",
  social: "פעולה חברתית: מחזקת את הקבוצה.",
  field: "פעולת שטח: יוצאים מהחדר.",
  peak: "שיא: המפגש שהחניכים יזכרו.",
  summary: "סיכום: סוגרים את התקופה ומסתכלים אחורה.",
  intro: "פעולת מבוא: מחממת את הקבוצה.",
};

/** מילים שמזהות פעולה של חג, לפי שם החג בלוח השנה של המערכת. מחפשים בשם הפעולה ובתגיות שלה. */
export const HOLIDAY_WORDS = {
  "ראש השנה": ["ראש השנה"],
  "יום כיפור": ["יום כיפור", "כיפור"],
  "סוכות": ["סוכות", "סוכה"],
  "חול המועד סוכות": ["סוכות", "סוכה"],
  "שמיני עצרת ושמחת תורה": ["שמחת תורה", "שמיני עצרת"],
  'ט"ו בשבט': ['ט"ו בשבט'],
  "פורים": ["פורים"],
  "פסח": ["פסח"],
  "חול המועד פסח": ["פסח"],
  "שביעי של פסח": ["פסח"],
  'ל"ג בעומר': ['ל"ג בעומר'],
  "יום ירושלים": ["יום ירושלים"],
  "שבועות": ["שבועות"],
  'ט"ו באב': ['ט"ו באב'],
  "חנוכה": ["חנוכה"],
  "יום השואה והגבורה": ["שואה"],
  "יום הזיכרון לחללי מערכות ישראל": [/יום הזיכרון(?! לשואה)/], // לא יום הזיכרון לשואה: זה חג אחר, עם שם החג "יום השואה והגבורה"
  "יום העצמאות": ["יום העצמאות"],
  "תשעה באב": ["תשעה באב", "ט' באב"],
};
const HOLIDAY_ORDER = { chag: 0, memorial: 1, minor: 2, vacation: 3, fast: 4 };

/**
 * חיפוש מילה בעברית עם גבולות: לא בתוך מילה ארוכה יותר ("פורים" לא נמצא ב"סיפורים"), ועם אותיות שימוש קדומות (ב, ל, ה, ו, מ, ש, כ).
 * גרש וגרשיים בשתי הצורות (' " וגם ׳ ״).
 */
const HEB = "\\u05D0-\\u05EA";
const wordRe = (w) => new RegExp(`(?<![${HEB}])[והבלמשכ]{0,2}${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/"/g, "[\"\u05F4]").replace(/'/g, "['\u05F3]")}(?![${HEB}])`);
const GROUP_RE = [...new Map(Object.values(HOLIDAY_WORDS).map((w) => [w.join("|"), w])).entries()].map(([key, words]) => ({ key, res: words.map((w) => (w instanceof RegExp ? w : wordRe(w))) }));

/**
 * לאילו חגים הפעולה שייכת: Map מקבוצת מילים (מפתח החג) לעוצמת ההתאמה. מילה בשם הפעולה = 120. מילה בתגיות של פעולה עם התגית "חג" = 80.
 * פעולה עם התגית "חג" בלי שום חג מזוהה (למשל "סיכום חג") נחשבת עונתית לחג לא ידוע, ולכן לא מוצעת מחוץ לעונה.
 */
export function seasonOf(title, tagText, chag) {
  const hits = new Map();
  for (const g of GROUP_RE) {
    const inTitle = g.res.some((re) => re.test(title));
    const inTags = chag && g.res.some((re) => re.test(tagText));
    if (inTitle || inTags) hits.set(g.key, inTitle ? 120 : 80);
  }
  return hits;
}

const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
const gradeIdx = (g) => GRADES.indexOf(g);
/** ג'יטר קטן ויציב: אותה כיתה ואותו variant נותנים תמיד אותה תוכנית, וכל variant אחר נותן תוכנית אחרת. */
const jitter = (id, variant, slot) => (variant ? ((id * 2654435761 + variant * 40503 + slot * 977) >>> 0) % 7 : 0);

/** חגים שחלים בטווח תאריכים, כל חג פעם אחת (לפי קבוצת המילים שלו), מסודרים לפי חשיבות. */
function holidaysIn(from, to) {
  const years = new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))]);
  const found = new Map();
  for (const y of years) {
    for (const h of holidaysForYear(y)) {
      const words = HOLIDAY_WORDS[h.name];
      if (!words || h.date < from || h.date > to) continue;
      const key = words.join("|");
      const cur = found.get(key);
      if (!cur || (HOLIDAY_ORDER[h.kind] ?? 9) < (HOLIDAY_ORDER[cur.kind] ?? 9)) found.set(key, { ...h, key, words });
    }
  }
  return [...found.values()].sort((a, b) => (HOLIDAY_ORDER[a.kind] ?? 9) - (HOLIDAY_ORDER[b.kind] ?? 9) || a.date.localeCompare(b.date));
}

/**
 * הפעולות שמותר להציע: מפורסמות, מכיתה אחת ומהכיתות הסמוכות לה. פעולה שהמדריך כבר שיבץ או העביר מסומנת seen.
 * פעולה של מדריכים נכנסת רק אם קיבלה דירוג טוב (לפחות שני דירוגים, ממוצע 4), כדי שהחודש לא יסתמך על תוכן שלא נבדק.
 */
function loadPool(db, userId, grade, avoid) {
  const gi = gradeIdx(grade);
  const seen = new Set([
    ...db.prepare("SELECT DISTINCT activity_id AS id FROM schedule WHERE user_id = ? AND activity_id IS NOT NULL").all(userId).map((r) => r.id),
    ...db.prepare("SELECT DISTINCT activity_id AS id FROM runs WHERE user_id = ?").all(userId).map((r) => r.id),
  ]);
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.kind, a.age_group, a.duration_min, a.leading_value, a.tags_json, a.is_seed,
              (SELECT AVG(stars) FROM ratings r WHERE r.activity_id = a.id) AS avg,
              (SELECT COUNT(*) FROM ratings r WHERE r.activity_id = a.id) AS votes
         FROM activities a WHERE a.status = 'PUBLISHED' ORDER BY a.id`,
    )
    .all();
  const out = [];
  for (const r of rows) {
    const g = gradeOf(r.age_group);
    const dist = g ? Math.abs(gradeIdx(g) - gi) : 99;
    if (dist > 1) continue;
    if (!r.is_seed && !(r.votes >= 2 && r.avg >= 4)) continue;
    let tags = [];
    try {
      tags = JSON.parse(r.tags_json || "[]");
    } catch {
      tags = [];
    }
    const chag = tags.includes("חג");
    const hits = seasonOf(r.title, tags.join(" "), chag);
    out.push({
      id: r.id,
      title: r.title,
      kind: r.kind && KINDS[r.kind] ? r.kind : "content",
      grade: g,
      dist,
      durationMin: r.duration_min,
      leadingValue: r.leading_value,
      hits,
      seasonal: chag || hits.size > 0,
      avg: r.votes >= 2 ? r.avg : null,
      seen: seen.has(r.id),
      avoid: avoid.has(r.id),
    });
  }
  return out;
}

const view = (c) => ({ id: c.id, title: c.title, kind: c.kind, kindLabel: KINDS[c.kind]?.label ?? null, grade: c.grade, durationMin: c.durationMin, leadingValue: c.leadingValue });

/** כמה עולה לקחת פעולה מסוג אחר: סוג קרוב עולה מעט, סוג לא קשור עולה הרבה. */
function kindPenalty(kind, want) {
  if (kind === want) return 0;
  const i = (FALLBACK[want] ?? []).indexOf(kind);
  return i >= 0 ? [15, 25, 35][i] : 60;
}

/** ציון התאמה של פעולה למקום בחודש. גבוה יותר טוב. כיתה סמוכה עולה יותר מסוג פעולה קרוב. פעולה שכבר שובצה עולה הכי הרבה. */
function score(c, want, slot, prev, variant) {
  let s = -c.dist * 40 - kindPenalty(c.kind, want);
  if (c.seen) s -= 100;
  if (c.avoid) s -= AVOID_PENALTY;
  if (c.avg !== null) s += (c.avg - 3) * 6;
  s -= Math.min(20, Math.abs(c.durationMin - (want === "peak" ? 75 : 50)) / 6);
  if (prev && norm(prev.leadingValue) === norm(c.leadingValue)) s -= 8;
  return s + jitter(c.id, variant, slot);
}

const holidayHit = (c, holiday) => c.hits.get(holiday.key) ?? 0;
const byBest = (a, b) => b.s - a.s || a.c.id - b.c.id;

/**
 * בונה תוכנית: { grade, startDate, everyDays, weeks, variant, slots, summary }.
 * slots[i] = { index, date, shiftedDays, kind, kindLabel, activity, why, holiday, alternatives }.
 * variant (0 עד 9) נותן תוכנית אחרת לאותם נתונים, לכפתור "תכנון אחר". avoid = מזהי פעולות שכבר הוצגו, והן עולות ביוקר כדי שהתוכנית תהיה חדשה.
 */
export function planMonth(db, user, { grade, startDate, weeks = 4, everyDays = 7, variant = 0, avoid = [] }) {
  const rhythm = RHYTHMS[weeks];
  const pool = loadPool(db, user.id, grade, new Set(avoid));
  const dates = kitDates(db, user.id, startDate, weeks, everyDays);
  const taken = new Set();
  const usedHolidays = new Set();
  const picks = [];

  for (let i = 0; i < weeks; i++) {
    const free = pool.filter((c) => !taken.has(c.id));
    const prev = picks[i - 1]?.c ?? null;
    const window = holidaysIn(dates[i].date, addDays(dates[i].date, everyDays - 1)).filter((h) => !usedHolidays.has(h.key));
    let chosen = null;
    let holiday = null;
    for (const h of window) {
      const hits = free.map((c) => ({ c, h: holidayHit(c, h) })).filter((x) => x.h > 0);
      if (!hits.length) continue;
      const best = hits.map((x) => ({ c: x.c, s: x.h + score(x.c, rhythm[i], i, prev, variant) })).sort(byBest)[0];
      chosen = best.c;
      holiday = h;
      break;
    }
    // בלי חג בשבוע הזה: רק פעולות שלא קשורות לחג מסוים, כדי לא להציע יום כיפור בדצמבר
    if (!chosen) chosen = free.filter((c) => !c.seasonal).map((c) => ({ c, s: score(c, rhythm[i], i, prev, variant) })).sort(byBest)[0]?.c ?? null;
    if (!chosen) break;
    taken.add(chosen.id);
    if (holiday) usedHolidays.add(holiday.key);
    picks.push({ c: chosen, holiday, want: rhythm[i] });
  }

  const slots = picks.map(({ c, holiday, want }, i) => {
    const spare = pool.filter((x) => !taken.has(x.id) && (!x.seasonal || (holiday && x.hits.has(holiday.key))));
    const ranked = spare.map((x) => ({ c: x, s: score(x, want, i, picks[i - 1]?.c ?? null, 0) + (holiday ? holidayHit(x, holiday) : 0) })).sort(byBest);
    const why = [];
    if (holiday) why.push(`${holiday.name} בשבוע הזה, ולכן נבחרה פעולה שמתאימה לו.`);
    else why.push(KIND_WHY[c.kind] ?? KIND_WHY.content);
    if (c.dist > 0) why.push(`הפעולה כתובה לכיתה ${c.grade}, כדאי להתאים אותה.`);
    if (c.seen) why.push("שימו לב: כבר שיבצתם או העברתם את הפעולה הזו.");
    return {
      index: i,
      date: dates[i].date,
      shiftedDays: dates[i].shiftedDays,
      kind: c.kind,
      kindLabel: KINDS[c.kind]?.label ?? null,
      activity: view(c),
      why: why.join(" "),
      holiday: holiday ? holiday.name : null,
      adapted: c.dist > 0,
      reused: c.seen,
      alternatives: ranked.slice(0, ALTERNATIVES).map((x) => view(x.c)),
    };
  });

  const kinds = new Map();
  for (const s of slots) kinds.set(s.kind, (kinds.get(s.kind) ?? 0) + 1);
  return {
    grade,
    startDate,
    everyDays,
    weeks,
    variant,
    slots,
    summary: {
      count: slots.length,
      totalMin: slots.reduce((t, s) => t + s.activity.durationMin, 0),
      kinds: [...kinds.entries()].map(([kind, count]) => ({ kind, label: KINDS[kind]?.label ?? kind, count })),
      holidays: slots.filter((s) => s.holiday).map((s) => s.holiday),
      reused: slots.filter((s) => s.reused).length,
      adapted: slots.filter((s) => s.adapted).length,
    },
  };
}

/** הפעולות שנבחרו (אחרי החלפות) כפי שהן במאגר: מחזיר { items:[{id,title}], missing }. מפורסמות בלבד, בלי כפילויות. */
export function resolveActivities(db, ids) {
  const find = db.prepare("SELECT id, title FROM activities WHERE id = ? AND status = 'PUBLISHED'");
  const items = [];
  const missing = [];
  for (const id of ids) {
    const r = find.get(id);
    if (r) items.push({ id: r.id, title: r.title });
    else missing.push(id);
  }
  return { items, missing };
}
