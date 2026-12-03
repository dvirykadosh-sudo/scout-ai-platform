// שלב 76: שאילתות משותפות ליומן (חסימות, העדפות, שיבוץ מדריכים, מופעי סדרה). קובץ קטן כדי ששני קבצי הנתיבים ישתמשו באותו קוד.
import { findClashes, parseGear, windowOf, overlaps } from "./resources.js";
import { SCHEDULE_SELECT, scheduleRow } from "./organizer.js";
import { daysBetween, wallTime } from "./cal76-core.js";

export const MAX_EVENTS = 1000;

/** חסימות שחלות על המשתמש: אישיות ושל כל השבט (user_id ריק), שחופפות לטווח. */
export function blocksInRange(db, userId, from, to) {
  return db
    .prepare("SELECT id, user_id AS userId, date_from AS dateFrom, date_to AS dateTo, label, kind FROM cal_blocks WHERE (user_id IS NULL OR user_id = ?) AND date_to >= ? AND date_from <= ? ORDER BY date_from, id LIMIT 300")
    .all(userId, from, to)
    .map((b) => ({ ...b, scope: b.userId === null ? "tribe" : "mine" }));
}
export const blockFor = (db, userId, date) => blocksInRange(db, userId, date, date)[0] ?? null;

export function prefsOf(db, userId) {
  const r = db.prepare("SELECT remind24, wa24 FROM cal_prefs WHERE user_id = ?").get(userId);
  // ברירת מחדל: כבוי. תזכורת חדשה (באתר או בוואטסאפ) נדלקת רק אחרי שהמדריך ביקש אותה
  return { remind24: r ? r.remind24 === 1 : false, wa24: r ? r.wa24 === 1 : false };
}

const RSVP = ["pending", "yes", "no", "maybe"];
export const RSVP_STATUSES = RSVP;

/**
 * התנגשות מדריך: אותו מדריך כבר משובץ (בעלים של אירוע, או מוזמן שלא סירב) בשעות חופפות באותו יום.
 * בלי שעה אין בדיקה, כמו בנעילת המשאבים של שלב 71. excludeId = האירוע שמשבצים אליו.
 */
export function guideClashes(db, { userId, date, time, durationMin, excludeId = 0 }) {
  const w = windowOf(time, durationMin);
  if (!w) return [];
  const rows = db
    .prepare(
      `SELECT s.id, s.time, COALESCE(s.title, a.title) AS title, COALESCE(s.duration_min, a.duration_min) AS dur
         FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id
        WHERE s.date = ? AND s.time IS NOT NULL AND s.time <> '' AND s.id <> ?
          AND (s.user_id = ? OR s.id IN (SELECT schedule_id FROM schedule_guides WHERE user_id = ? AND status <> 'no'))`,
    )
    .all(date, excludeId, userId, userId);
  const out = [];
  for (const r of rows) {
    const w2 = windowOf(r.time, r.dur);
    if (w2 && overlaps(w, w2)) out.push({ id: r.id, title: r.title || "פעולה", time: r.time });
  }
  return out;
}
export { findClashes, parseGear };

/** שורות ליומן ICS: האירועים של המדריך ואירועים שהוזמן אליהם ולא סירב. */
export function icsRows(db, userId, from) {
  const own = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? ORDER BY s.date, s.time LIMIT ${MAX_EVENTS}`).all(userId, from);
  const assigned = db
    .prepare(`${SCHEDULE_SELECT} WHERE s.id IN (SELECT schedule_id FROM schedule_guides WHERE user_id = ? AND status <> 'no') AND s.date >= ? ORDER BY s.date, s.time LIMIT 300`)
    .all(userId, from);
  return [...own, ...assigned].map(scheduleRow);
}

/** תזכורת 24 שעות לפני לאירועים שהמדריך שובץ אליהם (ללא כפתור "הוכן", כי האירוע של מדריך אחר). */
export function assignedSoon(db, userId, today, nowMs) {
  if (!prefsOf(db, userId).remind24) return [];
  const rows = db
    .prepare(`${SCHEDULE_SELECT} WHERE s.id IN (SELECT schedule_id FROM schedule_guides WHERE user_id = ? AND status <> 'no') AND s.date >= ? AND s.date <= date(?, '+2 day') ORDER BY s.date, s.time LIMIT 20`)
    .all(userId, today, today);
  const out = [];
  for (const r of rows) {
    const left = daysBetween(today, r.date);
    let hrs = null;
    if (r.time) {
      const w = wallTime(r.date, r.time);
      hrs = Number.isNaN(w.utcMs) ? null : (w.utcMs - nowMs) / 3_600_000;
    }
    const soon = r.time ? hrs !== null && hrs >= 0 && hrs <= 24 : left === 0 || left === 1;
    if (!soon) continue;
    const title = r.a_title || r.title || "פעולה";
    const when = hrs !== null ? (hrs < 1 ? "בעוד פחות משעה" : `בעוד ${Math.floor(hrs)} שעות`) : left === 0 ? "היום" : "מחר";
    out.push({ id: r.id, type: "soon", assigned: true, activityId: r.activity_id ?? null, title, date: r.date, time: r.time || "", daysLeft: left, gear: [], message: `שובצתם: ${when}${r.time ? ` (${r.time})` : ""}: ${title}.` });
  }
  return out;
}
