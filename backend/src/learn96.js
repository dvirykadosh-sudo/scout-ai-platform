// שלב 96: למידה ועזרה בהקשר. משוב "האם זה עזר?", מצב סיור ו"מה חדש" לכל משתמש, ושאלות שהעזרה לא ידעה לענות עליהן.
// הטבלאות נוצרות כאן (CREATE IF NOT EXISTS), בלי העלאת גרסת סכמה.
export const LEARN96_SCHEMA = `
CREATE TABLE IF NOT EXISTS learn96_helpful (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  helpful INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learn96_helpful_key ON learn96_helpful(key, created_at);
CREATE TABLE IF NOT EXISTS learn96_state (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS learn96_unanswered (
  q TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 1,
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL
);
`;

export const STATE_KEYS = { tour: /^(done|dismissed)$/, whatsnew: /^\d{1,6}$/, joinguide: /^(done)$/ };
const MAX_UNANSWERED = 500;

/** מפתח עמוד לעזרה: אותיות קטנות, ספרות, מקף וקו נטוי בלבד */
export const validKey = (k) => typeof k === "string" && /^[a-z0-9/_-]{1,60}$/.test(k);

/** הסרת פרטים מזהים מטקסט חופשי לפני שמירה */
export function scrubFree(s) {
  return String(s ?? "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[הוסר]")
    .replace(/(?:\+?\d[\d\s-]{7,}\d)/g, "[הוסר]")
    .replace(/\s+/g, " ")
    .trim();
}

export function recordHelpful(db, { key, helpful, note }, now = new Date().toISOString()) {
  if (!validKey(key)) throw Object.assign(new Error("מפתח עמוד לא תקין"), { code: "BAD_KEY" });
  const n = scrubFree(note).slice(0, 300) || null;
  db.prepare("INSERT INTO learn96_helpful (key, helpful, note, created_at) VALUES (?,?,?,?)").run(key, helpful ? 1 : 0, n, now);
  db.prepare("DELETE FROM learn96_helpful WHERE created_at < ?").run(new Date(Date.parse(now) - 400 * 86_400_000).toISOString());
}

/** סיכום לאדמין: לפי עמוד, כמה "עזר" וכמה "לא עזר", הכי בעייתיים קודם (לפחות 3 תשובות) */
export function helpfulSummary(db) {
  const rows = db.prepare("SELECT key, SUM(helpful) AS yes, SUM(1 - helpful) AS no, COUNT(*) AS n FROM learn96_helpful GROUP BY key").all();
  const withNotes = rows.map((r) => ({ ...r, ratio: r.n ? r.yes / r.n : 1, notes: db.prepare("SELECT note FROM learn96_helpful WHERE key = ? AND helpful = 0 AND note IS NOT NULL ORDER BY id DESC LIMIT 5").all(r.key).map((x) => x.note) }));
  return withNotes.filter((r) => r.n >= 3).sort((a, b) => a.ratio - b.ratio || b.n - a.n).concat(withNotes.filter((r) => r.n < 3));
}

/** שאילתת חיפוש בעזרה שלא הניבה תשובה. מנורמלת, בלי פרטים מזהים, ומוגבלת בכמות */
export function normQuery(q) {
  const clean = scrubFree(q);
  if (clean.includes("[הוסר]")) return "";
  const s = clean.replace(/[^\p{L}\p{N}\s'"-]/gu, "").replace(/\s+/g, " ").slice(0, 80).trim();
  return s.length >= 2 ? s : "";
}
export function recordUnanswered(db, q, now = new Date().toISOString()) {
  const s = normQuery(q);
  if (!s) return false;
  db.prepare("INSERT INTO learn96_unanswered (q, n, first_at, last_at) VALUES (?,1,?,?) ON CONFLICT(q) DO UPDATE SET n = n + 1, last_at = excluded.last_at").run(s, now, now);
  const c = db.prepare("SELECT COUNT(*) AS c FROM learn96_unanswered").get().c;
  if (c > MAX_UNANSWERED) db.prepare("DELETE FROM learn96_unanswered WHERE q IN (SELECT q FROM learn96_unanswered ORDER BY n ASC, last_at ASC LIMIT ?)").run(c - MAX_UNANSWERED);
  return true;
}
export const topUnanswered = (db, limit = 30) => db.prepare("SELECT q, n, last_at FROM learn96_unanswered ORDER BY n DESC, last_at DESC LIMIT ?").all(limit);

export function getState(db, userId) {
  return Object.fromEntries(db.prepare("SELECT key, value FROM learn96_state WHERE user_id = ?").all(userId).map((r) => [r.key, r.value]));
}
export function setState(db, userId, key, value, now = new Date().toISOString()) {
  const re = STATE_KEYS[key];
  if (!re || !re.test(String(value))) throw Object.assign(new Error("מפתח או ערך לא תקינים"), { code: "BAD_STATE" });
  db.prepare("INSERT INTO learn96_state (user_id, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run(userId, key, String(value), now);
}
