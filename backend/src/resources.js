// שלב 71: התנגשויות משאבים ביומן. אותו חדר, או אותה קבוצת ציוד מ"ארון הציוד", באותו תאריך ובשעות חופפות.
// הבדיקה היא בין כל המדריכים הפעילים באתר (האתר משרת שבט אחד), וגם בין שני אירועים של אותו מדריך.
// כללים: בלי שעה אין בדיקה (יום שלם הוא לא "חפיפה"). בלי משך נחשב משך הפעולה, ואם אין גם הוא, שעה.
// קובץ טהור (חוץ מהשאילתות) כדי שאפשר יהיה לבדוק אותו בלי שרת.
// שלב 77: קבוצת ציוד שיש לה מלאי בארון השבט נבדקת לפי כמות: נחסם רק כשסך מה שמשובץ בחפיפה ועוד מה שצריך גדול ממה שיש.
// קבוצה בלי מלאי נשארת בכלל של שלב 71 (אותה קבוצה באותה שעה היא התנגשות), כך שהתנהגות קיימת לא משתנה.
import { z } from "zod";
import { GEAR_GROUPS } from "./gear.js";

const LABEL = new Map(GEAR_GROUPS.map((g) => [g.id, g.label]));
export const gearLabel = (id) => LABEL.get(id) ?? id;

/** שם חדר מנורמל להשוואה: בלי ניקוד, גרשיים ורווחים כפולים. "חדר א׳" ו"חדר א'" זהים. */
export const normRoom = (s) =>
  String(s ?? "")
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'״׳`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export const cleanGear = (v) => [...new Set((Array.isArray(v) ? v : []).map(String).filter((id) => LABEL.has(id)))];
export const parseGear = (json) => {
  try {
    return cleanGear(JSON.parse(json || "[]"));
  } catch {
    return [];
  }
};

export const QTY_MAX = 9999;
/** כמויות לפי קבוצה: { קבוצה: מספר שלם 1..9999 }. מתעלם מקבוצות לא מוכרות. */
export const cleanGearQty = (v) => {
  const out = {};
  if (v && typeof v === "object" && !Array.isArray(v)) {
    for (const [k, n] of Object.entries(v)) if (LABEL.has(k) && Number.isInteger(n) && n >= 1 && n <= QTY_MAX) out[k] = n;
  }
  return out;
};
export const parseGearQty = (json) => {
  try {
    return cleanGearQty(JSON.parse(json || "{}"));
  } catch {
    return {};
  }
};

/** סכמת קלט לכמויות באירוע: { קבוצה: כמות }. קבוצות לא מוכרות מסוננות אחר כך ב-cleanGearQty. */
export const gearQtyZ = z.record(z.string().max(24), z.number().int().min(1).max(QTY_MAX)).refine((o) => Object.keys(o).length <= 20, "יותר מדי קבוצות ציוד");
/** מה נשמר באירוע: רק קבוצות שנבחרו וכמותן גדולה מ-1 (ברירת המחדל היא 1). null אם אין. */
export const qtyJson = (gear, qty) => {
  const picked = new Set(cleanGear(gear));
  const out = {};
  for (const [k, n] of Object.entries(cleanGearQty(qty))) if (picked.has(k) && n > 1) out[k] = n;
  return Object.keys(out).length ? JSON.stringify(out) : null;
};

/** סך הכמות התקינה בארון השבט לכל קבוצת ציוד שיש לה מלאי. קבוצה בלי פריטים לא מופיעה (נשארת בכלל הישן). */
export function capacityMap(db) {
  const out = {};
  for (const r of db
    .prepare("SELECT group_id AS g, SUM(MAX(0, qty - qty_damaged)) AS have FROM cb_items WHERE scope = 'tribe' AND archived = 0 AND group_id IS NOT NULL GROUP BY group_id")
    .all()) {
    if (LABEL.has(r.g)) out[r.g] = Number(r.have) || 0;
  }
  return out;
}

