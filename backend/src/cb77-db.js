// שלב 77: שאילתות משותפות של ארון הציוד (פריטים, יתרות, הרשאות, היסטוריה, התראות, סריקה יומית).
// מבנה: cb77-core.js לוגיקה טהורה, כאן הגישה למסד, ושני קבצי נתיבים (routes-cb77.js, routes-cb77b.js).
import { nowIso } from "./db.js";
import { notify } from "./notify.js";
import { effectiveStaff } from "./accounts.js";
import { addDays, cupboardRole, groupLabel, itemPerms, itemState, normName, soundUnits } from "./cb77-core.js";
import { israelToday } from "./organizer.js";

export const MAX_ITEMS = 1500;
export const MAX_PHOTO_BYTES = 80 * 1024;
export const MAX_PHOTOS_TOTAL = 12 * 1024 * 1024;

export class CbError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** טרנזקציה אחת (IMMEDIATE: נועלת כתיבה מההתחלה, כדי ששתי השאלות של אותו פריט לא יעברו במקביל גם בין תהליכים). */
export function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    throw e;
  }
}

// ───────────────────────── הרשאות ─────────────────────────

export const roleOf = (db, user) => cupboardRole(user, db.prepare("SELECT role FROM cb_roles WHERE user_id = ?").get(user.id)?.role);
export const isSuper = (user) => user?.role === "ADMIN" && (user.staff ?? "SUPER") === "SUPER";

/** מי מקבל התראות מלאי של ארון השבט: מנהלים ראשיים ועורכים מפורשים. */
export function editorIds(db) {
  const ids = new Set();
  for (const u of db.prepare("SELECT id, role, staff_role FROM users WHERE disabled = 0 AND role = 'ADMIN'").all()) if (effectiveStaff(u) === "SUPER") ids.add(u.id);
  for (const r of db.prepare("SELECT r.user_id AS id FROM cb_roles r JOIN users u ON u.id = r.user_id WHERE r.role = 'editor' AND u.disabled = 0").all()) ids.add(r.id);
  return [...ids];
}

// ───────────────────────── פריטים ─────────────────────────

const ITEM_SELECT = `SELECT i.*, (SELECT updated_at FROM cb_photos p WHERE p.item_id = i.id) AS photo_v,
  (SELECT COALESCE(SUM(l.qty - l.returned_qty), 0) FROM cb_loans l WHERE l.item_id = i.id AND l.returned_at IS NULL) AS open_qty FROM cb_items i`;

export const openQty = (db, itemId) => db.prepare("SELECT COALESCE(SUM(qty - returned_qty), 0) AS n FROM cb_loans WHERE item_id = ? AND returned_at IS NULL").get(itemId).n;

/** פריטים שהמשתמש רשאי לראות: כל פריטי השבט ופריטיו האישיים. */
export function visibleItems(db, user, { scope = "all", archived = false } = {}) {
  const where = [];
  const args = [];
  if (scope === "tribe") where.push("i.scope = 'tribe'");
  else if (scope === "mine") {
    where.push("i.scope = 'mine' AND i.owner_id = ?");
    args.push(user.id);
  } else {
    where.push("(i.scope = 'tribe' OR (i.scope = 'mine' AND i.owner_id = ?))");
    args.push(user.id);
  }
  if (!archived) where.push("i.archived = 0");
  return db.prepare(`${ITEM_SELECT} WHERE ${where.join(" AND ")} ORDER BY i.scope DESC, i.name COLLATE NOCASE, i.id LIMIT ${MAX_ITEMS}`).all(...args);
}

