// שלב 80: זירת משחק, חידונים ומקרן. נתיבי השרת.
//  /api/qz80/...        המדריך (מחובר): בנק שאלות, ייבוא CSV, תמונות, סטים, משחקים, ליגות, ספריית משחקים ומחולל פעולה.
//  /api/qz80/play/...   השחקנים בטלפון והמקרן (בלי הרשמה). קוד חדר בן 6 תווים, ואסימון אישי לכל שחקן בכותרת X-Play-Token.
// הקצב הכללי של האתר (לפי כתובת) לא מתאים לכיתה שלמה שיושבת על אותה כתובת, ולכן נתיבי המשחק מוחרגים ממנו ומוגבלים כאן: לפי חדר ולפי שחקן.
import { stripImage } from "./p92.js";
import crypto from "node:crypto";
import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { audit } from "./db.js";
import { config } from "./config.js";
import { CSV_MAX_CHARS, isDate } from "./cal76-core.js";
import { sniffImage } from "./routes-cb77.js";
import { AGE_BANDS, AGE_HE, KINDS, KIND_HE, LIMITS, cleanQuestion, cleanText, normalizeCode, parseQuizCsv, questionsToCsv } from "./qz80-core.js";
import {
  QzError, countQuestions, createGame, deleteGame, endGame, gameByCode, gameById, hostView, insertQuestion, joinGame, kickPlayer, leagueTable, leaveGame, listGames, listQuestions, nextQuestion, playerByToken,
  playerView, publicInfo, purgeQz80, questionById, questionOut, rateFun, revealNow, startGame, submitAnswer, summary, tick, topicSummary, touch, tx,
} from "./qz80-db.js";
import { BANDS, ENERGY_HE, GAMES, buildGamePlan, planToText, playLibrary, rulesSheet } from "./play80.js";

const text = (max) => z.string().trim().max(max);
const questionBody = z
  .object({
    kind: z.enum(KINDS),
    topic: text(LIMITS.topic).optional(),
    ageBand: z.enum(AGE_BANDS).optional(),
    prompt: text(LIMITS.prompt),
    options: z.array(z.string().max(200)).max(8).optional(),
    answer: z.unknown().optional(),
    secs: z.number().min(1).max(600).optional(),
    explain: text(LIMITS.explain * 2).optional(),
    imageUrl: z.string().max(400).optional(),
    imageId: z.number().int().min(1).nullable().optional(),
  })
  .strict();
const importBody = z.object({ csv: z.string().min(1).max(CSV_MAX_CHARS), topic: text(LIMITS.topic).optional(), ageBand: z.enum(AGE_BANDS).optional(), mode: z.enum(["preview", "apply"]) }).strict();
const setBody = z.object({ title: text(60).min(2, "צריך שם לסט"), questionIds: z.array(z.number().int().min(1)).min(1, "בחרו לפחות שאלה אחת").max(LIMITS.setMax) }).strict();
const dateStr = z.string().refine(isDate, "תאריך לא תקין");
const leagueBody = z.object({ name: text(60).min(2, "צריך שם לליגה"), seasonStart: dateStr, seasonEnd: dateStr }).strict();
const gameBody = z
  .object({
    title: text(LIMITS.titleMax),
    questionIds: z.array(z.number().int().min(1)).max(LIMITS.setMax).optional(),
    setId: z.number().int().min(1).optional(),
    shuffle: z.boolean().optional(),
    mode: z.enum(["solo", "teams"]).optional(),
    teams: z.array(z.string().max(60)).max(12).optional(),
    teamPass: z.array(z.string().max(30)).max(12).optional(),
    teamPasswords: z.boolean().optional(),
    teamScoring: z.enum(["sum", "avg"]).optional(),
    maxPlayers: z.number().int().min(2).max(LIMITS.playersMax).optional(),
    leagueId: z.number().int().min(1).nullable().optional(),
  })
  .strict();
