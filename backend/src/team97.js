// שלב 97: עבודת צוות בשבט. מרחב צוות עם תפקידים (צופה, עורך, מנהל), ספרייה משותפת עם תהליך אישור, משימות, הערות עם אזכורים,
// נעילה רכה, יומן פעילות והעברת מקל. בידוד מלא בין צוותים: מי שאינו חבר מקבל 404, בלי לדעת אם הצוות קיים.
import crypto from "node:crypto";
import { notify } from "./notify.js";

export const T97_SCHEMA = `
CREATE TABLE IF NOT EXISTS t97_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'tribe' CHECK (kind IN ('tribe','grade')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS t97_members (
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('viewer','editor','manager')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_t97_members_user ON t97_members(user_id);
CREATE TABLE IF NOT EXISTS t97_invites (
  token_hash TEXT PRIMARY KEY,
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('viewer','editor','manager')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  used_by INTEGER
);
CREATE TABLE IF NOT EXISTS t97_activities (
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  shared_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tags_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','returned')),
  review_note TEXT,
  reviewer_id INTEGER,
  shared_at TEXT NOT NULL,
  submitted_at TEXT,
  reviewed_at TEXT,
  PRIMARY KEY (team_id, activity_id)
);
CREATE TABLE IF NOT EXISTS t97_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  activity_id INTEGER NOT NULL,
  parent_id INTEGER,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_t97_comments ON t97_comments(team_id, activity_id);
CREATE TABLE IF NOT EXISTS t97_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  due TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS t97_schedule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  activity_id INTEGER,
  title TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS t97_locks (
  team_id INTEGER NOT NULL,
  activity_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, activity_id)
);
CREATE TABLE IF NOT EXISTS t97_attendance (
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, date, user_id)
);
CREATE TABLE IF NOT EXISTS t97_year (
  team_id INTEGER PRIMARY KEY REFERENCES t97_teams(id) ON DELETE CASCADE,
  items_json TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS t97_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL REFERENCES t97_teams(id) ON DELETE CASCADE,
  actor_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_t97_log ON t97_log(team_id, id);
`;

export const RANK = { viewer: 1, editor: 2, manager: 3 };
export const LOCK_SECONDS = 90;
export const MAX_TEAMS_PER_USER = 10;
const now = () => new Date().toISOString();
export const hashToken = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");

export const roleOf = (db, teamId, userId) => db.prepare("SELECT role FROM t97_members WHERE team_id = ? AND user_id = ?").get(teamId, userId)?.role ?? null;
export const can = (role, min) => !!role && RANK[role] >= RANK[min];

/** יומן פעילות לצוות: פעולה ושם בלבד, בלי תוכן טיוטות או הערות */
export function tlog(db, teamId, actorId, action, detail = "") {
  db.prepare("INSERT INTO t97_log (team_id, actor_id, action, detail, at) VALUES (?,?,?,?,?)").run(teamId, actorId ?? null, action, String(detail).slice(0, 120), now());
  db.prepare("DELETE FROM t97_log WHERE team_id = ? AND id NOT IN (SELECT id FROM t97_log WHERE team_id = ? ORDER BY id DESC LIMIT 1000)").run(teamId, teamId);
}

export function createTeam(db, userId, { name, kind }) {
  if (db.prepare("SELECT COUNT(*) AS c FROM t97_members WHERE user_id = ?").get(userId).c >= MAX_TEAMS_PER_USER) throw Object.assign(new Error("הגעתם למספר הצוותים המרבי"), { code: "LIMIT" });
  const id = Number(db.prepare("INSERT INTO t97_teams (name, kind, created_by, created_at) VALUES (?,?,?,?)").run(name, kind, userId, now()).lastInsertRowid);
  db.prepare("INSERT INTO t97_members (team_id, user_id, role, joined_at) VALUES (?,?,?,?)").run(id, userId, "manager", now());
  tlog(db, id, userId, "team.create", name);
  return id;
}

/** קישור הזמנה חד-פעמי עם תוקף. האסימון מוחזר פעם אחת בלבד, ונשמר רק גיבוב שלו */
export function createInvite(db, teamId, userId, role, hours = 72) {
  const token = crypto.randomBytes(24).toString("base64url");
  const exp = new Date(Date.now() + Math.min(Math.max(hours, 1), 24 * 14) * 3_600_000).toISOString();
  db.prepare("INSERT INTO t97_invites (token_hash, team_id, role, created_by, expires_at) VALUES (?,?,?,?,?)").run(hashToken(token), teamId, role, userId, exp);
  tlog(db, teamId, userId, "invite.create", role);
  return { token, expiresAt: exp };
}

export function acceptInvite(db, userId, token) {
  const inv = db.prepare("SELECT * FROM t97_invites WHERE token_hash = ?").get(hashToken(token));
  if (!inv || inv.used_at || Date.parse(inv.expires_at) < Date.now()) throw Object.assign(new Error("ההזמנה לא תקפה או שכבר נוצלה"), { code: "INVITE" });
  if (roleOf(db, inv.team_id, userId)) throw Object.assign(new Error("אתם כבר חברים בצוות"), { code: "MEMBER" });
  if (db.prepare("SELECT COUNT(*) AS c FROM t97_members WHERE user_id = ?").get(userId).c >= MAX_TEAMS_PER_USER) throw Object.assign(new Error("הגעתם למספר הצוותים המרבי"), { code: "LIMIT" });
  const used = db.prepare("UPDATE t97_invites SET used_at = ?, used_by = ? WHERE token_hash = ? AND used_at IS NULL").run(now(), userId, inv.token_hash);
  if (!used.changes) throw Object.assign(new Error("ההזמנה כבר נוצלה"), { code: "INVITE" });
  db.prepare("INSERT INTO t97_members (team_id, user_id, role, joined_at) VALUES (?,?,?,?)").run(inv.team_id, userId, inv.role, now());
  tlog(db, inv.team_id, userId, "member.join", inv.role);
  return { teamId: inv.team_id, role: inv.role };
}

