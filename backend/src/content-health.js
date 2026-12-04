// שלב 144: בריאות התוכן. לוח לאדמין שמפעיל על כל המאגר את מה שכבר קיים לכל פעולה בנפרד (ציון איכות, פרטיות, כפילויות, חגים, כיסוי),
// כדי לדעת מה לשפר קודם: אילו פעולות חלשות ולמה, באיזה צד המאגר חלש בממוצע, איפה יש חללים בין סוג פעולה לשכבה, ומה לא מכוסה לפני החג הבא.
// הכול קריאה בלבד. החישוב לוקח כ-130 מ"ש על 226 פעולות, ולכן נשמר בזיכרון עד שמשתנה טבלה (ראו cachedContentHealth).
import { rowToActivity } from "./activities.js";
import { jaccard, sig } from "./care.js";
import { fieldHealth } from "./field-evidence.js";
import { coverage } from "./content-coverage.js";
import { KINDS, KIND_IDS } from "./kinds.js";
import { holidayCoverage, qualityReport, QUALITY_LABELS, QUALITY_WEIGHTS } from "./lab74.js";
import { memo } from "./perf88-core.js";
import { privacyScan } from "./privacy-scan.js";
import { GRADES } from "./shared/constants.js";
import { norm } from "./smart-search.js";

/** כמה פעולות חלשות מוצגות (בסך הכול, ולכל תחום בנפרד). */
export const WEAK_LIMIT = 10;
export const WEAK_BY_DIMENSION = 8;
/** ציון מ-85 ומעלה בתחום אחד נחשב טוב ואין מה להציג עליו (כמו ב-qualityReport). */
export const GOOD_DIMENSION = 85;
/** תא של סוג x שכבה עם עד כמה פעולות נחשב דליל (0 הוא חלל מלא). */
export const THIN_MAX = 1;
/** דמיון מינימלי (ז'קארד, כמו בבדיקת כפילות בעורך) שמעליו שתי פעולות נחשבות קרובות מדי. */
export const DUPLICATE_MIN = 0.5;
/** השוואת כפילויות היא כל זוג, לכן רק 600 הפעולות האחרונות (כ-150 מ"ש). */
export const DUPLICATE_SCAN_MAX = 600;
/** ציון מתחת לזה בתחום אחד נספר כ"חלש" באותו תחום. */
export const LOW_DIMENSION = 50;
/** כמה ימים קדימה בודקים חגים בלי פעולה. */
export const HOLIDAY_DAYS = 120;

const GRADE_LABELS = ["מצוינת", "טובה", "בסדר, כדאי לשפר", "דורשת עבודה"];
const pick = (a) => ({ id: a.id, title: a.title, kind: a.kind ?? null, ageGroup: a.ageGroup });
const avg = (nums) => (nums.length ? Math.round(nums.reduce((s, x) => s + x, 0) / nums.length) : null);

/** חציון של מערך ממוין (null כשריק). */
const medianOf = (sorted) => {
  const n = sorted.length;
  if (!n) return null;
  return n % 2 ? sorted[(n - 1) / 2] : Math.round((sorted[n / 2 - 1] + sorted[n / 2]) / 2);
};