/** פריט לפי מזהה, עם בדיקת הרשאה. פריט אישי של אחר נראה כמו פריט שלא קיים. */
export function needItem(db, user, id, role, need = "view") {
  const row = db.prepare(`${ITEM_SELECT} WHERE i.id = ?`).get(id);
  if (!row) throw new CbError(404, "NOT_FOUND", "הפריט לא נמצא");
  const p = itemPerms(role, row, user.id);
  if (!p.view) throw new CbError(404, "NOT_FOUND", "הפריט לא נמצא");
  if (need !== "view" && !p[need]) {
    throw new CbError(403, "FORBIDDEN_ROLE", need === "borrow" ? "בתפקיד שלכם בארון אפשר לצפות בלבד" : row.scope === "tribe" ? "רק עורכי הארון יכולים לשנות פריטים של השבט" : "אפשר לשנות רק פריטים שלכם");
  }
  return row;
}

export function itemDto(row, role, userId, today) {
  const st = itemState(row, row.open_qty ?? 0, today);
  const p = itemPerms(role, row, userId);
  return {
    id: row.id,
    scope: row.scope,
    name: row.name,
    groupId: row.group_id || null,
    groupLabel: row.group_id ? groupLabel(row.group_id) : "",
    qty: row.qty,
    damaged: row.qty_damaged,
    min: row.min_qty,
    unit: row.unit || "",
    price: row.price ?? null,
    location: row.location || "",
    note: row.note || "",
    expiresAt: row.expires_at || null,
    consumable: row.consumable === 1,
    archived: row.archived === 1,
    rev: row.rev,
    photoV: row.photo_v || null,
    ...st,
    can: { edit: p.edit, borrow: p.borrow },
  };
}

export function summaryOf(dtos) {
  const live = dtos.filter((d) => !d.archived);
  return {
    total: live.length,
    out: live.filter((d) => d.stock === "out").length,
    low: live.filter((d) => d.stock === "low").length,
    onLoan: live.filter((d) => d.onLoan > 0).length,
    expired: live.filter((d) => d.expiry === "expired").length,
    soon: live.filter((d) => d.expiry === "soon").length,
    damaged: live.filter((d) => d.damaged > 0).length,
  };
}

/** חיפוש "איפה זה?": שם, מיקום, הערה וקבוצה. מילים בלי ניקוד ובלי רישיות. כל המילים חייבות להופיע. */
export function searchItems(dtos, q) {
  const words = normName(q).split(/\s+/).filter(Boolean);
  if (!words.length) return dtos;
  return dtos.filter((d) => {
    const hay = normName(`${d.name} ${d.location} ${d.note} ${d.groupLabel}`);
    return words.every((w) => hay.includes(w));
  });
}

// ───────────────────────── היסטוריה והתראות ─────────────────────────

export function logEvent(db, itemId, userId, type, delta, note = "") {
  const it = db.prepare("SELECT qty, qty_damaged FROM cb_items WHERE id = ?").get(itemId);
  db.prepare("INSERT INTO cb_events (item_id, user_id, type, delta, qty_after, damaged_after, note, at) VALUES (?,?,?,?,?,?,?,?)").run(itemId, userId ?? null, type, delta | 0, it?.qty ?? 0, it?.qty_damaged ?? 0, String(note || "").slice(0, 300), nowIso());
}

/** עדכון שדות פריט, העלאת גרסה (rev) וזמן. שמות העמודות מגיעים רק מהקוד, לא מהמשתמש. */
export function updateItem(db, id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k) => `${k} = ?`).join(", ");
  db.prepare(`UPDATE cb_items SET ${sets ? `${sets}, ` : ""}rev = rev + 1, updated_at = ? WHERE id = ?`).run(...keys.map((k) => fields[k]), nowIso(), id);
}

/**
 * התראת מלאי: נשלחת פעם אחת בכניסה למצב "נמוך" או "אזל" (לפריטי שבט, לעורכים), ומתאפסת כשהמלאי חוזר.
 * הדגל נשמר בפריט, כך שאין הצפה בכל שינוי קטן.
 */
