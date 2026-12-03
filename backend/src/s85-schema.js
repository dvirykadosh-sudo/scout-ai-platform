// שלב 85: עבודה בלי קליטה. תשובות שמורות לפי מפתח מניעת כפילות (תור השינויים מהמכשיר נשלח שוב בבטחה),
// מנויי Push (רק בהסכמה, וכתובת של שירות Push מוכר), ותזכורות שכבר נשלחו.
export const S85_SCHEMA = `
CREATE TABLE IF NOT EXISTS s85_idem (
  owner TEXT NOT NULL,
  key TEXT NOT NULL,
  scope TEXT NOT NULL,
  status INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner, key)
);
CREATE INDEX IF NOT EXISTS idx_s85_idem_at ON s85_idem(created_at);
CREATE TABLE IF NOT EXISTS s85_push (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  hours_before INTEGER NOT NULL DEFAULT 2,
  created_at TEXT NOT NULL,
  last_ok_at TEXT,
  last_msg TEXT,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS s85_push_sent (
  user_id INTEGER NOT NULL,
  schedule_id INTEGER NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, schedule_id)
);
`;
