// שלב 79 – וואטסאפ והורים: טבלאות ועמודות חדשות. כל ההגדרות בטוחות להרצה חוזרת על מסד קיים.
// עיקרון: אין כאן שום מונה קליקים. קישור קצר שומר רק את הכתובת, ולא כותב מי לחץ ומתי.
export const WA79_SCHEMA = `
-- קישורים קצרים בלי מעקב: קוד -> כתובת. אין עמודת ספירה, אין יומן קליקים
CREATE TABLE IF NOT EXISTS wa_links (
  code TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  created_by TEXT,
  created_at TEXT NOT NULL
);

-- טיוטות להודעה שבועית להורים ("מה עושים השבוע"). שבוע אחד = טיוטה אחת; לא נשלחת בלי אישור
CREATE TABLE IF NOT EXISTS wa_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'weekly',
  week_start TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  auto INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT,
  sent_at TEXT,
  UNIQUE (kind, week_start)
);

-- כתובות מייל של הורים לניוזלטר. כל כתובת עם קוד הסרה אישי
CREATE TABLE IF NOT EXISTS wa_emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  token TEXT NOT NULL UNIQUE,
  opted_out INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- ניוזלטרים שנשלחו (נושא ו-hash של התוכן, כדי לא לשלוח את אותו מכתב פעמיים)
CREATE TABLE IF NOT EXISTS wa_newsletters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  hash TEXT NOT NULL,
  recipients INTEGER NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_newsletters_hash ON wa_newsletters(hash, created_at);
`;

const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

/** עמודות חדשות בטבלאות מלפני שלב 79 (רק אם חסרות). */
export function migrate79(db) {
  const add = (table, col, ddl) => {
    if (!columnsOf(db, table).includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
  };
  add("wa_jobs", "urgent", "INTEGER NOT NULL DEFAULT 0"); // הודעה דחופה: עוקפת השהיות, עם תקרה יומית
  add("wa_rsvp", "via", "TEXT NOT NULL DEFAULT 'chat'"); // chat | link | manual (סימון ידני "ההורה אישר")
  add("wa_events", "kind", "TEXT NOT NULL DEFAULT 'rsvp'"); // rsvp | approval (אישור הורים לפעילות מיוחדת)
  db.exec("CREATE INDEX IF NOT EXISTS idx_wa_jobs_urgent ON wa_jobs(urgent, created_at)");
}