export function checkLow(db, itemId) {
  const it = db.prepare("SELECT * FROM cb_items WHERE id = ?").get(itemId);
  if (!it || it.archived) return false;
  const sound = soundUnits(it);
  const alert = sound === 0 || (it.min_qty > 0 && sound <= it.min_qty);
  if (alert && !it.low_notified) {
    db.prepare("UPDATE cb_items SET low_notified = 1 WHERE id = ?").run(itemId);
    if (it.scope === "tribe") {
      const text = sound === 0 ? `בארון הציוד: "${it.name}" אזל` : `בארון הציוד: "${it.name}" נמוך (נשארו ${sound}, המינימום ${it.min_qty})`;
      for (const uid of editorIds(db)) notify(db, uid, "cupboard", text, `/cupboard?tab=inventory&item=${it.id}`);
    }
    return true;
  }
  if (!alert && it.low_notified) db.prepare("UPDATE cb_items SET low_notified = 0 WHERE id = ?").run(itemId);
  return false;
}

/**
 * סריקה יומית (נקראת מהתזמון של האתר): פריטים שפג תוקפם או יפוג בקרוב, והשאלות באיחור.
 * כל התראה נשלחת פעם אחת (מפתח ב-cb_alerts_sent), כך שהרצה חוזרת כל כמה דקות לא מציפה.
 */
export function cupboardSweep(db, today = israelToday()) {
  const sent = (key) => {
    if (db.prepare("SELECT 1 FROM cb_alerts_sent WHERE key = ?").get(key)) return true;
    db.prepare("INSERT INTO cb_alerts_sent (key, at) VALUES (?, ?)").run(key, nowIso());
    return false;
  };
  let n = 0;
  const horizon = addDays(today, 14);
  for (const it of db.prepare("SELECT id, scope, owner_id, name, expires_at FROM cb_items WHERE archived = 0 AND expires_at IS NOT NULL AND expires_at <= ? AND qty > 0").all(horizon)) {
    if (sent(`exp:${it.id}:${it.expires_at}`)) continue;
    const when = it.expires_at < today ? "פג תוקפו" : it.expires_at === today ? "פג תוקפו היום" : `יפוג ב-${it.expires_at}`;
    const text = `בארון הציוד: "${it.name}" ${when}`;
    const link = `/cupboard?tab=inventory&item=${it.id}`;
    if (it.scope === "tribe") for (const uid of editorIds(db)) notify(db, uid, "cupboard", text, link);
    else if (it.owner_id) notify(db, it.owner_id, "cupboard", text, link);
    n++;
  }
  // השאלה באיחור: התראה אחת בשבוע לכל השאלה, למי שרשם אותה
  const week = Math.floor(Date.parse(`${today}T00:00:00Z`) / (7 * 86_400_000));
  for (const l of db.prepare("SELECT l.id, l.user_id, l.borrower, l.qty, l.returned_qty, l.due_at, i.name FROM cb_loans l JOIN cb_items i ON i.id = l.item_id WHERE l.returned_at IS NULL AND l.due_at IS NOT NULL AND l.due_at < ?").all(today)) {
    if (!l.user_id || sent(`due:${l.id}:${week}`)) continue;
    notify(db, l.user_id, "cupboard", `בארון הציוד: "${l.name}" (${l.qty - l.returned_qty}) אצל ${l.borrower} צריך היה לחזור ב-${l.due_at}`, "/cupboard?tab=loans");
    n++;
  }
  // ניקוי: מפתחות איחור אחרי 45 יום, מפתחות תוקף אחרי שנה (אחרת פריט שפג תוקפו היה מתריע שוב ושוב), וקבצי סנכרון שדה ישנים
  const cut = new Date(Date.now() - 45 * 86_400_000).toISOString();
  db.prepare("DELETE FROM cb_alerts_sent WHERE key LIKE 'due:%' AND at < ?").run(cut);
  db.prepare("DELETE FROM cb_alerts_sent WHERE at < ?").run(new Date(Date.now() - 400 * 86_400_000).toISOString());
  db.prepare("DELETE FROM cb_field_batches WHERE created_at < ?").run(cut);
  return n;
}