export const managersCount = (db, teamId) => db.prepare("SELECT COUNT(*) AS c FROM t97_members WHERE team_id = ? AND role = 'manager'").get(teamId).c;

/** אזכורים: @שם_משתמש של חברי הצוות בלבד. מחזיר את מי שקיבל התראה */
export function mentionsIn(db, teamId, body, authorId, link) {
  const names = [...new Set([...String(body).matchAll(/@([\p{L}\p{N}_.-]{2,40})/gu)].map((m) => m[1]))].slice(0, 10);
  const out = [];
  for (const n of names) {
    const u = db.prepare("SELECT u.id FROM users u JOIN t97_members m ON m.user_id = u.id AND m.team_id = ? WHERE u.username = ? AND u.disabled = 0").get(teamId, n);
    if (u && u.id !== authorId) {
      notify(db, u.id, "mention", "הזכירו אתכם בהערה בצוות", link);
      out.push(n);
    }
  }
  return out;
}

/** נעילה רכה: מי שעורך מקבל נעילה ל-90 שניות (מתחדשת בלחיצה). אחרים רואים "X עורך עכשיו" ואינם חסומים */
export function touchLock(db, teamId, activityId, userId, t = Date.now()) {
  const cur = db.prepare("SELECT user_id, expires_at FROM t97_locks WHERE team_id = ? AND activity_id = ?").get(teamId, activityId);
  if (cur && cur.expires_at > t && cur.user_id !== userId) {
    return { mine: false, holder: db.prepare("SELECT display_name AS name, username FROM users WHERE id = ?").get(cur.user_id) };
  }
  db.prepare("INSERT INTO t97_locks (team_id, activity_id, user_id, expires_at) VALUES (?,?,?,?) ON CONFLICT(team_id, activity_id) DO UPDATE SET user_id = excluded.user_id, expires_at = excluded.expires_at").run(teamId, activityId, userId, t + LOCK_SECONDS * 1000);
  return { mine: true, holder: null };
}

/** העברת מקל: כל מה שמשויך לשולח בצוות עובר לנמען (פעולות שחולקו, משימות, שיבוצים) */
export function handoff(db, teamId, fromId, toId) {
  const toRole = roleOf(db, teamId, toId);
  if (!can(toRole, "editor")) throw Object.assign(new Error("הנמען חייב להיות עורך או מנהל בצוות"), { code: "TARGET" });
  if (fromId === toId) throw Object.assign(new Error("בחרו נמען אחר"), { code: "TARGET" });
  const acts = db.prepare("SELECT activity_id FROM t97_activities WHERE team_id = ? AND shared_by = ?").all(teamId, fromId);
  for (const a of acts) {
    db.prepare("UPDATE activities SET owner_id = ? WHERE id = ? AND owner_id = ?").run(toId, a.activity_id, fromId);
    db.prepare("UPDATE t97_activities SET shared_by = ? WHERE team_id = ? AND activity_id = ?").run(toId, teamId, a.activity_id);
  }
  const t = db.prepare("UPDATE t97_tasks SET assignee_id = ?, updated_at = ? WHERE team_id = ? AND assignee_id = ? AND status != 'done'").run(toId, now(), teamId, fromId).changes;
  const s = db.prepare("UPDATE t97_schedule SET user_id = ? WHERE team_id = ? AND user_id = ? AND date >= ?").run(toId, teamId, fromId, now().slice(0, 10)).changes;
  notify(db, toId, "handoff", `קיבלתם ${acts.length} פעולות, ${t} משימות ו-${s} שיבוצים בהעברת מקל בצוות`, "/teams");
  tlog(db, teamId, fromId, "handoff", `${acts.length} פעולות, ${t} משימות, ${s} שיבוצים`);
  return { activities: acts.length, tasks: t, schedule: s };
}

/** סיכום חודשי למנהל: כמה פעולות כל חבר שיתף ואושרו, ומי עדיין לא העלה */
export function monthlySummary(db, teamId, month) {
  const from = `${month}-01`;
  const to = `${month}-32`;
  const members = db.prepare("SELECT u.id, COALESCE(u.display_name, u.username) AS name, m.role FROM t97_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? ORDER BY name").all(teamId);
  const rows = members.map((m) => ({
    ...m,
    shared: db.prepare("SELECT COUNT(*) AS c FROM t97_activities WHERE team_id = ? AND shared_by = ? AND shared_at >= ? AND shared_at < ?").get(teamId, m.id, from, to).c,
    approved: db.prepare("SELECT COUNT(*) AS c FROM t97_activities WHERE team_id = ? AND shared_by = ? AND status = 'approved' AND reviewed_at >= ? AND reviewed_at < ?").get(teamId, m.id, from, to).c,
    openTasks: db.prepare("SELECT COUNT(*) AS c FROM t97_tasks WHERE team_id = ? AND assignee_id = ? AND status != 'done'").get(teamId, m.id).c,
  }));
  return { month, members: rows, missing: rows.filter((r) => r.role !== "viewer" && r.shared === 0).map((r) => r.name) };
}

/** מועדים קבועים לשנה מסוימת, ממוינים */
export function expandYear(items, year) {
  return items.map((i) => ({ ...i, date: `${year}-${String(i.month).padStart(2, "0")}-${String(i.day).padStart(2, "0")}` })).sort((a, b) => a.date.localeCompare(b.date));
}
