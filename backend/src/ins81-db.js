// שלב 81 (מסד): איסוף האירועים של מדריך מתוך ההרצות, היומן ומסמכי העורך, בצורה אחידה לחישובי התובנות.
// אותה פעולה באותו יום נספרת פעם אחת (הרצה קודמת לשיבוץ, שקודם לעורך), כמו בתובנות של שלב 61.
import { metaDefaults } from "./routes-write.js";
import { isDate } from "./ins81-core.js";
export { INS81_SCHEMA } from "./ins81-schema.js";


const parse = (s, fb) => {
  try {
    return JSON.parse(s) ?? fb;
  } catch {
    return fb;
  }
};
const iso = (s) => String(s ?? "").slice(0, 10);
const methodNames = (json) =>
  (Array.isArray(parse(json, [])) ? parse(json, []) : [])
    .map((m) => String(typeof m === "string" ? m : (m?.name ?? "")).trim())
    .filter(Boolean)
    .slice(0, 12);
const clean = (s, n = 60) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** משוב חניכים מצטבר לכל פעולה (רק מספרים) */
function kidsByActivity(db, ids) {
  const out = new Map();
  if (!ids.length) return out;
  const uniq = [...new Set(ids)].slice(0, 900);
  const rows = db.prepare(`SELECT activity_id AS id, COUNT(*) AS n, AVG(rating) AS a FROM feedback WHERE activity_id IN (${uniq.map(() => "?").join(",")}) GROUP BY activity_id`).all(...uniq);
  for (const r of rows) out.set(r.id, { n: r.n, avg: Math.round(r.a * 10) / 10 });
  return out;
}

/**
 * כל האירועים של מדריך בטווח. אירוע:
 * {date, time, key, source, activityId, docId, title, value, methods[], minutes, rating, engagement, kids, group, authored, energetic}
 */
