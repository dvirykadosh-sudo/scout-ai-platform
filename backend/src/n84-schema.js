// שלב 84: מעוז חכם בלי תשלום. תשובות שצוות השבט כתב (סגירת פערים), אגודל לכל תשובה, מטמון תשובות AI לפי שאלה מנורמלת,
// ומונה שימוש יומי לכל משתמש (מקומי / מטמון / AI). שום שיחה לא נשמרת: רק מפתח מנורמל וטקסט מוסתר של השאלה.
export const N84_SCHEMA = `
CREATE TABLE IF NOT EXISTS n84_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  q TEXT NOT NULL,
  answer TEXT NOT NULL,
  links_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  hits INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS n84_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  q TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT '',
  vote INTEGER NOT NULL,
  voter TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (key, voter)
);
CREATE INDEX IF NOT EXISTS idx_n84_feedback_key ON n84_feedback(key);
CREATE TABLE IF NOT EXISTS n84_cache (
  key TEXT PRIMARY KEY,
  answer TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  hits INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS n84_usage (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  local INTEGER NOT NULL DEFAULT 0,
  cache INTEGER NOT NULL DEFAULT 0,
  ai INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
`;