const toMin = (t) => {
  const m = /^(\d{2}):(\d{2})$/.exec(String(t ?? ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** חלון זמן של אירוע ביום אחד. null אם אין שעה. */
export function windowOf(time, durationMin) {
  const start = toMin(time);
  if (start === null) return null;
  const d = Number.isFinite(durationMin) && durationMin > 0 ? durationMin : 60;
  return { start, end: Math.min(1440, start + d) };
}
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;

/**
 * cand: { userId, date, time, durationMin, room, gear, gearQty, capacity, excludeId }
 * rows: שורות יומן של אותו שבט (id, user_id, date, time, dur, room, gear_json, gear_qty_json, by_name)
 * capacity: { קבוצה: כמות בארון }. בלי capacity (או בלי הקבוצה בו) חל הכלל הישן.
 * מחזיר רשימת התנגשויות: { id, mine, by, date, time, until, kind: "room" | "gear" | "stock", what, need?, have?, used? }
 * kind "stock": אין מספיק ציוד בארון גם בלי אירוע אחר (id הוא null).
 */
export function findClashes(cand, rows) {
  const w = windowOf(cand.time, cand.durationMin);
  const room = normRoom(cand.room);
  const gear = new Set(cleanGear(cand.gear));
  if (!w || (!room && !gear.size)) return [];
  const qty = cleanGearQty(cand.gearQty);
  const cap = cand.capacity ?? {};
  const out = [];
  const overlapping = [];
  for (const r of rows) {
    if (r.id === cand.excludeId || r.date !== cand.date) continue;
    const rw = windowOf(r.time, r.dur);
    if (!rw || !overlaps(w, rw)) continue;
    const base = { id: r.id, mine: r.user_id === cand.userId, by: r.user_id === cand.userId ? "אתם" : r.by_name || "מדריך/ה", date: r.date, time: r.time, until: hhmm(rw.end === 1440 ? 1439 : rw.end) };
    if (room && normRoom(r.room) === room) out.push({ ...base, kind: "room", what: r.room });
    const rq = parseGearQty(r.gear_qty_json);
    for (const g of parseGear(r.gear_json)) if (gear.has(g)) overlapping.push({ g, base, rw, q: rq[g] ?? 1 });
  }
  for (const g of gear) {
    const rowsG = overlapping.filter((o) => o.g === g);
    if (!Object.hasOwn(cap, g)) {
      for (const o of rowsG) out.push({ ...o.base, kind: "gear", what: gearLabel(g) });
      continue;
    }
    const have = cap[g];
    const need = qty[g] ?? 1;
    if (need > have) {
      out.push({ id: null, mine: true, by: "הארון", date: cand.date, time: cand.time, until: hhmm(w.end === 1440 ? 1439 : w.end), kind: "stock", what: gearLabel(g), need, have, used: 0 });
      continue;
    }
    // שיא השימוש בו-זמנית בתוך חלון האירוע: בודקים בכל נקודת התחלה
    const points = [w.start, ...rowsG.map((o) => Math.max(o.rw.start, w.start))];
    const used = Math.max(0, ...points.map((p) => rowsG.filter((o) => o.rw.start <= p && p < o.rw.end).reduce((n, o) => n + o.q, 0)));
    if (used + need > have) for (const o of rowsG) out.push({ ...o.base, kind: "gear", what: gearLabel(g), need, have, used });
  }
  return out;
}

/** משפט אחד בעברית לכל התנגשות. */
export const clashText = (c) => {
  if (c.kind === "stock") return `בארון יש רק ${c.have} מ"${c.what}" ואתם צריכים ${c.need}`;
  if (c.kind === "gear" && c.have != null) return `הציוד "${c.what}": בארון יש ${c.have}, ${c.used} כבר משובצים ${c.mine ? "אצלכם" : `אצל ${c.by}`} ב-${c.time}–${c.until}, ואתם צריכים עוד ${c.need}`;
  return `${c.kind === "room" ? "החדר" : "הציוד"} "${c.what}" כבר משובץ ${c.mine ? "אצלכם" : `אצל ${c.by}`} ב-${c.time}–${c.until}`;
};

const SELECT = `SELECT s.id, s.user_id, s.date, s.time, COALESCE(s.duration_min, a.duration_min) AS dur, s.room, s.gear_json, s.gear_qty_json, COALESCE(u.display_name, u.username) AS by_name
  FROM schedule s JOIN users u ON u.id = s.user_id LEFT JOIN activities a ON a.id = s.activity_id
  WHERE s.date >= ? AND s.date <= ? AND s.time IS NOT NULL AND s.time <> '' AND (COALESCE(s.room, '') <> '' OR COALESCE(s.gear_json, '') NOT IN ('', '[]'))
    AND u.disabled = 0 ORDER BY s.date, s.time, s.id LIMIT 600`;

/** שורות יומן עם חדר או ציוד, של כל המדריכים הפעילים, בטווח תאריכים. userId נשמר בחתימה כדי שאפשר יהיה להגביל בעתיד לפי שבט. */
export const tribeRows = (db, _userId, from, to) => db.prepare(SELECT).all(from, to);

export function clashesFor(db, cand) {
  return findClashes({ ...cand, capacity: cand.capacity ?? capacityMap(db) }, tribeRows(db, cand.userId, cand.date, cand.date));
}

/** התנגשויות לכל האירועים של המדריך בטווח (לתגיות ביומן). מחזיר Map לפי מזהה אירוע. */
export function clashMap(db, userId, from, to) {
  const rows = tribeRows(db, userId, from, to);
  const capacity = capacityMap(db);
  const out = new Map();
  for (const r of rows) {
    if (r.user_id !== userId) continue;
    const list = findClashes({ userId, date: r.date, time: r.time, durationMin: r.dur, room: r.room, gear: parseGear(r.gear_json), gearQty: parseGearQty(r.gear_qty_json), capacity, excludeId: r.id }, rows);
    if (list.length) out.set(r.id, list);
  }
  return out;
}

/** תפוסת משאבים בטווח: מי תופס מה ומתי. בלי שמות פעולות או קבוצות. */
export function reservations(db, userId, from, to) {
  return tribeRows(db, userId, from, to).map((r) => ({
    id: r.id,
    mine: r.user_id === userId,
    by: r.user_id === userId ? "אתם" : r.by_name || "מדריך/ה",
    date: r.date,
    time: r.time,
    until: hhmm((windowOf(r.time, r.dur)?.end ?? 0) === 1440 ? 1439 : (windowOf(r.time, r.dur)?.end ?? 0)),
    room: r.room || "",
    gear: parseGear(r.gear_json).map((id) => ({ id, label: gearLabel(id), qty: parseGearQty(r.gear_qty_json)[id] ?? 1 })),
  }));
}
