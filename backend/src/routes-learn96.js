// שלב 96: נתיבי למידה ועזרה בהקשר.
import { z } from "zod";
import { LEARN96_SCHEMA, getState, helpfulSummary, recordHelpful, recordUnanswered, setState, topUnanswered } from "./learn96.js";

export function registerLearn96Routes(app, { db, limiter, fail, requireUser, requireAdmin }) {
  db.exec(LEARN96_SCHEMA);

  // "האם זה עזר?": פתוח גם בלי התחברות, בלי לשמור מי ענה
  app.post("/api/learn96/helpful", limiter(10 * 60_000, 20), (req, res) => {
    const b = z.object({ key: z.string().max(60), helpful: z.boolean(), note: z.string().max(400).optional() }).safeParse(req.body);
    if (!b.success) return res.status(400).json(fail("VALIDATION", "נתוני משוב לא תקינים"));
    try {
      recordHelpful(db, b.data);
    } catch {
      return res.status(400).json(fail("VALIDATION", "מפתח עמוד לא תקין"));
    }
    res.status(201).json({ ok: true });
  });

  // חיפוש בעזרה בלי תוצאה: נרשם כדי שנדע מה חסר
  app.post("/api/learn96/unanswered", limiter(60 * 60_000, 20), (req, res) => {
    const b = z.object({ q: z.string().max(200) }).safeParse(req.body);
    if (!b.success) return res.status(400).json(fail("VALIDATION", "שאילתה לא תקינה"));
    res.status(202).json({ recorded: recordUnanswered(db, b.data.q) });
  });

  app.get("/api/learn96/state", requireUser(), (req, res) => res.set("Cache-Control", "no-store").json(getState(db, req.user.id)));
  app.put("/api/learn96/state", requireUser(), limiter(60_000, 30), (req, res) => {
    const b = z.object({ key: z.string().max(30), value: z.string().max(10) }).safeParse(req.body);
    if (!b.success) return res.status(400).json(fail("VALIDATION", "נתונים לא תקינים"));
    try {
      setState(db, req.user.id, b.data.key, b.data.value);
    } catch {
      return res.status(400).json(fail("VALIDATION", "מפתח או ערך לא תקינים"));
    }
    res.json(getState(db, req.user.id));
  });

  app.get("/api/admin/learn96", requireAdmin(), (req, res) => res.set("Cache-Control", "no-store").json({ helpful: helpfulSummary(db), unanswered: topUnanswered(db) }));
}
