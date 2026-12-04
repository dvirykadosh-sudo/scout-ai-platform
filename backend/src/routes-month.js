// שלב 142: נקודות קצה לתכנון חודש אוטומטי. התכנון עצמו לא שומר כלום. השיבוץ ביומן נעשה בנתיב נפרד אחרי שהמדריך אישר או החליף פעולות.
import { z } from "zod";
import { audit } from "./db.js";
import { daysBetween, isDate } from "./cal76-core.js";
import { israelToday } from "./organizer.js";
import { GRADES } from "./shared/constants.js";
import { EVERY_DAYS, scheduleSeries } from "./kits.js";
import { MAX_AVOID, MAX_VARIANT, MAX_WEEKS, MIN_WEEKS, planMonth, resolveActivities } from "./month-plan.js";

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_AHEAD_DAYS = 730;

const startDate = z.string().refine(isDate, "תאריך לא תקין");
const everyDays = z
  .number()
  .int()
  .refine((n) => EVERY_DAYS.includes(n), "אפשר מפגש אחת לשבוע (7) או אחת לשבועיים (14)")
  .default(7);

const planSchema = z
  .object({
    grade: z.enum(GRADES, { message: "בחרו כיתה מהרשימה" }),
    startDate,
    weeks: z.number().int().min(MIN_WEEKS, `לפחות ${MIN_WEEKS} מפגשים`).max(MAX_WEEKS, `עד ${MAX_WEEKS} מפגשים`).default(4),
    everyDays,
    variant: z.number().int().min(0).max(MAX_VARIANT).default(0),
    // פעולות שכבר הוצגו ב"תכנון אחר" קודם: התוכנית החדשה נמנעת מהן
    avoid: z.array(z.number().int().positive()).max(MAX_AVOID).default([]),
  })
  .strict();

const scheduleSchema = z
  .object({
    activityIds: z.array(z.number().int().positive()).min(MIN_WEEKS, `לפחות ${MIN_WEEKS} פעולות`).max(MAX_WEEKS, `עד ${MAX_WEEKS} פעולות`),
    startDate,
    everyDays,
    time: z.union([z.string().regex(timeRe, "שעה לא תקינה"), z.literal("")]).default(""),
    groupLabel: z.string().trim().max(60).default(""),
    preview: z.boolean().default(false),
  })
  .strict();

export function registerMonthRoutes(app, { db, limiter, fail, requireUser }) {
  /** תאריך ההתחלה: היום או בעתיד, עד שנתיים קדימה. מחזיר הודעת שגיאה או null. */
  const dateProblem = (d) => {
    const today = israelToday();
    if (d < today) return "תאריך ההתחלה כבר עבר. בחרו את היום או תאריך בעתיד.";
    if (daysBetween(today, d) > MAX_AHEAD_DAYS) return "אפשר לתכנן עד שנתיים קדימה";
    return null;
  };

  // בניית תוכנית. לא שומרת כלום. בלי התחברות אי אפשר: התוכנית תלויה ביומן ובפעולות של המדריך
  app.post("/api/plan/month", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const v = planSchema.parse(req.body ?? {});
    const bad = dateProblem(v.startDate);
    if (bad) return res.status(400).json(fail("VALIDATION", bad));
    const plan = planMonth(db, req.user, v);
    if (plan.slots.length < 2) return res.status(409).json(fail("NOT_ENOUGH", "אין במאגר מספיק פעולות לכיתה הזו. נסו כיתה אחרת או פחות מפגשים."));
    res.json(plan);
  });

  // שיבוץ הפעולות שנבחרו (אחרי החלפות) ביומן, מפגש אחד לכל פעולה. preview=true מציג בלי לשמור
  app.post("/api/plan/month/schedule", requireUser(), limiter(15 * 60_000, 40), (req, res) => {
    const v = scheduleSchema.parse(req.body ?? {});
    const bad = dateProblem(v.startDate);
    if (bad) return res.status(400).json(fail("VALIDATION", bad));
    if (new Set(v.activityIds).size !== v.activityIds.length) return res.status(400).json(fail("VALIDATION", "אותה פעולה מופיעה פעמיים. החליפו אחת מהן."));
    const { items, missing } = resolveActivities(db, v.activityIds);
    if (missing.length) return res.status(400).json(fail("VALIDATION", "אחת הפעולות כבר לא במאגר. בנו את התוכנית מחדש."));
    const out = scheduleSeries(db, req.user, { label: "תכנון חודש", items }, v);
    if (!v.preview) audit(db, req.user.username, "plan.month", { startDate: v.startDate, everyDays: v.everyDays, count: items.length, created: out.created });
    res.status(v.preview ? 200 : 201).json(out);
  });
}
