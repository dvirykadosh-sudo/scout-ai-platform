// שלב 82: בקשות הרשאה ומונה שימוש יומי (למכסות לפי תפקיד). העמודות החדשות בטבלאות קיימות נוספות ב-db.js.
export const T82_SCHEMA = `
CREATE TABLE IF NOT EXISTS t82_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  tribe_role TEXT,
  grades_json TEXT,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  decided_by TEXT,
  decided_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_t82_requests_user ON t82_requests(user_id, status);
CREATE TABLE IF NOT EXISTS t82_usage (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, kind)
);
`;
