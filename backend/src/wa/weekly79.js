// שלב 79 – "מה עושים השבוע": טיוטת הודעה להורים שנבנית מהיומן ומלוח השבט.
// הטיוטה היא טקסט לעריכה בלבד. שליחה דורשת אישור מפורש של האדמין, ושבוע אחד מקבל טיוטה אחת.
import { DAY_NAMES, ilParts } from "./il-time.js";
import { addDays } from "./site-data.js";
import * as repo79 from "./repo79.js";

const dm = (date) => `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}`;
const dayShort = (date) => `יום ${DAY_NAMES[ilParts(Date.parse(`${date}T12:00:00Z`)).weekday]}`;

/** תחילת השבוע (יום ראשון) שאליו שייכת הטיוטה: מיום חמישי והלאה זה השבוע הבא, אחרת השבוע הנוכחי. */
export function weekStartFor(nowMs = Date.now()) {
  const { date, weekday } = ilParts(nowMs);
  const sunday = addDays(date, -weekday);
  return weekday >= 4 ? addDays(sunday, 7) : sunday;
}
export const weekEnd = (weekStart) => addDays(weekStart, 6);

/** רשימת הפעולות לשבוע, בלי כפילויות (כמה מדריכים עם אותה פעולה לאותה שכבה נספרים פעם אחת). */
export function weekItems(db, weekStart) {
  const to = weekEnd(weekStart);
  const seen = new Set();
  const items = [];
  for (const r of repo79.scheduleBetween(db, weekStart, to)) {
    const k = `${r.date}|${r.time ?? ""}|${r.groupLabel ?? ""}|${r.title}`;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ date: r.date, time: r.time || "", group: r.groupLabel || "", title: r.title });
  }
  const events = repo79.teamEventsBetween(db, weekStart, to).map((e) => ({ date: e.date, title: e.title, group: e.groupLabel || "", note: e.note || "" }));
  return { items, events };
}

/** מרכיב את טקסט ההודעה. הכותרות ב-*הדגשה* כדי שיראו טוב בוואטסאפ. */
export function composeWeekly({ items, events }, weekStart, { tribe = "שבט מעוז" } = {}) {
  const to = weekEnd(weekStart);
  const lines = [`שלום להורים יקרים 💜`, `מה עושים השבוע ב${tribe} (${dm(weekStart)}–${dm(to)}):`, ""];
  const byDate = new Map();
  for (const it of items) byDate.set(it.date, [...(byDate.get(it.date) ?? []), it]);
  for (const date of [...byDate.keys()].sort()) {
    lines.push(`*${dayShort(date)}, ${dm(date)}*`);
    for (const it of byDate.get(date)) lines.push(`• ${[it.time, it.group].filter(Boolean).join(" · ")}${it.time || it.group ? " — " : ""}${it.title}`);
    lines.push("");
  }
  if (events.length) {
    lines.push("*אירועי שבט*");
    for (const e of events) lines.push(`• ${dayShort(e.date)}, ${dm(e.date)} — ${e.title}${e.group ? ` (${e.group})` : ""}`);
    lines.push("");
  }
  if (!items.length && !events.length) lines.push("השבוע אין פעולות רשומות ביומן. כדאי להשלים כאן ידנית לפני אישור.", "");
  lines.push("יש שאלה? אנחנו כאן.", `צוות ${tribe}`);
  return lines.join("\n");
}

/**
 * יוצר טיוטה לשבוע (או מחליף את הטקסט של טיוטה קיימת שעוד לא אושרה, כשמבקשים "בנה מחדש").
 * מחזיר { draft, created, empty }. auto=true: לא יוצר טיוטה ריקה.
 */
export function createWeeklyDraft(db, { weekStart, by, auto = false, rebuild = false }) {
  const data = weekItems(db, weekStart);
  const empty = !data.items.length && !data.events.length;
  if (auto && empty) return { draft: null, created: false, empty };
  const body = composeWeekly(data, weekStart);
  const title = `מה עושים השבוע (${dm(weekStart)}–${dm(weekEnd(weekStart))})`;
  const have = repo79.draftByWeek(db, "weekly", weekStart);
  if (have) {
    if (rebuild && have.status !== "sent") repo79.updateDraft(db, have.id, { title, body });
    return { draft: repo79.getDraft(db, have.id), created: false, empty };
  }
  const id = repo79.insertDraft(db, { kind: "weekly", weekStart, title, body, auto, createdBy: by });
  return { draft: repo79.getDraft(db, id), created: true, empty };
}
