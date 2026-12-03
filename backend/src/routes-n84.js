// שלב 84: "מעוז חכם בלי תשלום".
//  /api/n84/feedback, /api/n84/proofread   ציבורי (במגבלת קצב): אגודל לתשובה, ותיקון ניסוח בעברית בפעולה אחת (מקומי, בלי AI).
//  /api/admin/n84/...                       אדמין: מצב הספקים ושימוש, מדד הדיוק, פערים ותשובות השבט, מטמון והגדרות.
// השאלה עצמה עוברת דרך /api/lux/eagle/ask (routes-lux.js), שמשתמש בצינור של n84-smart.js.
import crypto from "node:crypto";
import { z } from "zod";
import { audit } from "./db.js";
import { israelToday } from "./organizer.js";
import { getSet, putSet } from "./ops.js";
import { runGolden } from "./n84-eval.js";
import { GOLDEN } from "./n84-golden.js";
import * as N from "./n84-core.js";

const parse = (s, fb) => {
  try {
    return JSON.parse(s) ?? fb;
  } catch {
    return fb;
  }
};
const linkZ = z.object({ label: z.string().trim().min(1).max(60), href: z.string().trim().regex(/^\/(?!\/)[\w\-./?=&#%+]*$/, "רק קישור פנימי באתר") }).strict();

export function registerN84Routes(app, { db, limiter, fail, requireAdmin, optionalAuth }) {
  const smart = () => app.locals.n84Smart;
  const eagle = () => app.locals.luxEagle;
  const nf = (res, m = "לא נמצא") => res.status(404).json(fail("NOT_FOUND", m));
  const day = () => israelToday(); // אותו יום ישראלי שבו נרשם השימוש (n84-smart), כדי שהמסך לא יתאפס בין חצות ישראל לחצות UTC

  // ───────────── ציבורי ─────────────
  app.post("/api/n84/feedback", limiter(60_000, 30), (req, res) => {
    const v = z
      .object({ q: z.string().trim().min(2).max(400), topic: z.string().max(40).optional(), source: z.enum(["local", "ai"]).optional(), vote: z.union([z.literal(1), z.literal(-1)]) })
      .strict()
      .parse(req.body ?? {});
    const u = optionalAuth(req);
    // אורח: טביעה יומית מגובבת (לא נשמרים כתובת או דפדפן), כדי שלא יוכל להצביע שוב ושוב על אותה שאלה
    const voter = u ? `u${u.id}` : `g${crypto.createHash("sha256").update(`${req.ip}|${req.get("user-agent") ?? ""}|${day()}`).digest("hex").slice(0, 16)}`;
    const r = smart().feedback({ ...v, voter });
    if (!r.ok) return res.status(400).json(fail("BAD_REQUEST", "השאלה קצרה מדי"));
    res.json(r);
  });
  app.post("/api/n84/proofread", limiter(60_000, 20), (req, res) => {
    const { text } = z.object({ text: z.string().max(5000) }).strict().parse(req.body ?? {});
    if (text.trim().length < 2) return res.status(400).json(fail("BAD_REQUEST", "אין מה לתקן"));
    res.json(N.proofread(text));
  });

  // ───────────── אדמין ─────────────
  app.get("/api/admin/n84/overview", requireAdmin(), limiter(60_000, 60), (_req, res) => {
    res.set("Cache-Control", "no-store");
    const providers = eagle().router.status();
    const today = day();
    const totals = db.prepare("SELECT COALESCE(SUM(local),0) AS local, COALESCE(SUM(cache),0) AS cache, COALESCE(SUM(ai),0) AS ai FROM n84_usage WHERE day = ?").get(today);
    const week = db.prepare("SELECT day, SUM(local) AS local, SUM(cache) AS cache, SUM(ai) AS ai FROM n84_usage WHERE day >= ? GROUP BY day ORDER BY day").all(new Date(new Date(`${israelToday()}T12:00:00Z`).getTime() - 6 * 86_400_000).toISOString().slice(0, 10));
    const users = db
      .prepare("SELECT n.user_id, n.local, n.cache, n.ai, COALESCE(u.display_name, u.username) AS name FROM n84_usage n LEFT JOIN users u ON u.id = n.user_id WHERE n.day = ? ORDER BY n.ai DESC, n.local DESC LIMIT 20")
      .all(today)
      .map((r) => ({ userId: r.user_id, name: r.user_id ? (r.name ?? "משתמש שנמחק") : "אורחים", local: r.local, cache: r.cache, ai: r.ai, aiLeft: r.user_id ? eagle().aiLeft(r.user_id) : null }));
    const cache = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(hits),0) AS hits FROM n84_cache").get();
    const fb = db.prepare("SELECT COALESCE(SUM(vote > 0),0) AS up, COALESCE(SUM(vote < 0),0) AS down FROM n84_feedback WHERE created_at >= ?").get(new Date(Date.now() - 30 * 86_400_000).toISOString());
    const worst = db.prepare("SELECT q, SUM(vote < 0) AS down, SUM(vote > 0) AS up FROM n84_feedback GROUP BY key HAVING down > up ORDER BY down DESC LIMIT 10").all();
    res.json({
      providers,
      nearCap: N.nearCap(providers, {}, Number(getSet(db, "n84.alertPct", "0.8")) || 0.8),
      usage: { today: totals, week, users },
      cache,
      feedback: { ...fb, worst },
      gaps: db.prepare("SELECT COUNT(*) AS c FROM eagle_unanswered").get().c,
      answers: db.prepare("SELECT COUNT(*) AS c FROM n84_answers WHERE active = 1").get().c,
      settings: { noAi: getSet(db, "n84.noAi", "0") === "1", alertPct: Number(getSet(db, "n84.alertPct", "0.8")) || 0.8, aiDaily: Number(process.env.EAGLE_AI_DAILY) || 20 },
      golden: GOLDEN.length,
      lastEval: parse(getSet(db, "n84.lastEval", "null"), null),
    });
  });
  app.post("/api/admin/n84/eval", requireAdmin(), limiter(10 * 60_000, 10), async (req, res) => {
    const r = await runGolden(smart());
    const summary = { at: new Date().toISOString(), accuracy: r.accuracy, ok: r.ok, total: r.total };
    putSet(db, "n84.lastEval", JSON.stringify(summary));
    audit(db, req.user.username, "n84.eval", summary);
    res.json(r);
  });

  // פערים: שאלות שמעוז לא ידע לענות עליהן, ושאלות שקיבלו 👎
  app.get("/api/admin/n84/gaps", requireAdmin(), limiter(60_000, 60), (_req, res) => {
    res.set("Cache-Control", "no-store");
    const items = db.prepare("SELECT id, key, q, count, first_at AS firstAt, last_at AS lastAt FROM eagle_unanswered ORDER BY count DESC, last_at DESC LIMIT 100").all();
    res.json({ items: items.map((x) => ({ id: x.id, q: x.q, count: x.count, lastAt: x.lastAt, fromFeedback: x.key.startsWith("n84:") })) });
  });
  app.delete("/api/admin/n84/gaps/:id", requireAdmin(), limiter(60_000, 60), (req, res) => {
    const r = db.prepare("DELETE FROM eagle_unanswered WHERE id = ?").run(Number(req.params.id));
    if (!r.changes) return nf(res);
    res.json({ ok: true });
  });
  const answerZ = z
    .object({ q: z.string().trim().min(3).max(200), answer: z.string().trim().min(5, "תשובה קצרה מדי").max(1500), links: z.array(linkZ).max(3).default([]), gapId: z.number().int().min(1).optional() })
    .strict();
  app.get("/api/admin/n84/answers", requireAdmin(), limiter(60_000, 60), (_req, res) => {
    res.json(db.prepare("SELECT id, q, answer, links_json, active, hits, created_by AS createdBy, updated_at AS updatedAt FROM n84_answers ORDER BY updated_at DESC LIMIT 200").all().map((r) => ({ ...r, links: parse(r.links_json, []), links_json: undefined, active: !!r.active })));
  });
  app.post("/api/admin/n84/answers", requireAdmin(), limiter(60_000, 30), (req, res) => {
    const v = answerZ.parse(req.body ?? {});
    const inj = N.injectionScan(v.answer);
    if (inj.flagged) return res.status(400).json(fail("BAD_ANSWER", "בתשובה יש ניסוח שנראה כמו הוראה למודל. כתבו תשובה רגילה למדריכים"));
    const r = smart().saveAnswer({ q: v.q, answer: v.answer, links: v.links, actor: req.user.username, gapId: v.gapId ?? null });
    if (r.error) return res.status(400).json(fail("BAD_REQUEST", r.error));
    res.status(201).json(r);
  });
  app.put("/api/admin/n84/answers/:id", requireAdmin(), limiter(60_000, 30), (req, res) => {
    const v = z.object({ answer: z.string().trim().min(5).max(1500).optional(), active: z.boolean().optional(), links: z.array(linkZ).max(3).optional() }).strict().parse(req.body ?? {});
    const row = db.prepare("SELECT * FROM n84_answers WHERE id = ?").get(Number(req.params.id));
    if (!row) return nf(res, "התשובה לא נמצאה");
    db.prepare("UPDATE n84_answers SET answer = ?, active = ?, links_json = ?, updated_at = ? WHERE id = ?").run(v.answer ?? row.answer, v.active === undefined ? row.active : v.active ? 1 : 0, v.links ? JSON.stringify(v.links) : row.links_json, new Date().toISOString(), row.id);
    audit(db, req.user.username, "n84.answer.update", { id: row.id });
    res.json({ ok: true });
  });
  app.delete("/api/admin/n84/answers/:id", requireAdmin(), limiter(60_000, 30), (req, res) => {
    const r = db.prepare("DELETE FROM n84_answers WHERE id = ?").run(Number(req.params.id));
    if (!r.changes) return nf(res, "התשובה לא נמצאה");
    audit(db, req.user.username, "n84.answer.delete", { id: Number(req.params.id) });
    res.json({ ok: true });
  });
  app.delete("/api/admin/n84/cache", requireAdmin(), limiter(60_000, 10), (req, res) => {
    const n = db.prepare("DELETE FROM n84_cache").run().changes;
    audit(db, req.user.username, "n84.cache.clear", { n });
    res.json({ removed: n });
  });
  app.put("/api/admin/n84/settings", requireAdmin(), limiter(60_000, 20), (req, res) => {
    const v = z.object({ noAi: z.boolean().optional(), alertPct: z.number().min(0.5).max(0.99).optional() }).strict().parse(req.body ?? {});
    if (v.noAi !== undefined) putSet(db, "n84.noAi", v.noAi ? "1" : "0");
    if (v.alertPct !== undefined) putSet(db, "n84.alertPct", String(v.alertPct));
    audit(db, req.user.username, "n84.settings", v);
    res.json({ ok: true });
  });
}
