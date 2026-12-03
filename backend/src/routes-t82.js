// שלב 82: ניהול שבט, תפקידים ואדמין.
//  /api/t82/...             כל משתמש מחובר: מה אני יכול לעשות, טבלת הרשאות, בקשות הרשאה, הודעות לפי תפקיד, הגדרות שבט, הודעת תחזוקה.
//  /api/t82/lead/...        רכז שכבה, רכז שבט ואדמין: פעולות לאישור לפי שכבה, בקשות של מדריכים, דוח פעילות מדריכים (בלי תוכן).
//  /api/admin/users/...     ניהול חשבונות (אדמין ראשי או מנהל משתמשים, דרך staffMayDo): תפקיד בשבט, השעיה, העברת בעלות, ייבוא CSV, פעולות קבוצתיות, סקירת הרשאות.
//  /api/admin/t82/...       הגדרות (אדמין ראשי): מכסות, הגדרות שבט, תחזוקה מתוזמנת.
// פעולה מסוכנת (פעולה קבוצתית, העברת בעלות, איפוס מכסה, ייבוא) דורשת להקליד משפט אישור שכולל את מספר המשתמשים.
import crypto from "node:crypto";
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { hashPassword } from "./auth.js";
import { notify, notifyAdmins } from "./notify.js";
import { rowToActivity } from "./activities.js";
import { getSet, putSet, scheduledMaintenance } from "./ops.js";
import * as C from "./t82-core.js";
import { readQuotas, usageOf, writeQuotas } from "./t82-quota.js";