const joinBody = z.object({ nick: z.string().max(60), team: z.union([z.number().int(), z.string().max(4), z.null()]).optional(), pass: z.string().max(30).optional() }).strict();
const answerBody = z.object({ qi: z.number().int().min(0).max(200), answer: z.union([z.number(), z.array(z.number()).max(6), z.string().max(30)]) }).strict();
const funBody = z.object({ rating: z.number().int().min(1).max(5) }).strict();
const planBody = z
  .object({
    band: z.enum(["7-9", "10-12", "13-15", "16+"]).optional(),
    minutes: z.number().min(1).max(500).optional(),
    groupSize: z.number().min(1).max(500).optional(),
    place: z.enum(["any", "indoor", "outdoor"]).optional(),
    energy: z.enum(["any", "low", "mid", "high"]).optional(),
    gameId: z.string().max(40).optional(),
    seed: z.number().int().min(0).max(2_000_000_000).optional(),
  })
  .strict();

export function registerQuiz80Routes(app, { db, limiter, fail, requireUser }) {
  const readLim = limiter(60_000, 240);
  const writeLim = limiter(60_000, 90);
  const bulkLim = limiter(60_000, 12);
  const imgLim = limiter(60_000, 30);
  const skipTest = () => config.nodeEnv === "test";
  const keyed = (windowMs, limit, key) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      skip: skipTest,
      keyGenerator: key,
      validate: { keyGeneratorIpFallback: false },
      handler: (req, res) => res.status(429).json(fail("RATE_LIMIT", "יותר מדי בקשות. חכו רגע ונסו שוב")),
    });
  const codeOf = (req) => normalizeCode(req.params.code);
  const ipOf = (req) => ipKeyGenerator(req.ip || "0.0.0.0");
  const tokenKey = (req) => {
    const t = req.get("x-play-token");
    return t && t.length >= 20 && t.length <= 64 ? `t${crypto.createHash("sha1").update(t).digest("hex").slice(0, 16)}` : `ip${ipOf(req)}`;
  };
  // הגבלות לנתיבי השחקנים. לפי חדר ולפי שחקן, ותקרה גבוהה לכתובת נגד הצפה.
  const joinRoomLim = keyed(10 * 60_000, 150, (req) => `join:${codeOf(req)}`);
  const joinIpLim = keyed(10 * 60_000, 400, (req) => `joinip:${ipOf(req)}`);
  const infoLim = keyed(60_000, 300, (req) => `info:${codeOf(req)}`);
  const pollLim = keyed(60_000, 120, tokenKey);
  const answerLim = keyed(60_000, 40, tokenKey);
  const screenLim = keyed(60_000, 240, (req) => `screen:${codeOf(req)}`);
  const noStore = (res) => res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });

  /** עוטף מטפל: שגיאת משחק (QzError) הופכת לתשובה עם קוד ומשפט בעברית, כל השאר ממשיך לטיפול הכללי. */
  const h = (fn) => (req, res, next) => {
    try {
      return fn(req, res, next);
    } catch (e) {
      // הנתונים הנוספים (למשל כינוי מוצע) עוברים בשדה fields של שגיאת האתר, כדי שהלקוח הרגיל יקרא אותם
      if (e instanceof QzError) return res.status(e.status).json(fail(e.code, e.message, e.extra ? Object.fromEntries(Object.entries(e.extra).map(([k, v]) => [k, [String(v)]])) : undefined));
      throw e;
    }
  };
  const pid = (req, key = "id") => {
    const n = Number(req.params[key]);
    if (!Number.isInteger(n) || n < 1) throw new QzError(404, "NOT_FOUND", "לא נמצא");
    return n;
  };
  const ownedGame = (req) => {
    const g = gameById(db, pid(req));
    if (!g || g.owner_id !== req.user.id) throw new QzError(404, "NOT_FOUND", "המשחק לא נמצא");
    return g;
  };

  // ───────── מטא ─────────
  app.get("/api/qz80/meta", requireUser(), readLim, h((req, res) => {
    purgeQz80(db);
    noStore(res).json({
      kinds: KINDS.map((k) => ({ id: k, label: KIND_HE[k] })),
      ages: AGE_BANDS.map((a) => ({ id: a, label: AGE_HE[a] })),
      limits: { ...LIMITS },
      topics: topicSummary(db, req.user.id),
      count: countQuestions(db, req.user.id),
      images: db.prepare("SELECT COUNT(*) AS c FROM qz_images WHERE owner_id = ?").get(req.user.id).c,
    });
  }));

  // ───────── בנק שאלות ─────────
  const saveImageLink = (uid, imageId) => {
    if (imageId == null) return null;
    const img = db.prepare("SELECT id FROM qz_images WHERE id = ? AND owner_id = ?").get(imageId, uid);
    if (!img) throw new QzError(404, "NOT_FOUND", "התמונה לא נמצאה");
    return img.id;
  };
  /** תמונה שאף שאלה כבר לא משתמשת בה (ואין משחק פתוח שמציג אותה) נמחקת, כדי שהנפח לא יגדל. */
  const dropOrphanImage = (imageId) => {
    if (!imageId) return;
    const img = db.prepare("SELECT token FROM qz_images WHERE id = ?").get(imageId);
    if (!img) return;
    if (db.prepare("SELECT 1 FROM qz_questions WHERE image_id = ?").get(imageId)) return;
    const open = db.prepare("SELECT questions FROM qz_games WHERE state <> 'end'").all();
    if (open.some((g) => g.questions.includes(img.token))) return;
    db.prepare("DELETE FROM qz_images WHERE id = ?").run(imageId);
  };

  app.get("/api/qz80/questions", requireUser(), readLim, h((req, res) => {
    const q = req.query;
    const age = typeof q.age === "string" && AGE_BANDS.includes(q.age) ? q.age : undefined;
    const kind = typeof q.kind === "string" && KINDS.includes(q.kind) ? q.kind : undefined;
    const list = listQuestions(db, req.user.id, { topic: cleanText(q.topic, LIMITS.topic) || undefined, age, kind, q: typeof q.q === "string" ? q.q : "" });
    noStore(res).json({ questions: list, topics: topicSummary(db, req.user.id), total: countQuestions(db, req.user.id) });
  }));

  app.post("/api/qz80/questions", requireUser(), writeLim, h((req, res) => {
    const v = questionBody.parse(req.body ?? {});
    const c = cleanQuestion(v);
    if (c.error) throw new QzError(400, "BAD_QUESTION", c.error);
    if (countQuestions(db, req.user.id) >= LIMITS.questionsPerUser) throw new QzError(409, "LIMIT", `הבנק מלא (עד ${LIMITS.questionsPerUser} שאלות). מחקו שאלות ישנות`);
    const imageId = saveImageLink(req.user.id, v.imageId);
    const id = insertQuestion(db, req.user.id, c.q, "manual", imageId);
    res.status(201).json(questionOut(questionById(db, req.user.id, id)));
  }));

  app.put("/api/qz80/questions/:id", requireUser(), writeLim, h((req, res) => {
    const id = pid(req);
    const row = questionById(db, req.user.id, id);
    if (!row) throw new QzError(404, "NOT_FOUND", "השאלה לא נמצאה");
    const v = questionBody.parse(req.body ?? {});
    const c = cleanQuestion(v);
    if (c.error) throw new QzError(400, "BAD_QUESTION", c.error);
    const imageId = v.imageId === undefined ? row.image_id : saveImageLink(req.user.id, v.imageId);
    const q = c.q;
    db.prepare("UPDATE qz_questions SET kind=?, topic=?, age_band=?, prompt=?, options=?, answer=?, secs=?, explain=?, image_id=?, image_url=?, updated_at=? WHERE id = ? AND owner_id = ?").run(
      q.kind, q.topic, q.ageBand, q.prompt, JSON.stringify(q.options), JSON.stringify(q.answer), q.secs, q.explain, imageId, q.imageUrl, new Date().toISOString(), id, req.user.id,
    );
    if (row.image_id && row.image_id !== imageId) dropOrphanImage(row.image_id);
    res.json(questionOut(questionById(db, req.user.id, id)));
  }));

  app.delete("/api/qz80/questions/:id", requireUser(), writeLim, h((req, res) => {
    const id = pid(req);
    const row = questionById(db, req.user.id, id);
    if (!row) throw new QzError(404, "NOT_FOUND", "השאלה לא נמצאה");
    db.prepare("DELETE FROM qz_questions WHERE id = ? AND owner_id = ?").run(id, req.user.id);
    // הסרה מסטים שמכילים אותה
    for (const s of db.prepare("SELECT id, question_ids FROM qz_sets WHERE owner_id = ?").all(req.user.id)) {
      let ids = [];
      try {
        ids = JSON.parse(s.question_ids);
      } catch {
        /* ignore */
      }
      if (ids.includes(id)) db.prepare("UPDATE qz_sets SET question_ids = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(ids.filter((x) => x !== id)), new Date().toISOString(), s.id);
    }
    dropOrphanImage(row.image_id);
    res.json({ ok: true });
  }));

  app.post("/api/qz80/questions/import", requireUser(), bulkLim, h((req, res) => {
    const v = importBody.parse(req.body ?? {});
    const r = parseQuizCsv(v.csv, { topic: cleanText(v.topic, LIMITS.topic), ageBand: v.ageBand ?? "all", seed: req.user.id });
    const room = Math.max(0, LIMITS.questionsPerUser - countQuestions(db, req.user.id));
    const fits = r.questions.slice(0, room);
    const out = { total: r.total, ok: r.questions.length, errors: r.errors.slice(0, 50), errorCount: r.errors.length, capped: r.questions.length > fits.length, preview: fits.slice(0, 8).map((q) => ({ kind: q.kind, topic: q.topic, prompt: q.prompt })) };
    if (v.mode === "preview") return noStore(res).json({ ...out, applied: 0 });
    tx(db, () => {
      for (const q of fits) insertQuestion(db, req.user.id, q, "csv", null);
    });
    audit(db, req.user.username, "qz80.import", { added: fits.length, errors: r.errors.length });
    noStore(res).json({ ...out, applied: fits.length });
  }));

  app.get("/api/qz80/questions/export.csv", requireUser(), bulkLim, h((req, res) => {
    const list = listQuestions(db, req.user.id, { topic: cleanText(req.query.topic, LIMITS.topic) || undefined });
    res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="quiz-bank.csv"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).send(questionsToCsv(list));
  }));

  // ───────── תמונות ─────────
  app.put("/api/qz80/images", requireUser(), imgLim, express.raw({ type: () => true, limit: `${Math.round(LIMITS.maxPhotoBytes / 1024) + 10}kb` }), h((req, res) => {
    const buf = stripImage(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)); // שלב 92: בלי EXIF ומיקום
    const mime = sniffImage(buf);
    if (!mime) throw new QzError(415, "BAD_IMAGE", "הקובץ חייב להיות תמונה מסוג JPG, PNG או WebP");
    if (buf.length > LIMITS.maxPhotoBytes) throw new QzError(413, "TOO_LARGE", `התמונה גדולה מדי (עד ${Math.round(LIMITS.maxPhotoBytes / 1024)}KB אחרי הדחיסה)`);
    const n = db.prepare("SELECT COUNT(*) AS c FROM qz_images WHERE owner_id = ?").get(req.user.id).c;
    if (n >= LIMITS.imagesPerUser) throw new QzError(409, "LIMIT", `אפשר להחזיק עד ${LIMITS.imagesPerUser} תמונות. מחקו שאלות עם תמונות ישנות`);
    const token = crypto.randomBytes(18).toString("base64url");
    const r = db.prepare("INSERT INTO qz_images (owner_id, token, mime, data, created_at) VALUES (?,?,?,?,?)").run(req.user.id, token, mime, buf, new Date().toISOString());
    res.status(201).json({ id: Number(r.lastInsertRowid), url: `/api/qz80/img/${token}` });
  }));

  // ציבורי: הטלפונים והמקרן מציגים את התמונה. הכתובת כוללת אסימון אקראי ולכן אי אפשר לנחש אותה.
  app.get("/api/qz80/img/:token", keyed(60_000, 600, (req) => `img:${ipOf(req)}`), h((req, res) => {
    const t = String(req.params.token || "");
    const img = /^[A-Za-z0-9_-]{20,30}$/.test(t) ? db.prepare("SELECT mime, data FROM qz_images WHERE token = ?").get(t) : null;
    if (!img) throw new QzError(404, "NOT_FOUND", "התמונה לא נמצאה");
    res.set({ "Content-Type": img.mime, "Cache-Control": "public, max-age=86400, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "X-Robots-Tag": "noindex" }).send(Buffer.from(img.data));
  }));

  // ───────── סטים ─────────
  const setOut = (s) => {
    let ids = [];
    try {
      ids = JSON.parse(s.question_ids);
    } catch {
      /* ignore */
    }
    return { id: s.id, title: s.title, questionIds: ids, count: ids.length, updatedAt: s.updated_at };
  };
  const checkIds = (uid, ids) => {
    if (new Set(ids).size !== ids.length) throw new QzError(400, "BAD_IDS", "שאלה מופיעה פעמיים");
    const n = db.prepare(`SELECT COUNT(*) AS c FROM qz_questions WHERE owner_id = ? AND id IN (${ids.map(() => "?").join(",")})`).get(uid, ...ids).c;
    if (n !== ids.length) throw new QzError(404, "NOT_FOUND", "חלק מהשאלות לא נמצאו");
  };
  app.get("/api/qz80/sets", requireUser(), readLim, h((req, res) => {
    noStore(res).json({ sets: db.prepare("SELECT * FROM qz_sets WHERE owner_id = ? ORDER BY id DESC").all(req.user.id).map(setOut) });
  }));
  app.post("/api/qz80/sets", requireUser(), writeLim, h((req, res) => {
    const v = setBody.parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM qz_sets WHERE owner_id = ?").get(req.user.id).c >= LIMITS.setsPerUser) throw new QzError(409, "LIMIT", `אפשר עד ${LIMITS.setsPerUser} סטים`);
    checkIds(req.user.id, v.questionIds);
    const t = new Date().toISOString();
    const r = db.prepare("INSERT INTO qz_sets (owner_id, title, question_ids, created_at, updated_at) VALUES (?,?,?,?,?)").run(req.user.id, cleanText(v.title, 60), JSON.stringify(v.questionIds), t, t);
    res.status(201).json(setOut(db.prepare("SELECT * FROM qz_sets WHERE id = ?").get(Number(r.lastInsertRowid))));
  }));
  app.put("/api/qz80/sets/:id", requireUser(), writeLim, h((req, res) => {
    const id = pid(req);
    const row = db.prepare("SELECT * FROM qz_sets WHERE id = ? AND owner_id = ?").get(id, req.user.id);
    if (!row) throw new QzError(404, "NOT_FOUND", "הסט לא נמצא");
    const v = setBody.parse(req.body ?? {});
    checkIds(req.user.id, v.questionIds);
    db.prepare("UPDATE qz_sets SET title = ?, question_ids = ?, updated_at = ? WHERE id = ?").run(cleanText(v.title, 60), JSON.stringify(v.questionIds), new Date().toISOString(), id);
    res.json(setOut(db.prepare("SELECT * FROM qz_sets WHERE id = ?").get(id)));
  }));
  app.delete("/api/qz80/sets/:id", requireUser(), writeLim, h((req, res) => {
    const n = Number(db.prepare("DELETE FROM qz_sets WHERE id = ? AND owner_id = ?").run(pid(req), req.user.id).changes);
    if (!n) throw new QzError(404, "NOT_FOUND", "הסט לא נמצא");
    res.json({ ok: true });
  }));

  // ───────── ליגות ─────────
  app.get("/api/qz80/leagues", requireUser(), readLim, h((req, res) => {
    const rows = db.prepare("SELECT * FROM qz_leagues WHERE owner_id = ? ORDER BY season_start DESC, id DESC").all(req.user.id);
    noStore(res).json({ leagues: rows.map((lg) => leagueTable(db, lg)) });
  }));
  app.post("/api/qz80/leagues", requireUser(), writeLim, h((req, res) => {
    const v = leagueBody.parse(req.body ?? {});
    if (v.seasonEnd < v.seasonStart) throw new QzError(400, "BAD_DATES", "סוף העונה לפני תחילתה");
    if (db.prepare("SELECT COUNT(*) AS c FROM qz_leagues WHERE owner_id = ?").get(req.user.id).c >= LIMITS.leaguesPerUser) throw new QzError(409, "LIMIT", `אפשר עד ${LIMITS.leaguesPerUser} ליגות`);
    const r = db.prepare("INSERT INTO qz_leagues (owner_id, name, season_start, season_end, created_at) VALUES (?,?,?,?,?)").run(req.user.id, cleanText(v.name, 60), v.seasonStart, v.seasonEnd, new Date().toISOString());
    res.status(201).json(leagueTable(db, db.prepare("SELECT * FROM qz_leagues WHERE id = ?").get(Number(r.lastInsertRowid))));
  }));
  app.delete("/api/qz80/leagues/:id", requireUser(), writeLim, h((req, res) => {
    const n = Number(db.prepare("DELETE FROM qz_leagues WHERE id = ? AND owner_id = ?").run(pid(req), req.user.id).changes);
    if (!n) throw new QzError(404, "NOT_FOUND", "הליגה לא נמצאה");
    res.json({ ok: true });
  }));

  // ───────── משחקים (צד המדריך) ─────────
  app.get("/api/qz80/games", requireUser(), readLim, h((req, res) => {
    purgeQz80(db);
    noStore(res).json({ games: listGames(db, req.user.id), openMax: LIMITS.openGamesPerUser });
  }));

  app.post("/api/qz80/games", requireUser(), writeLim, h((req, res) => {
    const v = gameBody.parse(req.body ?? {});
    let ids = v.questionIds ?? [];
    if (v.setId != null) {
      const s = db.prepare("SELECT * FROM qz_sets WHERE id = ? AND owner_id = ?").get(v.setId, req.user.id);
      if (!s) throw new QzError(404, "NOT_FOUND", "הסט לא נמצא");
      ids = setOut(s).questionIds;
    }
    if (v.shuffle) {
      ids = ids.slice();
      for (let i = ids.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
    }
    const g = createGame(db, req.user, { ...v, questionIds: ids });
    audit(db, req.user.username, "qz80.game.create", { id: g.id, mode: g.mode, questions: ids.length });
    res.status(201).json(hostView(db, g));
  }));

  app.get("/api/qz80/games/:id", requireUser(), readLim, h((req, res) => {
    let g = ownedGame(req);
    g = tick(db, g);
    if (g.state !== "end") touch(db, g);
    noStore(res).json(hostView(db, g));
  }));

  const step = (fn) =>
    h((req, res) => {
      const g = tick(db, ownedGame(req));
      res.json(hostView(db, fn(db, g)));
    });
  app.post("/api/qz80/games/:id/start", requireUser(), writeLim, step(startGame));
  app.post("/api/qz80/games/:id/reveal", requireUser(), writeLim, step(revealNow));
  app.post("/api/qz80/games/:id/next", requireUser(), writeLim, step(nextQuestion));
  app.post("/api/qz80/games/:id/end", requireUser(), writeLim, step(endGame));

  app.delete("/api/qz80/games/:id/players/:pid", requireUser(), writeLim, h((req, res) => {
    const g = ownedGame(req);
    res.json(hostView(db, kickPlayer(db, g, pid(req, "pid"))));
  }));
  app.delete("/api/qz80/games/:id", requireUser(), writeLim, h((req, res) => {
    const g = ownedGame(req);
    deleteGame(db, g);
    audit(db, req.user.username, "qz80.game.delete", { id: g.id });
    res.json({ ok: true });
  }));
  app.get("/api/qz80/games/:id/summary", requireUser(), readLim, h((req, res) => {
    const g = tick(db, ownedGame(req));
    noStore(res).json(summary(db, g));
  }));

  // ───────── ספריית משחקים ומחולל פעולה ─────────
  app.get("/api/qz80/catalog", requireUser(), readLim, h((req, res) => {
    const q = req.query;
    const energy = typeof q.energy === "string" && ["low", "mid", "high"].includes(q.energy) ? q.energy : undefined;
    const kind = typeof q.kind === "string" && ["warmup", "icebreaker"].includes(q.kind) ? q.kind : undefined;
    const max = Number(q.maxMinutes);
    res.set("Cache-Control", "private, max-age=300").json({
      energies: Object.entries(ENERGY_HE).map(([id, label]) => ({ id, label })),
      bands: Object.entries(BANDS).map(([id, b]) => ({ id, label: b.label })),
      library: playLibrary({ energy, kind, maxMinutes: Number.isFinite(max) && max > 0 ? max : undefined, noEquipment: q.noEquipment === "1", q: typeof q.q === "string" ? cleanText(q.q, 40) : "" }),
      games: GAMES.map((g) => ({ id: g.id, name: g.name, energy: g.energy, energyHe: ENERGY_HE[g.energy], place: g.place, ages: g.ages, group: g.group, summary: g.summary })),
    });
  }));
  app.post("/api/qz80/plan", requireUser(), writeLim, h((req, res) => {
    const v = planBody.parse(req.body ?? {});
    const plan = buildGamePlan({ ...v, seed: v.seed ?? crypto.randomInt(1, 2_000_000_000) });
    if (plan.error) return res.status(422).json({ ...fail("NO_PLAN", plan.error), ...(plan.reasons ? { reasons: plan.reasons } : {}) });
    res.json({ plan, text: planToText(plan), sheet: rulesSheet(plan) });
  }));

  // ───────── שחקנים ומקרן (ציבורי) ─────────
  const needGame = (req) => {
    const g = gameByCode(db, req.params.code);
    if (!g) throw new QzError(404, "NO_ROOM", "לא מצאנו חדר עם הקוד הזה. בדקו שהקוד נכון");
    return g;
  };
  const needPlayer = (req, g) => {
    const p = playerByToken(db, g, req.get("x-play-token"));
    if (!p) throw new QzError(401, "NO_PLAYER", "החיבור לחדר פג, או שהוצאתם מהחדר. הצטרפו שוב");
    return p;
  };

  app.get("/api/qz80/play/:code", infoLim, h((req, res) => {
    const g = tick(db, needGame(req));
    noStore(res).json(publicInfo(db, g));
  }));

  app.post("/api/qz80/play/:code/join", joinIpLim, joinRoomLim, h((req, res) => {
    const g = tick(db, needGame(req));
    const v = joinBody.parse(req.body ?? {});
    const out = joinGame(db, g, v);
    noStore(res).status(201).json({ ...out, code: g.code });
  }));

  app.get("/api/qz80/play/:code/state", pollLim, h((req, res) => {
    const now = Date.now();
    const g = tick(db, needGame(req), now);
    const p = needPlayer(req, g);
    noStore(res);
    if (String(req.query.v ?? "") === String(g.v)) return res.json({ unchanged: true, v: g.v, serverNow: now });
    res.json(playerView(db, g, p, now));
  }));

  app.post("/api/qz80/play/:code/answer", answerLim, h((req, res) => {
    const g = needGame(req);
    const p = needPlayer(req, g);
    const v = answerBody.parse(req.body ?? {});
    noStore(res).json(submitAnswer(db, g, p, v));
  }));

  app.post("/api/qz80/play/:code/fun", answerLim, h((req, res) => {
    const g = tick(db, needGame(req));
    const p = needPlayer(req, g);
    const v = funBody.parse(req.body ?? {});
    noStore(res).json(rateFun(db, g, p, v.rating));
  }));

  app.post("/api/qz80/play/:code/leave", answerLim, h((req, res) => {
    const g = needGame(req);
    const p = needPlayer(req, g);
    leaveGame(db, g, p);
    noStore(res).json({ ok: true });
  }));

  // מקרן בלי התחברות: מה שמוצג על המסך המשותף. אין בו סיסמאות קבוצה, והתשובה הנכונה מופיעה רק בשלב החשיפה (כמו אצל המדריך).
  app.get("/api/qz80/play/:code/screen", screenLim, h((req, res) => {
    const now = Date.now();
    const g = tick(db, needGame(req), now);
    const hv = hostView(db, g, now);
    delete hv.teamPass;
    delete hv.id;
    delete hv.leagueId;
    noStore(res).json(hv);
  }));
}