/** ציון האיכות של כל המאגר: ממוצע, התפלגות לפי דירוג, ממוצע לכל תחום, והפעולות החלשות ביותר עם הסיבה. */
export function qualitySummary(list, { weakLimit = WEAK_LIMIT } = {}) {
  const reps = list.map((a) => ({ a, q: qualityReport(a) }));
  const scores = reps.map((r) => r.q.overall).sort((x, y) => x - y);
  const grades = GRADE_LABELS.map((label) => ({ label, count: reps.filter((r) => r.q.grade === label).length }));
  const dimensions = Object.keys(QUALITY_WEIGHTS).map((key) => {
    const s = reps.map((r) => r.q.dimensions.find((d) => d.key === key)?.score ?? 0);
    return { key, label: QUALITY_LABELS[key], weight: QUALITY_WEIGHTS[key], average: avg(s), low: s.filter((x) => x < LOW_DIMENSION).length };
  });
  const weakest = [...reps]
    .sort((x, y) => x.q.overall - y.q.overall || x.a.id - y.a.id)
    .slice(0, weakLimit)
    .map(({ a, q }) => {
      const t = q.top[0];
      return { ...pick(a), kindLabel: KINDS[a.kind]?.label ?? "", overall: q.overall, grade: q.grade, tip: t ? { key: t.key, label: t.label, text: t.tip } : null };
    });
  // לכל תחום: הפעולות עם הציון הנמוך ביותר בו, שיש מה להגיד עליהן (כדי לשבת על תחום אחד בכל פעם)
  const weakestBy = Object.fromEntries(
    dimensions.map(({ key }) => [
      key,
      reps
        .map(({ a, q }) => ({ a, d: q.dimensions.find((x) => x.key === key) }))
        .filter(({ d }) => d && d.score < GOOD_DIMENSION && d.tip)
        .sort((x, y) => x.d.score - y.d.score || x.a.id - y.a.id)
        .slice(0, WEAK_BY_DIMENSION)
        .map(({ a, d }) => ({ ...pick(a), score: d.score, tip: d.tip })),
    ]),
  );
  const lowest = dimensions.length ? [...dimensions].sort((x, y) => (x.average ?? 101) - (y.average ?? 101))[0] : null;
  return { average: avg(scores), median: medianOf(scores), grades, dimensions, weakest, weakestBy, focus: lowest && lowest.average !== null ? { key: lowest.key, label: lowest.label, average: lowest.average } : null };
}

/** סוג x שכבה, עם התאים הדלילים (עד THIN_MAX) ממוינים מהריקים והדלילים ביותר. */
export function coverageSummary(list) {
  const c = coverage(list);
  const kinds = KIND_IDS.map((id) => ({ id, label: KINDS[id].label }));
  const perKind = Object.fromEntries(kinds.map(({ id }) => [id, GRADES.reduce((s, g) => s + c.grid[id][g], 0)]));
  const thin = [];
  for (const k of kinds) for (const g of GRADES) if (c.grid[k.id][g] <= THIN_MAX) thin.push({ kind: k.id, kindLabel: k.label, grade: g, count: c.grid[k.id][g] });
  thin.sort((x, y) => x.count - y.count || c.perGrade[x.grade] - c.perGrade[y.grade] || GRADES.indexOf(x.grade) - GRADES.indexOf(y.grade) || KIND_IDS.indexOf(x.kind) - KIND_IDS.indexOf(y.kind));
  const placed = Object.values(perKind).reduce((s, x) => s + x, 0);
  return {
    grades: GRADES,
    kinds,
    grid: c.grid,
    perGrade: c.perGrade,
    perKind,
    thin,
    thinMax: THIN_MAX,
    empty: thin.filter((x) => x.count === 0).length,
    unplaced: c.total - placed,
    outdoor: c.outdoor,
    durations: c.dur,
  };
}

/** זוגות פעולות דומים מדי (אותו שם, או דמיון של DUPLICATE_MIN ומעלה), הדומים ביותר ראשונים. */
export function duplicatePairs(list, { min = DUPLICATE_MIN, limit = 10, scanMax = DUPLICATE_SCAN_MAX } = {}) {
  const items = [...list].sort((a, b) => b.id - a.id).slice(0, scanMax);
  const sigs = items.map(sig);
  const titles = items.map((a) => norm(a.title));
  const out = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const sameTitle = !!titles[i] && titles[i] === titles[j];
      const s = jaccard(sigs[i], sigs[j]);
      if (sameTitle || s >= min) out.push({ a: pick(items[i]), b: pick(items[j]), similarity: Math.round(s * 100) / 100, sameTitle });
    }
  }
  out.sort((p, q) => Number(q.sameTitle) - Number(p.sameTitle) || q.similarity - p.similarity || p.a.id - q.a.id);
  return { pairs: out.slice(0, limit), total: out.length, scanned: items.length, of: list.length };
}

