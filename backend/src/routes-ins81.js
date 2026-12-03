// שלב 81: תובנות, דשבורדים ו-DNA הקבוצה. כל הנתיבים למדריך מחובר, ורק על הנתונים שלו.
// השוואה לשבט ודוח שבטי: מונים בלבד, ורק כשיש לפחות שלושה מדריכים פעילים נוספים. דוח שבטי רק לאדמין.
// חישובים כבדים נשמרים במטמון קצר (30 שניות) לכל מדריך ובקשה. שינוי ביעדים או בדוחות מנקה את המטמון של אותו מדריך.
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { israelToday } from "./organizer.js";
import { dnaFor, listGroups } from "./group-dna.js";
import { buildWrapped } from "./lux-insights.js";
import * as C from "./ins81-core.js";
import { attendanceNames, attendanceNumbers, collectEvents81, otherActiveUsers } from "./ins81-db.js";

const CACHE_MS = 30_000;
const CACHE_MAX = 500;
const cache = new Map();
const cached = (key, fn) => {
  const hit = cache.get(key);
  if (hit && hit.at > Date.now() - CACHE_MS) return hit.v;
  const v = fn();
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), v });
  return v;
};
export const clearInsightsCache = (uid) => {
  for (const k of cache.keys()) if (k.startsWith(`${uid}|`)) cache.delete(k);
};

const text = (max) => z.string().trim().max(max);
const goalBody = z
  .object({
    title: text(120).min(2, "צריך שם ליעד"),
    value: text(40).optional(),
    target: z.number().int().min(1).max(200),
    due: z.string().refine(C.isDate, "תאריך לא תקין").nullable().optional(),
  })
  .strict();
const monthStr = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "חודש לא תקין");
const draftBody = z.object({ month: monthStr, scope: z.enum(["personal", "tribe"]).default("personal") }).strict();
const reportEdit = z.object({ body: z.string().max(6000) }).strict();
const approveBody = z.object({ confirm: z.boolean().optional() }).strict();

