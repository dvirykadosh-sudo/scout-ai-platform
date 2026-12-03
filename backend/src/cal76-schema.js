// שלב 76: טבלאות לוח השנה (חזרתיות, חסימות, שיבוץ מדריכים, הערות ליום, קישורים, יעדים, טיוטות להורים).
// כל הטבלאות נוצרות רק אם אינן קיימות, ולכן הרצה חוזרת על מסד קיים בטוחה.
export const CAL76_SCHEMA = `
CREATE TABLE IF NOT EXISTS schedule_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id INTEGER REFERENCES activities(id) ON DELETE SET NULL,
  title TEXT,
  start_date TEXT NOT NULL,
  until_date TEXT NOT NULL,
  every_weeks INTEGER NOT NULL DEFAULT 1,
  time TEXT,
  duration_min INTEGER,
  group_label TEXT,
  note TEXT,
  remind_days INTEGER,
  room TEXT,
  gear_json TEXT,
  skips_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_series_user ON schedule_series(user_id);
CREATE TABLE IF NOT EXISTS cal_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blocks_dates ON cal_blocks(date_from, date_to);
CREATE TABLE IF NOT EXISTS schedule_guides (
  schedule_id INTEGER NOT NULL REFERENCES schedule(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  responded_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (schedule_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_guides_user ON schedule_guides(user_id);
CREATE TABLE IF NOT EXISTS cal_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cal_notes ON cal_notes(user_id, date);
CREATE TABLE IF NOT EXISTS cal_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cal_links_user ON cal_links(user_id);
CREATE TABLE IF NOT EXISTS cal_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  remind24 INTEGER NOT NULL DEFAULT 0,
  wa24 INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cal_targets (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dim TEXT NOT NULL,
  key TEXT NOT NULL,
  target INTEGER NOT NULL,
  PRIMARY KEY (user_id, dim, key)
);
CREATE TABLE IF NOT EXISTS parent_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  group_label TEXT,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_parent_drafts_user ON parent_drafts(user_id, month);
`;
