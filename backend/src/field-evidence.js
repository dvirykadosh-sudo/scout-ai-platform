// שלב 145: משוב מהשטח. מה שמדריכים רושמים ביומן ההפעלות הפרטי שלהם (כמה פעמים, מעורבות החניכים 1 עד 3, והאם הזמן היה קצר, מתאים או ארוך)
// ומה שנאמר בדירוגים מצטבר לראיה אחת לכל פעולה: "נבדקה בשטח", "הופעלה בשטח", או "כדאי לבדוק" (לאדמין בלבד).
//
// פרטיות: היומן נשאר פרטי. כלפי חוץ יוצאים רק מספרים מצטברים, בלי שמות, בלי שם קבוצה ובלי הערות, ורק אחרי שהצטברו מספיק רישומים
// (FIELD.MIN_RUNS מ-FIELD.MIN_INSTRUCTORS מדריכים לפחות) כדי שאי אפשר יהיה לזהות מדריך בודד מתוך הממוצע.
import { memo } from "./perf88-core.js";

export const FIELD = {
  /** כמה הפעלות, ומכמה מדריכים שונים, צריך כדי שפעולה תיחשב נבדקת (וכדי להציג ממוצעים בכלל). */
  MIN_RUNS: 3,
  MIN_INSTRUCTORS: 2,
  /** מעורבות (1 נמוכה, 3 גבוהה): ממוצע מ-2 ומעלה הוא טוב. ממוצע מתחת ל-1.5 הוא סימן מצוקה, אבל רק כשיש לפחות שלושה דיווחי מעורבות. */
  GOOD_ENGAGEMENT: 2,
  LOW_ENGAGEMENT: 1.5,
  ENGAGEMENT_MIN_N: 2,
  LOW_ENGAGEMENT_MIN_N: 3,
  /** דירוג כוכבים: 3.5 ומעלה טוב, מתחת ל-3 סימן מצוקה (כמו usageSummary), ורק כשיש לפחות שלושה דירוגים. */
  RATING_MIN_N: 3,
  GOOD_RATING: 3.5,
  LOW_RATING: 3,
  /** זמן: כששני שליש ומעלה מהדיווחים אומרים "קצר" או "ארוך" (ולפחות שלושה דיווחים), זו הערה לאדמין. */
  TIMING_MIN_N: 3,
  TIMING_SHARE: 0.6,
};

const FIELD_LEVELS = ["tested", "tried", "watch"];
export const REASON_LABELS = {
  engagement: "מעורבות החניכים נמוכה בהפעלות",
  rating: "דירוג נמוך",
  "timing-long": "המדריכים מדווחים שהזמן ארוך מדי",
  "timing-short": "המדריכים מדווחים שהזמן קצר מדי",
};

const round1 = (x) => Math.round(x * 10) / 10;

/** הצטברות הפעלות ודירוגים לפי פעולה. ids: מערך מזהים (או null לכולן). מחזיר Map של מזהה לאובייקט גולמי. */
export function fieldRows(db, ids = null) {
  const scope = ids ? `WHERE activity_id IN (${ids.map(() => "?").join(",")})` : "";
  const args = ids ?? [];
  const out = new Map();
  if (ids && !ids.length) return out;
  const runs = db
    .prepare(
      `SELECT activity_id AS id, COUNT(*) AS runs, COUNT(DISTINCT user_id) AS instructors,
              COUNT(engagement) AS engN, AVG(engagement) AS eng,
              SUM(CASE WHEN timing = 'short' THEN 1 ELSE 0 END) AS tShort,
              SUM(CASE WHEN timing = 'ok' THEN 1 ELSE 0 END) AS tOk,
              SUM(CASE WHEN timing = 'long' THEN 1 ELSE 0 END) AS tLong
       FROM runs ${scope} GROUP BY activity_id`,
    )
    .all(...args);
  for (const r of runs) out.set(r.id, { id: r.id, runs: r.runs, instructors: r.instructors, engN: r.engN, eng: r.eng, tShort: r.tShort, tOk: r.tOk, tLong: r.tLong, ratingN: 0, ratingAvg: 0 });
  const ratings = db.prepare(`SELECT activity_id AS id, COUNT(*) AS n, AVG(stars) AS avg FROM ratings ${scope} GROUP BY activity_id`).all(...args);
  for (const r of ratings) {
    const row = out.get(r.id);
    if (row) {
      row.ratingN = r.n;
      row.ratingAvg = r.avg;
    }
  }
  return out;
}

/**
 * הרמה של פעולה לפי מה שנצבר. tested = נבדקה בשטח, tried = הופעלה אבל עוד לא מספיק לדעת, watch = הצטברו מספיק רישומים וגם סימן מצוקה
 * (מעורבות או דירוג נמוכים), ו-timing = הערה על הזמן שלא משנה את הרמה.
 * @returns {{level: "tested"|"tried"|"watch"|null, reasons: string[], timing: "long"|"short"|null}}
 */
