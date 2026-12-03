// שלב 88: ביצועים. מדידה חיה לכל נתיב (p50/p95 של 200 הבקשות האחרונות), מטמון, עבודות כבדות, חיבורי SSE,
// זיכרון וזמן הפעלה, לאדמין בלבד. וגם: ניקוי רקע של יומנים ישנים וכיווץ בשעות שקטות.
import { privacySweep } from "./routes-p92.js";
import { sweepExtTokens, sweepShares } from "./sec91-sweep.js";
import { sec91Settings } from "./routes-sec91.js";
import { cleanupLogs, createRouteStats, heavyJobs, memoStats, quietVacuum, RESPONSE_BUDGET, sse } from "./perf88-core.js";

export function perfMiddleware(app) {
  const stats = app.locals.p88 ?? (app.locals.p88 = createRouteStats());
  return (req, res, next) => {
    if (!req.path.startsWith("/api/")) return next();
    const t = performance.now();
    res.on("finish", () => {
      const route = req.route?.path ? `${req.method} ${req.baseUrl || ""}${req.route.path}` : null;
      if (!route) return;
      const bytes = Number(res.getHeader("content-length") || 0);
      stats.record(route, performance.now() - t, bytes);
      if (bytes > RESPONSE_BUDGET && !/export|backup|docx|pdf|zip|csv/.test(route)) stats.oversize(route, bytes);
    });
    next();
  };
}

export function registerP88Routes(app, { db, requireAdmin, timers = true }) {
  const state = {};
  app.get("/api/admin/perf", requireAdmin(), (req, res) => {
    const m = process.memoryUsage();
    res.set("Cache-Control", "no-store");
    res.json({
      startupMs: app.locals.startupMs ?? null,
      startupPhases: app.locals.startupPhases ?? null,
      uptimeSec: Math.round(process.uptime()),
      memoryMB: { rss: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576) },
      cache: { ...memoStats, statements: db.__stmtCache?.size ?? 0 },
      heavy: heavyJobs.stats(),
      sse: sse.total(),
      db: {
        pages: db.prepare("PRAGMA page_count").get().page_count,
        free: db.prepare("PRAGMA freelist_count").get().freelist_count,
        autoVacuum: db.prepare("PRAGMA auto_vacuum").get().auto_vacuum,
        journal: db.prepare("PRAGMA journal_mode").get().journal_mode,
      },
      ...app.locals.p88.snapshot(),
    });
  });
  if (!timers) return;
  const tick = () => {
    try {
      cleanupLogs(db);
      // שלב 91: תפוגה מחייבת לקישורי שיתוף, וניקוי אסימוני תוסף ישנים
      sweepShares(db, sec91Settings(db).shareMaxDays);
      sweepExtTokens(db);
      privacySweep(db); // שלב 92: קיצור IP, מחיקות שהזמן שלהן עבר, טיוטות זנוחות
      quietVacuum(db, Date.now(), state);
    } catch {
      /* לא קריטי */
    }
  };
  const t = setInterval(tick, 60 * 60_000);
  t.unref();
}