export function registerInsights81Routes(app, { db, limiter, fail, requireUser }) {
  const readLim = limiter(60_000, 120);
  const writeLim = limiter(60_000, 60);
  const today = () => israelToday();

  const period = (req, res) => {
    const p = C.resolvePeriod(req.query, today());
    if (p.error) {
      res.status(400).json(fail("BAD_PERIOD", p.error));
      return null;
    }
    return p;
  };
  const eventsOf = (uid, from, to) => cached(`${uid}|ev|${from}|${to}`, () => collectEvents81(db, uid, from, to));
  const coverageRows = (uid, sy, held) => {
    const targets = db.prepare("SELECT dim, key, target FROM cal_targets WHERE user_id = ? AND dim = 'value' ORDER BY key").all(uid);
    const future = eventsOf(uid, addOne(today()), sy.to);
    return targets.map((t) => {
      const k = norm(t.key);
      const done = held.filter((e) => norm(e.value) === k).length;
      const planned = future.filter((e) => norm(e.value) === k).length;
      return { dim: "value", key: t.key, target: t.target, done, planned, missing: Math.max(0, t.target - done - planned), pct: Math.min(100, Math.round((done / t.target) * 100)) };
    });
  };

  app.get("/api/ins81/meta", requireUser(), readLim, (req, res) => {
    res.json({ presets: C.PRESETS, explain: C.EXPLAIN, minGuides: C.MIN_GUIDES, lowData: C.LOW_DATA, groups: listGroups(db, req.user.id), today: today() });
  });

  app.get("/api/ins81/dashboard", requireUser(), readLim, (req, res) => {
    const p = period(req, res);
    if (!p) return;
    const uid = req.user.id;
    const out = cached(`${uid}|dash|${p.from}|${p.to}`, () => {
      const ev = eventsOf(uid, p.from, p.to);
      const s = C.summarize(ev);
      return {
        period: p,
        summary: s,
        lowData: ev.length < C.LOW_DATA,
        trend: C.trend(ev, p.from, p.to),
        heat: C.heatmap(ev, p.from, p.to),
        load: C.loadIndex(ev, p.days),
        engagement: C.engagementIndex(attendanceNumbers(db, uid), p.from, p.to),
        explain: C.EXPLAIN,
      };
    });
    res.json(out);
  });

  app.get("/api/ins81/weekly", requireUser(), readLim, (req, res) => {
    const uid = req.user.id;
    const t = today();
    const out = cached(`${uid}|weekly|${t}`, () => {
      const last90 = eventsOf(uid, C.addDays(t, -89), t);
      const last30 = last90.filter((e) => e.date >= C.addDays(t, -29));
      const upcoming = eventsOf(uid, addOne(t), C.addDays(t, 14));
      const sy = C.scoutYearOf(t);
      const yearEv = eventsOf(uid, sy.from, t);
      const insights = C.weeklyInsights({
        today: t,
        last30,
        last90,
        upcoming,
        coverage: coverageRows(uid, sy, yearEv),
        works: C.whatWorks(yearEv),
        repeated: C.repeatedTopics(last90),
        load: C.loadIndex(last30, 30),
        streak: C.weekStreak(yearEv.map((e) => e.date), t),
      });
      return { asOf: t, insights, basedOn: { last30: last30.length, last90: last90.length } };
    });
    res.json(out);
  });

  app.get("/api/ins81/works", requireUser(), readLim, (req, res) => {
    const p = period(req, res);
    if (!p) return;
    res.json({ period: p, ...C.whatWorks(eventsOf(req.user.id, p.from, p.to)), explain: C.EXPLAIN.works });
  });

  app.get("/api/ins81/tribe", requireUser(), readLim, (req, res) => {
    const p = period(req, res);
    if (!p) return;
    const uid = req.user.id;
    const out = cached(`${uid}|tribe|${p.from}|${p.to}`, () => {
      const mine = C.summarize(eventsOf(uid, p.from, p.to));
      const others = otherActiveUsers(db, uid, p.from, p.to)
        .map((id) => C.summarize(collectEvents81(db, id, p.from, p.to)))
        .filter((s) => s.count > 0)
        .map(({ count, minutes, distinctValues, distinctMethods, avgScore }) => ({ count, minutes, distinctValues, distinctMethods, avgScore }));
      return { period: p, ...C.tribeCompare(mine, others), explain: C.EXPLAIN.tribe };
    });
    res.json(out);
  });

  app.get("/api/ins81/compare", requireUser(), readLim, (req, res) => {
    const uid = req.user.id;
    const q = req.query;
    if (q.mode === "groups") {
      const p = period(req, res);
      if (!p) return;
      const a = String(q.a ?? "").trim().slice(0, 60);
      const b = String(q.b ?? "").trim().slice(0, 60);
      if (!a || !b) return res.status(400).json(fail("BAD_GROUPS", "בחרו שתי קבוצות להשוואה"));
      const ev = eventsOf(uid, p.from, p.to);
      const of = (g) => ev.filter((e) => e.group.toLowerCase() === g.toLowerCase());
      return res.json({ mode: "groups", period: p, labels: [a, b], ...C.compare(of(a), of(b)) });
    }
    const A = C.resolvePeriod({ from: q.aFrom, to: q.aTo }, today());
    const B = C.resolvePeriod({ from: q.bFrom, to: q.bTo }, today());
    if (A.error || B.error) return res.status(400).json(fail("BAD_PERIOD", A.error || B.error));
    res.json({ mode: "periods", labels: [A.label, B.label], ...C.compare(eventsOf(uid, A.from, A.to), eventsOf(uid, B.from, B.to)) });
  });

  app.get("/api/ins81/repeated", requireUser(), readLim, (req, res) => {
    const t = today();
    res.json({ from: C.addDays(t, -89), to: t, items: C.repeatedTopics(eventsOf(req.user.id, C.addDays(t, -89), t)), explain: C.EXPLAIN.repeated });
  });

  app.get("/api/ins81/dna", requireUser(), readLim, (req, res) => {
    const g = String(req.query.group ?? "").slice(0, 60);
    const now = Date.now();
    const after = dnaFor(db, req.user.id, g, now);
    const before = dnaFor(db, req.user.id, g, now - 30 * C.DAY);
    res.json({ group: g, dna: after, changes: C.dnaChanges(before, after), groups: listGroups(db, req.user.id) });
  });

  app.get("/api/ins81/coverage", requireUser(), readLim, (req, res) => {
    const t = today();
    const sy = C.scoutYearOf(t);
    const held = eventsOf(req.user.id, sy.from, t);
    res.json({ year: sy, rows: coverageRows(req.user.id, sy, held), values: C.summarize(held).values, explain: "יעדים מוגדרים בעמוד \"כיסוי\". בוצעו = פעולות בשנת הצופים עד היום; משובצים = ביומן מעכשיו עד סוף השנה." });
  });

  app.get("/api/ins81/export.csv", requireUser(), limiter(60_000, 20), (req, res) => {
    const p = period(req, res);
    if (!p) return;
    const csv = C.eventsCsv(collectEvents81(db, req.user.id, p.from, p.to));
    audit(db, req.user.username, "ins81.export", { from: p.from, to: p.to });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="insights-${p.from}-${p.to}.csv"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(csv);
  });

  // ── יעדים חינוכיים ──
  const goalOut = (g, yearEv) => ({ id: g.id, title: g.title, value: g.value, target: g.target, manualDone: g.manual_done, due: g.due, archived: !!g.archived, createdAt: g.created_at, ...C.goalProgress(g, yearEv) });
  const ownGoal = (req, res) => {
    const g = db.prepare("SELECT * FROM ins81_goals WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.user.id);
    if (!g) res.status(404).json(fail("NOT_FOUND", "היעד לא נמצא"));
    return g;
  };
  app.get("/api/ins81/goals", requireUser(), readLim, (req, res) => {
    const t = today();
    const sy = C.scoutYearOf(t);
    const yearEv = eventsOf(req.user.id, sy.from, t);
    const rows = db.prepare("SELECT * FROM ins81_goals WHERE user_id = ? ORDER BY archived, id").all(req.user.id);
    res.json({ year: sy, goals: rows.map((g) => goalOut(g, yearEv)), explain: C.EXPLAIN.goals });
  });
  app.post("/api/ins81/goals", requireUser(), writeLim, (req, res) => {
    const v = goalBody.parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM ins81_goals WHERE user_id = ? AND archived = 0").get(req.user.id).c >= 30) return res.status(409).json(fail("TOO_MANY", "אפשר עד 30 יעדים פעילים"));
    const at = nowIso();
    const r = db.prepare("INSERT INTO ins81_goals (user_id, title, value, target, due, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(req.user.id, v.title, v.value ?? "", v.target, v.due ?? null, at, at);
    clearInsightsCache(req.user.id);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  app.put("/api/ins81/goals/:id", requireUser(), writeLim, (req, res) => {
    const g = ownGoal(req, res);
    if (!g) return;
    const v = goalBody.extend({ archived: z.boolean().optional() }).parse(req.body ?? {});
    db.prepare("UPDATE ins81_goals SET title = ?, value = ?, target = ?, due = ?, archived = ?, updated_at = ? WHERE id = ?").run(v.title, v.value ?? "", v.target, v.due ?? null, v.archived ? 1 : 0, nowIso(), g.id);
    clearInsightsCache(req.user.id);
    res.json({ ok: true });
  });
  app.post("/api/ins81/goals/:id/progress", requireUser(), writeLim, (req, res) => {
    const g = ownGoal(req, res);
    if (!g) return;
    const { delta } = z.object({ delta: z.number().int().min(-50).max(50) }).strict().parse(req.body ?? {});
    if (g.value) return res.status(409).json(fail("AUTO_GOAL", "היעד הזה נספר אוטומטית מהפעולות"));
    const done = Math.max(0, Math.min(1000, g.manual_done + delta));
    db.prepare("UPDATE ins81_goals SET manual_done = ?, updated_at = ? WHERE id = ?").run(done, nowIso(), g.id);
    clearInsightsCache(req.user.id);
    res.json({ manualDone: done });
  });
  app.delete("/api/ins81/goals/:id", requireUser(), writeLim, (req, res) => {
    const g = ownGoal(req, res);
    if (!g) return;
    db.prepare("DELETE FROM ins81_goals WHERE id = ?").run(g.id);
    clearInsightsCache(req.user.id);
    res.json({ ok: true });
  });

  // ── דוח חודשי לרכז ──
  const monthEvents = (uid, month) => {
    const from = `${month}-01`;
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    return collectEvents81(db, uid, from, `${month}-${String(last).padStart(2, "0")}`);
  };
  const reportOut = (r) => ({ id: r.id, scope: r.scope, month: r.month, label: C.monthLabel(r.month), body: r.body, status: r.status, approvedAt: r.approved_at, updatedAt: r.updated_at });
  const ownReport = (req, res) => {
    const r = db.prepare("SELECT * FROM ins81_reports WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.user.id);
    if (!r) res.status(404).json(fail("NOT_FOUND", "הדוח לא נמצא"));
    return r;
  };
  app.get("/api/ins81/reports", requireUser(), readLim, (req, res) => {
    res.json({ reports: db.prepare("SELECT * FROM ins81_reports WHERE user_id = ? ORDER BY month DESC, scope LIMIT 36").all(req.user.id).map(reportOut), canTribe: req.user.role === "ADMIN" });
  });
  app.post("/api/ins81/reports/draft", requireUser(), writeLim, (req, res) => {
    const v = draftBody.parse(req.body ?? {});
    if (v.month > today().slice(0, 7)) return res.status(400).json(fail("FUTURE_MONTH", "אי אפשר לדווח על חודש שעוד לא התחיל"));
    let body;
    if (v.scope === "tribe") {
      if (req.user.role !== "ADMIN") return res.status(403).json(fail("FORBIDDEN", "דוח שבטי זמין רק לאדמין"));
      const users = db.prepare("SELECT id FROM users").all().map((u) => u.id);
      const all = [];
      let guides = 0;
      for (const id of users) {
        const ev = monthEvents(id, v.month);
        if (ev.length) {
          guides += 1;
          all.push(...ev);
        }
      }
      if (guides < C.MIN_GUIDES) return res.status(409).json(fail("TOO_FEW", `דוח שבטי נבנה רק כשיש לפחות ${C.MIN_GUIDES} מדריכים פעילים בחודש`));
      body = C.monthlyReportText({ month: v.month, scope: "tribe", s: C.summarize(all), guides });
    } else {
      const ev = monthEvents(req.user.id, v.month);
      body = C.monthlyReportText({ month: v.month, scope: "personal", s: C.summarize(ev), insights: ev.length >= C.LOW_DATA ? C.repeatedTopics(ev).slice(0, 1).map((r) => ({ text: `"${r.label}" חזר ${r.n} פעמים החודש` })) : [] });
    }
    const ex = db.prepare("SELECT * FROM ins81_reports WHERE user_id = ? AND scope = ? AND month = ?").get(req.user.id, v.scope, v.month);
    const at = nowIso();
    if (ex?.status === "approved") return res.status(409).json(fail("APPROVED", "הדוח לחודש הזה כבר אושר. פתחו אותו מחדש כדי לערוך."));
    if (ex) db.prepare("UPDATE ins81_reports SET body = ?, updated_at = ? WHERE id = ?").run(body, at, ex.id);
    else db.prepare("INSERT INTO ins81_reports (user_id, scope, month, body, created_at, updated_at) VALUES (?,?,?,?,?,?)").run(req.user.id, v.scope, v.month, body, at, at);
    res.status(ex ? 200 : 201).json(reportOut(db.prepare("SELECT * FROM ins81_reports WHERE user_id = ? AND scope = ? AND month = ?").get(req.user.id, v.scope, v.month)));
  });
  app.put("/api/ins81/reports/:id", requireUser(), writeLim, (req, res) => {
    const r = ownReport(req, res);
    if (!r) return;
    if (r.status === "approved") return res.status(409).json(fail("APPROVED", "דוח שאושר לא נערך. פתחו אותו מחדש קודם."));
    const v = reportEdit.parse(req.body ?? {});
    db.prepare("UPDATE ins81_reports SET body = ?, updated_at = ? WHERE id = ?").run(v.body, nowIso(), r.id);
    res.json({ ...reportOut({ ...r, body: v.body }), issues: C.scanReport(v.body, attendanceNames(db, req.user.id)) });
  });
  app.post("/api/ins81/reports/:id/approve", requireUser(), writeLim, (req, res) => {
    const r = ownReport(req, res);
    if (!r) return;
    const v = approveBody.parse(req.body ?? {});
    const issues = C.scanReport(r.body, attendanceNames(db, req.user.id));
    const names = issues.some((i) => i.includes("שמות"));
    if (names) return res.status(422).json(fail("HAS_NAMES", "בדוח יש שמות של חניכים. מחקו אותם לפני אישור.", { issues }));
    if (issues.length && !v.confirm) return res.status(422).json(fail("NEEDS_CONFIRM", "בדוח יש פרטי קשר. אשרו שזה בכוונה.", { issues }));
    const at = nowIso();
    db.prepare("UPDATE ins81_reports SET status = 'approved', approved_at = ?, updated_at = ? WHERE id = ?").run(at, at, r.id);
    audit(db, req.user.username, "ins81.report.approve", { id: r.id, scope: r.scope, month: r.month });
    res.json(reportOut({ ...r, status: "approved", approved_at: at, updated_at: at }));
  });
  app.post("/api/ins81/reports/:id/reopen", requireUser(), writeLim, (req, res) => {
    const r = ownReport(req, res);
    if (!r) return;
    db.prepare("UPDATE ins81_reports SET status = 'draft', approved_at = NULL, updated_at = ? WHERE id = ?").run(nowIso(), r.id);
    res.json({ ok: true });
  });
  app.delete("/api/ins81/reports/:id", requireUser(), writeLim, (req, res) => {
    const r = ownReport(req, res);
    if (!r) return;
    db.prepare("DELETE FROM ins81_reports WHERE id = ?").run(r.id);
    res.json({ ok: true });
  });

  // ── סיכום סוף שנה להדפסה ──
  app.get("/api/ins81/year", requireUser(), readLim, (req, res) => {
    const t = today();
    const y = Number(req.query.year);
    const sy = Number.isInteger(y) && y >= 2020 && y <= 2100 ? C.scoutYearOf(`${y}-10-01`) : C.scoutYearOf(t);
    const to = sy.to < t ? sy.to : t;
    const ev = eventsOf(req.user.id, sy.from, to);
    const wrapped = buildWrapped(db, req.user.id, { year: Number(sy.from.slice(0, 4)), from: sy.from, to: sy.to }, t);
    const goals = db.prepare("SELECT * FROM ins81_goals WHERE user_id = ? AND archived = 0 ORDER BY id").all(req.user.id).map((g) => goalOut(g, ev));
    res.json({
      year: sy,
      asOf: to,
      summary: C.summarize(ev),
      trend: C.trend(ev, sy.from, to),
      coverage: coverageRows(req.user.id, sy, ev),
      goals,
      engagement: C.engagementIndex(attendanceNumbers(db, req.user.id), sy.from, to),
      highlights: wrapped.highlights,
      bestWeekday: wrapped.bestWeekday,
      bestMonth: wrapped.bestMonth,
      bestStreakWeeks: wrapped.bestStreakWeeks,
      lowData: ev.length < C.LOW_DATA,
    });
  });
}

const norm = (s) => String(s ?? "").replace(/[֑-ׇ]/g, "").replace(/["'״׳`]/g, "").replace(/\s+/g, " ").trim();
const addOne = (d) => C.addDays(d, 1);