/** פעולות שבהן נמצאו פרטים אישיים אפשריים (טלפון, מייל, כתובת, שם), הרגישות ביותר ראשונות. */
export function privacyFlags(list, { limit = 10 } = {}) {
  const flagged = [];
  for (const a of list) {
    const p = privacyScan(a);
    if (p.count) flagged.push({ id: a.id, title: a.title, count: p.count, high: p.high });
  }
  flagged.sort((x, y) => y.high - x.high || y.count - x.count || x.id - y.id);
  return { flagged: flagged.length, items: flagged.slice(0, limit) };
}

/** מה קורה בפועל עם הפעולות: כמה מעולם לא הופעלו, ואילו דורגו נמוך (לפחות 3 דירוגים, ממוצע מתחת ל-3). */
export function usageSummary(db, list) {
  const byId = new Map(list.map((a) => [a.id, a]));
  const ran = new Set(db.prepare("SELECT DISTINCT activity_id AS id FROM runs").all().map((r) => r.id));
  const neverRun = list.filter((a) => !ran.has(a.id)).length;
  const lowRated = db
    .prepare("SELECT activity_id AS id, COUNT(*) AS n, AVG(stars) AS avg FROM ratings GROUP BY activity_id HAVING COUNT(*) >= 3 AND AVG(stars) < 3 ORDER BY AVG(stars), COUNT(*) DESC, activity_id")
    .all()
    .filter((r) => byId.has(r.id))
    .slice(0, 8)
    .map((r) => ({ id: r.id, title: byId.get(r.id).title, ratings: r.n, average: Math.round(r.avg * 10) / 10 }));
  return { neverRun, ranShare: list.length ? Math.round(((list.length - neverRun) / list.length) * 100) : 0, lowRated };
}

/** כמה פעולות בכל מצב: במאגר, ממתינות לאישור, מחוץ למאגר (אורחים) ובארכיון. */
export function queueSummary(db) {
  const m = Object.fromEntries(db.prepare("SELECT status, COUNT(*) AS c FROM activities GROUP BY status").all().map((r) => [r.status, r.c]));
  return { published: m.PUBLISHED ?? 0, pending: m.PENDING ?? 0, unlisted: m.UNLISTED ?? 0, archived: m.ARCHIVED ?? 0 };
}

/** חגים קרובים ומספר הפעולות של כל אחד. gap = אין אף פעולה. */
export function holidaySummary(db, now, days = HOLIDAY_DAYS) {
  const h = holidayCoverage(db, now, days);
  return { days: h.days, gaps: h.gaps, events: h.events.slice(0, 8).map((e) => ({ name: e.name, date: e.date, inDays: e.inDays, have: e.have, gap: e.gap, idea: e.idea })) };
}

/** הלוח כולו. now משפיע רק על החגים. */
export function contentHealth(db, { now = new Date() } = {}) {
  const t0 = Date.now();
  const list = db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED' ORDER BY id").all().map(rowToActivity);
  return {
    generatedAt: new Date(now).toISOString(),
    total: list.length,
    queue: queueSummary(db),
    quality: qualitySummary(list),
    coverage: coverageSummary(list),
    duplicates: duplicatePairs(list),
    privacy: privacyFlags(list),
    usage: usageSummary(db, list),
    field: fieldHealth(db, list),
    holidays: holidaySummary(db, now),
    tookMs: Date.now() - t0,
  };
}

/** כמו contentHealth, בזיכרון עד 5 דקות או עד שמשתנה אחת הטבלאות (פעולות, דירוגים, הפעלות). המפתח כולל תאריך, כדי שהחגים יתעדכנו בחצות. */
export function cachedContentHealth(db, now = new Date()) {
  return memo(db, `content-health:${new Date(now).toISOString().slice(0, 10)}`, { tables: ["activities", "ratings", "runs"], ttlMs: 5 * 60_000 }, () => contentHealth(db, { now }));
}
