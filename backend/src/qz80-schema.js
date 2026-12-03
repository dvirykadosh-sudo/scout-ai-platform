// שלב 80: זירת משחק, חידונים ומקרן. הטבלאות:
//  • qz_questions / qz_sets / qz_images: בנק השאלות של המדריך (פרטי, לפי משתמש).
//  • qz_games / qz_players / qz_answers / qz_fun: חדרי משחק חיים. כינויים בלבד, בלי שמות אמיתיים, ונמחקים אוטומטית (ראו PURGE_DAYS).
//  • qz_leagues / qz_results: ליגה לאורך עונה. נשמרים רק סכומים לפי קבוצה, לא שחקנים.
// הטבלאות של השחקנים והתשובות לא נכללות בגיבויים (scrubSensitive), כמו הצהרות ההורים בשלב 78.

export const QZ80_SCHEMA = `
CREATE TABLE IF NOT EXISTS qz_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qz_images_owner ON qz_images(owner_id);

CREATE TABLE IF NOT EXISTS qz_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('mcq','tf','order','number')),
  topic TEXT NOT NULL DEFAULT '',
  age_band TEXT NOT NULL DEFAULT 'all',
  prompt TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  secs INTEGER NOT NULL DEFAULT 20,
  explain TEXT NOT NULL DEFAULT '',
  image_id INTEGER REFERENCES qz_images(id) ON DELETE SET NULL,
  image_url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qz_questions_owner ON qz_questions(owner_id, topic);

CREATE TABLE IF NOT EXISTS qz_sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  question_ids TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qz_sets_owner ON qz_sets(owner_id);

CREATE TABLE IF NOT EXISTS qz_leagues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  season_start TEXT NOT NULL,
  season_end TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qz_leagues_owner ON qz_leagues(owner_id);

CREATE TABLE IF NOT EXISTS qz_games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('solo','teams')),
  team_scoring TEXT NOT NULL DEFAULT 'sum' CHECK (team_scoring IN ('sum','avg')),
  teams TEXT NOT NULL DEFAULT '[]',
  team_pass TEXT NOT NULL DEFAULT '[]',
  questions TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'lobby' CHECK (state IN ('lobby','question','reveal','end')),
  qi INTEGER NOT NULL DEFAULT 0,
  q_started_at INTEGER NOT NULL DEFAULT 0,
  q_ends_at INTEGER NOT NULL DEFAULT 0,
  v INTEGER NOT NULL DEFAULT 1,
  max_players INTEGER NOT NULL DEFAULT 40,
  league_id INTEGER REFERENCES qz_leagues(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  touched_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_qz_games_owner ON qz_games(owner_id, created_at);
CREATE INDEX IF NOT EXISTS idx_qz_games_ended ON qz_games(ended_at);

CREATE TABLE IF NOT EXISTS qz_players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL REFERENCES qz_games(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  nick TEXT NOT NULL,
  team INTEGER,
  score INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_qz_players_nick ON qz_players(game_id, nick COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS qz_answers (
  game_id INTEGER NOT NULL REFERENCES qz_games(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES qz_players(id) ON DELETE CASCADE,
  qi INTEGER NOT NULL,
  answer TEXT NOT NULL,
  ms INTEGER NOT NULL,
  correct INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game_id, player_id, qi)
);

CREATE TABLE IF NOT EXISTS qz_fun (
  game_id INTEGER NOT NULL REFERENCES qz_games(id) ON DELETE CASCADE,
  player_id INTEGER NOT NULL REFERENCES qz_players(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  PRIMARY KEY (game_id, player_id)
);

CREATE TABLE IF NOT EXISTS qz_results (
  game_id INTEGER NOT NULL REFERENCES qz_games(id) ON DELETE CASCADE,
  league_id INTEGER REFERENCES qz_leagues(id) ON DELETE CASCADE,
  team_name TEXT NOT NULL,
  points INTEGER NOT NULL,
  players INTEGER NOT NULL,
  correct INTEGER NOT NULL,
  answered INTEGER NOT NULL,
  ended_day TEXT NOT NULL,
  PRIMARY KEY (game_id, team_name)
);
CREATE INDEX IF NOT EXISTS idx_qz_results_league ON qz_results(league_id, ended_day);
`;
