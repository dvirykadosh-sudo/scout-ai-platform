// שלב 80: חדרי משחק, שאלות, ליגות. כל הכתיבה והקריאה במסד במקום אחד, כדי שהנתיבים יישארו דקים ושכל כלל יהיה ניתן לבדיקה.
// עקרונות: השרת הוא מקור האמת לזמן (שעון אחד לכולם), התשובה הנכונה לא יוצאת לשחקנים לפני החשיפה, וכינויים נמחקים אחרי PURGE_DAYS.
import crypto from "node:crypto";
import {
  CODE_RE, LIMITS, TEAM_COLORS, TEAM_SHAPES, cleanNick, cleanTeamPass, cleanTeams, normPass, cleanText, funSummary, leagueStandings, makeCode,
  normalizeCode, parentSummary, scoreAnswer, suggestNick, viewOrder,
} from "./qz80-core.js";

export class QzError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** זמן ההכנה לפני שאלה: כל הטלפונים (שמתעדכנים כל שנייה-שתיים) רואים את השאלה לפני שהשעון מתחיל, כך שאיחור ברשת לא מוריד נקודות. */
export const LEAD_MS = 3000;
const DAY = 86_400_000;

export const israelDay = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(ms));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const newToken = () => crypto.randomBytes(24).toString("base64url");
const nowIso = () => new Date().toISOString();
const J = (s, d) => {
  try {
    return JSON.parse(s);
  } catch {
    return d;
  }
};

export function tx(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already closed */
    }
    throw e;
  }
}

// ───────────── שאלות ─────────────

export const questionOut = (r) => ({
  id: r.id,
  kind: r.kind,
  topic: r.topic,
  ageBand: r.age_band,
  prompt: r.prompt,
  options: J(r.options, []),
  answer: J(r.answer, 0),
  secs: r.secs,
  explain: r.explain,
  imageUrl: r.image_url,
  imageId: r.image_id,
  image: r.image_url || (r.image_id && r.image_token ? `/api/qz80/img/${r.image_token}` : ""),
  source: r.source,
  createdAt: r.created_at,
});

const Q_SELECT = "SELECT q.*, i.token AS image_token FROM qz_questions q LEFT JOIN qz_images i ON i.id = q.image_id";
export const questionById = (db, uid, id) => db.prepare(`${Q_SELECT} WHERE q.owner_id = ? AND q.id = ?`).get(uid, id);

