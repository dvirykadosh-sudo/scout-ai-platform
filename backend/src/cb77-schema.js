// שלב 77: ארון ציוד ולוגיסטיקה. מלאי עם כמויות, השאלות, היסטוריית מצב, תמונות, ערכות, רשימות אריזה, הרשאות וסנכרון בדיקת שטח.
// כל הטבלאות נוצרות רק אם אינן קיימות, ולכן הרצה חוזרת על מסד קיים בטוחה.
export const CB77_SCHEMA = `
CREATE TABLE IF NOT EXISTS cb_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL DEFAULT 'tribe' CHECK (scope IN ('tribe','mine')),
  owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  group_id TEXT,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 0),
  qty_damaged INTEGER NOT NULL DEFAULT 0 CHECK (qty_damaged >= 0),
  min_qty INTEGER NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  unit TEXT,
  price REAL,
  location TEXT,
  note TEXT,
  expires_at TEXT,
  consumable INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL DEFAULT 1,
  low_notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cb_items_scope ON cb_items(scope, owner_id, archived);
CREATE INDEX IF NOT EXISTS idx_cb_items_group ON cb_items(group_id);
CREATE TABLE IF NOT EXISTS cb_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES cb_items(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  delta INTEGER NOT NULL DEFAULT 0,
  qty_after INTEGER NOT NULL DEFAULT 0,
  damaged_after INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cb_events_item ON cb_events(item_id, id);
CREATE TABLE IF NOT EXISTS cb_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES cb_items(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  borrower TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 1),
  returned_qty INTEGER NOT NULL DEFAULT 0,
  damaged_qty INTEGER NOT NULL DEFAULT 0,
  lost_qty INTEGER NOT NULL DEFAULT 0,
  taken_at TEXT NOT NULL,
  due_at TEXT,
  returned_at TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_cb_loans_item ON cb_loans(item_id, returned_at);
CREATE INDEX IF NOT EXISTS idx_cb_loans_user ON cb_loans(user_id, returned_at);
CREATE TABLE IF NOT EXISTS cb_photos (
  item_id INTEGER PRIMARY KEY REFERENCES cb_items(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cb_kits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL DEFAULT 'tribe' CHECK (scope IN ('tribe','mine')),
  owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  last_checked_at TEXT,
  last_checked_by TEXT,
  last_ok INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cb_kit_items (
  kit_id INTEGER NOT NULL REFERENCES cb_kits(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES cb_items(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 1),
  PRIMARY KEY (kit_id, item_id)
);
CREATE TABLE IF NOT EXISTS cb_roles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('editor','viewer')),
  set_by TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cb_checklists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  date_from TEXT,
  date_to TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cb_checklists_user ON cb_checklists(user_id);
CREATE TABLE IF NOT EXISTS cb_field_batches (
  batch_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cb_alerts_sent (
  key TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
`;
