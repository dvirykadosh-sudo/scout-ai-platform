// שלב 76: מנוע שיבוץ מרוכז. סדרות שבועיות, שכפול שבוע או חודש, ייבוא CSV ותכנון אחורה כולם נכנסים דרכו,
// כדי שלכולם יהיו אותם כללים: נעילת ההתנגשויות של שלב 71, חסימות תאריכים עם עקיפה מפורשת, תקרת אירועים ותצוגה מקדימה בלי לשמור.
import { audit, nowIso } from "./db.js";
import { clashesFor, clashText, cleanGear, qtyJson } from "./resources.js";
import { MAX_EVENTS, blockFor } from "./cal76-db.js";
import { notify } from "./notify.js";
import { isDate } from "./cal76-core.js";

const INSERT = `INSERT INTO schedule (user_id, activity_id, title, date, time, duration_min, group_label, note, remind_days, dismissed, created_at, room, gear_json, gear_qty_json, series_id, series_date)
  VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?)`;

export const CLASH_MODES = ["block", "skip", "force"];
export const BLOCK_MODES = ["block", "skip", "override"];

/**
 * item: { title, activityId, date, time, durationMin, groupLabel, note, remindDays, room, gear, gearQty, seriesId, seriesDate, ref }
 * opts: { onClash, onBlocked, preview }
 * מחזיר { created:[{index,id,date}], skipped:[{index,date,title,reason,detail}], clashes:[{index,date,title,clashes}], blocked:[{index,date,title,block}], blockedAll:boolean }
 * במצב "block" (ברירת מחדל) כל התנגשות או חסימה מבטלת את כל הקבוצה (ההכנסות מתבטלות), כדי שלא יישאר חצי שיבוץ.
 */
export function runBatch(db, user, items, { onClash = "block", onBlocked = "block", preview = false } = {}) {
  const created = [];
  const skipped = [];
  const clashes = [];
  const blocked = [];
  const warn = [];
  const activityOk = new Map();
  const hasActivity = (id) => {
    if (!activityOk.has(id)) activityOk.set(id, !!db.prepare("SELECT 1 FROM activities WHERE id = ?").get(id));
    return activityOk.get(id);
  };
  let count = db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE user_id = ?").get(user.id).c;
  db.exec("BEGIN");
  try {
    items.forEach((it, index) => {
      const base = { index, date: it.date, title: it.title || "פעולה" };
      if (!isDate(it.date)) return skipped.push({ ...base, reason: "invalid", detail: "תאריך לא תקין" });
      if (it.activityId && !hasActivity(it.activityId)) return skipped.push({ ...base, reason: "invalid", detail: "הפעולה לא נמצאה במאגר" });
      if (!it.activityId && !(it.title && it.title.length >= 2)) return skipped.push({ ...base, reason: "invalid", detail: "חסר שם" });
      if (count >= MAX_EVENTS) return skipped.push({ ...base, reason: "limit", detail: `הגעתם ל-${MAX_EVENTS} אירועים ביומן` });
      const blk = blockFor(db, user.id, it.date);
      if (blk) {
        blocked.push({ ...base, block: blk });
        if (onBlocked === "skip") return skipped.push({ ...base, reason: "blocked", detail: blk.label });
        if (onBlocked === "block") return;
      }
      const gear = cleanGear(it.gear);
      const dur = it.durationMin ?? (it.activityId ? db.prepare("SELECT duration_min AS d FROM activities WHERE id = ?").get(it.activityId)?.d : null) ?? null;
      const cl = clashesFor(db, { userId: user.id, date: it.date, time: it.time || "", durationMin: dur, room: it.room || "", gear, gearQty: it.gearQty });
      if (cl.length) {
        clashes.push({ ...base, clashes: cl, text: cl.map(clashText).join("; ") });
        if (onClash === "skip") return skipped.push({ ...base, reason: "clash", detail: cl.map(clashText).join("; ") });
        if (onClash === "block") return;
      }
      if (onClash === "block" && (clashes.length || (onBlocked === "block" && blocked.length))) return;
      const r = db.prepare(INSERT).run(user.id, it.activityId ?? null, it.title || null, it.date, it.time || null, it.durationMin ?? null, it.groupLabel || null, it.note || null, it.remindDays ?? null, nowIso(), it.room || null, gear.length ? JSON.stringify(gear) : null, qtyJson(gear, it.gearQty), it.seriesId ?? null, it.seriesDate ?? null);
      count++;
      created.push({ index, id: Number(r.lastInsertRowid), date: it.date });
      if (cl.length) warn.push({ cl, date: it.date, time: it.time || "" });
      if (blk) warn.push({ override: blk, date: it.date });
    });
    const blockedAll = (onClash === "block" && clashes.length > 0) || (onBlocked === "block" && blocked.length > 0);
    if (preview || blockedAll) {
      db.exec("ROLLBACK");
      return { created: blockedAll ? [] : created, skipped, clashes, blocked, blockedAll, preview };
    }
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* כבר בוטל */
    }
    throw e;
  }
  // הודעות למדריכים שנדרסו ורישום עקיפות: רק אחרי שמירה אמיתית
  const me = db.prepare("SELECT COALESCE(display_name, username) AS n FROM users WHERE id = ?").get(user.id)?.n || user.username;
  const told = new Set();
  for (const w of warn) {
    if (w.override) {
      audit(db, user.username, "schedule.override-block", { date: w.date, block: w.override.id });
      continue;
    }
    for (const c of w.cl) {
      if (c.mine || !c.id) continue;
      const row = db.prepare("SELECT user_id FROM schedule WHERE id = ?").get(c.id);
      const key = `${row?.user_id}|${w.date}|${c.what}`;
      if (!row || told.has(key)) continue;
      told.add(key);
      notify(db, row.user_id, "clash", `${me} שיבצו גם את ${c.kind === "room" ? "החדר" : "הציוד"} "${c.what}" ב-${w.date} ${w.time}. כדאי לתאם`, "/calendar");
    }
  }
  audit(db, user.username, "schedule.batch", { n: created.length });
  return { created, skipped, clashes, blocked, blockedAll: false, preview: false };
}

/** תשובת 409 אחידה כשהקבוצה נחסמה. */
export function batchConflictBody(fail, r) {
  const parts = [];
  if (r.clashes.length) parts.push(`${r.clashes.length} התנגשויות חדרים או ציוד`);
  if (r.blocked.length) parts.push(`${r.blocked.length} תאריכים חסומים`);
  return {
    ...fail(r.blocked.length && !r.clashes.length ? "DATE_BLOCKED" : r.clashes.length && !r.blocked.length ? "RESOURCE_CLASH" : "BATCH_CONFLICTS", `לא נשמר דבר: ${parts.join(" ו-")}`),
    clashes: r.clashes,
    blocked: r.blocked,
  };
}