export function classify(s) {
  if (!s || !s.runs) return { level: null, reasons: [], timing: null };
  const enough = s.runs >= FIELD.MIN_RUNS && s.instructors >= FIELD.MIN_INSTRUCTORS;
  if (!enough) return { level: "tried", reasons: [], timing: null };
  const reasons = [];
  if (s.engN >= FIELD.LOW_ENGAGEMENT_MIN_N && s.eng < FIELD.LOW_ENGAGEMENT) reasons.push("engagement");
  if (s.ratingN >= FIELD.RATING_MIN_N && s.ratingAvg < FIELD.LOW_RATING) reasons.push("rating");
  const tN = s.tShort + s.tOk + s.tLong;
  let timing = null;
  if (tN >= FIELD.TIMING_MIN_N) {
    if (s.tLong / tN >= FIELD.TIMING_SHARE) timing = "long";
    else if (s.tShort / tN >= FIELD.TIMING_SHARE) timing = "short";
  }
  if (reasons.length) return { level: "watch", reasons, timing };
  const goodEngagement = s.engN < FIELD.ENGAGEMENT_MIN_N || s.eng >= FIELD.GOOD_ENGAGEMENT;
  const goodRating = s.ratingN < FIELD.RATING_MIN_N || s.ratingAvg >= FIELD.GOOD_RATING;
  return { level: goodEngagement && goodRating ? "tested" : "tried", reasons, timing };
}

/**
 * מה שמותר להראות לכולם. watch מוצג כ-tried (בלי שיימינג), ומספרים מצטברים רק לפעולה שנבדקה (כבר יש בה מספיק רישומים ממספיק מדריכים).
 * @returns {{level: "tested"|"tried", runs: number, instructors: number, engagement?: {average: number, n: number}, timing?: {short: number, ok: number, long: number}}|null}
 */
export function publicField(s) {
  const c = classify(s);
  if (!c.level) return null;
  const base = { level: c.level === "tested" ? "tested" : "tried", runs: s.runs, instructors: s.instructors };
  if (c.level !== "tested") return base;
  if (s.engN >= FIELD.ENGAGEMENT_MIN_N) base.engagement = { average: round1(s.eng), n: s.engN };
  if (s.tShort + s.tOk + s.tLong >= FIELD.TIMING_MIN_N) base.timing = { short: s.tShort, ok: s.tOk, long: s.tLong };
  return base;
}

/** המצב הציבורי של כמה פעולות בבת אחת (שאילתה מקובצת אחת), Map של מזהה לתקציר. פעולה בלי הפעלות לא נכנסת ל-Map. */
export function publicFieldFor(db, ids) {
  const out = new Map();
  for (const [id, row] of fieldRows(db, ids)) {
    const f = publicField(row);
    if (f) out.set(id, f);
  }
  return out;
}

/** מזהי הפעולות שנבדקו בשטח (לסינון ולמיון), בזיכרון עד שמשתנות הטבלאות הרלוונטיות. */
export function testedIds(db) {
  return memo(db, "field:tested-ids", { tables: ["runs", "ratings"], ttlMs: 60_000 }, () =>
    [...fieldRows(db)].filter(([, row]) => classify(row).level === "tested").map(([id]) => id).sort((a, b) => a - b),
  );
}

/**
 * לאדמין: כמה פעולות בכל רמה, מי מועמדת לחותמת (נבדקה בשטח ועדיין בלי חותמת של הצוות), ומי מבקשת בדיקה.
 * list: הפעולות המפורסמות (אחרי rowToActivity), עם verified.
 */
export function fieldHealth(db, list, { limit = 8 } = {}) {
  const rows = fieldRows(db);
  const counts = Object.fromEntries([...FIELD_LEVELS, "none"].map((k) => [k, 0]));
  const candidates = [];
  const watch = [];
  const timing = [];
  const shape = (a, row, c) => ({
    id: a.id,
    title: a.title,
    ageGroup: a.ageGroup,
    runs: row.runs,
    instructors: row.instructors,
    engagement: row.engN ? { average: round1(row.eng), n: row.engN } : null,
    rating: row.ratingN ? { average: round1(row.ratingAvg), count: row.ratingN } : null,
    reasons: c.reasons.map((key) => ({ key, label: REASON_LABELS[key] })),
  });
  for (const a of list) {
    const row = rows.get(a.id);
    const c = classify(row);
    if (!c.level) {
      counts.none += 1;
      continue;
    }
    counts[c.level] += 1;
    if (c.level === "tested" && !a.verified) candidates.push(shape(a, row, c));
    if (c.level === "watch") watch.push(shape(a, row, c));
    if (c.timing) timing.push({ ...shape(a, row, c), timing: c.timing, label: REASON_LABELS[`timing-${c.timing}`] });
  }
  const bySignal = (x, y) => y.instructors - x.instructors || y.runs - x.runs || x.id - y.id;
  return {
    counts,
    stamped: list.filter((a) => a.verified).length,
    candidates: candidates.sort(bySignal).slice(0, limit),
    candidatesTotal: candidates.length,
    watch: watch.sort((x, y) => (x.engagement?.average ?? 3) - (y.engagement?.average ?? 3) || bySignal(x, y)).slice(0, limit),
    watchTotal: watch.length,
    timing: timing.sort(bySignal).slice(0, limit),
    timingTotal: timing.length,
    thresholds: { runs: FIELD.MIN_RUNS, instructors: FIELD.MIN_INSTRUCTORS },
  };
}
