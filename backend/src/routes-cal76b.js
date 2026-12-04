// שלב 76 (חלק ב): שיבוץ מדריכים ואישורי הגעה, קישור צפייה בלבד למחליף, מנוי ICS, יעדי כיסוי,
// החלפת פעולה ביום, וטיוטת סיכום חודשי להורים (תמיד טיוטה, לא נשלחת לבד).
import { x90Emit } from "./x90-events.js";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { config } from "./config.js";
import { SCHEDULE_SELECT, ageTier, buildIcs, israelToday, prepGear, scheduleRow } from "./organizer.js";
import { rowToActivity } from "./activities.js";
import { clashesFor, clashText, parseGearQty } from "./resources.js";
import { matchCupboard, GEAR_GROUPS } from "./gear.js";
import { notify } from "./notify.js";
import { guideClashes, icsRows, prefsOf } from "./cal76-db.js";
import { scanText } from "./privacy-scan.js";
import {
  COVERAGE_DIMS,
  addDays,
  addMonths,
  coverageReport,
  dayLabel,
  daysBetween,
  isDate,
  lastDayOfMonth,
  monthName,
  normKey,
  parentSummary,
  scoutYear,
  weekStart,
} from "./cal76-core.js";

const hash = (t) => createHash("sha256").update(t).digest("hex");
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const GEAR_LABEL = new Map(GEAR_GROUPS.map((g) => [g.id, g.label]));
const text = (n) => z.string().trim().max(n);

