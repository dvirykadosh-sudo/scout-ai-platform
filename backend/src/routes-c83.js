// שלב 83: קהילה ושיתוף בין מדריכים.
//  /api/c83/...          מדריך מחובר: פרופיל עם כינוי, פרסום לקהילה (אחרי סריקת פרטיות ותגיות רגישות), פיד, מעקב, תגובות ודיווח,
//                        אוספים משותפים, דירוג הוגן, שרשרת גרסאות, הצעות איחוד, בקשות נושא (לקחתי על עצמי / נוצר), שיתוף לשבט אחר.
//  /api/c83/profiles/:nick, /api/c83/package/:token   ציבורי: פרופיל עם כינוי בלבד; חבילת פעולה שאדמין אישר לשיתוף.
//  /api/admin/c83/...    אדמין (תוכן או ראשי): תור אישור, הסתרת תגובות, החלטה על איחוד ושיתוף, פעולת השבוע.
// כל נתיב שמקבל מזהה בודק בעלות או חברות (IDOR), וכל פעולה שלא פורסמה לקהילה לא מופיעה בה.
import crypto from "node:crypto";
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { notify, notifyAdmins } from "./notify.js";
import { getActivity, insertActivity, rowToActivity } from "./activities.js";
import { privacyScan } from "./privacy-scan.js";
import { buildBookletDocx } from "./docx.js";
import { mergeActivities } from "./routes-community.js";
import { newActivityStatus } from "./routes-extra.js";
import { getSet, putSet } from "./ops.js";
import * as C from "./c83-core.js";

const text = (n) => z.string().trim().max(n);
const parse = (s, fb) => {
  try {
    return JSON.parse(s) ?? fb;
  } catch {
    return fb;
  }
};
const methodNames = (a) => (a.methods ?? []).map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean);

