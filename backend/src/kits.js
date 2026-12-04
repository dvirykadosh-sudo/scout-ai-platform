// שלב 141: ערכות מוכנות. הלוגיקה: פתרון הערכות מול המאגר החי, שמירה כאוסף אישי ושיבוץ שבועי ביומן.
// הרשימות עצמן נמצאות ב-library/kits.js. שיבוץ עובר במנוע השיבוץ המרוכז של שלב 76 (runBatch), ולכן יש לו אותם כללים:
// חסימות תאריכים, התנגשויות חדרים וציוד, תקרת אירועים ותצוגה מקדימה שלא שומרת כלום.
import { KITS } from "./library/kits.js";
import { KINDS } from "./kinds.js";
import { GRADES } from "./shared/constants.js";
import { nowIso } from "./db.js";
import { addDays, restDays } from "./cal76-core.js";
import { blockFor } from "./cal76-db.js";
import { runBatch } from "./cal76-batch.js";

/** כמה פעמים מזיזים פעולה קדימה כשהתאריך חסום (בקפיצות של הרווח בין המפגשים) לפני שמוותרים עליה. */
export const MAX_SHIFT_TRIES = 8;
export const MAX_COLLECTIONS = 50;
export const EVERY_DAYS = [7, 14];

export const gradeOf = (ageGroup) => (/כיתה\s+(\S+)\s+-/.exec(String(ageGroup || "")) || [])[1] || null;

const gradesLabel = (from, to) => (from === to ? `כיתה ${from}` : `כיתות ${from}–${to}`);

/** ערכה אחת מול המאגר: הפעולות כפי שהן עכשיו (פעולות זרע מפורסמות לפי שם). שם שלא נמצא נספר ב-missing. */
function resolve(db, kit) {
  const find = db.prepare("SELECT id, title, kind, age_group, duration_min, leading_value FROM activities WHERE title = ? AND is_seed = 1 AND status = 'PUBLISHED' ORDER BY id LIMIT 1");
  const items = [];
  let missing = 0;
  for (const it of kit.items) {
    const a = find.get(it.title);
    if (!a) {
      missing += 1;
      continue;
    }
    items.push({ id: a.id, title: a.title, kind: a.kind, kindLabel: KINDS[a.kind]?.label ?? null, ageGroup: a.age_group, grade: gradeOf(a.age_group), durationMin: a.duration_min, leadingValue: a.leading_value, why: it.why });
  }
  const idx = items.map((i) => GRADES.indexOf(i.grade)).filter((n) => n >= 0);
  const from = idx.length ? GRADES[Math.min(...idx)] : null;
  const to = idx.length ? GRADES[Math.max(...idx)] : null;
  return {
    slug: kit.slug,
    title: kit.title,
    summary: kit.summary,
    pocket: !!kit.pocket,
    count: items.length,
    totalMin: items.reduce((s, i) => s + i.durationMin, 0),
    gradeFrom: from,
    gradeTo: to,
    grades: from ? gradesLabel(from, to) : "",
    kinds: [...new Set(items.map((i) => i.kindLabel).filter(Boolean))],
    items,
    missing,
  };
}

/** כל הערכות. ערכה שנשארו בה פחות משתי פעולות (למשל אחרי שמחקו פעולות) לא מוצגת. grade מסנן לפי כיתה, למשל "ז'". */
export function loadKits(db, { grade } = {}) {
  const gi = grade ? GRADES.indexOf(grade) : -1;
  return KITS.map((k) => resolve(db, k)).filter((k) => k.count >= 2 && (gi < 0 || (GRADES.indexOf(k.gradeFrom) <= gi && gi <= GRADES.indexOf(k.gradeTo))));
}

export function loadKit(db, slug) {
  const k = KITS.find((x) => x.slug === slug);
  if (!k) return null;
  const r = resolve(db, k);
  return r.count >= 2 ? r : null;
}

/**
 * שומר את הערכה כאוסף אישי חדש. אם יש כבר אוסף באותו שם מוסיף (2), (3) וכן הלאה.
 * מחזיר { id, name, count } או { error: "LIMIT" } כשהגיעו ל-50 אוספים.
 */