export function registerCal76bRoutes(app, { db, limiter, fail, requireUser }) {
  const notFound = (res, m = "לא נמצא") => res.status(404).json(fail("NOT_FOUND", m));
  const bad = (res, code, m, extra = {}) => res.status(400).json({ ...fail(code, m), ...extra });
  const noStore = (res) => res.set("Cache-Control", "no-store");
  const myEvent = (id, userId) => db.prepare(`${SCHEDULE_SELECT} WHERE s.id = ? AND s.user_id = ?`).get(id, userId);
  const nameOf = (id) => db.prepare("SELECT COALESCE(display_name, username) AS n FROM users WHERE id = ?").get(id)?.n || "מדריך";
  const guidesOf = (sid) =>
    db
      .prepare("SELECT g.user_id AS userId, g.status, g.note, COALESCE(u.display_name, u.username) AS name FROM schedule_guides g JOIN users u ON u.id = g.user_id WHERE g.schedule_id = ? ORDER BY g.created_at")
      .all(sid)
      .map((g) => ({ ...g, note: g.note || "" }));
  const evTitle = (r) => r.a_title || r.title || "פעולה";

  // ── 11. שיבוץ מדריכים לפעולה והתנגשויות מדריכים ──
  app.get("/api/guides", requireUser(), (req, res) => {
    noStore(res).json(db.prepare("SELECT id, COALESCE(display_name, username) AS name FROM users WHERE disabled = 0 AND id <> ? ORDER BY name LIMIT 200").all(req.user.id));
  });

  app.post("/api/me/schedule/:id/guides", requireUser(), limiter(15 * 60_000, 120), (req, res) => {
    const ev = myEvent(Number(req.params.id), req.user.id);
    if (!ev) return notFound(res, "האירוע לא נמצא");
    const v = z.object({ userId: z.number().int().min(1), force: z.boolean().optional() }).strict().parse(req.body ?? {});
    if (v.userId === req.user.id) return bad(res, "VALIDATION", "המדריך הראשי כבר משובץ לפעולה שלו");
    const target = db.prepare("SELECT id FROM users WHERE id = ? AND disabled = 0").get(v.userId);
    if (!target) return notFound(res, "המדריך לא נמצא");
    if (db.prepare("SELECT 1 FROM schedule_guides WHERE schedule_id = ? AND user_id = ?").get(ev.id, v.userId)) return res.status(409).json(fail("DUPLICATE", "המדריך כבר משובץ לפעולה"));
    if (db.prepare("SELECT COUNT(*) AS c FROM schedule_guides WHERE schedule_id = ?").get(ev.id).c >= 8) return res.status(409).json(fail("LIMIT", "אפשר לשבץ עד 8 מדריכים לפעולה"));
    const dur = ev.duration_min ?? ev.a_duration ?? null;
    const clashes = guideClashes(db, { userId: v.userId, date: ev.date, time: ev.time || "", durationMin: dur, excludeId: ev.id });
    if (clashes.length && !v.force) {
      return res.status(409).json({ ...fail("GUIDE_CLASH", `${nameOf(v.userId)} כבר משובץ/ת באותן שעות: ${clashes.map((c) => `${c.title} (${c.time})`).join(", ")}`), clashes });
    }
    db.prepare("INSERT INTO schedule_guides (schedule_id, user_id, status, assigned_by, created_at) VALUES (?,?, 'pending', ?, ?)").run(ev.id, v.userId, req.user.id, nowIso());
    notify(db, v.userId, "assign", `${nameOf(req.user.id)} שיבצו אותך לפעולה "${evTitle(ev)}" ב-${dayLabel(ev.date)}${ev.time ? ` ב-${ev.time}` : ""}. אשרו הגעה ביומן`, "/calendar");
    audit(db, req.user.username, "schedule.assign", { id: ev.id, guide: v.userId });
    res.status(201).json({ guides: guidesOf(ev.id), forced: clashes.length > 0 });
  });

  app.delete("/api/me/schedule/:id/guides/:userId", requireUser(), (req, res) => {
    const ev = myEvent(Number(req.params.id), req.user.id);
    if (!ev) return notFound(res, "האירוע לא נמצא");
    const r = db.prepare("DELETE FROM schedule_guides WHERE schedule_id = ? AND user_id = ?").run(ev.id, Number(req.params.userId));
    if (!r.changes) return notFound(res, "המדריך לא משובץ");
    res.json({ guides: guidesOf(ev.id) });
  });

  // ── 12. אישור הגעה של מדריכים ──
  app.get("/api/me/assignments", requireUser(), (req, res) => {
    const from = isDate(String(req.query.from)) ? String(req.query.from) : israelToday();
    const to = isDate(String(req.query.to)) ? String(req.query.to) : addDays(from, 60);
    if (daysBetween(from, to) > 100) return bad(res, "VALIDATION", "אפשר עד 100 ימים");
    const rows = db
      .prepare(
        `SELECT s.*, a.title AS a_title, a.duration_min AS a_duration, COALESCE(u.display_name, u.username) AS owner_name, g.status AS rsvp, g.note AS rsvp_note
           FROM schedule_guides g JOIN schedule s ON s.id = g.schedule_id LEFT JOIN activities a ON a.id = s.activity_id JOIN users u ON u.id = s.user_id
          WHERE g.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time LIMIT 200`,
      )
      .all(req.user.id, from, to);
    noStore(res).json(
      rows.map((r) => ({
        ...scheduleRow(r),
        owner: r.owner_name,
        rsvp: r.rsvp,
        rsvpNote: r.rsvp_note || "",
        guideClashes: r.rsvp === "no" ? [] : guideClashes(db, { userId: req.user.id, date: r.date, time: r.time || "", durationMin: r.duration_min ?? r.a_duration ?? null, excludeId: r.id }),
      })),
    );
  });

  app.post("/api/me/assignments/:scheduleId/rsvp", requireUser(), limiter(15 * 60_000, 200), (req, res) => {
    const sid = Number(req.params.scheduleId);
    const v = z.object({ status: z.enum(["yes", "no", "maybe"]), note: text(120).optional() }).strict().parse(req.body ?? {});
    const g = db.prepare("SELECT g.schedule_id FROM schedule_guides g WHERE g.schedule_id = ? AND g.user_id = ?").get(sid, req.user.id);
    if (!g) return notFound(res, "לא שובצתם לפעולה הזאת");
    db.prepare("UPDATE schedule_guides SET status = ?, note = ?, responded_at = ? WHERE schedule_id = ? AND user_id = ?").run(v.status, v.note || null, nowIso(), sid, req.user.id);
    const ev = db.prepare(`${SCHEDULE_SELECT} WHERE s.id = ?`).get(sid);
    const label = { yes: "אישר/ה הגעה", no: "לא יגיע/ה", maybe: "אולי יגיע/ה" }[v.status];
    notify(db, ev.user_id, "rsvp", `${nameOf(req.user.id)} ${label} לפעולה "${evTitle(ev)}" ב-${dayLabel(ev.date)}${v.note ? `: ${v.note}` : ""}`, "/calendar");
    x90Emit(db, ev.user_id, "rsvp.new", { scheduleId: sid, date: ev.date, status: v.status, guide: nameOf(req.user.id) }); // שלב 90: Webhook לבעלי האירוע
    const warn = v.status === "yes" ? guideClashes(db, { userId: req.user.id, date: ev.date, time: ev.time || "", durationMin: ev.duration_min ?? ev.a_duration ?? null, excludeId: ev.id }) : [];
    res.json({ status: v.status, note: v.note || "", guideClashes: warn });
  });

  // ── 8 + 4. קישורים: צפייה בלבד למחליף, ומנוי יומן אישי (ICS) ──
  const linkOut = (l) => ({ id: l.id, kind: l.kind, label: l.label || "", note: l.note || "", createdAt: l.created_at, expiresAt: l.expires_at, lastUsedAt: l.last_used_at, active: !l.revoked_at && (!l.expires_at || l.expires_at > nowIso()) });
  app.get("/api/me/cal-links", requireUser(), (req, res) => {
    noStore(res).json(db.prepare("SELECT * FROM cal_links WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 30").all(req.user.id).map(linkOut));
  });
  app.post("/api/me/cal-links", requireUser(), limiter(15 * 60_000, 20), (req, res) => {
    const v = z.object({ kind: z.enum(["week", "ics", "parents"]), label: text(60).optional(), note: text(400).optional(), days: z.number().int().min(1).max(180).optional() }).strict().parse(req.body ?? {});
    // שלב 134: "לוח הורים" הוא קישור ציבורי. ההודעה נבדקת בלי אפשרות עקיפה: בלי טלפון, מייל, קישור, מידע רפואי או שם של חניך
    if (v.note && v.kind !== "parents") return res.status(400).json(fail("VALIDATION", "הודעה להורים אפשרית רק בקישור הורים"));
    if (v.note) {
      const findings = scanText(v.note); // כל ממצא חוסם, גם קישור, שם משתמש או שם שנראה כשם של חניך
      if (findings.length) return res.status(409).json({ ...fail("PRIVACY", "בהודעה יש פרטים אישיים (טלפון, מייל, קישור או שם של חניך). הסירו אותם: הקישור פתוח לכל מי שיש לו אותו"), findings: findings.map((f) => ({ kind: f.kind, label: f.label, context: f.context })) });
    }
    if (db.prepare("SELECT COUNT(*) AS c FROM cal_links WHERE user_id = ? AND revoked_at IS NULL").get(req.user.id).c >= 10) return res.status(409).json(fail("LIMIT", "אפשר עד 10 קישורים פעילים. בטלו ישנים"));
    // 24 בתים אקראיים = 32 תווים. מאחסנים רק גיבוב, ולכן הקישור המלא מוצג פעם אחת בלבד
    const token = randomBytes(24).toString("base64url");
    const expires = v.kind !== "ics" ? new Date(Date.now() + (v.days ?? 60) * 86_400_000).toISOString() : null;
    const r = db.prepare("INSERT INTO cal_links (user_id, kind, token_hash, label, note, created_at, expires_at) VALUES (?,?,?,?,?,?,?)").run(req.user.id, v.kind, hash(token), v.label || null, v.note || null, nowIso(), expires);
    audit(db, req.user.username, "cal-link.add", { id: Number(r.lastInsertRowid), kind: v.kind });
    res.status(201).json({ id: Number(r.lastInsertRowid), kind: v.kind, token, path: v.kind === "week" ? `/sub/${token}` : v.kind === "parents" ? `/parents/${token}` : `/api/cal/${token}.ics`, expiresAt: expires });
  });
  app.delete("/api/me/cal-links/:id", requireUser(), (req, res) => {
    const r = db.prepare("UPDATE cal_links SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").run(nowIso(), Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res, "הקישור לא נמצא");
    audit(db, req.user.username, "cal-link.revoke", { id: Number(req.params.id) });
    res.json({ ok: true });
  });

  const publicHeaders = (res) => res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" });
  const linkByToken = (token, kind) => {
    if (!TOKEN_RE.test(String(token))) return null;
    const l = db.prepare("SELECT l.*, u.disabled AS udis FROM cal_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.kind = ? AND l.revoked_at IS NULL AND (l.expires_at IS NULL OR l.expires_at > ?)").get(hash(token), kind, nowIso());
    if (!l || l.udis) return null;
    db.prepare("UPDATE cal_links SET last_used_at = ? WHERE id = ?").run(nowIso(), l.id);
    return l;
  };

  // ציבורי בכוונה: כל מי שמחזיק בקישור רואה את שבוע השיבוץ. בלי הערות אישיות, בלי פרטי קשר ובלי אפשרות עריכה.
  app.get("/api/share/week/:token", limiter(60_000, 60), (req, res) => {
    publicHeaders(res);
    const l = linkByToken(req.params.token, "week");
    if (!l) return notFound(res, "הקישור לא תקין או שפג תוקפו");
    const date = isDate(String(req.query.date)) ? String(req.query.date) : israelToday();
    const start = weekStart(date);
    const end = addDays(start, 6);
    const rows = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT 100`).all(l.user_id, start, end);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      days.push({
        date: d,
        label: dayLabel(d),
        events: rows
          .filter((r) => r.date === d)
          .map((r) => {
            const e = scheduleRow(r);
            return { title: e.title, time: e.time, durationMin: e.durationMin, groupLabel: e.groupLabel, room: e.room, gear: e.gear.map((g) => GEAR_LABEL.get(g) ?? g), activityId: e.activityId };
          }),
      });
    }
    res.json({ owner: nameOf(l.user_id), label: l.label || "", weekStart: start, weekEnd: end, prev: addDays(start, -7), next: addDays(start, 7), expiresAt: l.expires_at, days });
  });

  // שלב 134: "לוח הורים". ציבורי בכוונה, לכל מי שמחזיק בקישור. מראה יום, שעה, משך, קבוצה ומקום בלבד:
  // בלי שם המדריך, בלי ציוד פנימי, בלי הערות, בלי קישור לפעולה, ובלי אף שם של חניך (המערכת בכלל לא שומרת כאלה ביומן).
  app.get("/api/share/parents/:token", limiter(60_000, 60), (req, res) => {
    publicHeaders(res);
    const l = linkByToken(req.params.token, "parents");
    if (!l) return notFound(res, "הקישור לא תקין או שפג תוקפו");
    const date = isDate(String(req.query.date)) ? String(req.query.date) : israelToday();
    const start = weekStart(date);
    const rows = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT 100`).all(l.user_id, start, addDays(start, 6));
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      days.push({
        date: d,
        label: dayLabel(d),
        events: rows.filter((r) => r.date === d).map((r) => {
          const e = scheduleRow(r);
          return { title: e.title, time: e.time, durationMin: e.durationMin, groupLabel: e.groupLabel, room: e.room };
        }),
      });
    }
    res.json({ label: l.label || "", note: l.note || "", weekStart: start, weekEnd: addDays(start, 6), prev: addDays(start, -7), next: addDays(start, 7), expiresAt: l.expires_at, days });
  });

  app.get("/api/cal/:file", limiter(60_000, 60), (req, res) => {
    publicHeaders(res);
    const m = /^([A-Za-z0-9_-]{32})\.ics$/.exec(req.params.file);
    const l = m ? linkByToken(m[1], "ics") : null;
    if (!l) return notFound(res, "הקישור לא תקין");
    const from = addDays(israelToday(), -30);
    const origin = config.publicUrl || `${req.protocol}://${req.get("host")}`;
    res.set({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="shevet-maoz.ics"' }).send(buildIcs(icsRows(db, l.user_id, from), { origin, subscription: true, alarm24: prefsOf(db, l.user_id).remind24 }));
  });

  // ── 7. מד כיסוי עם יעדים ──
  const expand = (info) => [...(info.value ? [{ dim: "value", key: info.value }] : []), ...info.methods.map((m) => ({ dim: "method", key: m }))];
  const infoById = (ids) => {
    const out = new Map();
    const u = [...new Set(ids)];
    if (!u.length) return out;
    for (const r of db.prepare(`SELECT id, leading_value, methods_json FROM activities WHERE id IN (${u.map(() => "?").join(",")})`).all(...u)) {
      let methods = [];
      try {
        methods = JSON.parse(r.methods_json || "[]").filter((x) => typeof x === "string");
      } catch {
        /* שדה ישן */
      }
      out.set(r.id, { value: (r.leading_value || "").trim(), methods });
    }
    return out;
  };
  app.get("/api/me/coverage", requireUser(), (req, res) => {
    const today = israelToday();
    const year = scoutYear(today);
    const end = isDate(String(req.query.end)) && String(req.query.end) >= today && daysBetween(today, String(req.query.end)) <= 800 ? String(req.query.end) : year.to;
    const targets = db.prepare("SELECT dim, key, target FROM cal_targets WHERE user_id = ? ORDER BY dim, key").all(req.user.id);
    const runs = db.prepare("SELECT activity_id AS id, ran_on AS date FROM runs WHERE user_id = ? AND ran_on >= ? AND ran_on <= ?").all(req.user.id, year.from, today);
    const sched = db.prepare("SELECT activity_id AS id, date FROM schedule WHERE user_id = ? AND activity_id IS NOT NULL AND date >= ? AND date <= ?").all(req.user.id, today, end);
    const ran = new Set(runs.map((r) => `${r.id}|${r.date}`));
    const info = infoById([...runs, ...sched].map((r) => r.id));
    const done = runs.flatMap((r) => expand(info.get(r.id) ?? { value: "", methods: [] }));
    // אירוע שכבר תועד כהפעלה באותו יום לא נספר פעמיים
    const planned = sched.filter((r) => !ran.has(`${r.id}|${r.date}`)).flatMap((r) => expand(info.get(r.id) ?? { value: "", methods: [] }));
    const report = coverageReport({ targets, done, planned, today, end });
    // רשימות להצעה בממשק: הערכים והמתודות שמופיעים בפועל במאגר
    const catalog = { value: new Map(), method: new Map() };
    for (const a of db.prepare("SELECT leading_value, methods_json FROM activities WHERE status = 'PUBLISHED'").all()) {
      const v = (a.leading_value || "").trim();
      if (v) catalog.value.set(v, (catalog.value.get(v) ?? 0) + 1);
      try {
        for (const m of JSON.parse(a.methods_json || "[]")) if (typeof m === "string") catalog.method.set(m, (catalog.method.get(m) ?? 0) + 1);
      } catch {
        /* שדה ישן */
      }
    }
    const top = (m) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "he")).slice(0, 40).map(([k]) => k);
    noStore(res).json({ today, from: year.from, end, ...report, catalog: { value: top(catalog.value), method: top(catalog.method) } });
  });

  app.put("/api/me/coverage/targets", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const v = z.object({ targets: z.array(z.object({ dim: z.enum(COVERAGE_DIMS), key: text(60).min(1), target: z.number().int().min(0).max(100) })).max(60) }).strict().parse(req.body ?? {});
    const seen = new Set();
    for (const t of v.targets) {
      const k = `${t.dim}|${normKey(t.key)}`;
      if (seen.has(k)) return bad(res, "VALIDATION", `היעד "${t.key}" מופיע פעמיים`);
      seen.add(k);
    }
    db.exec("BEGIN");
    try {
      db.prepare("DELETE FROM cal_targets WHERE user_id = ?").run(req.user.id);
      const ins = db.prepare("INSERT INTO cal_targets (user_id, dim, key, target) VALUES (?,?,?,?)");
      for (const t of v.targets) if (t.target > 0) ins.run(req.user.id, t.dim, t.key.trim(), t.target);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    res.json({ ok: true, count: v.targets.filter((t) => t.target > 0).length });
  });

  // ── 9. החלפת פעולה ביום, עם הצעות לפי זמן וציוד ──
  app.get("/api/me/schedule/:id/swap", requireUser(), (req, res) => {
    const ev = myEvent(Number(req.params.id), req.user.id);
    if (!ev) return notFound(res, "האירוע לא נמצא");
    const window = ev.duration_min ?? ev.a_duration ?? 60;
    const cur = ev.activity_id ? db.prepare("SELECT age_group FROM activities WHERE id = ?").get(ev.activity_id) : null;
    const have = String(req.query.have ?? "")
      .split(",")
      .filter((g) => GEAR_GROUPS.some((x) => x.id === g));
    const booked = [...new Set([...JSON.parse(ev.gear_json || "[]"), ...have])];
    const near = new Set(db.prepare("SELECT activity_id AS id FROM schedule WHERE user_id = ? AND activity_id IS NOT NULL AND date >= ? AND date <= ?").all(req.user.id, addDays(ev.date, -21), addDays(ev.date, 21)).map((r) => r.id));
    const recent = new Set(db.prepare("SELECT DISTINCT activity_id AS id FROM runs WHERE user_id = ? AND ran_on >= ?").all(req.user.id, addDays(ev.date, -60)).map((r) => r.id));
    const scored = [];
    for (const row of db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED'").all()) {
      const a = rowToActivity(row);
      if (a.id === ev.activity_id || near.has(a.id)) continue;
      if (a.durationMin > window + 5) continue;
      const m = matchCupboard(a.equipment, booked);
      const tier = cur ? ageTier(cur.age_group, a.ageGroup) : 0;
      const gap = Math.abs(window - a.durationMin);
      let score = tier * 30 + m.missing.length * 12 + gap * 0.8 + (recent.has(a.id) ? 20 : 0);
      const reasons = [a.durationMin <= window ? `נכנסת בזמן: ${a.durationMin} דקות מתוך ${window}` : `חורגת בכמה דקות: ${a.durationMin} מתוך ${window}`];
      reasons.push(m.missing.length === 0 ? (m.total === 0 ? "בלי ציוד בכלל" : "הציוד כבר מכוסה") : `חסר ציוד: ${m.missing.slice(0, 3).join(", ")}`);
      if (cur && tier === 0) reasons.push("מתאימה לאותה שכבה");
      if (recent.has(a.id)) reasons.push("הפעלתם אותה בחודשיים האחרונים");
      if (a.leadingValue) reasons.push(`ערך: ${a.leadingValue}`);
      scored.push({ id: a.id, title: a.title, durationMin: a.durationMin, ageGroup: a.ageGroup, leadingValue: a.leadingValue || "", missing: m.missing, score, reasons });
    }
    scored.sort((x, y) => x.score - y.score || x.title.localeCompare(y.title, "he"));
    noStore(res).json({ eventId: ev.id, window, suggestions: scored.slice(0, 6).map(({ score, ...s }) => s) });
  });

  app.post("/api/me/schedule/:id/swap", requireUser(), limiter(15 * 60_000, 120), (req, res) => {
    const ev = myEvent(Number(req.params.id), req.user.id);
    if (!ev) return notFound(res, "האירוע לא נמצא");
    const v = z.object({ activityId: z.number().int().min(1), force: z.boolean().optional() }).strict().parse(req.body ?? {});
    const a = db.prepare("SELECT id, title, duration_min FROM activities WHERE id = ? AND status = 'PUBLISHED'").get(v.activityId);
    if (!a) return notFound(res, "הפעולה לא נמצאה");
    // משך האירוע חוזר לברירת המחדל של הפעולה החדשה, ולכן בודקים שוב התנגשות (חלון הזמן השתנה)
    const clashes = clashesFor(db, { userId: req.user.id, date: ev.date, time: ev.time || "", durationMin: a.duration_min, room: ev.room || "", gear: JSON.parse(ev.gear_json || "[]"), gearQty: parseGearQty(ev.gear_qty_json), excludeId: ev.id });
    if (clashes.length && !v.force) return res.status(409).json({ ...fail("RESOURCE_CLASH", `יש התנגשות: ${clashes.map(clashText).join("; ")}`), clashes });
    db.prepare("UPDATE schedule SET activity_id = ?, duration_min = NULL, dismissed = 0 WHERE id = ? AND user_id = ?").run(a.id, ev.id, req.user.id);
    audit(db, req.user.username, "schedule.swap", { id: ev.id, from: ev.activity_id, to: a.id });
    res.json(scheduleRow(myEvent(ev.id, req.user.id)));
  });

  // ── 18. סיכום חודשי להורים: טיוטה לאישור ──
  const draftOut = (d) => ({ id: d.id, month: d.month, groupLabel: d.group_label || "", text: d.text, status: d.status, createdAt: d.created_at, updatedAt: d.updated_at, approvedAt: d.approved_at });
  const myDraft = (id, userId) => db.prepare("SELECT * FROM parent_drafts WHERE id = ? AND user_id = ?").get(id, userId);
  const monthEvents = (userId, ym, group) => {
    const rows = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id`).all(userId, `${ym}-01`, lastDayOfMonth(ym));
    const info = infoById(rows.map((r) => r.activity_id).filter(Boolean));
    return rows
      .filter((r) => !group || (r.group_label || "") === group)
      .map((r) => {
        const e = scheduleRow(r);
        const equipment = r.activity_id ? db.prepare("SELECT equipment FROM activities WHERE id = ?").get(r.activity_id)?.equipment : "";
        return { date: e.date, time: e.time, title: e.title, value: info.get(r.activity_id)?.value || "", gear: equipment ? prepGear(equipment) : [] };
      });
  };

  app.get("/api/me/parent-drafts", requireUser(), (req, res) => {
    noStore(res).json(db.prepare("SELECT * FROM parent_drafts WHERE user_id = ? ORDER BY month DESC, id DESC LIMIT 40").all(req.user.id).map(draftOut));
  });
  app.post("/api/me/parent-drafts", requireUser(), limiter(15 * 60_000, 30), (req, res) => {
    const v = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), groupLabel: text(60).optional() }).strict().parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM parent_drafts WHERE user_id = ?").get(req.user.id).c >= 40) return res.status(409).json(fail("LIMIT", "יש 40 טיוטות. מחקו ישנות"));
    const events = monthEvents(req.user.id, v.month, v.groupLabel || "");
    const next = monthEvents(req.user.id, addMonths(v.month, 1), v.groupLabel || "");
    const body = parentSummary({ month: v.month, groupLabel: v.groupLabel || "", events, next, guideName: nameOf(req.user.id) });
    const t = nowIso();
    const r = db.prepare("INSERT INTO parent_drafts (user_id, month, group_label, text, status, created_at, updated_at) VALUES (?,?,?,?, 'draft', ?, ?)").run(req.user.id, v.month, v.groupLabel || null, body, t, t);
    res.status(201).json({ ...draftOut(myDraft(Number(r.lastInsertRowid), req.user.id)), monthTitle: monthName(v.month), events: events.length, next: next.length });
  });
  app.patch("/api/me/parent-drafts/:id", requireUser(), limiter(15 * 60_000, 120), (req, res) => {
    const d = myDraft(Number(req.params.id), req.user.id);
    if (!d) return notFound(res, "הטיוטה לא נמצאה");
    const v = z.object({ text: text(4000).min(10) }).strict().parse(req.body ?? {});
    // עריכה מחזירה לטיוטה: אישור חל רק על הנוסח שאושר
    db.prepare("UPDATE parent_drafts SET text = ?, status = 'draft', approved_at = NULL, updated_at = ? WHERE id = ?").run(v.text, nowIso(), d.id);
    res.json(draftOut(myDraft(d.id, req.user.id)));
  });
  app.post("/api/me/parent-drafts/:id/approve", requireUser(), (req, res) => {
    const d = myDraft(Number(req.params.id), req.user.id);
    if (!d) return notFound(res, "הטיוטה לא נמצאה");
    // לפני אישור בודקים שלא נשארו פרטים אישיים בטקסט (טלפון, מייל, קישור, מידע רפואי על ילד)
    const findings = scanText(d.text).filter((f) => f.severity === "high");
    if (findings.length && req.body?.ignoreWarnings !== true) {
      return res.status(409).json({ ...fail("PRIVACY", "בטקסט יש פרטים אישיים. הסירו אותם או אשרו בכל זאת"), findings: findings.map((f) => ({ kind: f.kind, label: f.label, context: f.context })) });
    }
    db.prepare("UPDATE parent_drafts SET status = 'approved', approved_at = ?, updated_at = ? WHERE id = ?").run(nowIso(), nowIso(), d.id);
    audit(db, req.user.username, "parent-draft.approve", { id: d.id });
    res.json(draftOut(myDraft(d.id, req.user.id)));
  });
  app.delete("/api/me/parent-drafts/:id", requireUser(), (req, res) => {
    const r = db.prepare("DELETE FROM parent_drafts WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res, "הטיוטה לא נמצאה");
    res.json({ ok: true });
  });
}