export function collectEvents81(db, uid, from, to) {
  if (!isDate(from) || !isDate(to)) return [];
  const seen = new Set();
  const out = [];
  const push = (e) => {
    if (!isDate(e.date) || e.date < from || e.date > to || seen.has(e.key)) return;
    seen.add(e.key);
    out.push(e);
  };
  const runs = db
    .prepare(
      "SELECT r.id, r.activity_id, r.ran_on, r.group_label, r.engagement, a.title, a.leading_value, a.methods_json, a.duration_min, a.owner_id, a.energetic_mode FROM runs r LEFT JOIN activities a ON a.id = r.activity_id WHERE r.user_id = ? AND r.ran_on >= ? AND r.ran_on <= ? ORDER BY r.ran_on, r.id",
    )
    .all(uid, from, `${to}T23:59:59`);
  const sched = db
    .prepare(
      "SELECT s.id, s.activity_id, s.title AS s_title, s.date, s.time, s.duration_min AS s_min, s.group_label, a.title, a.leading_value, a.methods_json, a.duration_min, a.owner_id, a.energetic_mode FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.id",
    )
    .all(uid, from, to);
  const kids = kidsByActivity(
    db,
    [...runs, ...sched].map((r) => r.activity_id).filter(Boolean),
  );
  // שעה ביומן לפעולה שהורצה באותו יום, כדי שגם הרצות ייכנסו לניתוח לפי שעה
  const timeOf = new Map(sched.filter((s) => s.activity_id && s.time).map((s) => [`${s.activity_id}@${s.date}`, s.time]));
  for (const r of runs) {
    const date = iso(r.ran_on);
    push({
      date,
      time: timeOf.get(`${r.activity_id}@${date}`) ?? null,
      key: `a${r.activity_id}@${date}`,
      source: "run",
      activityId: r.activity_id,
      docId: null,
      title: clean(r.title, 120) || "פעולה",
      value: clean(r.leading_value, 40),
      methods: methodNames(r.methods_json),
      minutes: Number(r.duration_min) || 0,
      rating: null,
      engagement: r.engagement ?? null,
      kids: kids.get(r.activity_id) ?? null,
      group: clean(r.group_label),
      authored: r.owner_id === uid,
      energetic: r.energetic_mode === null || r.energetic_mode === undefined ? null : !!r.energetic_mode,
    });
  }
  for (const s of sched) {
    push({
      date: s.date,
      time: s.time || null,
      key: s.activity_id ? `a${s.activity_id}@${s.date}` : `s${s.id}`,
      source: "schedule",
      activityId: s.activity_id ?? null,
      docId: null,
      title: clean(s.title || s.s_title, 120) || "פעולה",
      value: clean(s.leading_value, 40),
      methods: methodNames(s.methods_json),
      minutes: Number(s.s_min ?? s.duration_min) || 0,
      rating: null,
      engagement: null,
      kids: s.activity_id ? (kids.get(s.activity_id) ?? null) : null,
      group: clean(s.group_label),
      authored: s.activity_id ? s.owner_id === uid : false,
      energetic: s.energetic_mode === null || s.energetic_mode === undefined ? null : !!s.energetic_mode,
    });
  }
  for (const d of db.prepare("SELECT id, title, meta_json FROM write_docs WHERE owner_id = ?").all(uid)) {
    let m;
    try {
      m = metaDefaults(parse(d.meta_json, {}));
    } catch {
      continue;
    }
    if (m.template || m.archived) continue;
    const base = { docId: d.id, activityId: null, source: "write", title: clean(d.title, 120) || "פעולה ללא שם", value: clean(m.value, 40), methods: [], minutes: m.minutes ?? 0, engagement: null, kids: null, group: "", authored: true, energetic: null, time: m.startTime || null };
    // הרצה מתועדת (עם דירוג) קודמת לתאריך המתוכנן, כדי שהדירוג לא ילך לאיבוד כשהם באותו יום
    for (const r of m.runs) if (r.date) push({ ...base, date: r.date, key: `w${d.id}@${r.date}`, rating: r.rating || null });
    if (m.date) push({ ...base, date: m.date, key: `w${d.id}@${m.date}`, rating: null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.time ?? "").localeCompare(String(b.time ?? "")));
}

/** רישומי נוכחות כמספרים בלבד: {date, total, came}. השמות לא יוצאים מהפונקציה. */
export function attendanceNumbers(db, uid) {
  const rows = db.prepare("SELECT w.doc_id, w.names_json, w.present_json, w.updated_at, d.meta_json FROM write_attendance w JOIN write_docs d ON d.id = w.doc_id WHERE w.owner_id = ?").all(uid);
  return rows.map((r) => {
    const names = parse(r.names_json, []);
    const present = new Set(parse(r.present_json, []));
    const meta = parse(r.meta_json, {});
    const date = isDate(meta?.date) ? meta.date : iso(r.updated_at);
    return { date, total: Array.isArray(names) ? names.length : 0, came: Array.isArray(names) ? names.filter((n) => present.has(n)).length : 0 };
  });
}

/** שמות מרשימות הנוכחות של המדריך: רק לבדיקה שהדוח לא מכיל אותם. לא נשלחים ללקוח. */
export function attendanceNames(db, uid) {
  const set = new Set();
  for (const r of db.prepare("SELECT names_json FROM write_attendance WHERE owner_id = ?").all(uid)) for (const n of parse(r.names_json, [])) if (typeof n === "string") set.add(n.trim());
  return [...set].filter(Boolean);
}

/** מדריכים אחרים שיש להם לפחות אירוע אחד בטווח */
export function otherActiveUsers(db, uid, from, to) {
  const ids = new Set();
  for (const r of db.prepare("SELECT DISTINCT user_id AS id FROM runs WHERE ran_on >= ? AND ran_on <= ?").all(from, `${to}T23:59:59`)) ids.add(r.id);
  for (const r of db.prepare("SELECT DISTINCT user_id AS id FROM schedule WHERE date >= ? AND date <= ?").all(from, to)) ids.add(r.id);
  ids.delete(uid);
  return [...ids].slice(0, 400);
}
