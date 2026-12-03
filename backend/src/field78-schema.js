// שלב 78: מצב שטח ובטיחות. הטבלאות כאן מכילות מידע רגיש על ילדים ועל מיקום, ולכן:
//  • הן נמחקות אוטומטית (הצהרות הורים: אחרי מספר ימים שהמדריך קבע; קישורי מיקום: אחרי שעות ספורות),
//  • הן לא נכללות בגיבויים (ראו scrubSensitive: מופעל על כל צילום מסד שיוצא מהשרת),
//  • אין בהן שום שדה רפואי. בכוונה.
import { DatabaseSync } from "node:sqlite";

export const F78_SCHEMA = `
CREATE TABLE IF NOT EXISTS f78_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  place TEXT,
  statement TEXT,
  event_date TEXT NOT NULL,
  keep_days INTEGER NOT NULL CHECK (keep_days BETWEEN 1 AND 60),
  delete_on TEXT NOT NULL,
  closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_f78_forms_owner ON f78_forms(owner_id);
CREATE INDEX IF NOT EXISTS idx_f78_forms_delete ON f78_forms(delete_on);
CREATE TABLE IF NOT EXISTS f78_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id INTEGER NOT NULL REFERENCES f78_forms(id) ON DELETE CASCADE,
  child_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  pickup_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_f78_answers_form ON f78_answers(form_id);
CREATE TABLE IF NOT EXISTS f78_locs (
  token TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  label TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_f78_locs_owner ON f78_locs(owner_id);
CREATE INDEX IF NOT EXISTS idx_f78_locs_exp ON f78_locs(expires_at);
`;

/** טבלאות שלא יוצאות מהשרת בשום גיבוי או צילום (GitHub, קובץ גיבוי, גיבוי מוצפן במייל). */
// שלב 80: גם כינויי השחקנים, תשובותיהם ודירוגי הכיף של חידונים חיים (qz_*), שהם נתוני ילדים. סכומי הקבוצות לליגה (qz_results) לא כוללים שחקנים ונשארים.
export const F78_SENSITIVE_TABLES = ["f78_answers", "f78_forms", "f78_locs", "qz_fun", "qz_answers", "qz_players"];
/** שלב 92: עוד טבלאות עם מידע על ילדים שלא יוצאות בגיבוי ל-GitHub */
export const P92_SENSITIVE_TABLES = ["p92_photo_consents"];

/**
 * מוחק את הטבלאות הרגישות מקובץ צילום (VACUUM INTO) שכבר נוצר, ואז מכווץ אותו כדי שהמידע לא יישאר בעמודים פנויים.
 * לא זורק שגיאה אם הטבלה לא קיימת (מסד ישן). משחזרים מגיבוי: הצהרות וקישורי מיקום פעילים לא יחזרו, וזה מכוון.
 */
export function scrubSensitive(file) {
  const d = new DatabaseSync(file);
  try {
    for (const t of [...F78_SENSITIVE_TABLES, ...P92_SENSITIVE_TABLES]) {
      try {
        d.exec(`DELETE FROM ${t}`);
      } catch {
        /* אין טבלה כזו במסד הזה */
      }
    }
    d.exec("VACUUM");
  } finally {
    d.close();
  }
}
