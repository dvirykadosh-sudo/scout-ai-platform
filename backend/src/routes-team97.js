// שלב 97: נתיבי מרחב הצוות. כל נתיב בודק חברות ותפעול בצד השרת. מי שאינו חבר מקבל 404 (לא נחשף אם הצוות קיים).
import { z } from "zod";
import { getActivity } from "./activities.js";
import { buildBookletDocx } from "./docx.js";
import { notify } from "./notify.js";
import { T97_SCHEMA, acceptInvite, can, createInvite, createTeam, expandYear, handoff, managersCount, mentionsIn, monthlySummary, roleOf, tlog, touchLock } from "./team97.js";

const ROLE = z.enum(["viewer", "editor", "manager"]);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const nowIso = () => new Date().toISOString();

export function registerTeam97Routes(app, { db, limiter, fail, requireUser }) {
  db.exec(T97_SCHEMA);
  const lim = limiter(60_000, 120);
  const wlim = limiter(60_000, 60);
  const send = (res, code, c, m) => res.status(code).json(fail(c, m));

  /** מגן: טוען את הצוות מהנתיב, בודק חברות ותפקיד מינימלי. מציב req.t = { id, role } */
  const team = (min = "viewer") => (req, res, next) => {
    const id = Number(req.params.tid);
    const role = Number.isInteger(id) && id > 0 ? roleOf(db, id, req.user.id) : null;
    if (!role) return send(res, 404, "NOT_FOUND", "הצוות לא נמצא");
    if (!can(role, min)) return send(res, 403, "FORBIDDEN_ROLE", "התפקיד שלכם בצוות לא כולל הרשאה לפעולה הזו");
    req.t = { id, role };
    next();
  };
  const body = (schema) => (req, res, next) => {
    const p = schema.safeParse(req.body ?? {});
    if (!p.success) return send(res, 400, "VALIDATION", p.error.issues[0]?.message || "נתונים לא תקינים");
    req.b = p.data;
    next();
  };
  const memberOf = (tid, uid) => !!roleOf(db, tid, uid);
  const item = (tid, aid) => db.prepare("SELECT * FROM t97_activities WHERE team_id = ? AND activity_id = ?").get(tid, aid);
  /** טיוטה שלא נשלחה מוצגת רק לבעליה ולמנהלים */
  const visible = (it, req) => it && (it.status !== "draft" || it.shared_by === req.user.id || req.t.role === "manager");
  const aid = (req) => Number(req.params.aid);

  app.post("/api/team97/teams", requireUser(), wlim, body(z.object({ name: z.string().trim().min(2, "שם הצוות קצר מדי").max(60), kind: z.enum(["tribe", "grade"]).default("tribe") })), (req, res) => {
    try {
      res.status(201).json({ id: createTeam(db, req.user.id, req.b) });
    } catch (e) {
      send(res, 409, e.code || "ERROR", e.message);
    }
  });
  app.get("/api/team97/teams", requireUser(), lim, (req, res) => {
    res.set("Cache-Control", "no-store").json(db.prepare("SELECT t.id, t.name, t.kind, m.role FROM t97_members m JOIN t97_teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name").all(req.user.id));
  });
  app.get("/api/team97/teams/:tid", requireUser(), lim, team(), (req, res) => {
    const t = db.prepare("SELECT id, name, kind FROM t97_teams WHERE id = ?").get(req.t.id);
    const members = db.prepare("SELECT u.id, COALESCE(u.display_name, u.username) AS name, u.username, m.role FROM t97_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ? ORDER BY m.role DESC, name").all(req.t.id);
    res.set("Cache-Control", "no-store").json({ ...t, myRole: req.t.role, members });
  });

  // ── חברים והזמנות ──
  app.post("/api/team97/teams/:tid/invites", requireUser(), wlim, team("manager"), body(z.object({ role: ROLE.default("editor"), hours: z.number().int().min(1).max(336).default(72) })), (req, res) => {
    res.status(201).json(createInvite(db, req.t.id, req.user.id, req.b.role, req.b.hours));
  });
  app.post("/api/team97/join", requireUser(), limiter(15 * 60_000, 10), body(z.object({ token: z.string().min(10).max(80) })), (req, res) => {
    try {
      res.json(acceptInvite(db, req.user.id, req.b.token));
    } catch (e) {
      send(res, 400, e.code || "INVITE", e.message);
    }
  });
  app.put("/api/team97/teams/:tid/members/:uid", requireUser(), wlim, team("manager"), body(z.object({ role: ROLE })), (req, res) => {
    const uid = Number(req.params.uid);
    const cur = roleOf(db, req.t.id, uid);
    if (!cur) return send(res, 404, "NOT_FOUND", "החבר לא נמצא בצוות");
    if (cur === "manager" && req.b.role !== "manager" && managersCount(db, req.t.id) <= 1) return send(res, 409, "LAST_MANAGER", "חייב להישאר לפחות מנהל אחד");
    db.prepare("UPDATE t97_members SET role = ? WHERE team_id = ? AND user_id = ?").run(req.b.role, req.t.id, uid);
    tlog(db, req.t.id, req.user.id, "member.role", `${uid}: ${cur} ← ${req.b.role}`);
    res.json({ ok: true });
  });
  app.delete("/api/team97/teams/:tid/members/:uid", requireUser(), wlim, team("manager"), (req, res) => {
    const uid = Number(req.params.uid);
    const cur = roleOf(db, req.t.id, uid);
    if (!cur) return send(res, 404, "NOT_FOUND", "החבר לא נמצא בצוות");
    if (cur === "manager" && managersCount(db, req.t.id) <= 1) return send(res, 409, "LAST_MANAGER", "חייב להישאר לפחות מנהל אחד");
    db.prepare("DELETE FROM t97_members WHERE team_id = ? AND user_id = ?").run(req.t.id, uid);
    tlog(db, req.t.id, req.user.id, "member.remove", String(uid));
    res.json({ ok: true });
  });
  // עזיבה: take = לוקחים את הפעולות איתי (הן יוצאות מהצוות), transfer = מעבירים לחבר אחר
  app.post("/api/team97/teams/:tid/leave", requireUser(), wlim, team(), body(z.object({ action: z.enum(["take", "transfer"]).default("take"), toUserId: z.number().int().optional() })), (req, res) => {
    if (req.t.role === "manager" && managersCount(db, req.t.id) <= 1 && db.prepare("SELECT COUNT(*) AS c FROM t97_members WHERE team_id = ?").get(req.t.id).c > 1) return send(res, 409, "LAST_MANAGER", "מנהל אחרון לא יכול לעזוב לפני שממנים מנהל נוסף");
    try {
      let moved = null;
      if (req.b.action === "transfer") {
        if (!req.b.toUserId) return send(res, 400, "VALIDATION", "בחרו למי להעביר");
        moved = handoff(db, req.t.id, req.user.id, req.b.toUserId);
      } else {
        db.prepare("DELETE FROM t97_activities WHERE team_id = ? AND shared_by = ?").run(req.t.id, req.user.id);
      }
      db.prepare("DELETE FROM t97_members WHERE team_id = ? AND user_id = ?").run(req.t.id, req.user.id);
      tlog(db, req.t.id, req.user.id, "member.leave", req.b.action);
      res.json({ ok: true, moved });
    } catch (e) {
      send(res, 400, e.code || "ERROR", e.message);
    }
  });
  app.post("/api/team97/teams/:tid/handoff", requireUser(), wlim, team("editor"), body(z.object({ toUserId: z.number().int(), fromUserId: z.number().int().optional() })), (req, res) => {
    const from = req.b.fromUserId ?? req.user.id;
    if (from !== req.user.id && req.t.role !== "manager") return send(res, 403, "FORBIDDEN_ROLE", "רק מנהל יכול להעביר מקל במקום מישהו אחר");
    if (!memberOf(req.t.id, from)) return send(res, 404, "NOT_FOUND", "החבר לא נמצא בצוות");
    try {
      res.json(handoff(db, req.t.id, from, req.b.toUserId));
    } catch (e) {
      send(res, 400, e.code || "ERROR", e.message);
    }
  });

  // ── ספריית הצוות ותהליך אישור ──
  app.get("/api/team97/teams/:tid/activities", requireUser(), lim, team(), (req, res) => {
    const rows = db.prepare(`SELECT i.activity_id AS id, a.title, a.age_group AS ageGroup, a.duration_min AS durationMin, i.status, i.tags_json AS tags, i.review_note AS reviewNote, i.shared_by AS sharedBy, COALESCE(u.display_name, u.username) AS sharedByName
      FROM t97_activities i JOIN activities a ON a.id = i.activity_id JOIN users u ON u.id = i.shared_by WHERE i.team_id = ? AND (i.status != 'draft' OR i.shared_by = ? OR ? = 'manager') ORDER BY i.shared_at DESC`).all(req.t.id, req.user.id, req.t.role);
    res.set("Cache-Control", "no-store").json(rows.map((r) => ({ ...r, tags: JSON.parse(r.tags || "[]") })));
  });
  app.post("/api/team97/teams/:tid/activities", requireUser(), wlim, team("editor"), body(z.object({ activityId: z.number().int(), tags: z.array(z.string().trim().min(1).max(30)).max(8).default([]) })), (req, res) => {
    const a = db.prepare("SELECT id, owner_id FROM activities WHERE id = ?").get(req.b.activityId);
    if (!a || a.owner_id !== req.user.id) return send(res, 403, "FORBIDDEN", "אפשר לשתף לצוות רק פעולה שלכם");
    if (item(req.t.id, a.id)) return send(res, 409, "EXISTS", "הפעולה כבר בצוות");
    db.prepare("INSERT INTO t97_activities (team_id, activity_id, shared_by, tags_json, shared_at) VALUES (?,?,?,?,?)").run(req.t.id, a.id, req.user.id, JSON.stringify(req.b.tags), nowIso());
    tlog(db, req.t.id, req.user.id, "activity.share", `#${a.id}`);
    res.status(201).json({ ok: true });
  });
  app.get("/api/team97/teams/:tid/activities/:aid", requireUser(), lim, team(), (req, res) => {
    const it = item(req.t.id, aid(req));
    if (!visible(it, req)) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה בצוות");
    const a = getActivity(db, it.activity_id, { includeArchived: true });
    res.set("Cache-Control", "no-store").json({ activity: a, status: it.status, reviewNote: it.review_note, sharedBy: it.shared_by });
  });
  app.delete("/api/team97/teams/:tid/activities/:aid", requireUser(), wlim, team("editor"), (req, res) => {
    const it = item(req.t.id, aid(req));
    if (!it) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה בצוות");
    if (it.shared_by !== req.user.id && req.t.role !== "manager") return send(res, 403, "FORBIDDEN_ROLE", "רק בעל הפעולה או מנהל יכולים להסיר");
    db.prepare("DELETE FROM t97_activities WHERE team_id = ? AND activity_id = ?").run(req.t.id, it.activity_id);
    tlog(db, req.t.id, req.user.id, "activity.remove", `#${it.activity_id}`);
    res.json({ ok: true });
  });
  app.post("/api/team97/teams/:tid/activities/:aid/submit", requireUser(), wlim, team("editor"), (req, res) => {
    const it = item(req.t.id, aid(req));
    if (!it || it.shared_by !== req.user.id) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה");
    if (!["draft", "returned"].includes(it.status)) return send(res, 409, "STATE", "הפעולה כבר נשלחה או אושרה");
    db.prepare("UPDATE t97_activities SET status = 'submitted', submitted_at = ?, review_note = NULL WHERE team_id = ? AND activity_id = ?").run(nowIso(), req.t.id, it.activity_id);
    for (const m of db.prepare("SELECT user_id FROM t97_members WHERE team_id = ? AND role = 'manager' AND user_id != ?").all(req.t.id, req.user.id)) notify(db, m.user_id, "approval", "פעולה ממתינה לאישור בצוות", "/teams");
    tlog(db, req.t.id, req.user.id, "activity.submit", `#${it.activity_id}`);
    res.json({ ok: true });
  });
  app.post("/api/team97/teams/:tid/activities/:aid/review", requireUser(), wlim, team("manager"), body(z.object({ decision: z.enum(["approve", "return"]), note: z.string().trim().max(500).optional() })), (req, res) => {
    const it = item(req.t.id, aid(req));
    if (!it || it.status !== "submitted") return send(res, 409, "STATE", "אין פעולה ממתינה לאישור");
    if (req.b.decision === "return" && !req.b.note) return send(res, 400, "VALIDATION", "בהחזרה צריך לכתוב הערה");
    const status = req.b.decision === "approve" ? "approved" : "returned";
    db.prepare("UPDATE t97_activities SET status = ?, review_note = ?, reviewer_id = ?, reviewed_at = ? WHERE team_id = ? AND activity_id = ?").run(status, req.b.note ?? null, req.user.id, nowIso(), req.t.id, it.activity_id);
    notify(db, it.shared_by, "approval", status === "approved" ? "הפעולה שלכם אושרה בצוות" : "הפעולה שלכם הוחזרה עם הערה", "/teams");
    tlog(db, req.t.id, req.user.id, `activity.${status}`, `#${it.activity_id}`);
    res.json({ ok: true, status });
  });

  // ── הערות ושרשורים ──
  app.get("/api/team97/teams/:tid/activities/:aid/comments", requireUser(), lim, team(), (req, res) => {
    if (!visible(item(req.t.id, aid(req)), req)) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה בצוות");
    res.set("Cache-Control", "no-store").json(db.prepare("SELECT c.id, c.parent_id AS parentId, c.body, c.resolved, c.created_at AS createdAt, c.author_id AS authorId, COALESCE(u.display_name, u.username) AS authorName FROM t97_comments c JOIN users u ON u.id = c.author_id WHERE c.team_id = ? AND c.activity_id = ? ORDER BY c.id").all(req.t.id, aid(req)));
  });
  app.post("/api/team97/teams/:tid/activities/:aid/comments", requireUser(), wlim, team("editor"), body(z.object({ text: z.string().trim().min(1, "ההערה ריקה").max(1000), parentId: z.number().int().optional() })), (req, res) => {
    if (!visible(item(req.t.id, aid(req)), req)) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה בצוות");
    if (req.b.parentId && !db.prepare("SELECT 1 FROM t97_comments WHERE id = ? AND team_id = ? AND activity_id = ?").get(req.b.parentId, req.t.id, aid(req))) return send(res, 400, "VALIDATION", "ההערה שעליה מגיבים לא נמצאה");
    const id = Number(db.prepare("INSERT INTO t97_comments (team_id, activity_id, parent_id, author_id, body, created_at) VALUES (?,?,?,?,?,?)").run(req.t.id, aid(req), req.b.parentId ?? null, req.user.id, req.b.text, nowIso()).lastInsertRowid);
    const mentioned = mentionsIn(db, req.t.id, req.b.text, req.user.id, "/teams");
    res.status(201).json({ id, mentioned });
  });
  app.put("/api/team97/teams/:tid/comments/:cid/resolve", requireUser(), wlim, team("editor"), body(z.object({ resolved: z.boolean() })), (req, res) => {
    const c = db.prepare("SELECT id, author_id, parent_id FROM t97_comments WHERE id = ? AND team_id = ?").get(Number(req.params.cid), req.t.id);
    if (!c || c.parent_id) return send(res, 404, "NOT_FOUND", "השרשור לא נמצא");
    db.prepare("UPDATE t97_comments SET resolved = ? WHERE id = ?").run(req.b.resolved ? 1 : 0, c.id);
    res.json({ ok: true });
  });

  // ── נעילה רכה ──
  app.post("/api/team97/teams/:tid/activities/:aid/lock", requireUser(), limiter(60_000, 240), team("editor"), (req, res) => {
    if (!visible(item(req.t.id, aid(req)), req)) return send(res, 404, "NOT_FOUND", "הפעולה לא נמצאה בצוות");
    res.json(touchLock(db, req.t.id, aid(req), req.user.id));
  });

  // ── משימות ──
  const TaskIn = z.object({ title: z.string().trim().min(1, "חסרה כותרת").max(120), assigneeId: z.number().int().nullable().optional(), due: DATE.nullable().optional(), status: z.enum(["todo", "doing", "done"]).optional() });
  app.get("/api/team97/teams/:tid/tasks", requireUser(), lim, team(), (req, res) => {
    res.set("Cache-Control", "no-store").json(db.prepare("SELECT t.id, t.title, t.status, t.assignee_id AS assigneeId, t.due, COALESCE(u.display_name, u.username) AS assigneeName FROM t97_tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.team_id = ? ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, t.due IS NULL, t.due, t.id").all(req.t.id));
  });
  app.post("/api/team97/teams/:tid/tasks", requireUser(), wlim, team("editor"), body(TaskIn), (req, res) => {
    if (req.b.assigneeId && !memberOf(req.t.id, req.b.assigneeId)) return send(res, 400, "VALIDATION", "האחראי חייב להיות חבר בצוות");
    const id = Number(db.prepare("INSERT INTO t97_tasks (team_id, title, status, assignee_id, due, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").run(req.t.id, req.b.title, req.b.status ?? "todo", req.b.assigneeId ?? null, req.b.due ?? null, req.user.id, nowIso(), nowIso()).lastInsertRowid);
    if (req.b.assigneeId && req.b.assigneeId !== req.user.id) notify(db, req.b.assigneeId, "task", "שובצה לכם משימה בצוות", "/teams");
    res.status(201).json({ id });
  });
  app.put("/api/team97/teams/:tid/tasks/:id", requireUser(), wlim, team("editor"), body(TaskIn.partial()), (req, res) => {
    const t = db.prepare("SELECT * FROM t97_tasks WHERE id = ? AND team_id = ?").get(Number(req.params.id), req.t.id);
    if (!t) return send(res, 404, "NOT_FOUND", "המשימה לא נמצאה");
    if (req.b.assigneeId && !memberOf(req.t.id, req.b.assigneeId)) return send(res, 400, "VALIDATION", "האחראי חייב להיות חבר בצוות");
    const n = { title: req.b.title ?? t.title, status: req.b.status ?? t.status, assignee: req.b.assigneeId === undefined ? t.assignee_id : req.b.assigneeId, due: req.b.due === undefined ? t.due : req.b.due };
    db.prepare("UPDATE t97_tasks SET title = ?, status = ?, assignee_id = ?, due = ?, updated_at = ? WHERE id = ?").run(n.title, n.status, n.assignee, n.due, nowIso(), t.id);
    res.json({ ok: true });
  });
  app.delete("/api/team97/teams/:tid/tasks/:id", requireUser(), wlim, team("editor"), (req, res) => {
    const t = db.prepare("SELECT created_by FROM t97_tasks WHERE id = ? AND team_id = ?").get(Number(req.params.id), req.t.id);
    if (!t) return send(res, 404, "NOT_FOUND", "המשימה לא נמצאה");
    if (t.created_by !== req.user.id && req.t.role !== "manager") return send(res, 403, "FORBIDDEN_ROLE", "רק יוצר המשימה או מנהל יכולים למחוק");
    db.prepare("DELETE FROM t97_tasks WHERE id = ?").run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ── יומן הצוות (שיבוץ פעולה למדריך ולתאריך) ──
  app.get("/api/team97/teams/:tid/schedule", requireUser(), lim, team(), (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : nowIso().slice(0, 7);
    res.set("Cache-Control", "no-store").json(db.prepare("SELECT s.id, s.title, s.date, s.activity_id AS activityId, s.user_id AS userId, COALESCE(u.display_name, u.username) AS userName FROM t97_schedule s LEFT JOIN users u ON u.id = s.user_id WHERE s.team_id = ? AND s.date >= ? AND s.date < ? ORDER BY s.date, s.id").all(req.t.id, `${month}-01`, `${month}-32`));
  });
  app.post("/api/team97/teams/:tid/schedule", requireUser(), wlim, team("editor"), body(z.object({ title: z.string().trim().min(1).max(120), date: DATE, userId: z.number().int().nullable().optional(), activityId: z.number().int().nullable().optional() })), (req, res) => {
    if (req.b.userId && !memberOf(req.t.id, req.b.userId)) return send(res, 400, "VALIDATION", "המדריך חייב להיות חבר בצוות");
    if (req.b.activityId && !visible(item(req.t.id, req.b.activityId), req)) return send(res, 400, "VALIDATION", "הפעולה לא נמצאה בצוות");
    const id = Number(db.prepare("INSERT INTO t97_schedule (team_id, activity_id, title, user_id, date, created_at) VALUES (?,?,?,?,?,?)").run(req.t.id, req.b.activityId ?? null, req.b.title, req.b.userId ?? null, req.b.date, nowIso()).lastInsertRowid);
    if (req.b.userId && req.b.userId !== req.user.id) notify(db, req.b.userId, "schedule", `שובצתם לפעילות בתאריך ${req.b.date}`, "/teams");
    res.status(201).json({ id });
  });
  app.delete("/api/team97/teams/:tid/schedule/:id", requireUser(), wlim, team("editor"), (req, res) => {
    const r = db.prepare("DELETE FROM t97_schedule WHERE id = ? AND team_id = ?").run(Number(req.params.id), req.t.id);
    if (!r.changes) return send(res, 404, "NOT_FOUND", "השיבוץ לא נמצא");
    res.json({ ok: true });
  });

  // ── נוכחות מדריכים (שמות מדריכים בלבד) ──
  app.get("/api/team97/teams/:tid/attendance", requireUser(), lim, team(), (req, res) => {
    const from = DATE.safeParse(req.query.from).data ?? "0000-01-01";
    const to = DATE.safeParse(req.query.to).data ?? "9999-12-31";
    res.json(db.prepare("SELECT a.date, a.user_id AS userId, COALESCE(u.display_name, u.username) AS name FROM t97_attendance a JOIN users u ON u.id = a.user_id WHERE a.team_id = ? AND a.date BETWEEN ? AND ? ORDER BY a.date, name").all(req.t.id, from, to));
  });
  app.put("/api/team97/teams/:tid/attendance", requireUser(), wlim, team("editor"), body(z.object({ date: DATE, userIds: z.array(z.number().int()).max(100) })), (req, res) => {
    if (req.b.userIds.some((u) => !memberOf(req.t.id, u))) return send(res, 400, "VALIDATION", "יש מי שאינו חבר בצוות");
    db.prepare("DELETE FROM t97_attendance WHERE team_id = ? AND date = ?").run(req.t.id, req.b.date);
    for (const u of new Set(req.b.userIds)) db.prepare("INSERT INTO t97_attendance (team_id, date, user_id) VALUES (?,?,?)").run(req.t.id, req.b.date, u);
    res.json({ ok: true });
  });

  // ── תבנית שנה ──
  const YearItems = z.array(z.object({ title: z.string().trim().min(1).max(80), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31), kind: z.enum(["event", "holiday", "deadline"]).default("event") })).max(100);
  app.get("/api/team97/teams/:tid/year", requireUser(), lim, team(), (req, res) => {
    const items = JSON.parse(db.prepare("SELECT items_json FROM t97_year WHERE team_id = ?").get(req.t.id)?.items_json || "[]");
    const year = Number(req.query.year);
    res.json({ items, expanded: year >= 2000 && year <= 2100 ? expandYear(items, year) : undefined });
  });
  app.put("/api/team97/teams/:tid/year", requireUser(), wlim, team("manager"), body(z.object({ items: YearItems })), (req, res) => {
    db.prepare("INSERT INTO t97_year (team_id, items_json) VALUES (?,?) ON CONFLICT(team_id) DO UPDATE SET items_json = excluded.items_json").run(req.t.id, JSON.stringify(req.b.items));
    tlog(db, req.t.id, req.user.id, "year.update", `${req.b.items.length} מועדים`);
    res.json({ ok: true });
  });

  // ── למנהל: יומן פעילות וסיכום חודשי ──
  app.get("/api/team97/teams/:tid/log", requireUser(), lim, team("manager"), (req, res) => {
    res.set("Cache-Control", "no-store").json(db.prepare("SELECT l.id, l.action, l.detail, l.at, COALESCE(u.display_name, u.username) AS actor FROM t97_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.team_id = ? ORDER BY l.id DESC LIMIT 100").all(req.t.id));
  });
  app.get("/api/team97/teams/:tid/summary", requireUser(), lim, team("manager"), (req, res) => {
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : nowIso().slice(0, 7);
    res.set("Cache-Control", "no-store").json(monthlySummary(db, req.t.id, month));
  });

  // ── ייצוא תוכנית משותפת ל-Word (הפעולות שאושרו) ──
  app.get("/api/team97/teams/:tid/export/word", requireUser(), limiter(60_000, 10), team(), async (req, res) => {
    const ids = db.prepare("SELECT activity_id FROM t97_activities WHERE team_id = ? AND status = 'approved' ORDER BY shared_at").all(req.t.id).map((r) => r.activity_id);
    if (!ids.length) return send(res, 409, "EMPTY", "אין עדיין פעולות שאושרו בצוות");
    const name = db.prepare("SELECT name FROM t97_teams WHERE id = ?").get(req.t.id).name;
    const buf = await buildBookletDocx(ids.map((i) => getActivity(db, i, { includeArchived: true })).filter(Boolean), `תוכנית ${name}`);
    res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": "attachment; filename=\"team-plan.docx\"", "Cache-Control": "no-store" }).send(buf);
  });
}