export function saveKitAsCollection(db, userId, kit) {
  const names = new Set(db.prepare("SELECT name FROM collections WHERE owner_id = ?").all(userId).map((r) => r.name));
  if (names.size >= MAX_COLLECTIONS || db.prepare("SELECT COUNT(*) AS c FROM collections WHERE owner_id = ?").get(userId).c >= MAX_COLLECTIONS) return { error: "LIMIT" };
  let name = kit.title.slice(0, 80);
  for (let n = 2; names.has(name) && n < 50; n++) name = `${kit.title.slice(0, 74)} (${n})`;
  db.exec("BEGIN");
  try {
    const id = Number(db.prepare("INSERT INTO collections (owner_id, name, created_at) VALUES (?,?,?)").run(userId, name, nowIso()).lastInsertRowid);
    const add = db.prepare("INSERT OR IGNORE INTO collection_items (collection_id, activity_id, added_at) VALUES (?,?,?)");
    for (const it of kit.items) add.run(id, it.id, nowIso());
    db.exec("COMMIT");
    return { id, name, count: kit.items.length };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** יום חג מלא (ראש השנה, יום כיפור, פסח, שבועות...): לא מקיימים בו מפגש, גם אם המדריך לא חסם חגים ביומן. */
export const isRestDay = (date) => restDays(Number(date.slice(0, 4))).some((h) => h.date === date);

/**
 * תאריכי המפגשים: הראשון בתאריך ההתחלה, וכל אחד אחריו אחרי everyDays ימים (אותו יום בשבוע).
 * תאריך חסום ביומן של המדריך (חופשה, מחנה) או יום חג מלא מוזז קדימה באותו רווח, והמפגשים שאחריו ממשיכים משם.
 * מחזיר [{ date, shiftedDays }].
 */
export function kitDates(db, userId, startDate, count, everyDays = 7) {
  const out = [];
  let d = startDate;
  for (let i = 0; i < count; i++) {
    let shifted = 0;
    for (let tries = 0; tries < MAX_SHIFT_TRIES && (blockFor(db, userId, d) || isRestDay(d)); tries++) {
      d = addDays(d, everyDays);
      shifted += everyDays;
    }
    out.push({ date: d, shiftedDays: shifted });
    d = addDays(d, everyDays);
  }
  return out;
}

/**
 * משבץ סדרת פעולות ביומן: מפגש לכל פעולה, לפי הסדר. series = { label, items: [{ id, title }] }.
 * אפשרויות: startDate (חובה), everyDays (7 או 14), time, groupLabel, preview.
 * התנגשות חדרים וציוד או תאריך חסום שלא ניתן להזיז לא מבטלים את השיבוץ: הפעולה מדולגת ומופיעה ב-skipped.
 * משמש גם לערכות מוכנות (שלב 141) וגם לתכנון חודש אוטומטי (שלב 142).
 */
export function scheduleSeries(db, user, series, { startDate, everyDays = 7, time = "", groupLabel = "", preview = false } = {}) {
  const dates = kitDates(db, user.id, startDate, series.items.length, everyDays);
  const items = series.items.map((it, i) => ({
    activityId: it.id,
    title: it.title,
    date: dates[i].date,
    time,
    durationMin: null,
    groupLabel,
    note: `${series.label}, מפגש ${i + 1} מתוך ${series.items.length}`.slice(0, 300),
    remindDays: null,
    room: "",
    gear: [],
    gearQty: {},
  }));
  const out = runBatch(db, user, items, { onClash: "skip", onBlocked: "skip", preview });
  const planned = out.created.map((c) => ({ id: preview ? null : c.id, date: c.date, title: series.items[c.index].title, activityId: series.items[c.index].id, shiftedDays: dates[c.index].shiftedDays }));
  return { preview, dates: dates.map((d) => d.date), planned, created: preview ? 0 : planned.length, skipped: out.skipped, clashes: out.clashes, blocked: out.blocked };
}

/** משבץ ערכה ביומן. אפשרויות כמו ב-scheduleSeries. */
export const scheduleKit = (db, user, kit, opts) => scheduleSeries(db, user, { label: `ערכה "${kit.title}"`, items: kit.items }, opts);
