// שלב 76: תזכורת וואטסאפ 24 שעות לפני פעולה, לפי הגדרה אישית של המדריך (cal_prefs.wa24).
// יוצר משימות בתור הקיים של מנוע הוואטסאפ (עם מפתח כפילות), ולכן הרצה חוזרת בטוחה. השליחה עצמה עוברת ב-queue.js כרגיל,
// כולל הסרה מהרשימה, תקרות ושעות שקט.
import { enqueue } from "./wa/queue.js";
import * as repo from "./wa/repo.js";
import { hebrewDate, ilParts, ilToUtc } from "./wa/il-time.js";

const H = 3_600_000;

/**
 * @returns כמה משימות נוצרו.
 * אירוע שנוצר פחות מ-24 שעות לפני תחילתו לא מקבל תזכורת (המדריך הרגע שיבץ אותו), ומדריך שכבר מכוסה בכלל "לפני פעולה" של האדמין (20 עד 28 שעות) לא מקבל כפילות.
 */
export function runDay24(db, settings, nowMs = Date.now()) {
  const covered = repo.listRules(db).some((r) => r.enabled && r.kind === "before_activity" && r.config.hoursBefore >= 20 && r.config.hoursBefore <= 28);
  if (covered) return 0;
  const today = ilParts(nowMs).date;
  const users = db.prepare("SELECT user_id FROM cal_prefs WHERE wa24 = 1").all().map((r) => r.user_id);
  let created = 0;
  for (const userId of users) {
    const contacts = repo.contactsByUser(db, userId);
    if (!contacts.length) continue;
    const rows = db
      .prepare(
        `SELECT s.id, s.date, s.time, s.group_label, s.room, s.created_at, COALESCE(a.title, s.title) AS title
           FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id
          WHERE s.time IS NOT NULL AND s.time <> '' AND s.date >= ? AND s.date <= date(?, '+3 day')
            AND (s.user_id = ? OR s.id IN (SELECT schedule_id FROM schedule_guides WHERE user_id = ? AND status <> 'no'))
          ORDER BY s.date, s.time LIMIT 30`,
      )
      .all(today, today, userId, userId);
    for (const s of rows) {
      const start = ilToUtc(s.date, s.time);
      if (!(start > nowMs && start - nowMs <= 24 * H)) continue;
      if (Date.parse(s.created_at) > start - 24 * H) continue;
      const day = s.date === today ? "היום" : `ב${hebrewDate(s.date)}`;
      const body = `תזכורת: ${day} ב-${s.time} — ${s.title || "פעולה"}${s.group_label ? ` (${s.group_label})` : ""}.${s.room ? ` מקום: ${s.room}.` : ""} בהצלחה!`;
      for (const contact of contacts) {
        const out = enqueue(db, settings, { contact, body, runAtMs: nowMs, source: "reminder", eventKey: `cal24:${s.id}`, eventTitle: s.title || "", dedupeKey: `cal24:${s.id}:${contact.id}`, priority: 4 });
        if (out.ok) created++;
      }
    }
  }
  return created;
}