const text = (n) => z.string().trim().max(n);
const parseGrades = (j) => {
  try {
    const v = JSON.parse(j || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

export function registerT82Routes(app, { db, limiter, fail, requireUser, requireAdmin }) {
  const readLim = limiter(60_000, 120);
  const writeLim = limiter(60_000, 40);
  const dangerLim = limiter(15 * 60_000, 20);
  const me = (req) => {
    const u = db.prepare("SELECT id, role, staff_role, tribe_role, lead_grades_json FROM users WHERE id = ?").get(req.user.id);
    return { role: u.role, staff: req.user.staff, tribeRole: u.tribe_role || "guide", grades: parseGrades(u.lead_grades_json) };
  };
  const capsOf = (req) => C.capabilities(me(req));
  const needCap = (k) => (req, res, next) => (capsOf(req).can(k) ? next() : res.status(403).json(fail("FORBIDDEN_ROLE", "התפקיד שלכם לא כולל הרשאה לפעולה הזו")));
  const superOnly = (req, res) => {
    if (req.user.staff === "SUPER") return true;
    res.status(403).json(fail("FORBIDDEN_ROLE", "רק אדמין ראשי"));
    return false;
  };
  const needConfirm = (req, res, action, count) => {
    if (C.confirmed(req.body?.confirm, action, count)) return true;
    res.status(428).json(fail("CONFIRM", `כדי לאשר, הקלידו: ${C.confirmPhrase(action, count)}`, { phrase: [C.confirmPhrase(action, count)] }));
    return false;
  };
  const tribeSettings = () => {
    try {
      return { ...C.TRIBE_DEFAULTS, ...JSON.parse(getSet(db, "t82.tribe", "{}")) };
    } catch {
      return { ...C.TRIBE_DEFAULTS };
    }
  };
  const alertRoleChange = (actor, target, what) => {
    // התראה לאדמינים (התראה באתר) על כל שינוי הרשאה, כדי שהענקת הרשאה לא תעבור בשקט
    notifyAdmins(db, "security", `${actor} שינה הרשאה ל-${target}: ${what}`, "/tribe?tab=users");
  };

  // ───────────── כל משתמש ─────────────
  app.get("/api/t82/me", requireUser(), readLim, (req, res) => {
    const m = me(req);
    const c = C.capabilities(m);
    const q = readQuotas(db);
    const quota = (k) => ({ limit: C.quotaFor(q, m, k), used: usageOf(db, req.user.id, k) });
    const requests = db.prepare("SELECT id, kind, tribe_role, grades_json, reason, status, note, created_at, decided_at FROM t82_requests WHERE user_id = ? ORDER BY id DESC LIMIT 20").all(req.user.id);
    res.json({
      tribeRole: c.tribeRole,
      tribeLabel: c.tribeLabel,
      grades: c.grades,
      staff: m.role === "ADMIN" ? m.staff : null,
      items: c.items,
      quotas: { ai: quota("ai"), create: quota("create") },
      requests: requests.map((r) => ({ id: r.id, kind: r.kind, tribeRole: r.tribe_role, grades: parseGrades(r.grades_json), reason: r.reason, status: r.status, note: r.note, createdAt: r.created_at, decidedAt: r.decided_at })),
    });
  });
  app.get("/api/t82/permissions", requireUser(), readLim, (_req, res) => {
    res.json({ ...C.permissionMatrix(), tribeRoles: C.TRIBE_KEYS.map((k) => ({ key: k, ...C.TRIBE_ROLES[k] })), grades: C.GRADES, quotaKinds: C.QUOTA_KINDS });
  });

  const reqBody = z
    .object({
      kind: z.enum(["role", "grades", "quota"]),
      tribeRole: z.enum(["grade_lead", "tribe_lead"]).optional(),
      grades: z.array(z.string().max(4)).max(12).optional(),
      reason: text(400).min(5, "כתבו כמה מילים למה צריך את ההרשאה"),
    })
    .strict();
  app.post("/api/t82/requests", requireUser(), writeLim, (req, res) => {
    if (req.user.role === "ADMIN") return res.status(400).json(fail("ADMIN", "לאדמין אין צורך לבקש הרשאות"));
    const v = reqBody.parse(req.body ?? {});
    if (v.kind === "role" && !v.tribeRole) return res.status(400).json(fail("NO_ROLE", "בחרו איזה תפקיד מבקשים"));
    const grades = C.cleanGrades(v.grades);
    if ((v.kind === "grades" || v.tribeRole === "grade_lead") && !grades.length) return res.status(400).json(fail("NO_GRADES", "בחרו לפחות שכבה אחת"));
    if (db.prepare("SELECT 1 FROM t82_requests WHERE user_id = ? AND kind = ? AND status = 'open'").get(req.user.id, v.kind)) return res.status(409).json(fail("OPEN", "כבר יש לכם בקשה פתוחה מהסוג הזה"));
    const r = db.prepare("INSERT INTO t82_requests (user_id, kind, tribe_role, grades_json, reason, created_at) VALUES (?,?,?,?,?,?)").run(req.user.id, v.kind, v.tribeRole ?? null, grades.length ? JSON.stringify(grades) : null, v.reason, nowIso());
    audit(db, req.user.username, "t82.request", { id: Number(r.lastInsertRowid), kind: v.kind });
    notifyAdmins(db, "request", `בקשת הרשאה חדשה מ-${req.user.username} (${C.REQUEST_KINDS[v.kind]})`, "/tribe?tab=requests");
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  app.delete("/api/t82/requests/:id", requireUser(), writeLim, (req, res) => {
    const r = db.prepare("UPDATE t82_requests SET status = 'cancelled', decided_at = ? WHERE id = ? AND user_id = ? AND status = 'open'").run(nowIso(), Number(req.params.id), req.user.id);
    if (!r.changes) return res.status(404).json(fail("NOT_FOUND", "אין בקשה פתוחה כזו"));
    res.json({ ok: true });
  });

  app.get("/api/t82/announcements", requireUser(), readLim, (req, res) => {
    const m = me(req);
    const now = nowIso();
    const targets = ["all", m.role === "ADMIN" ? "tribe_lead" : m.tribeRole];
    if (m.role === "ADMIN" || m.tribeRole !== "guide") targets.push("leads");
    if (m.role === "ADMIN") targets.push("grade_lead", "guide");
    const rows = db
      .prepare(`SELECT id, text, author, created_at, target, starts_at, ends_at FROM announcements WHERE active = 1 AND COALESCE(target, 'all') IN (${targets.map(() => "?").join(",")}) AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at > ?) ORDER BY id DESC LIMIT 5`)
      .all(...targets, now, now);
    res.json(rows.map((r) => ({ id: r.id, text: r.text, author: r.author, createdAt: r.created_at, target: r.target || "all", startsAt: r.starts_at, endsAt: r.ends_at })));
  });

  // ציבורי: שם וצבע השבט. פרטי הקשר רק למחוברים
  app.get("/api/t82/tribe", readLim, (req, res) => {
    const s = tribeSettings();
    const logged = !!req.headers.authorization;
    res.setHeader("Cache-Control", "no-store");
    res.json({ name: s.name, printColor: s.printColor, ...(logged ? { contactName: s.contactName, contactPhone: s.contactPhone, contactEmail: s.contactEmail } : {}) });
  });
  app.get("/api/t82/maintenance-notice", readLim, (_req, res) => {
    const w = C.maintenanceWindow(scheduledMaintenance(db));
    res.setHeader("Cache-Control", "no-store");
    res.json(w.state === "before" || w.state === "active" ? { state: w.state, startsAt: w.startsAt, endsAt: w.endsAt, message: w.message || "" } : { state: "none" });
  });

  // ───────────── רכזים ─────────────
  app.get("/api/t82/lead/activities", requireUser(), readLim, needCap("grade_view"), (req, res) => {
    const m = me(req);
    const c = C.capabilities(m);
    const status = req.query.status === "all" ? "all" : "pending";
    const rows = db
      .prepare(`SELECT a.*, COALESCE(u.display_name, u.username) AS owner_name FROM activities a LEFT JOIN users u ON u.id = a.owner_id WHERE a.is_seed = 0 AND ${status === "pending" ? "a.status = 'PENDING'" : "a.status IN ('PENDING','PUBLISHED')"} ORDER BY a.status = 'PENDING' DESC, a.created_at DESC LIMIT 300`)
      .all()
      .filter((a) => c.tribeRole === "tribe_lead" || c.grades.includes(C.gradeOf(a.age_group)));
    res.json({
      grades: c.grades,
      items: rows.slice(0, 100).map((a) => {
        const x = rowToActivity(a);
        return { id: x.id, title: x.title, ageGroup: x.ageGroup, grade: C.gradeOf(x.ageGroup), status: a.status, owner: a.owner_name || "אורח", createdAt: a.created_at, leadingValue: x.leadingValue, durationMin: x.durationMin };
      }),
    });
  });
  app.post("/api/t82/lead/activities/:id/decision", requireUser(), writeLim, (req, res) => {
    const v = z.object({ approve: z.boolean(), note: text(300).optional() }).strict().parse(req.body ?? {});
    const a = db.prepare("SELECT id, status, title, owner_id, age_group FROM activities WHERE id = ?").get(Number(req.params.id));
    if (!a || a.status !== "PENDING") return res.status(404).json(fail("NOT_FOUND", "אין פעולה שממתינה לאישור עם המספר הזה"));
    if (!C.mayDecideGrade(me(req), a.age_group)) return res.status(403).json(fail("FORBIDDEN_GRADE", "הפעולה לא בשכבות שלכם"));
    const status = v.approve ? "PUBLISHED" : "ARCHIVED";
    db.prepare("UPDATE activities SET status = ?, updated_at = ? WHERE id = ?").run(status, nowIso(), a.id);
    audit(db, req.user.username, "t82.lead.decide", { id: a.id, approve: v.approve });
    if (a.owner_id) notify(db, a.owner_id, "approval", v.approve ? `הפעולה "${a.title}" אושרה ופורסמה במאגר` : `הפעולה "${a.title}" לא אושרה לפרסום${v.note ? `: ${v.note}` : ""}`, `/library/${a.id}`);
    res.json({ ok: true, status });
  });

  app.get("/api/t82/lead/requests", requireUser(), readLim, (req, res) => {
    const c = capsOf(req);
    // רכז שכבה (לא אדמין) רואה בקשות של השכבות שלו; אדמין רואה בקשות רק אם תפקיד הצוות שלו מאשר אותן
    if (!c.can("requests") && !(c.can("grade_view") && req.user.role !== "ADMIN")) return res.status(403).json(fail("FORBIDDEN_ROLE", "התפקיד שלכם לא כולל הרשאה לפעולה הזו"));
    const rows = db
      .prepare("SELECT r.*, u.username, COALESCE(u.display_name, u.username) AS name, u.tribe_role AS cur_role, u.lead_grades_json AS cur_grades FROM t82_requests r JOIN users u ON u.id = r.user_id WHERE r.status = 'open' ORDER BY r.id LIMIT 200")
      .all();
    // רכז שכבה רואה רק בקשות שנוגעות לשכבות שלו (בלי לאשר); רכז שבט ואדמין רואים הכול ומאשרים
    const mine = c.can("requests") ? rows : rows.filter((r) => parseGrades(r.grades_json).some((g) => c.grades.includes(g)));
    res.json({
      canDecide: c.can("requests"),
      items: mine.map((r) => ({ id: r.id, user: { id: r.user_id, name: r.name, username: r.username, tribeRole: r.cur_role || "guide", grades: parseGrades(r.cur_grades) }, kind: r.kind, tribeRole: r.tribe_role, grades: parseGrades(r.grades_json), reason: r.reason, createdAt: r.created_at })),
    });
  });
  app.post("/api/t82/lead/requests/:id", requireUser(), writeLim, needCap("requests"), (req, res) => {
    const v = z.object({ approve: z.boolean(), note: text(300).optional() }).strict().parse(req.body ?? {});
    const r = db.prepare("SELECT * FROM t82_requests WHERE id = ? AND status = 'open'").get(Number(req.params.id));
    if (!r) return res.status(404).json(fail("NOT_FOUND", "הבקשה לא נמצאה"));
    if (r.user_id === req.user.id) return res.status(400).json(fail("SELF", "אי אפשר לאשר בקשה של עצמכם"));
    const target = db.prepare("SELECT id, username, role, tribe_role, lead_grades_json FROM users WHERE id = ?").get(r.user_id);
    // רכז שבט (שאינו אדמין) לא מעניק תפקיד רכז שבט: רק אדמין
    if (v.approve && r.kind === "role" && r.tribe_role === "tribe_lead" && req.user.role !== "ADMIN") return res.status(403).json(fail("FORBIDDEN_ROLE", "מינוי לרכז שבט רק על ידי אדמין"));
    db.prepare("UPDATE t82_requests SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?").run(v.approve ? "approved" : "rejected", req.user.username, nowIso(), v.note ?? null, r.id);
    if (v.approve && target.role === "INSTRUCTOR") {
      if (r.kind === "role") db.prepare("UPDATE users SET tribe_role = ?, lead_grades_json = ? WHERE id = ?").run(r.tribe_role, r.tribe_role === "grade_lead" ? r.grades_json : null, target.id);
      if (r.kind === "grades") db.prepare("UPDATE users SET lead_grades_json = ? WHERE id = ?").run(JSON.stringify([...new Set([...parseGrades(target.lead_grades_json), ...parseGrades(r.grades_json)])]), target.id);
      if (r.kind !== "quota") alertRoleChange(req.user.username, target.username, r.kind === "role" ? C.TRIBE_ROLES[r.tribe_role].label : `שכבות ${parseGrades(r.grades_json).join(", ")}`);
    }
    audit(db, req.user.username, "t82.request.decide", { id: r.id, user: target.username, kind: r.kind, approve: v.approve });
    notify(db, target.id, "request", v.approve ? `הבקשה שלכם (${C.REQUEST_KINDS[r.kind]}) אושרה${r.kind === "quota" ? ". מנהל השבט יעדכן את המכסה" : ""}` : `הבקשה שלכם (${C.REQUEST_KINDS[r.kind]}) לא אושרה${v.note ? `: ${v.note}` : ""}`, "/tribe?tab=me");
    res.json({ ok: true });
  });

  /** דוח פעילות מדריכים: כניסות, פעולות שנוצרו, מסמכים ושיבוצים. בלי תוכן ובלי שמות פעולות. */
  app.get("/api/t82/lead/report", requireUser(), readLim, needCap("guides_report"), (req, res) => {
    const iso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? "")) ? String(s) : null);
    const to = iso(req.query.to) ?? new Date().toISOString().slice(0, 10);
    const from = iso(req.query.from) ?? new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    if (from > to) return res.status(400).json(fail("BAD_RANGE", "תאריך ההתחלה אחרי הסיום"));
    const a = `${from}T00:00:00`;
    const b = `${to}T23:59:59.999Z`;
    const users = db.prepare("SELECT id, username, COALESCE(display_name, username) AS name, tribe_role, lead_grades_json, last_login_at, disabled, suspended_until FROM users WHERE role = 'INSTRUCTOR' ORDER BY name LIMIT 500").all();
    // שלב 88: ארבע שאילתות מקובצות במקום ארבע שאילתות לכל מדריך (N+1): מ-1,200 שאילתות ל-5
    const byKey = (sql, ...args) => new Map(db.prepare(sql).all(...args).map((r) => [r.k, r.c]));
    const logins = byKey("SELECT actor AS k, COUNT(*) AS c FROM audit_log WHERE action = 'login.success' AND at >= ? AND at <= ? GROUP BY actor", a, b);
    const acts = byKey("SELECT owner_id AS k, COUNT(*) AS c FROM activities WHERE owner_id IS NOT NULL AND created_at >= ? AND created_at <= ? GROUP BY owner_id", a, b);
    const docs = byKey("SELECT owner_id AS k, COUNT(*) AS c FROM write_docs WHERE created_at >= ? AND created_at <= ? GROUP BY owner_id", a, b);
    const sched = byKey("SELECT user_id AS k, COUNT(*) AS c FROM schedule WHERE date >= ? AND date <= ? GROUP BY user_id", from, to);
    const rows = users.map((u) => ({
      id: u.id,
      name: u.name,
      tribeRole: u.tribe_role || "guide",
      grades: parseGrades(u.lead_grades_json),
      lastLoginAt: u.last_login_at,
      status: C.isSuspended(u) ? "suspended" : u.disabled ? "disabled" : "active",
      logins: logins.get(u.username) ?? 0,
      activities: acts.get(u.id) ?? 0,
      docs: docs.get(u.id) ?? 0,
      scheduled: sched.get(u.id) ?? 0,
    }));
    res.json({ from, to, rows, totals: { guides: rows.length, active: rows.filter((r) => r.logins > 0 || r.activities > 0 || r.docs > 0).length } });
  });

  // ───────────── ניהול חשבונות (אדמין, סעיף users) ─────────────
  const target = (req, res) => {
    const u = db.prepare("SELECT * FROM users WHERE id = ?").get(Number(req.params.id));
    if (!u) {
      res.status(404).json(fail("NOT_FOUND", "המשתמש לא נמצא"));
      return null;
    }
    if (u.role === "ADMIN" && req.user.staff !== "SUPER") {
      res.status(403).json(fail("FORBIDDEN_ROLE", "אפשר לנהל רק חשבונות של מדריכים"));
      return null;
    }
    return u;
  };
  const revoke = (id) => db.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").run(nowIso(), id);

  app.post("/api/admin/users/:id/tribe-role", requireAdmin(), writeLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    if (u.role === "ADMIN") return res.status(400).json(fail("ADMIN", "לאדמין אין תפקיד בשבט: יש לו את כל יכולות הרכזים"));
    const v = z.object({ tribeRole: z.enum(C.TRIBE_KEYS), grades: z.array(z.string().max(4)).max(12).optional() }).strict().parse(req.body ?? {});
    const grades = v.tribeRole === "grade_lead" ? C.cleanGrades(v.grades) : [];
    db.prepare("UPDATE users SET tribe_role = ?, lead_grades_json = ? WHERE id = ?").run(v.tribeRole === "guide" ? null : v.tribeRole, grades.length ? JSON.stringify(grades) : null, u.id);
    audit(db, req.user.username, "t82.role", { id: u.id, username: u.username, from: u.tribe_role || "guide", to: v.tribeRole, grades });
    if ((u.tribe_role || "guide") !== v.tribeRole || v.tribeRole === "grade_lead") alertRoleChange(req.user.username, u.username, `${C.TRIBE_ROLES[v.tribeRole].label}${grades.length ? ` (${grades.join(", ")})` : ""}`);
    notify(db, u.id, "role", `התפקיד שלכם בשבט עודכן: ${C.TRIBE_ROLES[v.tribeRole].label}${grades.length ? `, שכבות ${grades.join(", ")}` : ""}`, "/tribe?tab=me");
    res.json({ ok: true, tribeRole: v.tribeRole, grades });
  });

  const suspendBody = z.object({ until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "תאריך לא תקין"), reason: text(200).min(3, "כתבו סיבה קצרה") }).strict();
  app.post("/api/admin/users/:id/suspend", requireAdmin(), writeLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    if (u.id === req.user.id) return res.status(400).json(fail("SELF", "אי אפשר להשעות את עצמכם"));
    if (u.role === "ADMIN") return res.status(400).json(fail("ADMIN", "השעיה זמנית רק לחשבונות מדריכים"));
    const v = suspendBody.parse(req.body ?? {});
    const until = new Date(`${v.until}T23:59:59+02:00`).toISOString();
    if (Date.parse(until) <= Date.now()) return res.status(400).json(fail("PAST", "תאריך החזרה צריך להיות בעתיד"));
    if (Date.parse(until) > Date.now() + 366 * 86_400_000) return res.status(400).json(fail("TOO_LONG", "השעיה זמנית עד שנה. לחשבון שלא חוזר, השביתו אותו"));
    db.prepare("UPDATE users SET disabled = 1, suspended_until = ?, suspend_reason = ? WHERE id = ?").run(until, v.reason, u.id);
    revoke(u.id);
    audit(db, req.user.username, "t82.suspend", { id: u.id, username: u.username, until: v.until });
    res.json({ ok: true, until });
  });
  app.post("/api/admin/users/:id/unsuspend", requireAdmin(), writeLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    if (!u.suspended_until) return res.status(409).json(fail("NOT_SUSPENDED", "החשבון לא מושעה"));
    db.prepare("UPDATE users SET disabled = 0, suspended_until = NULL, suspend_reason = NULL WHERE id = ?").run(u.id);
    audit(db, req.user.username, "t82.unsuspend", { id: u.id, username: u.username });
    res.json({ ok: true });
  });

  /** העברת בעלות על פעולות ומסמכים כשמדריך עוזב */
  app.get("/api/admin/users/:id/owned", requireAdmin(), readLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    res.json({ activities: db.prepare("SELECT COUNT(*) AS c FROM activities WHERE owner_id = ?").get(u.id).c, docs: db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ?").get(u.id).c });
  });
  app.post("/api/admin/users/:id/transfer", requireAdmin(), dangerLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    const v = z.object({ toUserId: z.number().int().min(1), activities: z.boolean().default(true), docs: z.boolean().default(true), confirm: z.string().max(80).optional() }).strict().parse(req.body ?? {});
    const to = db.prepare("SELECT id, username, disabled FROM users WHERE id = ?").get(v.toUserId);
    if (!to || to.id === u.id) return res.status(400).json(fail("BAD_TARGET", "בחרו מדריך אחר לקבל את הבעלות"));
    if (to.disabled) return res.status(400).json(fail("DISABLED_TARGET", "אי אפשר להעביר לחשבון מושבת"));
    const nA = v.activities ? db.prepare("SELECT COUNT(*) AS c FROM activities WHERE owner_id = ?").get(u.id).c : 0;
    const nD = v.docs ? db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ?").get(u.id).c : 0;
    if (!needConfirm(req, res, "העברה", nA + nD)) return;
    db.exec("BEGIN");
    try {
      if (v.activities) db.prepare("UPDATE activities SET owner_id = ?, updated_at = ? WHERE owner_id = ?").run(to.id, nowIso(), u.id);
      if (v.docs) {
        db.prepare("UPDATE write_docs SET owner_id = ? WHERE owner_id = ?").run(to.id, u.id);
        db.prepare("UPDATE write_attendance SET owner_id = ? WHERE owner_id = ?").run(to.id, u.id);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    audit(db, req.user.username, "t82.transfer", { from: u.username, to: to.username, activities: nA, docs: nD });
    notify(db, to.id, "transfer", `הועברו אליכם ${nA} פעולות ו-${nD} מסמכים מהחשבון של ${u.display_name || u.username}`, "/write");
    res.json({ ok: true, activities: nA, docs: nD });
  });

  /** פעולות קבוצתיות: איפוס סיסמה, השעיה, ביטול השעיה, ייצוא. מדריכים בלבד. */
  const bulkBody = z
    .object({
      ids: z.array(z.number().int().min(1)).min(1).max(100),
      action: z.enum(["reset", "suspend", "unsuspend", "export"]),
      until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      reason: text(200).optional(),
      confirm: z.string().max(80).optional(),
    })
    .strict();
  const BULK_HE = { reset: "איפוס", suspend: "השעיה", unsuspend: "החזרה", export: "ייצוא" };
  app.post("/api/admin/users/bulk", requireAdmin(), dangerLim, async (req, res) => {
    const v = bulkBody.parse(req.body ?? {});
    const ids = [...new Set(v.ids)].filter((id) => id !== req.user.id);
    const users = ids.length ? db.prepare(`SELECT * FROM users WHERE id IN (${ids.map(() => "?").join(",")}) AND role = 'INSTRUCTOR'`).all(...ids) : [];
    if (!users.length) return res.status(400).json(fail("NO_USERS", "לא נבחרו חשבונות מדריכים"));
    if (v.action !== "export" && !needConfirm(req, res, BULK_HE[v.action], users.length)) return;
    if (v.action === "export") {
      const cell = (x) => {
        let s = String(x ?? "");
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
      };
      const lines = [["שם", "שם משתמש", "מייל", "תפקיד", "שכבות", "מצב", "כניסה אחרונה"].map(cell).join(",")];
      for (const u of users) lines.push([u.display_name || u.username, u.username, u.email || "", C.TRIBE_ROLES[u.tribe_role || "guide"].label, parseGrades(u.lead_grades_json).join(" "), C.isSuspended(u) ? "מושעה" : u.disabled ? "מושבת" : "פעיל", u.last_login_at || ""].map(cell).join(","));
      audit(db, req.user.username, "users.export", { count: users.length, bulk: true });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="users.csv"');
      return res.send(`﻿${lines.join("\r\n")}\r\n`);
    }
    const out = [];
    if (v.action === "suspend") {
      if (!v.until || !v.reason) return res.status(400).json(fail("MISSING", "צריך תאריך חזרה וסיבה"));
      const until = new Date(`${v.until}T23:59:59+02:00`).toISOString();
      if (Date.parse(until) <= Date.now()) return res.status(400).json(fail("PAST", "תאריך החזרה צריך להיות בעתיד"));
      for (const u of users) {
        db.prepare("UPDATE users SET disabled = 1, suspended_until = ?, suspend_reason = ? WHERE id = ?").run(until, v.reason, u.id);
        revoke(u.id);
        out.push({ id: u.id });
      }
    } else if (v.action === "unsuspend") {
      for (const u of users) if (u.suspended_until) (db.prepare("UPDATE users SET disabled = 0, suspended_until = NULL, suspend_reason = NULL WHERE id = ?").run(u.id), out.push({ id: u.id }));
    } else {
      for (const u of users) {
        const temp = crypto.randomBytes(6).toString("base64url");
        db.prepare("UPDATE users SET password_hash = ?, must_change_pw = 1, password_changed_at = ? WHERE id = ?").run(await hashPassword(temp), nowIso(), u.id);
        revoke(u.id);
        out.push({ id: u.id, username: u.username, tempPassword: temp });
      }
    }
    audit(db, req.user.username, "t82.bulk", { action: v.action, count: out.length });
    res.json({ ok: true, action: v.action, count: out.length, ...(v.action === "reset" ? { passwords: out } : {}) });
  });

  /** ייבוא משתמשים מ-CSV: preview בודק בלי ליצור; apply יוצר רק שורות תקינות, אחרי אישור כפול */
  app.post("/api/admin/users/import", requireAdmin(), limiter(60 * 60_000, 20), async (req, res) => {
    const v = z.object({ csv: z.string().min(1).max(60_000), mode: z.enum(["preview", "apply"]), confirm: z.string().max(80).optional() }).strict().parse(req.body ?? {});
    const existing = {
      usernames: new Set(db.prepare("SELECT lower(username) AS u FROM users").all().map((r) => r.u)),
      emails: new Set(db.prepare("SELECT lower(email) AS e FROM users WHERE email IS NOT NULL").all().map((r) => r.e)),
    };
    const p = C.parseUsersCsv(v.csv, existing);
    if (p.error) return res.status(400).json(fail("BAD_CSV", p.error));
    const leads = p.rows.some((r) => !r.errors.length && r.tribeRole !== "guide");
    if (leads && !["SUPER", "USERS"].includes(req.user.staff)) return res.status(403).json(fail("FORBIDDEN_ROLE", "ייבוא רכזים רק מאדמין ראשי או מנהל משתמשים"));
    if (v.mode === "preview") return res.json({ ...p, phrase: C.confirmPhrase("ייבוא", p.ok) });
    if (!p.ok) return res.status(400).json(fail("NOTHING", "אין שורות תקינות לייבוא"));
    if (!needConfirm(req, res, "ייבוא", p.ok)) return;
    const created = [];
    for (const r of p.rows.filter((x) => !x.errors.length)) {
      let name = r.username;
      for (let n = 2; db.prepare("SELECT 1 FROM users WHERE lower(username) = lower(?)").get(name) && n < 60; n++) name = `${r.username.slice(0, 24)}${n}`;
      const temp = crypto.randomBytes(8).toString("base64url");
      const ins = db
        .prepare("INSERT INTO users (username, password_hash, role, must_change_pw, created_at, display_name, email, password_changed_at, tribe_role, lead_grades_json) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(name, await hashPassword(temp), "INSTRUCTOR", 1, nowIso(), r.displayName, r.email, nowIso(), r.tribeRole === "guide" ? null : r.tribeRole, r.grades.length ? JSON.stringify(r.grades) : null);
      created.push({ id: Number(ins.lastInsertRowid), username: name, displayName: r.displayName, email: r.email, tribeRole: r.tribeRole, tempPassword: temp });
    }
    audit(db, req.user.username, "t82.import", { created: created.length, skipped: p.bad, leads: created.filter((c) => c.tribeRole !== "guide").length });
    if (leads) alertRoleChange(req.user.username, `${created.filter((c) => c.tribeRole !== "guide").length} משתמשים מיובאים`, "תפקידי רכז");
    res.status(201).json({ created, skipped: p.rows.filter((r) => r.errors.length).map((r) => ({ line: r.line, errors: r.errors })) });
  });

  /** סקירת הרשאות תקופתית: כל מי שיש לו הרשאה מוגברת, ומתי נבדק לאחרונה */
  app.get("/api/admin/users/review", requireAdmin(), readLim, (_req, res) => {
    const rows = db
      .prepare("SELECT id, username, COALESCE(display_name, username) AS name, role, staff_role, tribe_role, lead_grades_json, last_login_at, reviewed_at, disabled FROM users WHERE disabled = 0 AND (role = 'ADMIN' OR COALESCE(tribe_role, 'guide') <> 'guide') ORDER BY reviewed_at IS NOT NULL, reviewed_at, id")
      .all();
    const stale = (r) => !r.reviewed_at || Date.parse(r.reviewed_at) < Date.now() - 90 * 86_400_000;
    res.json({
      items: rows.map((r) => ({ id: r.id, name: r.name, username: r.username, role: r.role, staffRole: r.role === "ADMIN" ? r.staff_role || "SUPER" : null, tribeRole: r.tribe_role || "guide", grades: parseGrades(r.lead_grades_json), lastLoginAt: r.last_login_at, reviewedAt: r.reviewed_at, due: stale(r) })),
      dueCount: rows.filter(stale).length,
    });
  });
  app.post("/api/admin/users/:id/reviewed", requireAdmin(), writeLim, (req, res) => {
    const u = target(req, res);
    if (!u) return;
    db.prepare("UPDATE users SET reviewed_at = ? WHERE id = ?").run(nowIso(), u.id);
    audit(db, req.user.username, "t82.review", { id: u.id, username: u.username });
    res.json({ ok: true });
  });
  app.get("/api/admin/audit/labels", requireAdmin(), readLim, (_req, res) => {
    const used = db.prepare("SELECT DISTINCT action FROM audit_log ORDER BY action LIMIT 400").all().map((r) => r.action);
    res.json({ labels: C.AUDIT_LABELS, used: used.map((a) => ({ action: a, label: C.auditLabel(a) ?? a })) });
  });

  // ───────────── הגדרות (אדמין ראשי) ─────────────
  app.get("/api/admin/t82/settings", requireAdmin(), readLim, (_req, res) => {
    res.json({ quotas: readQuotas(db), quotaKinds: C.QUOTA_KINDS, defaults: C.DEFAULT_QUOTAS, tribe: tribeSettings(), maintenance: scheduledMaintenance(db), maintenanceState: C.maintenanceWindow(scheduledMaintenance(db)).state });
  });
  app.put("/api/admin/t82/quotas", requireAdmin(), writeLim, (req, res) => {
    if (!superOnly(req, res)) return;
    const q = C.cleanQuotas(req.body?.quotas);
    writeQuotas(db, q);
    audit(db, req.user.username, "t82.quotas", q);
    res.json({ quotas: q });
  });
  app.post("/api/admin/t82/quotas/reset", requireAdmin(), dangerLim, (req, res) => {
    if (!superOnly(req, res)) return;
    const v = z.object({ userId: z.number().int().min(1), confirm: z.string().max(80).optional() }).strict().parse(req.body ?? {});
    const u = db.prepare("SELECT id, username FROM users WHERE id = ?").get(v.userId);
    if (!u) return res.status(404).json(fail("NOT_FOUND", "המשתמש לא נמצא"));
    if (!needConfirm(req, res, "איפוס", 1)) return;
    const r = db.prepare("DELETE FROM t82_usage WHERE user_id = ? AND day = ?").run(u.id, new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()));
    audit(db, req.user.username, "t82.quota.reset", { user: u.username });
    res.json({ ok: true, cleared: Number(r.changes) });
  });
  app.put("/api/admin/t82/tribe", requireAdmin(), writeLim, (req, res) => {
    if (!superOnly(req, res)) return;
    const { errors, value } = C.cleanTribeSettings(req.body ?? {});
    if (errors.length) return res.status(400).json(fail("BAD_SETTINGS", errors.join(". ")));
    putSet(db, "t82.tribe", JSON.stringify(value));
    audit(db, req.user.username, "t82.tribe", { name: value.name });
    res.json(value);
  });
  app.put("/api/admin/t82/maintenance", requireAdmin(), writeLim, (req, res) => {
    if (!superOnly(req, res)) return;
    const v = z
      .object({ startsAt: z.string().datetime({ offset: true }).nullable(), endsAt: z.string().datetime({ offset: true }).nullable(), message: text(200).optional() })
      .strict()
      .parse(req.body ?? {});
    if (!v.startsAt || !v.endsAt) {
      putSet(db, "t82.maintenance", "null");
      audit(db, req.user.username, "t82.maintenance", { cleared: true });
      return res.json({ state: "none" });
    }
    const s = Date.parse(v.startsAt);
    const e = Date.parse(v.endsAt);
    if (e <= s) return res.status(400).json(fail("BAD_RANGE", "הסיום לפני ההתחלה"));
    if (e <= Date.now()) return res.status(400).json(fail("PAST", "החלון כבר עבר"));
    if (e - s > 24 * 3600_000) return res.status(400).json(fail("TOO_LONG", "חלון תחזוקה עד 24 שעות"));
    const w = { startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), message: v.message || "" };
    putSet(db, "t82.maintenance", JSON.stringify(w));
    audit(db, req.user.username, "t82.maintenance", w);
    res.json({ ...w, state: C.maintenanceWindow(w).state });
  });
}