export function registerC83Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth }) {
  const readLim = limiter(60_000, 120);
  const writeLim = limiter(60_000, 40);
  const commentLim = limiter(10 * 60_000, 20);
  const nf = (res, m = "לא נמצא") => res.status(404).json(fail("NOT_FOUND", m));

  const profileOf = (uid) => db.prepare("SELECT nick, bio FROM c83_profiles WHERE user_id = ?").get(uid) ?? null;
  const nickOf = (uid) => profileOf(uid)?.nick ?? null;
  const published = (id) => db.prepare("SELECT 1 FROM c83_posts WHERE activity_id = ? AND status = 'published'").get(id);
  const ownAct = (req, res) => {
    const a = getActivity(db, Number(req.params.id), { includeArchived: true });
    if (!a || a.ownerId !== req.user.id) {
      nf(res, "הפעולה לא נמצאה");
      return null;
    }
    return a;
  };
  const visibleAct = (id) => {
    const a = getActivity(db, id);
    return a && (a.status === "PUBLISHED" || a.status === "UNLISTED") ? a : null;
  };
  const card = (row) => {
    const a = rowToActivity(row);
    return { id: a.id, title: a.title, ageGroup: a.ageGroup, durationMin: a.durationMin, leadingValue: a.leadingValue, methods: methodNames(a), nick: row.nick ?? null, publishedAt: row.published_at, sensitive: parse(row.sensitive_json, []).map((k) => C.SENSITIVE[k]?.label ?? k) };
  };
  const POSTS_SQL = "SELECT a.*, p.published_at, p.sensitive_json, pr.nick FROM c83_posts p JOIN activities a ON a.id = p.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = p.user_id WHERE p.status = 'published' AND a.status = 'PUBLISHED'";

  // ───────────── פרופיל ─────────────
  app.get("/api/c83/me", requireUser(), readLim, (req, res) => {
    const uid = req.user.id;
    const cnt = (sql, ...a) => db.prepare(sql).get(...a).c;
    const stats = {
      posts: cnt("SELECT COUNT(*) AS c FROM c83_posts WHERE user_id = ? AND status = 'published'", uid),
      comments: cnt("SELECT COUNT(*) AS c FROM c83_comments WHERE user_id = ? AND hidden = 0", uid),
      forks: cnt("SELECT COUNT(*) AS c FROM activities f JOIN activities o ON o.id = f.forked_from WHERE o.owner_id = ? AND f.owner_id IS NOT NULL AND f.owner_id <> ?", uid, uid),
      saves: cnt("SELECT COUNT(*) AS c FROM collection_items ci JOIN collections c ON c.id = ci.collection_id JOIN activities a ON a.id = ci.activity_id WHERE a.owner_id = ? AND c.owner_id <> ?", uid, uid),
      requestsDone: cnt("SELECT COUNT(*) AS c FROM topic_requests WHERE claimed_by = ? AND status = 'DONE'", uid),
    };
    res.json({ profile: profileOf(uid), stats, contribution: C.contribution(stats), follows: db.prepare("SELECT kind, target FROM c83_follows WHERE user_id = ? ORDER BY created_at DESC").all(uid), requireApproval: getSet(db, "c83.requireApproval", "0") === "1" });
  });
  app.put("/api/c83/me/profile", requireUser(), writeLim, (req, res) => {
    const v = z.object({ nick: z.string().max(40), bio: text(200).optional() }).strict().parse(req.body ?? {});
    const c = C.checkNick(v.nick);
    if (c.error) return res.status(400).json(fail("BAD_NICK", c.error));
    const taken = db.prepare("SELECT user_id FROM c83_profiles WHERE nick = ? COLLATE NOCASE").get(c.nick);
    if (taken && taken.user_id !== req.user.id) return res.status(409).json(fail("NICK_TAKEN", "הכינוי תפוס"));
    // הכינוי לא יכול להיות שם המשתמש או השם המלא, כדי שהפרופיל באמת יישאר בלי שם אמיתי
    const u = db.prepare("SELECT username, display_name FROM users WHERE id = ?").get(req.user.id);
    if ([u.username, u.display_name].filter(Boolean).some((x) => x.replace(/\s+/g, "").toLowerCase() === c.nick.toLowerCase())) return res.status(400).json(fail("REAL_NAME", "בחרו כינוי שאינו שם המשתמש או השם המלא"));
    const bio = v.bio ?? "";
    if (privacyScan({ title: bio }).high) return res.status(400).json(fail("PII", "בתיאור יש פרטים אישיים. הסירו טלפון, מייל או כתובת"));
    db.prepare("INSERT INTO c83_profiles (user_id, nick, bio, created_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET nick = excluded.nick, bio = excluded.bio").run(req.user.id, c.nick, bio, nowIso());
    res.json({ nick: c.nick, bio });
  });
  app.get("/api/c83/profiles/:nick", readLim, (req, res) => {
    const p = db.prepare("SELECT user_id, nick, bio, created_at FROM c83_profiles WHERE nick = ? COLLATE NOCASE").get(String(req.params.nick).slice(0, 40));
    if (!p) return nf(res, "הפרופיל לא נמצא");
    const posts = db.prepare(`${POSTS_SQL} AND p.user_id = ? ORDER BY p.published_at DESC LIMIT 60`).all(p.user_id).map(card);
    const me = optionalAuth(req);
    res.json({ nick: p.nick, bio: p.bio, since: p.created_at.slice(0, 7), posts, following: me ? !!db.prepare("SELECT 1 FROM c83_follows WHERE user_id = ? AND kind = 'guide' AND target = ?").get(me.id, p.nick.toLowerCase()) : false });
  });

  // ───────────── פרסום לקהילה ─────────────
  app.get("/api/c83/activities/:id/publish-check", requireUser(), readLim, (req, res) => {
    const a = ownAct(req, res);
    if (!a) return;
    const scan = privacyScan(a);
    const post = db.prepare("SELECT status, sensitive_json, note FROM c83_posts WHERE activity_id = ?").get(a.id);
    res.json({
      nick: nickOf(req.user.id),
      privacy: { ok: scan.high === 0, high: scan.high, findings: scan.findings.slice(0, 20).map((f) => ({ fieldLabel: f.fieldLabel, label: f.label, severity: f.severity, context: f.context })) },
      sensitive: C.detectSensitive(a).map((k) => ({ key: k, label: C.SENSITIVE[k].label })),
      sensitiveAll: Object.entries(C.SENSITIVE).map(([key, v]) => ({ key, label: v.label })),
      post: post ? { status: post.status, sensitive: parse(post.sensitive_json, []), note: post.note } : null,
      libraryStatus: a.status,
    });
  });
  app.post("/api/c83/activities/:id/publish", requireUser(), writeLim, (req, res) => {
    const a = ownAct(req, res);
    if (!a) return;
    const v = z.object({ sensitive: z.array(z.enum(Object.keys(C.SENSITIVE))).max(5).default([]) }).strict().parse(req.body ?? {});
    if (!nickOf(req.user.id)) return res.status(409).json(fail("NO_NICK", "קודם בוחרים כינוי לפרופיל הקהילה"));
    if (a.status !== "PUBLISHED") return res.status(409).json(fail("NOT_IN_LIBRARY", "אפשר לשתף לקהילה רק פעולה שפורסמה במאגר"));
    const scan = privacyScan(a);
    if (scan.high) return res.status(422).json(fail("PRIVACY", `בפעולה יש ${scan.high} פרטים אישיים (טלפון, מייל, כתובת או שם של חניך עם מידע רפואי). הסירו אותם לפני השיתוף`, { findings: scan.findings.filter((f) => f.severity === "high").map((f) => `${f.fieldLabel}: ${f.label}`) }));
    const need = C.detectSensitive(a).filter((k) => !v.sensitive.includes(k));
    if (need.length) return res.status(422).json(fail("SENSITIVE", `הפעולה עוסקת בנושא רגיש: ${need.map((k) => C.SENSITIVE[k].label).join(", ")}. סמנו את התגית כדי שמדריכים אחרים יידעו להתכונן`, { sensitive: need }));
    const status = getSet(db, "c83.requireApproval", "0") === "1" && req.user.role !== "ADMIN" ? "pending" : "published";
    db.prepare("INSERT INTO c83_posts (activity_id, user_id, status, sensitive_json, published_at) VALUES (?,?,?,?,?) ON CONFLICT(activity_id) DO UPDATE SET status = excluded.status, sensitive_json = excluded.sensitive_json, note = NULL, decided_by = NULL, published_at = excluded.published_at").run(a.id, req.user.id, status, JSON.stringify(v.sensitive), nowIso());
    if (status === "pending") notifyAdmins(db, "community", `פעולה ממתינה לאישור לקהילה: ${a.title}`, "/community?tab=moderate");
    else notifyFollowers(req.user.id, a);
    audit(db, req.user.username, "c83.publish", { id: a.id, status });
    res.status(201).json({ status });
  });
  const notifyFollowers = (uid, a) => {
    const nick = nickOf(uid);
    const rows = db.prepare("SELECT DISTINCT user_id FROM c83_follows WHERE (kind = 'guide' AND target = ?) OR (kind = 'topic' AND target = ?)").all((nick ?? "").toLowerCase(), (a.leadingValue ?? "").toLowerCase());
    for (const r of rows.slice(0, 200)) if (r.user_id !== uid) notify(db, r.user_id, "community", `${nick} שיתף/ה פעולה חדשה: ${a.title}`, `/library/${a.id}`);
  };
  app.delete("/api/c83/activities/:id/publish", requireUser(), writeLim, (req, res) => {
    const a = ownAct(req, res);
    if (!a) return;
    const r = db.prepare("DELETE FROM c83_posts WHERE activity_id = ?").run(a.id);
    if (!r.changes) return nf(res, "הפעולה לא משותפת בקהילה");
    res.json({ ok: true });
  });

  // ───────────── פיד, פעולת השבוע והמלצות ─────────────
  const weekStats = (since) =>
    db
      .prepare(
        `SELECT p.activity_id AS id,
          (SELECT COUNT(*) FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.activity_id = p.activity_id AND ci.added_at >= ? AND c.owner_id <> p.user_id) AS saves,
          (SELECT COUNT(*) FROM activities f WHERE f.forked_from = p.activity_id AND f.created_at >= ?) AS forks,
          (SELECT COUNT(*) FROM c83_comments cm WHERE cm.activity_id = p.activity_id AND cm.hidden = 0 AND cm.created_at >= ?) AS comments,
          (SELECT COUNT(*) FROM reactions r WHERE r.activity_id = p.activity_id AND r.created_at >= ?) AS reactions,
          (SELECT COUNT(*) FROM c83_ratings rt WHERE rt.activity_id = p.activity_id) AS ratingN,
          (SELECT AVG(stars) FROM c83_ratings rt WHERE rt.activity_id = p.activity_id) AS ratingAvg
        FROM c83_posts p JOIN activities a ON a.id = p.activity_id WHERE p.status = 'published' AND a.status = 'PUBLISHED' LIMIT 500`,
      )
      .all(since, since, since, since);
  const weekPick = () => {
    const manual = parse(getSet(db, "c83.weekPick", "null"), null);
    if (manual?.id && manual.until > nowIso() && published(manual.id)) {
      const row = db.prepare(`${POSTS_SQL} AND a.id = ?`).get(manual.id);
      if (row) return { ...card(row), manual: true, note: manual.note ?? "" };
    }
    const best = C.pickOfWeek(weekStats(new Date(Date.now() - 7 * 86_400_000).toISOString()));
    if (!best) return null;
    const row = db.prepare(`${POSTS_SQL} AND a.id = ?`).get(best.id);
    return row ? { ...card(row), manual: false, score: best.score } : null;
  };
  app.get("/api/c83/week", requireUser(), readLim, (_req, res) => res.json({ pick: weekPick() }));

  app.get("/api/c83/feed", requireUser(), readLim, (req, res) => {
    const tab = ["new", "following", "forYou"].includes(String(req.query.tab)) ? String(req.query.tab) : "new";
    const uid = req.user.id;
    if (tab === "new") return res.json({ tab, items: db.prepare(`${POSTS_SQL} ORDER BY p.published_at DESC LIMIT 40`).all().map(card) });
    if (tab === "following") {
      const f = db.prepare("SELECT kind, target FROM c83_follows WHERE user_id = ?").all(uid);
      const guides = f.filter((x) => x.kind === "guide").map((x) => x.target);
      const topics = f.filter((x) => x.kind === "topic").map((x) => x.target);
      if (!guides.length && !topics.length) return res.json({ tab, items: [], empty: "עוד לא עוקבים אחרי אף מדריך או נושא" });
      const rows = db.prepare(`${POSTS_SQL} ORDER BY p.published_at DESC LIMIT 300`).all().filter((r) => guides.includes((r.nick ?? "").toLowerCase()) || topics.includes((r.leading_value ?? "").toLowerCase()));
      // פיד קצר: פעולות חדשות ממי שעוקבים, ותגובות חדשות על הפעולות שלי
      const comments = db
        .prepare("SELECT cm.id, cm.activity_id, cm.created_at, a.title, pr.nick FROM c83_comments cm JOIN activities a ON a.id = cm.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = cm.user_id WHERE a.owner_id = ? AND cm.user_id <> ? AND cm.hidden = 0 ORDER BY cm.id DESC LIMIT 10")
        .all(uid, uid)
        .map((c) => ({ id: c.id, activityId: c.activity_id, title: c.title, nick: c.nick, at: c.created_at }));
      return res.json({ tab, items: rows.slice(0, 40).map(card), comments });
    }
    // הוצע לך: לפי הרצות ודירוגים של המדריך
    const hist = db
      .prepare("SELECT a.leading_value, a.methods_json, r.engagement, (SELECT stars FROM c83_ratings x WHERE x.activity_id = a.id AND x.user_id = ?) AS mine FROM runs r JOIN activities a ON a.id = r.activity_id WHERE r.user_id = ? ORDER BY r.ran_on DESC LIMIT 80")
      .all(uid, uid)
      .map((h) => ({ value: h.leading_value, methods: parse(h.methods_json, []).map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean), score: h.mine ?? (h.engagement ? [0, 2, 3.5, 5][h.engagement] : null) }));
    const ran = new Set(db.prepare("SELECT DISTINCT activity_id AS id FROM runs WHERE user_id = ?").all(uid).map((r) => r.id));
    const rows = db.prepare(`${POSTS_SQL} AND p.user_id <> ? ORDER BY p.published_at DESC LIMIT 400`).all(uid);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const recs = C.recommend(hist, rows.map((r) => ({ id: r.id, value: r.leading_value, methods: parse(r.methods_json, []).map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean) })), { exclude: ran });
    res.json({ tab, items: recs.map((r) => ({ ...card(byId.get(r.id)), why: r.why })), empty: hist.length ? "אין עדיין פעולות בקהילה שדומות למה שהרצת" : "סמנו פעולות כ״הורצו״ ודרגו אותן, וההמלצות יופיעו כאן" });
  });

  // ───────────── מעקב ─────────────
  const followBody = z.object({ kind: z.enum(["guide", "topic"]), target: text(40).min(2) }).strict();
  app.post("/api/c83/follows", requireUser(), writeLim, (req, res) => {
    const v = followBody.parse(req.body ?? {});
    const target = v.target.toLowerCase();
    if (v.kind === "guide") {
      const p = db.prepare("SELECT user_id FROM c83_profiles WHERE nick = ? COLLATE NOCASE").get(v.target);
      if (!p) return nf(res, "אין מדריך עם הכינוי הזה");
      if (p.user_id === req.user.id) return res.status(400).json(fail("SELF", "אי אפשר לעקוב אחרי עצמכם"));
    }
    if (db.prepare("SELECT COUNT(*) AS c FROM c83_follows WHERE user_id = ?").get(req.user.id).c >= 100) return res.status(409).json(fail("TOO_MANY", "עד 100 מעקבים"));
    db.prepare("INSERT OR IGNORE INTO c83_follows (user_id, kind, target, created_at) VALUES (?,?,?,?)").run(req.user.id, v.kind, target, nowIso());
    res.status(201).json({ ok: true });
  });
  app.delete("/api/c83/follows", requireUser(), writeLim, (req, res) => {
    const v = followBody.parse(req.body ?? {});
    db.prepare("DELETE FROM c83_follows WHERE user_id = ? AND kind = ? AND target = ?").run(req.user.id, v.kind, v.target.toLowerCase());
    res.json({ ok: true });
  });

  // ───────────── תגובות, דיווח והסתרה ─────────────
  const commentOut = (c, uid, admin) => ({ id: c.id, text: c.hidden && !admin && c.user_id !== uid ? null : c.text, hidden: !!c.hidden, nick: c.nick ?? "מדריך", mine: c.user_id === uid, at: c.created_at, reports: admin ? c.reports : undefined });
  app.get("/api/c83/activities/:id/comments", requireUser(), readLim, (req, res) => {
    const a = visibleAct(Number(req.params.id));
    if (!a) return nf(res, "הפעולה לא נמצאה");
    const admin = req.user.role === "ADMIN";
    const rows = db.prepare("SELECT c.*, pr.nick, (SELECT COUNT(*) FROM c83_reports r WHERE r.comment_id = c.id) AS reports FROM c83_comments c LEFT JOIN c83_profiles pr ON pr.user_id = c.user_id WHERE c.activity_id = ? ORDER BY c.id LIMIT 200").all(a.id);
    res.json({ items: rows.filter((c) => !c.hidden || admin || c.user_id === req.user.id).map((c) => commentOut(c, req.user.id, admin)), canComment: !!nickOf(req.user.id), reasons: C.REPORT_REASONS });
  });
  app.post("/api/c83/activities/:id/comments", requireUser(), commentLim, (req, res) => {
    const a = visibleAct(Number(req.params.id));
    if (!a) return nf(res, "הפעולה לא נמצאה");
    if (!nickOf(req.user.id)) return res.status(409).json(fail("NO_NICK", "כדי להגיב צריך כינוי בפרופיל הקהילה"));
    const v = z.object({ text: z.string().max(2000) }).strict().parse(req.body ?? {});
    const c = C.cleanComment(v.text);
    if (c.error) return res.status(400).json(fail("BAD_COMMENT", c.error));
    const pii = privacyScan({ title: c.text });
    if (pii.findings.some((f) => f.severity === "high" || f.kind === "child")) return res.status(422).json(fail("PRIVACY", "בתגובה יש פרטים אישיים או שם של חניך. כתבו בלי שמות ופרטי קשר"));
    const r = db.prepare("INSERT INTO c83_comments (activity_id, user_id, text, created_at) VALUES (?,?,?,?)").run(a.id, req.user.id, c.text, nowIso());
    if (a.ownerId && a.ownerId !== req.user.id) notify(db, a.ownerId, "comment", `${nickOf(req.user.id)} הגיב/ה על "${a.title}"`, `/library/${a.id}#comments`);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  app.delete("/api/c83/comments/:id", requireUser(), writeLim, (req, res) => {
    const c = db.prepare("SELECT * FROM c83_comments WHERE id = ?").get(Number(req.params.id));
    if (!c || (c.user_id !== req.user.id && req.user.role !== "ADMIN")) return nf(res, "התגובה לא נמצאה");
    db.prepare("DELETE FROM c83_comments WHERE id = ?").run(c.id);
    if (c.user_id !== req.user.id) audit(db, req.user.username, "c83.comment.delete", { id: c.id });
    res.json({ ok: true });
  });
  app.post("/api/c83/comments/:id/report", requireUser(), writeLim, (req, res) => {
    const c = db.prepare("SELECT c.*, a.status AS astatus FROM c83_comments c JOIN activities a ON a.id = c.activity_id WHERE c.id = ?").get(Number(req.params.id));
    if (!c || c.hidden || !["PUBLISHED", "UNLISTED"].includes(c.astatus)) return nf(res, "התגובה לא נמצאה");
    if (c.user_id === req.user.id) return res.status(400).json(fail("SELF", "אי אפשר לדווח על תגובה של עצמכם"));
    const v = z.object({ reason: z.enum(Object.keys(C.REPORT_REASONS)) }).strict().parse(req.body ?? {});
    const r = db.prepare("INSERT OR IGNORE INTO c83_reports (comment_id, user_id, reason, created_at) VALUES (?,?,?,?)").run(c.id, req.user.id, v.reason, nowIso());
    if (!r.changes) return res.status(409).json(fail("ALREADY", "כבר דיווחתם על התגובה הזו"));
    const n = db.prepare("SELECT COUNT(*) AS c FROM c83_reports WHERE comment_id = ?").get(c.id).c;
    // הסתרה אוטומטית אחרי כמה דיווחים, או מיד בדיווח על פרטים של ילדים. אדמין יכול להחזיר.
    if (n >= C.AUTO_HIDE_REPORTS || v.reason === "privacy") {
      db.prepare("UPDATE c83_comments SET hidden = 1, hidden_by = 'auto' WHERE id = ?").run(c.id);
      notifyAdmins(db, "community", `תגובה הוסתרה אוטומטית אחרי דיווח (${C.REPORT_REASONS[v.reason]})`, "/community?tab=moderate");
    }
    res.status(201).json({ reports: n, hidden: n >= C.AUTO_HIDE_REPORTS || v.reason === "privacy" });
  });

  // ───────────── אוספים משותפים ─────────────
  const collAccess = (cid, uid) => {
    const c = db.prepare("SELECT * FROM collections WHERE id = ?").get(cid);
    if (!c) return null;
    if (c.owner_id === uid) return { c, owner: true, edit: true };
    const m = db.prepare("SELECT can_edit FROM c83_collection_members WHERE collection_id = ? AND user_id = ?").get(cid, uid);
    return m ? { c, owner: false, edit: !!m.can_edit } : null;
  };
  app.get("/api/c83/collections", requireUser(), readLim, (req, res) => {
    const mine = db.prepare("SELECT c.id, c.name, (SELECT COUNT(*) FROM collection_items i WHERE i.collection_id = c.id) AS n, (SELECT COUNT(*) FROM c83_collection_members m WHERE m.collection_id = c.id) AS members FROM collections c WHERE c.owner_id = ? ORDER BY c.id DESC").all(req.user.id);
    const shared = db
      .prepare("SELECT c.id, c.name, m.can_edit, COALESCE(u.display_name, u.username) AS owner, (SELECT COUNT(*) FROM collection_items i WHERE i.collection_id = c.id) AS n FROM c83_collection_members m JOIN collections c ON c.id = m.collection_id JOIN users u ON u.id = c.owner_id WHERE m.user_id = ? ORDER BY c.id DESC")
      .all(req.user.id);
    res.json({ mine: mine.map((c) => ({ id: c.id, name: c.name, count: c.n, members: c.members })), shared: shared.map((c) => ({ id: c.id, name: c.name, count: c.n, owner: c.owner, canEdit: !!c.can_edit })) });
  });
  app.get("/api/c83/collections/:cid", requireUser(), readLim, (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    if (!acc) return nf(res, "האוסף לא נמצא");
    const items = db.prepare("SELECT a.*, pr.nick FROM collection_items i JOIN activities a ON a.id = i.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = a.owner_id WHERE i.collection_id = ? AND a.status IN ('PUBLISHED','UNLISTED') ORDER BY i.added_at").all(acc.c.id);
    const members = acc.owner ? db.prepare("SELECT m.user_id, m.can_edit, COALESCE(u.display_name, u.username) AS name FROM c83_collection_members m JOIN users u ON u.id = m.user_id WHERE m.collection_id = ?").all(acc.c.id) : [];
    res.json({ id: acc.c.id, name: acc.c.name, owner: acc.owner, canEdit: acc.edit, items: items.map((r) => ({ ...card(r), nick: r.nick })), members: members.map((m) => ({ userId: m.user_id, name: m.name, canEdit: !!m.can_edit })) });
  });
  app.post("/api/c83/collections/:cid/members", requireUser(), writeLim, (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    if (!acc?.owner) return nf(res, "האוסף לא נמצא");
    const v = z.object({ username: text(60).min(2), canEdit: z.boolean().default(false) }).strict().parse(req.body ?? {});
    const u = db.prepare("SELECT id, disabled FROM users WHERE lower(username) = lower(?)").get(v.username);
    if (!u || u.disabled) return nf(res, "אין מדריך עם שם המשתמש הזה");
    if (u.id === req.user.id) return res.status(400).json(fail("SELF", "האוסף כבר שלכם"));
    if (db.prepare("SELECT COUNT(*) AS c FROM c83_collection_members WHERE collection_id = ?").get(acc.c.id).c >= 30) return res.status(409).json(fail("TOO_MANY", "עד 30 שותפים לאוסף"));
    db.prepare("INSERT INTO c83_collection_members (collection_id, user_id, can_edit, added_at) VALUES (?,?,?,?) ON CONFLICT(collection_id, user_id) DO UPDATE SET can_edit = excluded.can_edit").run(acc.c.id, u.id, v.canEdit ? 1 : 0, nowIso());
    notify(db, u.id, "collection", `שיתפו איתך את האוסף "${acc.c.name}"`, "/community?tab=collections");
    res.status(201).json({ ok: true });
  });
  app.delete("/api/c83/collections/:cid/members/:uid", requireUser(), writeLim, (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    const uid = Number(req.params.uid);
    // הבעלים מסיר כל שותף; שותף יכול לעזוב בעצמו
    if (!acc || (!acc.owner && uid !== req.user.id)) return nf(res, "האוסף לא נמצא");
    db.prepare("DELETE FROM c83_collection_members WHERE collection_id = ? AND user_id = ?").run(acc.c.id, uid);
    res.json({ ok: true });
  });
  app.post("/api/c83/collections/:cid/items", requireUser(), writeLim, (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    if (!acc?.edit) return nf(res, "האוסף לא נמצא");
    const v = z.object({ activityId: z.number().int().min(1) }).strict().parse(req.body ?? {});
    const a = visibleAct(v.activityId);
    if (!a) return nf(res, "הפעולה לא נמצאה");
    if (db.prepare("SELECT COUNT(*) AS c FROM collection_items WHERE collection_id = ?").get(acc.c.id).c >= 200) return res.status(409).json(fail("TOO_MANY", "עד 200 פעולות באוסף"));
    db.prepare("INSERT OR IGNORE INTO collection_items (collection_id, activity_id, added_at) VALUES (?,?,?)").run(acc.c.id, a.id, nowIso());
    if (a.ownerId && a.ownerId !== req.user.id) notify(db, a.ownerId, "use", `הפעולה "${a.title}" נוספה לאוסף של מדריך אחר`, `/library/${a.id}`);
    res.status(201).json({ ok: true });
  });
  app.delete("/api/c83/collections/:cid/items/:aid", requireUser(), writeLim, (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    if (!acc?.edit) return nf(res, "האוסף לא נמצא");
    db.prepare("DELETE FROM collection_items WHERE collection_id = ? AND activity_id = ?").run(acc.c.id, Number(req.params.aid));
    res.json({ ok: true });
  });
  /** ייצוא אוסף כחבילת Word אחת, עם קרדיט לכותבים (כינוי בקהילה, או שם המדריך שבפעולה) */
  app.get("/api/c83/collections/:cid/docx", requireUser(), limiter(15 * 60_000, 20), async (req, res) => {
    const acc = collAccess(Number(req.params.cid), req.user.id);
    if (!acc) return nf(res, "האוסף לא נמצא");
    const rows = db.prepare("SELECT a.*, pr.nick FROM collection_items i JOIN activities a ON a.id = i.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = a.owner_id WHERE i.collection_id = ? AND a.status IN ('PUBLISHED','UNLISTED') ORDER BY i.added_at LIMIT 40").all(acc.c.id);
    if (!rows.length) return res.status(400).json(fail("EMPTY", "האוסף ריק"));
    const list = rows.map((r) => {
      const a = rowToActivity(r);
      return { ...a, instructor: a.instructor || (r.nick ? `${r.nick} (קהילת המדריכים)` : a.author) };
    });
    const buf = await buildBookletDocx(list, acc.c.name);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="collection-${acc.c.id}.docx"`);
    res.send(buf);
  });

  // ───────────── דירוג הוגן ─────────────
  app.get("/api/c83/activities/:id/rating", requireUser(), readLim, (req, res) => {
    const a = visibleAct(Number(req.params.id));
    if (!a) return nf(res, "הפעולה לא נמצאה");
    const rows = db.prepare("SELECT stars FROM c83_ratings WHERE activity_id = ?").all(a.id);
    res.json({ ...C.fairAverage(rows), mine: db.prepare("SELECT stars FROM c83_ratings WHERE activity_id = ? AND user_id = ?").get(a.id, req.user.id)?.stars ?? null, canRate: a.ownerId !== req.user.id });
  });
  app.put("/api/c83/activities/:id/rating", requireUser(), writeLim, (req, res) => {
    const a = visibleAct(Number(req.params.id));
    if (!a) return nf(res, "הפעולה לא נמצאה");
    if (a.ownerId === req.user.id) return res.status(400).json(fail("SELF", "אי אפשר לדרג פעולה של עצמכם"));
    const { stars } = z.object({ stars: z.number().int().min(1).max(5) }).strict().parse(req.body ?? {});
    // אחד לכל מדריך: דירוג חוזר מעדכן ולא מוסיף
    db.prepare("INSERT INTO c83_ratings (activity_id, user_id, stars, updated_at) VALUES (?,?,?,?) ON CONFLICT(activity_id, user_id) DO UPDATE SET stars = excluded.stars, updated_at = excluded.updated_at").run(a.id, req.user.id, stars, nowIso());
    res.json(C.fairAverage(db.prepare("SELECT stars FROM c83_ratings WHERE activity_id = ?").all(a.id)));
  });

  // ───────────── שרשרת גרסאות ─────────────
  app.get("/api/c83/activities/:id/lineage", requireUser(), readLim, (req, res) => {
    const start = visibleAct(Number(req.params.id));
    if (!start) return nf(res, "הפעולה לא נמצאה");
    const chain = [];
    let cur = db.prepare("SELECT id, title, owner_id, forked_from, status FROM activities WHERE id = ?").get(start.id);
    const seen = new Set();
    while (cur?.forked_from && chain.length < 10 && !seen.has(cur.forked_from)) {
      seen.add(cur.forked_from);
      const p = db.prepare("SELECT id, title, owner_id, forked_from, status FROM activities WHERE id = ?").get(cur.forked_from);
      if (!p) break;
      chain.push({ id: p.status === "PUBLISHED" ? p.id : null, title: p.status === "PUBLISHED" ? p.title : "פעולה שכבר לא במאגר", by: p.owner_id ? (nickOf(p.owner_id) ?? "מדריך בשבט") : "מהמאגר" });
      cur = p;
    }
    const children = db.prepare("SELECT id, title, owner_id FROM activities WHERE forked_from = ? AND status = 'PUBLISHED' ORDER BY id DESC LIMIT 20").all(start.id);
    res.json({ from: chain, adaptations: children.map((c) => ({ id: c.id, title: c.title, by: c.owner_id ? (nickOf(c.owner_id) ?? "מדריך בשבט") : "אורח" })) });
  });

  // ───────────── הצעות איחוד ─────────────
  app.post("/api/c83/merge-suggestions", requireUser(), writeLim, (req, res) => {
    const v = z.object({ fromId: z.number().int().min(1), intoId: z.number().int().min(1), reason: text(300).min(5, "כתבו למה אלה כפולות") }).strict().parse(req.body ?? {});
    if (v.fromId === v.intoId) return res.status(400).json(fail("SAME", "בחרו שתי פעולות שונות"));
    const a = getActivity(db, v.fromId);
    const b = getActivity(db, v.intoId);
    if (!a || !b || a.status !== "PUBLISHED" || b.status !== "PUBLISHED") return nf(res, "הפעולות לא נמצאו במאגר");
    if (db.prepare("SELECT 1 FROM c83_merge WHERE from_id = ? AND into_id = ? AND status = 'open'").get(a.id, b.id)) return res.status(409).json(fail("OPEN", "כבר יש הצעה כזו"));
    const r = db.prepare("INSERT INTO c83_merge (from_id, into_id, user_id, reason, created_at) VALUES (?,?,?,?,?)").run(a.id, b.id, req.user.id, v.reason, nowIso());
    notifyAdmins(db, "community", `הצעת איחוד: "${a.title}" לתוך "${b.title}"`, "/community?tab=moderate");
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  // ───────────── בקשות נושא: לקחתי על עצמי, נוצר ─────────────
  app.post("/api/c83/requests/:id/claim", requireUser(), writeLim, (req, res) => {
    const r = db.prepare("SELECT * FROM topic_requests WHERE id = ?").get(Number(req.params.id));
    if (!r || r.status !== "OPEN") return nf(res, "אין בקשה פתוחה כזו");
    db.prepare("UPDATE topic_requests SET status = 'IN_PROGRESS', claimed_by = ?, claimed_at = ? WHERE id = ? AND status = 'OPEN'").run(req.user.id, nowIso(), r.id);
    if (r.user_id !== req.user.id) notify(db, r.user_id, "request", `מדריך לקח על עצמו את הבקשה "${r.text}"`, "/requests");
    res.json({ status: "IN_PROGRESS" });
  });
  app.post("/api/c83/requests/:id/release", requireUser(), writeLim, (req, res) => {
    const r = db.prepare("UPDATE topic_requests SET status = 'OPEN', claimed_by = NULL, claimed_at = NULL WHERE id = ? AND status = 'IN_PROGRESS' AND claimed_by = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return nf(res, "אין בקשה שלקחתם");
    res.json({ status: "OPEN" });
  });
  app.post("/api/c83/requests/:id/done", requireUser(), writeLim, (req, res) => {
    const r = db.prepare("SELECT * FROM topic_requests WHERE id = ?").get(Number(req.params.id));
    if (!r || r.status !== "IN_PROGRESS" || r.claimed_by !== req.user.id) return nf(res, "אין בקשה שלקחתם");
    const { activityId } = z.object({ activityId: z.number().int().min(1) }).strict().parse(req.body ?? {});
    const a = getActivity(db, activityId);
    if (!a || a.ownerId !== req.user.id || a.status !== "PUBLISHED") return res.status(400).json(fail("BAD_ACTIVITY", "צריך פעולה שלכם שפורסמה במאגר"));
    db.prepare("UPDATE topic_requests SET status = 'DONE', activity_id = ? WHERE id = ?").run(a.id, r.id);
    notify(db, r.user_id, "request", `נוצרה פעולה לבקשה שלך "${r.text}"`, `/library/${a.id}`);
    res.json({ status: "DONE" });
  });

  // ───────────── שיתוף לשבט אחר (באישור אדמין) ─────────────
  app.post("/api/c83/activities/:id/share-out", requireUser(), writeLim, (req, res) => {
    const a = ownAct(req, res);
    if (!a) return;
    if (a.status !== "PUBLISHED") return res.status(409).json(fail("NOT_IN_LIBRARY", "אפשר לשתף רק פעולה שפורסמה במאגר"));
    const scan = privacyScan(a);
    if (scan.high) return res.status(422).json(fail("PRIVACY", "הסירו פרטים אישיים לפני שיתוף מחוץ לשבט"));
    const ex = db.prepare("SELECT * FROM c83_shares WHERE activity_id = ? AND status IN ('pending','approved')").get(a.id);
    if (ex) return res.json({ id: ex.id, status: ex.status, token: ex.status === "approved" ? ex.token : null });
    const r = db.prepare("INSERT INTO c83_shares (activity_id, user_id, created_at) VALUES (?,?,?)").run(a.id, req.user.id, nowIso());
    notifyAdmins(db, "community", `בקשה לשתף פעולה עם שבט אחר: ${a.title}`, "/community?tab=moderate");
    res.status(201).json({ id: Number(r.lastInsertRowid), status: "pending", token: null });
  });
  app.get("/api/c83/package/:token", limiter(60_000, 60), (req, res) => {
    const t = String(req.params.token);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return nf(res);
    const s = db.prepare("SELECT * FROM c83_shares WHERE token = ? AND status = 'approved'").get(t);
    const a = s ? getActivity(db, s.activity_id) : null;
    if (!a || a.status !== "PUBLISHED") return nf(res, "החבילה לא נמצאה או שהשיתוף בוטל");
    res.setHeader("Cache-Control", "no-store");
    res.json(C.toPackage(a, { nick: nickOf(s.user_id), tribe: parse(getSet(db, "t82.tribe", "{}"), {}).name || "שבט מעוז" }));
  });
  app.post("/api/c83/import", requireUser(), limiter(60 * 60_000, 20), (req, res) => {
    const pkg = req.body?.package;
    const r = C.fromPackage(pkg);
    if (r.error) return res.status(400).json(fail("BAD_PACKAGE", r.error));
    const scan = privacyScan(r.activity);
    if (scan.high) return res.status(422).json(fail("PRIVACY", "בחבילה יש פרטים אישיים, ולכן היא לא יובאה"));
    let id;
    try {
      id = insertActivity(db, { ...r.activity, tribe: "שבט מעוז", isSeed: false, ownerId: req.user.id, status: newActivityStatus(db, req.user), tags: [...r.activity.tags, "משבט אחר"].slice(0, 12) });
    } catch (e) {
      if (e?.code === "QUOTA") throw e;
      return res.status(400).json(fail("BAD_PACKAGE", "החבילה לא תקינה"));
    }
    audit(db, req.user.username, "c83.import", { id, credit: r.credit });
    res.status(201).json({ id });
  });

  // ───────────── אדמין: תור, הסתרה, איחוד, שיתוף, פעולת השבוע ─────────────
  app.get("/api/admin/c83/queue", requireAdmin(), readLim, (_req, res) => {
    const posts = db.prepare("SELECT a.*, p.published_at, p.sensitive_json, pr.nick FROM c83_posts p JOIN activities a ON a.id = p.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = p.user_id WHERE p.status = 'pending' ORDER BY p.published_at LIMIT 100").all().map(card);
    const comments = db
      .prepare("SELECT c.id, c.text, c.hidden, c.hidden_by, c.activity_id, a.title, pr.nick, (SELECT COUNT(*) FROM c83_reports r WHERE r.comment_id = c.id) AS reports, (SELECT GROUP_CONCAT(DISTINCT reason) FROM c83_reports r WHERE r.comment_id = c.id) AS reasons FROM c83_comments c JOIN activities a ON a.id = c.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = c.user_id WHERE c.hidden = 1 OR EXISTS (SELECT 1 FROM c83_reports r WHERE r.comment_id = c.id) ORDER BY c.id DESC LIMIT 100")
      .all()
      .map((c) => ({ id: c.id, text: c.text, hidden: !!c.hidden, hiddenBy: c.hidden_by, activityId: c.activity_id, title: c.title, nick: c.nick, reports: c.reports, reasons: (c.reasons ?? "").split(",").filter(Boolean).map((r) => C.REPORT_REASONS[r] ?? r) }));
    const merges = db.prepare("SELECT m.*, f.title AS from_title, i.title AS into_title FROM c83_merge m JOIN activities f ON f.id = m.from_id JOIN activities i ON i.id = m.into_id WHERE m.status = 'open' ORDER BY m.id LIMIT 50").all().map((m) => ({ id: m.id, fromId: m.from_id, intoId: m.into_id, fromTitle: m.from_title, intoTitle: m.into_title, reason: m.reason }));
    const shares = db.prepare("SELECT s.id, s.activity_id, a.title, pr.nick FROM c83_shares s JOIN activities a ON a.id = s.activity_id LEFT JOIN c83_profiles pr ON pr.user_id = s.user_id WHERE s.status = 'pending' ORDER BY s.id LIMIT 50").all().map((s) => ({ id: s.id, activityId: s.activity_id, title: s.title, nick: s.nick }));
    res.json({ posts, comments, merges, shares, settings: { requireApproval: getSet(db, "c83.requireApproval", "0") === "1", weekPick: parse(getSet(db, "c83.weekPick", "null"), null) } });
  });
  app.post("/api/admin/c83/posts/:id", requireAdmin(), writeLim, (req, res) => {
    const v = z.object({ approve: z.boolean(), note: text(300).optional() }).strict().parse(req.body ?? {});
    const p = db.prepare("SELECT p.*, a.title, a.leading_value FROM c83_posts p JOIN activities a ON a.id = p.activity_id WHERE p.activity_id = ? AND p.status = 'pending'").get(Number(req.params.id));
    if (!p) return nf(res, "אין פרסום שממתין לאישור");
    db.prepare("UPDATE c83_posts SET status = ?, note = ?, decided_by = ?, published_at = ? WHERE activity_id = ?").run(v.approve ? "published" : "rejected", v.note ?? null, req.user.username, nowIso(), p.activity_id);
    notify(db, p.user_id, "community", v.approve ? `הפעולה "${p.title}" שותפה בקהילה` : `הפעולה "${p.title}" לא אושרה לקהילה${v.note ? `: ${v.note}` : ""}`, `/library/${p.activity_id}`);
    if (v.approve) notifyFollowers(p.user_id, { id: p.activity_id, title: p.title, leadingValue: p.leading_value });
    audit(db, req.user.username, "c83.post.decide", { id: p.activity_id, approve: v.approve });
    res.json({ ok: true });
  });
  app.post("/api/admin/c83/comments/:id", requireAdmin(), writeLim, (req, res) => {
    const { hidden } = z.object({ hidden: z.boolean() }).strict().parse(req.body ?? {});
    const r = db.prepare("UPDATE c83_comments SET hidden = ?, hidden_by = ? WHERE id = ?").run(hidden ? 1 : 0, hidden ? req.user.username : null, Number(req.params.id));
    if (!r.changes) return nf(res, "התגובה לא נמצאה");
    if (!hidden) db.prepare("DELETE FROM c83_reports WHERE comment_id = ?").run(Number(req.params.id));
    audit(db, req.user.username, hidden ? "c83.comment.hide" : "c83.comment.restore", { id: Number(req.params.id) });
    res.json({ ok: true });
  });
  app.post("/api/admin/c83/merge/:id", requireAdmin(), writeLim, (req, res) => {
    const { approve } = z.object({ approve: z.boolean() }).strict().parse(req.body ?? {});
    const m = db.prepare("SELECT * FROM c83_merge WHERE id = ? AND status = 'open'").get(Number(req.params.id));
    if (!m) return nf(res, "ההצעה לא נמצאה");
    if (approve) {
      const from = getActivity(db, m.from_id);
      const into = getActivity(db, m.into_id);
      if (!from || !into) return nf(res, "אחת הפעולות כבר לא במאגר");
      mergeActivities(db, from, into);
      if (from.ownerId && from.ownerId !== into.ownerId) notify(db, from.ownerId, "merge", `הפעולה "${from.title}" אוחדה עם "${into.title}"`, `/library/${into.id}`);
      audit(db, req.user.username, "activity.merge", { from: from.id, into: into.id, suggestion: m.id });
    }
    db.prepare("UPDATE c83_merge SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(approve ? "approved" : "rejected", req.user.username, nowIso(), m.id);
    notify(db, m.user_id, "community", approve ? "הצעת האיחוד שלך אושרה. תודה!" : "הצעת האיחוד שלך לא אושרה", "/library");
    res.json({ ok: true });
  });
  app.post("/api/admin/c83/shares/:id", requireAdmin(), writeLim, (req, res) => {
    const { approve } = z.object({ approve: z.boolean() }).strict().parse(req.body ?? {});
    const s = db.prepare("SELECT s.*, a.title FROM c83_shares s JOIN activities a ON a.id = s.activity_id WHERE s.id = ? AND s.status = 'pending'").get(Number(req.params.id));
    if (!s) return nf(res, "הבקשה לא נמצאה");
    const token = approve ? crypto.randomBytes(24).toString("base64url") : null;
    db.prepare("UPDATE c83_shares SET status = ?, token = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(approve ? "approved" : "rejected", token, req.user.username, nowIso(), s.id);
    notify(db, s.user_id, "community", approve ? `אפשר לשתף את "${s.title}" עם שבט אחר. הקישור בעמוד הקהילה` : `שיתוף "${s.title}" עם שבט אחר לא אושר`, "/community?tab=mine");
    audit(db, req.user.username, "c83.share.decide", { id: s.id, approve });
    res.json({ ok: true, token });
  });
  app.post("/api/admin/c83/shares/:id/revoke", requireAdmin(), writeLim, (req, res) => {
    const r = db.prepare("UPDATE c83_shares SET status = 'revoked', token = NULL WHERE id = ? AND status = 'approved'").run(Number(req.params.id));
    if (!r.changes) return nf(res, "השיתוף לא נמצא");
    res.json({ ok: true });
  });
  app.put("/api/admin/c83/settings", requireAdmin(), writeLim, (req, res) => {
    const v = z.object({ requireApproval: z.boolean().optional(), weekPick: z.object({ id: z.number().int().min(1), days: z.number().int().min(1).max(14).default(7), note: text(120).optional() }).nullable().optional() }).strict().parse(req.body ?? {});
    if (v.requireApproval !== undefined) putSet(db, "c83.requireApproval", v.requireApproval ? "1" : "0");
    if (v.weekPick === null) putSet(db, "c83.weekPick", "null");
    else if (v.weekPick) {
      if (!published(v.weekPick.id)) return res.status(400).json(fail("NOT_PUBLISHED", "פעולת השבוע צריכה להיות משותפת בקהילה"));
      putSet(db, "c83.weekPick", JSON.stringify({ id: v.weekPick.id, note: v.weekPick.note ?? "", until: new Date(Date.now() + v.weekPick.days * 86_400_000).toISOString() }));
    }
    audit(db, req.user.username, "c83.settings", v);
    res.json({ ok: true });
  });
  // היסטוריית השיתופים שלי (כולל הקישור כשאושר)
  app.get("/api/c83/my-shares", requireUser(), readLim, (req, res) => {
    res.json(db.prepare("SELECT s.id, s.activity_id, s.status, s.token, a.title FROM c83_shares s JOIN activities a ON a.id = s.activity_id WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 50").all(req.user.id).map((s) => ({ id: s.id, activityId: s.activity_id, title: s.title, status: s.status, token: s.status === "approved" ? s.token : null })));
  });
  app.get("/api/c83/my-posts", requireUser(), readLim, (req, res) => {
    const posts = db.prepare("SELECT p.activity_id AS id, p.status, p.note, a.title FROM c83_posts p JOIN activities a ON a.id = p.activity_id WHERE p.user_id = ? ORDER BY p.published_at DESC LIMIT 100").all(req.user.id);
    const mine = db.prepare("SELECT id, title FROM activities WHERE owner_id = ? AND status = 'PUBLISHED' ORDER BY id DESC LIMIT 100").all(req.user.id);
    res.json({ posts, activities: mine });
  });
}

/** שלב 83: כשמישהו מעתיק או מתאים פעולה, נשמר המקור (שרשרת גרסאות), ובעל המקור מקבל התראה. */
export function recordFork(db, srcId, newId, actorId) {
  db.prepare("UPDATE activities SET forked_from = ? WHERE id = ?").run(srcId, newId);
  const src = db.prepare("SELECT owner_id, title FROM activities WHERE id = ?").get(srcId);
  if (src?.owner_id && src.owner_id !== actorId) notify(db, src.owner_id, "use", `מדריך אחר התאים את הפעולה שלך "${src.title}"`, `/library/${newId}`);
}
