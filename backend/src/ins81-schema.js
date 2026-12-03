// שלב 81: טבלאות היעדים החינוכיים והדוחות החודשיים לרכז. קובץ נפרד כדי ש-db.js לא ייבא את שכבת הנתונים.
export const INS81_SCHEMA = `
CREATE TABLE IF NOT EXISTS ins81_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  target INTEGER NOT NULL,
  manual_done INTEGER NOT NULL DEFAULT 0,
  due TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ins81_goals_user ON ins81_goals(user_id);
CREATE TABLE IF NOT EXISTS ins81_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  month TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, scope, month)
);
`;