export function insertQuestion(db, uid, q, source = "manual", imageId = null) {
  const t = nowIso();
  const r = db
    .prepare("INSERT INTO qz_questions (owner_id, kind, topic, age_band, prompt, options, answer, secs, explain, image_id, image_url, source, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(uid, q.kind, q.topic, q.ageBand, q.prompt, JSON.stringify(q.options), JSON.stringify(q.answer), q.secs, q.explain, imageId, q.imageUrl, source, t, t);
  return Number(r.lastInsertRowid);
}

export const countQuestions = (db, uid) => db.prepare("SELECT COUNT(*) AS c FROM qz_questions WHERE owner_id = ?").get(uid).c;

export function listQuestions(db, uid, { topic, age, kind, q } = {}) {
  const where = ["q.owner_id = ?"];
  const args = [uid];
  if (topic) (where.push("q.topic = ?"), args.push(topic));
  if (age && age !== "all") (where.push("(q.age_band = ? OR q.age_band = 'all')"), args.push(age));
  if (kind) (where.push("q.kind = ?"), args.push(kind));
  const rows = db.prepare(`${Q_SELECT} WHERE ${where.join(" AND ")} ORDER BY q.id DESC LIMIT 1000`).all(...args);
  const needle = cleanText(q, 60).toLowerCase();
  return rows.filter((r) => !needle || r.prompt.toLowerCase().includes(needle) || r.topic.toLowerCase().includes(needle)).map(questionOut);
}

export function topicSummary(db, uid) {
  return db.prepare("SELECT topic, COUNT(*) AS n FROM qz_questions WHERE owner_id = ? GROUP BY topic ORDER BY n DESC, topic").all(uid).map((r) => ({ topic: r.topic, n: r.n }));
}

// ───────────── משחקים ─────────────

export function purgeQz80(db, now = Date.now()) {
  // משחקים שננטשו נסגרים (ונשמרים כסיכום), ומשחקים ישנים מאבדים את כינויי השחקנים והתשובות
  const stale = db.prepare("SELECT * FROM qz_games WHERE state <> 'end' AND touched_at < ?").all(now - LIMITS.idleMs);
  for (const g of stale) endGame(db, g, now);
  const cutoff = now - LIMITS.purgeDays * DAY;
  const old = db.prepare("SELECT id FROM qz_games WHERE state = 'end' AND ended_at IS NOT NULL AND ended_at < ?").all(cutoff);
  let removed = 0;
  for (const g of old) {
    removed += Number(db.prepare("DELETE FROM qz_players WHERE game_id = ?").run(g.id).changes);
  }
  return { closed: stale.length, removed };
}

const teamsOf = (g) => J(g.teams, []).map((name, i) => ({ index: i, name, color: TEAM_COLORS[i % TEAM_COLORS.length], shape: TEAM_SHAPES[i % TEAM_SHAPES.length] }));
const questionsOf = (g) => J(g.questions, []);

export function createGame(db, user, body, now = Date.now()) {
  purgeQz80(db, now);
  const title = cleanText(body.title, LIMITS.titleMax);
  if (title.length < 2) throw new QzError(400, "BAD_TITLE", "צריך שם למשחק");
  const ids = Array.isArray(body.questionIds) ? body.questionIds.map(Number) : [];
  if (!ids.length) throw new QzError(400, "NO_QUESTIONS", "בחרו לפחות שאלה אחת");
  if (ids.length > LIMITS.setMax) throw new QzError(400, "TOO_MANY", `אפשר עד ${LIMITS.setMax} שאלות במשחק`);
  if (new Set(ids).size !== ids.length || ids.some((n) => !Number.isInteger(n) || n < 1)) throw new QzError(400, "BAD_IDS", "רשימת השאלות לא תקינה");
  const rows = db.prepare(`${Q_SELECT} WHERE q.owner_id = ? AND q.id IN (${ids.map(() => "?").join(",")})`).all(user.id, ...ids);
  if (rows.length !== ids.length) throw new QzError(404, "NOT_FOUND", "חלק מהשאלות לא נמצאו");
  const byId = new Map(rows.map((r) => [r.id, questionOut(r)]));
  const snapshot = ids.map((id) => {
    const q = byId.get(id);
    return { id: q.id, kind: q.kind, topic: q.topic, prompt: q.prompt, options: q.options, answer: q.answer, secs: q.secs, explain: q.explain, image: q.image };
  });

  const mode = body.mode === "teams" ? "teams" : "solo";
  let teams = [];
  let teamPass = [];
  if (mode === "teams") {
    const t = cleanTeams(body.teams);
    if (t.error) throw new QzError(400, "BAD_TEAMS", t.error);
    teams = t.teams;
    const tp = cleanTeamPass(body.teamPass ?? (body.teamPasswords ? true : undefined), teams.length);
    if (tp.error) throw new QzError(400, "BAD_PASS", tp.error);
    teamPass = tp.pass;
  }
  const teamScoring = body.teamScoring === "avg" ? "avg" : "sum";
  const max = Math.max(2, Math.min(LIMITS.playersMax, Math.round(Number(body.maxPlayers) || LIMITS.playersDefault)));
  let leagueId = null;
  if (body.leagueId != null) {
    if (mode !== "teams") throw new QzError(400, "LEAGUE_NEEDS_TEAMS", "משחק בליגה צריך להיות במצב קבוצות מול קבוצות");
    const lg = db.prepare("SELECT id FROM qz_leagues WHERE id = ? AND owner_id = ?").get(Number(body.leagueId), user.id);
    if (!lg) throw new QzError(404, "NOT_FOUND", "הליגה לא נמצאה");
    leagueId = lg.id;
  }
  const open = db.prepare("SELECT COUNT(*) AS c FROM qz_games WHERE owner_id = ? AND state <> 'end'").get(user.id).c;
  if (open >= LIMITS.openGamesPerUser) throw new QzError(409, "LIMIT", `יש כבר ${open} משחקים פתוחים. סיימו משחק לפני שפותחים חדש`);

  for (let tries = 0; tries < 30; tries++) {
    const code = makeCode();
    try {
      const r = db
        .prepare("INSERT INTO qz_games (owner_id, code, title, mode, team_scoring, teams, team_pass, questions, state, qi, v, max_players, league_id, created_at, touched_at) VALUES (?,?,?,?,?,?,?,?,'lobby',0,1,?,?,?,?)")
        .run(user.id, code, title, mode, teamScoring, JSON.stringify(teams), JSON.stringify(teamPass), JSON.stringify(snapshot), max, leagueId, now, now);
      return db.prepare("SELECT * FROM qz_games WHERE id = ?").get(Number(r.lastInsertRowid));
    } catch (e) {
      if (!/UNIQUE/i.test(String(e?.message))) throw e;
    }
  }
  throw new QzError(503, "NO_CODE", "לא הצלחנו ליצור קוד חדר. נסו שוב");
}

/** מה שהדף הציבורי של הצטרפות מציג: בלי סיסמאות ובלי שמות שחקנים. */
export function publicInfo(db, g) {
  const n = db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c;
  const needsPass = J(g.team_pass, []).length > 0;
  return { code: g.code, title: g.title, state: g.state, mode: g.mode, teams: g.mode === "teams" ? teamsOf(g) : [], needsPass, players: n, max: g.max_players, joinable: g.state !== "end" && n < g.max_players, nickHint: suggestNick() };
}

export const gameById = (db, id) => db.prepare("SELECT * FROM qz_games WHERE id = ?").get(id);
export const gameByCode = (db, code) => (CODE_RE.test(normalizeCode(code)) ? db.prepare("SELECT * FROM qz_games WHERE code = ?").get(normalizeCode(code)) : undefined);

const bump = (db, g, now, patch = {}) => {
  const cols = { ...patch, v: g.v + 1, touched_at: now };
  db.prepare(`UPDATE qz_games SET ${Object.keys(cols).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...Object.values(cols), g.id);
  return db.prepare("SELECT * FROM qz_games WHERE id = ?").get(g.id);
};

const counts = (db, g) => {
  const players = db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c;
  const answered = db.prepare("SELECT COUNT(*) AS c FROM qz_answers WHERE game_id = ? AND qi = ?").get(g.id, g.qi).c;
  return { players, answered };
};

/** מעבר אוטומטי (עצלן, בכל קריאה): השאלה נחשפת כשהזמן נגמר או כשכולם ענו. משחק שננטש נסגר. */
export function tick(db, g, now = Date.now()) {
  if (g.state === "question") {
    const c = counts(db, g);
    if (now >= g.q_ends_at + LIMITS.graceMs || (c.players > 0 && c.answered >= c.players && now >= g.q_started_at)) return bump(db, g, now, { state: "reveal" });
  }
  if (g.state !== "end" && now - g.touched_at > LIMITS.idleMs) return endGame(db, g, now);
  return g;
}

/** המדריך עדיין מחובר: מרענן את שעון הנטישה בלי לשנות את גרסת המצב. */
export const touch = (db, g, now = Date.now()) => db.prepare("UPDATE qz_games SET touched_at = ? WHERE id = ?").run(now, g.id);

export function startGame(db, g, now = Date.now()) {
  if (g.state !== "lobby") throw new QzError(409, "BAD_STATE", "המשחק כבר התחיל");
  if (counts(db, g).players < 1) throw new QzError(409, "NO_PLAYERS", "אין עדיין שחקנים בחדר");
  return openQuestion(db, g, 0, now);
}
function openQuestion(db, g, qi, now) {
  const q = questionsOf(g)[qi];
  return bump(db, g, now, { state: "question", qi, q_started_at: now + LEAD_MS, q_ends_at: now + LEAD_MS + q.secs * 1000 });
}
export function revealNow(db, g, now = Date.now()) {
  if (g.state !== "question") throw new QzError(409, "BAD_STATE", "אין שאלה פתוחה לחשיפה");
  return bump(db, g, now, { state: "reveal" });
}
export function nextQuestion(db, g, now = Date.now()) {
  if (g.state === "question") return revealNow(db, g, now);
  if (g.state !== "reveal") throw new QzError(409, "BAD_STATE", "אי אפשר להתקדם עכשיו");
  const total = questionsOf(g).length;
  return g.qi + 1 >= total ? endGame(db, g, now) : openQuestion(db, g, g.qi + 1, now);
}

export function endGame(db, g, now = Date.now()) {
  if (g.state === "end") return g;
  return tx(db, () => {
    const next = bump(db, g, now, { state: "end", ended_at: now });
    const day = israelDay(now);
    const players = db.prepare("SELECT * FROM qz_players WHERE game_id = ?").all(g.id);
    if (g.mode === "teams" && players.length) {
      const teams = teamsOf(g);
      const ans = db.prepare("SELECT player_id, COUNT(*) AS n, SUM(correct) AS ok FROM qz_answers WHERE game_id = ? GROUP BY player_id").all(g.id);
      const ansBy = new Map(ans.map((a) => [a.player_id, a]));
      for (const t of teams) {
        const mem = players.filter((p) => p.team === t.index);
        if (!mem.length) continue;
        const sum = mem.reduce((s, p) => s + p.score, 0);
        const points = g.team_scoring === "avg" ? Math.round(sum / mem.length) : sum;
        const answered = mem.reduce((s, p) => s + (ansBy.get(p.id)?.n ?? 0), 0);
        const correct = mem.reduce((s, p) => s + (ansBy.get(p.id)?.ok ?? 0), 0);
        db.prepare("INSERT OR REPLACE INTO qz_results (game_id, league_id, team_name, points, players, correct, answered, ended_day) VALUES (?,?,?,?,?,?,?,?)").run(g.id, g.league_id, t.name, points, mem.length, correct, answered, day);
      }
    }
    return next;
  });
}

export function kickPlayer(db, g, playerId, now = Date.now()) {
  const r = db.prepare("DELETE FROM qz_players WHERE id = ? AND game_id = ?").run(playerId, g.id);
  if (!Number(r.changes)) throw new QzError(404, "NOT_FOUND", "השחקן לא נמצא");
  return bump(db, g, now);
}

export function deleteGame(db, g) {
  db.prepare("DELETE FROM qz_games WHERE id = ?").run(g.id);
}

// ───────────── שחקנים ─────────────

export function joinGame(db, g, { nick, team, pass }, now = Date.now()) {
  if (g.state === "end") throw new QzError(409, "ENDED", "המשחק הזה כבר נגמר");
  const n = cleanNick(nick);
  if (n.error) throw new QzError(400, "BAD_NICK", n.error);
  const c = counts(db, g);
  if (c.players >= g.max_players) throw new QzError(409, "FULL", "החדר מלא", { max: g.max_players });
  let teamIdx = null;
  if (g.mode === "teams") {
    const teams = teamsOf(g);
    const passes = J(g.team_pass, []);
    if (passes.length) {
      // עם סיסמאות: חובה לבחור קבוצה ולהקליד את הסיסמה שלה
      const i = Number(team);
      if (team == null || team === "" || !Number.isInteger(i) || i < 0 || i >= teams.length) throw new QzError(400, "BAD_TEAM", "בחרו קבוצה");
      if (normPass(pass) !== passes[i]) throw new QzError(403, "BAD_PASS", "הסיסמה של הקבוצה לא נכונה");
      teamIdx = i;
    } else if (team == null || team === "") {
      // בלי בחירה: הקבוצה הקטנה ביותר, כדי לשמור על איזון
      const sizes = teams.map((t) => db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ? AND team = ?").get(g.id, t.index).c);
      teamIdx = sizes.indexOf(Math.min(...sizes));
    } else {
      teamIdx = Number(team);
      if (!Number.isInteger(teamIdx) || teamIdx < 0 || teamIdx >= teams.length) throw new QzError(400, "BAD_TEAM", "הקבוצה לא קיימת");
    }
  }
  const token = newToken();
  try {
    const r = db.prepare("INSERT INTO qz_players (game_id, token, nick, team, score, joined_at, seen_at) VALUES (?,?,?,?,0,?,?)").run(g.id, sha(token), n.nick, teamIdx, now, now);
    bump(db, g, now);
    return { token, playerId: Number(r.lastInsertRowid), nick: n.nick, team: teamIdx };
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) throw new QzError(409, "NICK_TAKEN", "הכינוי הזה תפוס. בחרו אחר", { suggestion: suggestNick() });
    throw e;
  }
}

export const playerByToken = (db, g, token) => (typeof token === "string" && token.length >= 20 && token.length <= 64 ? db.prepare("SELECT * FROM qz_players WHERE game_id = ? AND token = ?").get(g.id, sha(token)) : undefined);

export function leaveGame(db, g, p, now = Date.now()) {
  db.prepare("DELETE FROM qz_players WHERE id = ?").run(p.id);
  return bump(db, g, now);
}

export function submitAnswer(db, g0, p, body, now = Date.now()) {
  const g = tick(db, g0, now);
  const qs = questionsOf(g);
  const qi = Number(body?.qi);
  if (g.state !== "question" || qi !== g.qi) throw new QzError(409, "CLOSED", "השאלה כבר נסגרה");
  if (now < g.q_started_at) throw new QzError(409, "NOT_YET", "עוד לא התחלנו. חכו לספירה לאחור");
  const q = qs[qi];
  const ms = now - g.q_started_at;
  if (ms < LIMITS.minAnswerMs) throw new QzError(429, "TOO_FAST", "מהר מדי. קראו את השאלה ונסו שוב");
  // השחקן ענה לפי הסדר שהוצג לו; ממירים לסדר המקורי
  const perm = viewOrder(q, `${p.token}|${qi}`);
  let mapped;
  if (q.kind === "mcq" || q.kind === "tf") {
    const v = typeof body.answer === "number" ? body.answer : NaN;
    if (!Number.isInteger(v) || v < 0 || v >= perm.length) throw new QzError(400, "BAD_ANSWER", "התשובה לא תקינה");
    mapped = perm[v];
  } else if (q.kind === "order") {
    const arr = Array.isArray(body.answer) && body.answer.every((x) => typeof x === "number") ? body.answer : null;
    if (!arr || arr.length !== perm.length || arr.some((x) => !Number.isInteger(x) || x < 0 || x >= perm.length) || new Set(arr).size !== arr.length) throw new QzError(400, "BAD_ANSWER", "התשובה לא תקינה");
    mapped = arr.map((v) => perm[v]);
  } else mapped = body.answer;
  const s = scoreAnswer(q, mapped, Math.min(ms, q.secs * 1000));
  if (s.error) throw new QzError(400, "BAD_ANSWER", s.error);
  return tx(db, () => {
    try {
      db.prepare("INSERT INTO qz_answers (game_id, player_id, qi, answer, ms, correct, points) VALUES (?,?,?,?,?,?,?)").run(g.id, p.id, qi, JSON.stringify(s.answer), ms, s.correct ? 1 : 0, s.points);
    } catch (e) {
      if (/UNIQUE|PRIMARY/i.test(String(e?.message))) throw new QzError(409, "ALREADY", "כבר ענית על השאלה הזו");
      throw e;
    }
    db.prepare("UPDATE qz_players SET score = score + ?, seen_at = ? WHERE id = ?").run(s.points, now, p.id);
    // כשכולם ענו, החשיפה מיידית (בלי לחכות לסוף הזמן)
    const c = counts(db, g);
    if (c.players > 0 && c.answered >= c.players) bump(db, g, now, { state: "reveal" });
    return { received: true };
  });
}

export function rateFun(db, g, p, rating) {
  if (g.state !== "end") throw new QzError(409, "BAD_STATE", "אפשר לדרג בסוף המשחק");
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new QzError(400, "BAD_RATING", "הדירוג הוא מספר בין 1 ל-5");
  db.prepare("INSERT INTO qz_fun (game_id, player_id, rating) VALUES (?,?,?) ON CONFLICT(game_id, player_id) DO UPDATE SET rating = excluded.rating").run(g.id, p.id, n);
  return { ok: true };
}

// ───────────── תצוגות ─────────────

const ranked = (players) => {
  const sorted = players.slice().sort((a, b) => b.score - a.score || a.joined_at - b.joined_at);
  let place = 0;
  return sorted.map((p, i) => {
    if (i === 0 || p.score !== sorted[i - 1].score) place = i + 1;
    return { ...p, place };
  });
};

function teamTable(db, g) {
  const players = db.prepare("SELECT team, score FROM qz_players WHERE game_id = ?").all(g.id);
  const rows = teamsOf(g).map((t) => {
    const mem = players.filter((p) => p.team === t.index);
    const sum = mem.reduce((s, p) => s + p.score, 0);
    return { ...t, players: mem.length, sum, avg: mem.length ? Math.round(sum / mem.length) : 0 };
  });
  const key = g.team_scoring === "avg" ? "avg" : "sum";
  const sorted = rows.slice().sort((a, b) => b[key] - a[key]);
  let place = 0;
  return sorted.map((t, i) => {
    if (i === 0 || t[key] !== sorted[i - 1][key]) place = i + 1;
    return { ...t, points: t[key], place };
  });
}

/** מה שהשחקן רואה. התשובה הנכונה, ניקוד של אחרים ואחוזי תשובה לא נחשפים לפני שלב החשיפה. */
export function playerView(db, g, p, now = Date.now()) {
  const qs = questionsOf(g);
  const out = { v: g.v, serverNow: now, state: g.state, title: g.title, mode: g.mode, total: qs.length, qi: g.qi, me: { nick: p.nick, team: p.team, score: p.score }, teams: teamsOf(g) };
  if (g.state === "lobby") out.players = db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c;
  if (g.state === "question" || g.state === "reveal") {
    const q = qs[g.qi];
    const perm = viewOrder(q, `${p.token}|${g.qi}`);
    const mine = db.prepare("SELECT * FROM qz_answers WHERE game_id = ? AND player_id = ? AND qi = ?").get(g.id, p.id, g.qi);
    out.question = { kind: q.kind, prompt: q.prompt, image: q.image, secs: q.secs, startsAt: g.q_started_at, endsAt: g.q_ends_at, options: perm.map((i) => q.options[i]), answered: !!mine };
    if (g.state === "reveal") {
      const all = ranked(db.prepare("SELECT id, nick, score, joined_at, team FROM qz_players WHERE game_id = ?").all(g.id));
      const me = all.find((x) => x.id === p.id);
      const right = q.kind === "tf" || q.kind === "mcq" ? perm.indexOf(q.answer) : null;
      out.reveal = {
        correct: mine ? !!mine.correct : false,
        answered: !!mine,
        points: mine?.points ?? 0,
        score: me?.score ?? p.score,
        place: me?.place ?? null,
        of: all.length,
        explain: q.explain,
        rightView: right,
        rightOrder: q.kind === "order" ? q.options.map((o) => o) : null,
        rightNumber: q.kind === "number" ? q.answer.value : null,
        top: all.slice(0, 5).map((x) => ({ nick: x.nick, score: x.score, place: x.place })),
        teams: g.mode === "teams" ? teamTable(db, g) : null,
      };
    }
  }
  if (g.state === "end") {
    const all = ranked(db.prepare("SELECT id, nick, score, joined_at, team FROM qz_players WHERE game_id = ?").all(g.id));
    const me = all.find((x) => x.id === p.id);
    out.end = { place: me?.place ?? null, of: all.length, score: me?.score ?? p.score, top: all.slice(0, 5).map((x) => ({ nick: x.nick, score: x.score, place: x.place })), teams: g.mode === "teams" ? teamTable(db, g) : null };
    out.fun = { rated: !!db.prepare("SELECT 1 FROM qz_fun WHERE game_id = ? AND player_id = ?").get(g.id, p.id) };
  }
  return out;
}

function questionStats(db, g) {
  const qs = questionsOf(g);
  return qs.map((q, qi) => {
    const rows = db.prepare("SELECT answer, correct, ms FROM qz_answers WHERE game_id = ? AND qi = ?").all(g.id, qi);
    const dist = q.kind === "mcq" || q.kind === "tf" ? q.options.map((_, i) => rows.filter((r) => Number(r.answer) === i).length) : null;
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
    return { qi, prompt: q.prompt, topic: q.topic, kind: q.kind, answered: rows.length, correct: rows.filter((r) => r.correct).length, dist, medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : null };
  });
}

/** תצוגת המדריך והמקרן: הכול, כולל התשובה הנכונה בשלב החשיפה. */
export function hostView(db, g, now = Date.now()) {
  const qs = questionsOf(g);
  const rows = db.prepare("SELECT * FROM qz_players WHERE game_id = ?").all(g.id);
  const answeredIds = new Set(db.prepare("SELECT player_id FROM qz_answers WHERE game_id = ? AND qi = ?").all(g.id, g.qi).map((r) => r.player_id));
  const rk = ranked(rows);
  const out = {
    id: g.id, code: g.code, v: g.v, serverNow: now, state: g.state, title: g.title, mode: g.mode, teamScoring: g.team_scoring, qi: g.qi, total: qs.length, maxPlayers: g.max_players, leagueId: g.league_id,
    players: rk.map((p) => ({ id: p.id, nick: p.nick, team: p.team, score: p.score, place: p.place, answered: g.state === "question" || g.state === "reveal" ? answeredIds.has(p.id) : false })),
    counts: { players: rows.length, answered: g.state === "question" || g.state === "reveal" ? answeredIds.size : 0 },
    teams: g.mode === "teams" ? teamTable(db, g) : [],
    leadMs: LEAD_MS,
    teamPass: J(g.team_pass, []),
  };
  if (g.state === "question" || g.state === "reveal") {
    const q = qs[g.qi];
    // בשאלת סידור הפריטים שנכתבו הם הסדר הנכון, ולכן במהלך השאלה (גם על המקרן הציבורי) מציגים אותם בערבוב קבוע, ורק בחשיפה בסדר הנכון
    const shownOptions = q.kind === "order" && g.state === "question" ? viewOrder(q, `screen|${g.qi}`).map((i) => q.options[i]) : q.options;
    out.question = { kind: q.kind, prompt: q.prompt, image: q.image, secs: q.secs, options: shownOptions, startsAt: g.q_started_at, endsAt: g.q_ends_at, topic: q.topic };
    if (g.state === "reveal") {
      const st = questionStats(db, g)[g.qi];
      out.reveal = { answer: q.answer, explain: q.explain, stats: st };
    }
  }
  return out;
}

export function summary(db, g) {
  const players = ranked(db.prepare("SELECT * FROM qz_players WHERE game_id = ?").all(g.id));
  const qstats = questionStats(db, g);
  const fun = funSummary(db.prepare("SELECT rating FROM qz_fun WHERE game_id = ?").all(g.id).map((r) => r.rating));
  const teams = g.mode === "teams" ? teamTable(db, g) : [];
  const parents = parentSummary({ title: g.title, mode: g.mode, questions: qstats, teams: teams.map((t) => ({ name: t.name, points: t.points })), players: players.length, fun });
  const endedAt = g.ended_at ?? null;
  return {
    id: g.id,
    title: g.title,
    state: g.state,
    mode: g.mode,
    code: g.code,
    endedAt,
    purgeOn: endedAt ? israelDay(endedAt + LIMITS.purgeDays * DAY) : null,
    players: players.map((p) => ({ nick: p.nick, team: p.team, score: p.score, place: p.place })),
    teams,
    questions: qstats,
    fun,
    parentSummary: parents,
  };
}

export function listGames(db, uid) {
  return db
    .prepare("SELECT g.*, (SELECT COUNT(*) FROM qz_players p WHERE p.game_id = g.id) AS n FROM qz_games g WHERE g.owner_id = ? ORDER BY g.id DESC LIMIT 40")
    .all(uid)
    .map((g) => ({ id: g.id, code: g.code, title: g.title, state: g.state, mode: g.mode, players: g.n, questions: questionsOf(g).length, leagueId: g.league_id, createdAt: new Date(g.created_at).toISOString(), endedAt: g.ended_at ? new Date(g.ended_at).toISOString() : null }));
}

// ───────────── ליגות ─────────────

export function leagueTable(db, lg) {
  const rows = db.prepare("SELECT * FROM qz_results WHERE league_id = ?").all(lg.id);
  const games = db.prepare("SELECT COUNT(*) AS c FROM qz_games WHERE league_id = ? AND state = 'end'").get(lg.id).c;
  return { id: lg.id, name: lg.name, seasonStart: lg.season_start, seasonEnd: lg.season_end, games, standings: leagueStandings(rows, { start: lg.season_start, end: lg.season_end }) };
}
