// שלב 93: נתיבי אמינות ותפעול. מוכנות, בדיקה עמוקה, שגיאות לקוח מקובצות, בדיקת מיגרציה ובדיקת תקינות יומית.
import { audit } from "./db.js";
import { persistState, persistHealthy } from "./persist.js";
import { securityAlert } from "./security.js";
import { buildId, closeStreams, deepHealth, diskWarnings, groupClientErrors, lastIntegrity, migrationCheck, recordMigration, runIntegrity } from "./ops93.js";

export function registerOps93Routes(app, { db, dbFile, requireAdmin, limiter, mailer, timers = false }) {
  recordMigration(db);
  app.locals.closing = false;
  app.locals.closeStreams = closeStreams;
  const persistView = () => (persistState.configured ? (persistState.blocked ? "blocked" : persistHealthy() ? "ok" : "stuck") : "off");

  // מוכנות: Render וניטור חיצוני מפנים תנועה רק כשהתשובה 200. בכיבוי מסודר היא 503, והבקשות עוברות למופע החדש
  app.get("/api/ready", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (app.locals.closing) return res.status(503).json({ ready: false, reason: "closing", build: buildId() });
    try {
      db.prepare("SELECT 1").get();
      res.json({ ready: true, build: buildId() });
    } catch {
      res.status(503).json({ ready: false, reason: "db", build: buildId() });
    }
  });

  app.get("/api/admin/ops93", requireAdmin(), (req, res) => {
    const health = deepHealth(db, dbFile, { persist: persistView() });
    res.set("Cache-Control", "no-store").json({
      health,
      integrity: lastIntegrity(db),
      migrations: recordMigration(db),
      errors: groupClientErrors(db),
      uptimeSec: Math.round(process.uptime()),
      logJson: process.env.LOG_JSON === "1",
    });
  });
  app.post("/api/admin/ops93/integrity", requireAdmin(), limiter(60 * 60_000, 6), (req, res) => {
    const r = runIntegrity(db);
    audit(db, req.user.username, "ops93.integrity", { ok: r.ok });
    res.json(r);
  });
  app.post("/api/admin/ops93/migration-check", requireAdmin(), limiter(60 * 60_000, 4), (req, res) => {
    const r = migrationCheck(db, dbFile);
    audit(db, req.user.username, "ops93.migrationCheck", { ok: r.ok });
    res.json(r);
  });

  if (!timers) return;
  // פעם ביום: בדיקת תקינות מלאה של המסד, ואזהרת דיסק. כשל נשלח כהתראה לאדמין (מייל ופעמון)
  const tick = () => {
    try {
      const last = lastIntegrity(db);
      if (!last || Date.now() - Date.parse(last.at) > 23 * 3600_000) {
        const r = runIntegrity(db);
        if (!r.ok) securityAlert(db, mailer, `בדיקת התקינות היומית של מסד הנתונים נכשלה: ${r.result}. הורידו גיבוי ופנו לאחזור לפני כל שינוי.`);
      }
      const h = deepHealth(db, dbFile);
      for (const w of h.checks.disk?.warnings ?? []) securityAlert(db, mailer, w);
    } catch {
      /* לא קריטי */
    }
  };
  setTimeout(tick, 5 * 60_000).unref();
  setInterval(tick, 6 * 3600_000).unref();
  void diskWarnings;
}
