// שלב 78: לוגיקת השרת של מצב שטח ובטיחות. עקרון: אין כאן שום מידע רפואי, ושום דבר רגיש לא נשמר בלי תאריך מחיקה.
import { randomBytes } from "node:crypto";
import { addDays, isDate } from "./cal76-core.js";
import { israelToday } from "./organizer.js";

export const LIMITS = {
  keepDaysMin: 1,
  keepDaysMax: 60,
  formsPerUser: 20,
  answersPerForm: 300,
  locsPerUser: 5,
  locHoursMin: 1,
  locHoursMax: 12,
  incidentSteps: 12,
  incidentStepLen: 300,
};

/** אסימון לא ניתן לניחוש: 144 ביט, בטוח ל-URL. */
export const newToken = () => randomBytes(18).toString("base64url");
export const TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

/** התאריך האחרון שבו ההצהרות נשמרות: תאריך הפעילות + מספר הימים. אחריו נמחקות. */
export const deleteOn = (eventDate, keepDays) => {
  const n = Math.min(LIMITS.keepDaysMax, Math.max(LIMITS.keepDaysMin, Math.floor(Number(keepDays)) || LIMITS.keepDaysMin));
  return isDate(eventDate) ? addDays(eventDate, n) : null;
};

/** מנקה טקסט חופשי קצר: בלי תווי בקרה ובלי סוגריים משולשים, רווחים מכווצים. */
export const cleanText = (s, max) =>
  String(s ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

export const validPhone = (s) => /^[0-9+\-\s()]{7,20}$/.test(s) && s.replace(/\D/g, "").length >= 7;

/** הצהרה פתוחה להגשה: לא סגורה, ולא אחרי תאריך הפעילות. */
export const formOpen = (form, today = israelToday()) => !form.closed && today <= form.event_date;

/**
 * מחיקה אוטומטית. הצהרות הורים: כל טופס שעבר תאריך המחיקה שלו נמחק יחד עם כל התשובות.
 * קישורי מיקום: נמחקים מיד אחרי שפג התוקף. מחזיר כמה נמחק (לבדיקות וליומן).
 * נקראת מהמשימה התקופתית, וגם לפני כל קריאה או כתיבה ברשימות (כדי שבשרת שנרדם לא יישאר מידע ישן).
 */
export function purgeField78(db, { now = Date.now(), today = israelToday() } = {}) {
  const old = db.prepare("SELECT id FROM f78_forms WHERE delete_on < ?").all(today);
  let answers = 0;
  for (const f of old) {
    answers += db.prepare("DELETE FROM f78_answers WHERE form_id = ?").run(f.id).changes;
    db.prepare("DELETE FROM f78_forms WHERE id = ?").run(f.id);
  }
  const locs = db.prepare("DELETE FROM f78_locs WHERE expires_at <= ?").run(now).changes;
  return { forms: old.length, answers, locs };
}

/** קואורדינטות תקינות, מעוגלות ל-5 ספרות עשרוניות (כמטר אחד). */
export const roundCoord = (n) => Math.round(n * 1e5) / 1e5;

/** נוסח האירוע שאושר על ידי האדמין: נשמר בטבלת ההגדרות, מוצג לכולם (גם בלי התחברות) ונשמר גם במכשיר לשימוש בלי קליטה. */
export const INCIDENT_KEY = "f78.incident";

export function readIncident(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(INCIDENT_KEY);
  if (!row) return { steps: null, approved: false, approvedBy: null, at: null };
  try {
    const v = JSON.parse(row.value);
    const steps = Array.isArray(v.steps) ? v.steps.filter((x) => typeof x === "string").slice(0, LIMITS.incidentSteps) : null;
    return { steps: steps?.length ? steps : null, approved: v.approved === true && !!steps?.length, approvedBy: typeof v.by === "string" ? v.by : null, at: typeof v.at === "string" ? v.at : null };
  } catch {
    return { steps: null, approved: false, approvedBy: null, at: null };
  }
}

export function writeIncident(db, { steps, approved, by, at }) {
  db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(INCIDENT_KEY, JSON.stringify({ steps, approved: !!approved, by, at }));
}
