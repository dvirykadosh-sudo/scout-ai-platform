// שלב 83: קהילה ושיתוף בין מדריכים. פרופיל עם כינוי בלבד, פרסום לקהילה (עם תור אישור אופציונלי), מעקב, תגובות ודיווחים,
// אוספים משותפים, דירוג הוגן (אחד לכל מדריך), הצעות איחוד, ושיתוף בין שבטים באישור אדמין.
export const C83_SCHEMA = `
CREATE TABLE IF NOT EXISTS c83_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  nick TEXT NOT NULL UNIQUE COLLATE NOCASE,
  bio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS c83_posts (
  activity_id INTEGER PRIMARY KEY REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'published',
  sensitive_json TEXT NOT NULL DEFAULT '[]',
  note TEXT,
  decided_by TEXT,
  published_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_c83_posts_status ON c83_posts(status, published_at);
CREATE TABLE IF NOT EXISTS c83_follows (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, target)
);
CREATE TABLE IF NOT EXISTS c83_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  hidden_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_c83_comments_act ON c83_comments(activity_id, id);
CREATE TABLE IF NOT EXISTS c83_reports (
  comment_id INTEGER NOT NULL REFERENCES c83_comments(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);
CREATE TABLE IF NOT EXISTS c83_collection_members (
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  can_edit INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, user_id)
);
CREATE TABLE IF NOT EXISTS c83_ratings (
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stars INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (activity_id, user_id)
);
CREATE TABLE IF NOT EXISTS c83_merge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  into_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS c83_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
`;
