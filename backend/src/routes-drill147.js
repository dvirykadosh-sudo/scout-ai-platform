// שלב 147: כרטיס "מצב הנתונים" ותרגיל השחזור, לאדמין. הלוגיקה ב-drill147.js וב-data-status147.js.
import { z } from "zod";
import { dataStatusFor } from "./data-status147.js";
import { DRILL_SOURCES, runDrill } from "./drill147.js";
import { persistState } from "./persist.js";
import { startedAt } from "./routes-system.js";

export function registerDrillRoutes(app, { db, dbFile, config, requireAdmin, limiter, audit, fail }) {
  const status = () => dataStatusFor(db, dbFile, { isProd: config.isProd, startedAtMs: startedAt.getTime() });

  app.get("/api/admin/data-status", requireAdmin(), (req, res) => {
    res.set("Cache-Control", "no-store").json(status());
  });

  // תרגיל עכשיו. אין מה לשבור: הוא עובד על עותק זמני ולא נוגע במסד החי. שתי לחיצות במקביל מקבלות את אותה ריצה.
  app.post("/api/admin/data-status/drill", requireAdmin(), limiter(10 * 60_000, 6), async (req, res) => {
    const { source } = z.object({ source: z.enum(DRILL_SOURCES).default("auto") }).parse(req.body ?? {});
    if (source === "github" && !persistState.configured) return res.status(400).json(fail("NOT_CONFIGURED", "השמירה ב-GitHub לא מוגדרת"));
    const result = await runDrill(db, dbFile, { source });
    audit(db, req.user.username, "drill.run", { source: result.source, level: result.level });
    res.set("Cache-Control", "no-store").json({ result, status: status() });
  });
}
