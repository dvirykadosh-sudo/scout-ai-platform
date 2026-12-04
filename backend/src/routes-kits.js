// שלב 141: נקודות קצה לערכות מוכנות. רשימה ופירוט פתוחים לכולם, שמירה כאוסף ושיבוץ ביומן למחוברים בלבד.
import { z } from "zod";
import { audit } from "./db.js";
import { daysBetween, isDate } from "./cal76-core.js";
import { israelToday } from "./organizer.js";
import { EVERY_DAYS, loadKit, loadKits, saveKitAsCollection, scheduleKit } from "./kits.js";

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
/** תאריך ההתחלה: היום או בעתיד, עד שנתיים קדימה */
const MAX_AHEAD_DAYS = 730;

const scheduleSchema = z
  .object({
    startDate: z.string().refine(isDate, "תאריך לא תקין"),
    everyDays: z
      .number()
      .int()
      .refine((n) => EVERY_DAYS.includes(n), "אפשר מפגש אחת לשבוע (7) או אחת לשבועיים (14)")
      .default(7),
    time: z.union([z.string().regex(timeRe, "שעה לא תקינה"), z.literal("")]).default(""),
    groupLabel: z.string().trim().max(60).default(""),
    preview: z.boolean().default(false),
  })
  .strict();

export function registerKitRoutes(app, { db, limiter, fail, requireUser }) {
  const notFound = (res) => res.status(404).json(fail("NOT_FOUND", "הערכה לא נמצאה"));

  // רשימת הערכות, עם סינון אופציונלי לפי כיתה: /api/kits?grade=ז'
  app.get("/api/kits", (req, res) => {
    const grade = typeof req.query.grade === "string" ? req.query.grade.trim().slice(0, 4) : "";
    res.json({ items: loadKits(db, { grade }) });
  });

  app.get("/api/kits/:slug", (req, res) => {
    const kit = loadKit(db, String(req.params.slug));
    if (!kit) return notFound(res);
    res.json(kit);
  });

  // שמירה כאוסף אישי חדש
  app.post("/api/kits/:slug/collection", requireUser(), limiter(15 * 60_000, 30), (req, res) => {
    const kit = loadKit(db, String(req.params.slug));
    if (!kit) return notFound(res);
    const saved = saveKitAsCollection(db, req.user.id, kit);
    if (saved.error) return res.status(409).json(fail("LIMIT", "אפשר עד 50 אוספים. מחקו אוסף שאינו בשימוש ונסו שוב."));
    audit(db, req.user.username, "kit.collection", { slug: kit.slug, id: saved.id });
    res.status(201).json(saved);
  });

  // שיבוץ ביומן: מפגש לכל פעולה, אחת לשבוע או אחת לשבועיים. preview=true מציג את התאריכים בלי לשמור
  app.post("/api/kits/:slug/schedule", requireUser(), limiter(15 * 60_000, 40), (req, res) => {
    const kit = loadKit(db, String(req.params.slug));
    if (!kit) return notFound(res);
    if (kit.pocket) return res.status(400).json(fail("POCKET", "זו ערכת כיס של משחקים קצרים. אפשר לשמור אותה כאוסף, ולא לשבץ אותה כמפגשים שבועיים."));
    const v = scheduleSchema.parse(req.body ?? {});
    const today = israelToday();
    if (v.startDate < today) return res.status(400).json(fail("VALIDATION", "תאריך ההתחלה כבר עבר. בחרו את היום או תאריך בעתיד."));
    if (daysBetween(today, v.startDate) > MAX_AHEAD_DAYS) return res.status(400).json(fail("VALIDATION", "אפשר לשבץ עד שנתיים קדימה"));
    const out = scheduleKit(db, req.user, kit, v);
    if (!v.preview) audit(db, req.user.username, "kit.schedule", { slug: kit.slug, startDate: v.startDate, everyDays: v.everyDays, created: out.created });
    res.status(v.preview ? 200 : 201).json({ slug: kit.slug, title: kit.title, ...out });
  });
}
