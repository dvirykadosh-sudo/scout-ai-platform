// שלב 76 (חלק א): לוח שנה. תצוגת חודש/שבוע/שנה, סדרות שבועיות, חסימות תאריכים, הערות ליום, הגדרות תזכורת,
// שיבוץ מרוכז, שכפול שבוע או חודש, ייבוא CSV ותכנון אחורה מאירוע מרכזי.
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { SCHEDULE_SELECT, israelToday, scheduleRow } from "./organizer.js";
import { clashMap, clashesFor, clashText, cleanGear, gearQtyZ, parseGearQty, qtyJson } from "./resources.js";
import { GEAR_GROUPS } from "./gear.js";
import { MAX_EVENTS, blocksInRange, guideClashes, prefsOf } from "./cal76-db.js";
import { BLOCK_MODES, CLASH_MODES, batchConflictBody, runBatch } from "./cal76-batch.js";
import {
  CSV_MAX_CHARS,
  PLAN_KINDS,
  YEAR_SHIFT_DAYS,
  addDays,
  backwardPlan,
  daysBetween,
  dayLabel,
  dstDays,
  holidaysForYear,
  isDate,
  loadWarnings,
  mapScheduleCsv,
  normKey,
  parseCsv,
  restDays,
  wallTime,
  weeklyDates,
} from "./cal76-core.js";

const GEAR_IDS = GEAR_GROUPS.map((g) => g.id);
const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const dateStr = z.string().refine(isDate, "תאריך לא תקין");
const text = (n) => z.string().trim().max(n);
const clashMode = z.enum(CLASH_MODES).default("block");
const blockMode = z.enum(BLOCK_MODES).default("block");

const itemSchema = z.object({
  activityId: z.number().int().min(1).nullable().optional(),
  title: text(120).optional(),
  date: dateStr,
  time: z.union([z.string().regex(timeRe, "שעה לא תקינה"), z.literal("")]).optional(),
  durationMin: z.number().int().min(5).max(600).nullable().optional(),
  groupLabel: text(60).optional(),
  note: text(300).optional(),
  remindDays: z.number().int().min(0).max(14).nullable().optional(),
  room: text(60).optional(),
  gear: z.array(z.enum(GEAR_IDS)).max(GEAR_IDS.length).optional(),
  gearQty: gearQtyZ.optional(),
});
const itemFields = itemSchema.omit({ date: true });

const batchSchema = z.object({ items: z.array(itemSchema.strict()).min(1).max(120), onClash: clashMode, onBlocked: blockMode, preview: z.boolean().optional() }).strict();
const seriesSchema = itemFields
  .extend({ startDate: dateStr, untilDate: dateStr, everyWeeks: z.number().int().min(1).max(4).default(1), onClash: clashMode, onBlocked: blockMode, preview: z.boolean().optional() })
  .strict()
  .refine((v) => v.activityId || (v.title && v.title.length >= 2), { message: "בחרו פעולה מהמאגר או כתבו שם לאירוע", path: ["title"] });
const seriesPatch = z
  .object({
    untilDate: dateStr.optional(),
    title: text(120).optional(),
    time: z.union([z.string().regex(timeRe), z.literal("")]).optional(),
    durationMin: z.number().int().min(5).max(600).nullable().optional(),
    groupLabel: text(60).optional(),
    note: text(300).optional(),
    remindDays: z.number().int().min(0).max(14).nullable().optional(),
    room: text(60).optional(),
    gear: z.array(z.enum(GEAR_IDS)).max(GEAR_IDS.length).optional(),
    gearQty: gearQtyZ.optional(),
    force: z.boolean().optional(),
    onClash: clashMode,
    onBlocked: blockMode,
  })
  .strict();
const blockSchema = z.object({ dateFrom: dateStr, dateTo: dateStr.optional(), label: text(60).min(2), kind: z.enum(["vacation", "holiday", "other"]).default("other"), scope: z.enum(["mine", "tribe"]).default("mine") }).strict();
const copySchema = z
  .object({
    from: dateStr,
    to: dateStr,
    shiftDays: z.number().int().min(-400).max(800).optional(),
    preset: z.enum(["year", "week", "month"]).optional(),
    withGuides: z.boolean().optional(),
    onClash: clashMode,
    onBlocked: blockMode,
    preview: z.boolean().optional(),
  })
  .strict();
const importSchema = z.object({ csv: z.string().max(CSV_MAX_CHARS), partial: z.boolean().optional(), onClash: clashMode, onBlocked: blockMode, preview: z.boolean().optional() }).strict();
const planSchema = z.object({ eventDate: dateStr, title: text(120).optional(), kind: z.enum(["camp", "trip", "general"]).default("general"), weekday: z.number().int().min(0).max(6).nullable().optional() }).strict();
const notesSchema = z.object({ date: dateStr, text: text(200).min(1) }).strict();
const prefsSchema = z.object({ remind24: z.boolean().optional(), wa24: z.boolean().optional() }).strict();

const ENERGY = (r) => (r.energetic_mode === null || r.energetic_mode === undefined ? null : r.energetic_mode === 1);

export function registerCal76Routes(app, { db, limiter, fail, requireUser }) {
  // תצוגה מקדימה לא נכשלת בהתנגשות: מחזירה 200 עם הפירוט, כדי שהמשתמש יראה מה בדיוק חוסם לפני שיבחר מצב. שמירה אמיתית נכשלת ב-409.
  const conflict = (res, out, preview, extra = {}) =>
    preview
      ? res.status(200).json({ preview: true, conflict: true, message: batchConflictBody(fail, out).error.message, created: 0, wouldCreate: 0, skipped: out.skipped, clashes: out.clashes, blocked: out.blocked, ...extra })
      : res.status(409).json({ ...batchConflictBody(fail, out), ...extra });

  const notFound = (res, m = "לא נמצא") => res.status(404).json(fail("NOT_FOUND", m));
  const bad = (res, code, m, extra = {}) => res.status(400).json({ ...fail(code, m), ...extra });
  const noStore = (res) => res.set("Cache-Control", "no-store");
  const range = (req, res, maxDays) => {
    const from = String(req.query.from ?? "");
    const to = String(req.query.to ?? "");
    if (!isDate(from) || !isDate(to) || to < from) return bad(res, "VALIDATION", "יש לשלוח from ו-to בתבנית YYYY-MM-DD") && null;
    if (daysBetween(from, to) > maxDays) return bad(res, "VALIDATION", `אפשר לבקש עד ${maxDays} ימים בבת אחת`) && null;
    return { from, to };
  };

  /** פרטי הפעולה שנדרשים לאיזון עומס וכיסוי: אנרגטית? ערך מוביל, מתודות. */
  const actInfo = (ids) => {
    const m = new Map();
    const u = [...new Set(ids.filter(Boolean))];
    if (!u.length) return m;
    for (const r of db.prepare(`SELECT id, energetic_mode, leading_value, methods_json FROM activities WHERE id IN (${u.map(() => "?").join(",")})`).all(...u)) {
      let methods = [];
      try {
        methods = JSON.parse(r.methods_json || "[]").filter((x) => typeof x === "string");
      } catch {
        /* שדה ישן */
      }
      m.set(r.id, { energetic: ENERGY(r), value: r.leading_value || "", methods });
    }
    return m;
  };

  const eventsFor = (userId, from, to) => {
    const own = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT ${MAX_EVENTS}`).all(userId, from, to);
    const assigned = db
      .prepare(
        `SELECT s.*, a.title AS a_title, a.duration_min AS a_duration, COALESCE(u.display_name, u.username) AS owner_name, g.status AS rsvp
           FROM schedule s JOIN schedule_guides g ON g.schedule_id = s.id AND g.user_id = ?
           LEFT JOIN activities a ON a.id = s.activity_id JOIN users u ON u.id = s.user_id
          WHERE s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT 300`,
      )
      .all(userId, from, to);
    const guides = new Map();
    for (const g of db
      .prepare(
        `SELECT g.schedule_id AS sid, g.user_id AS uid, g.status, g.note, COALESCE(u.display_name, u.username) AS name
           FROM schedule_guides g JOIN users u ON u.id = g.user_id
          WHERE g.schedule_id IN (SELECT id FROM schedule WHERE user_id = ? AND date >= ? AND date <= ?) ORDER BY g.created_at`,
      )
      .all(userId, from, to)) {
      if (!guides.has(g.sid)) guides.set(g.sid, []);
      guides.get(g.sid).push({ userId: g.uid, name: g.name, status: g.status, note: g.note || "" });
    }
    const cm = clashMap(db, userId, from, to);
    const info = actInfo([...own, ...assigned].map((r) => r.activity_id));
    const mine = own.map((r) => ({ ...scheduleRow(r), mine: true, clashes: cm.get(r.id) ?? [], guides: guides.get(r.id) ?? [], ...infoOf(info, r.activity_id) }));
    const theirs = assigned.map((r) => ({
      ...scheduleRow(r),
      mine: false,
      owner: r.owner_name,
      rsvp: r.rsvp,
      clashes: [],
      guides: [],
      guideClashes: r.rsvp === "no" ? [] : guideClashes(db, { userId, date: r.date, time: r.time || "", durationMin: r.duration_min ?? r.a_duration ?? null, excludeId: r.id }),
      ...infoOf(info, r.activity_id),
    }));
    return { mine, theirs };
  };
  const infoOf = (info, id) => {
    const i = info.get(id);
    return i ? { energetic: i.energetic, value: i.value, methods: i.methods } : { energetic: null, value: "", methods: [] };
  };
  const teamEvents = (from, to) => db.prepare("SELECT id, title, date, leader, age_group AS ageGroup FROM team_events WHERE date >= ? AND date <= ? ORDER BY date, id LIMIT 200").all(from, to);
  const holidaysIn = (from, to) => {
    const out = [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) out.push(...holidaysForYear(y));
    return out.filter((h) => h.date >= from && h.date <= to);
  };
  const warningsFor = (events) => {
    const own = events.filter((e) => e.mine !== false);
    const out = loadWarnings(own.map((e) => ({ id: e.id, date: e.date, title: e.title, energetic: e.energetic, value: e.value })));
    // שעה שלא קיימת (קפיצת הקיץ) או שקיימת פעמיים (חזרה לשעון חורף): מזהירים, כי כל יומן יפרש אותה אחרת
    for (const e of own) {
      if (!e.time) continue;
      const w = wallTime(e.date, e.time);
      if (w.status === "gap") out.push({ code: "dst-gap", date: e.date, ids: [e.id], message: `השעה ${e.time} לא קיימת ב-${dayLabel(e.date).replace("יום ", "")} (מעבר לשעון קיץ). כדאי להזיז את "${e.title}"` });
      else if (w.status === "overlap") out.push({ code: "dst-overlap", date: e.date, ids: [e.id], message: `השעה ${e.time} קיימת פעמיים ב-${dayLabel(e.date).replace("יום ", "")} (חזרה לשעון חורף). כדאי לוודא את השעה של "${e.title}"` });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  };

  // ── תצוגת חודש או שבוע: כל מה שצריך בקריאה אחת ──
  app.get("/api/me/calendar", requireUser(), (req, res) => {
    const r = range(req, res, 100);
    if (!r) return;
    const { mine, theirs } = eventsFor(req.user.id, r.from, r.to);
    noStore(res).json({
      from: r.from,
      to: r.to,
      today: israelToday(),
      events: [...mine, ...theirs].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id - b.id),
      notes: db.prepare("SELECT id, date, text FROM cal_notes WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, id LIMIT 500").all(req.user.id, r.from, r.to),
      blocks: blocksInRange(db, req.user.id, r.from, r.to),
      team: teamEvents(r.from, r.to),
      holidays: holidaysIn(r.from, r.to),
      warnings: warningsFor(mine),
    });
  });

  // ── תצוגת שנה: ספירה לכל יום, חגים, אירועי שבט, חסימות ושעון קיץ ──
  app.get("/api/me/calendar/year", requireUser(), (req, res) => {
    const year = Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return bad(res, "VALIDATION", "שנה לא תקינה");
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const { mine, theirs } = eventsFor(req.user.id, from, to);
    const days = {};
    const bump = (date, key) => {
      days[date] ??= { n: 0, a: 0, clash: false, notes: 0 };
      if (key === "clash") days[date].clash = true;
      else days[date][key]++;
    };
    for (const e of mine) {
      bump(e.date, "n");
      if (e.clashes.length) bump(e.date, "clash");
    }
    for (const e of theirs) bump(e.date, "a");
    for (const n of db.prepare("SELECT date FROM cal_notes WHERE user_id = ? AND date >= ? AND date <= ?").all(req.user.id, from, to)) bump(n.date, "notes");
    noStore(res).json({
      year,
      today: israelToday(),
      days,
      holidays: holidaysForYear(year),
      team: teamEvents(from, to),
      blocks: blocksInRange(db, req.user.id, from, to),
      dst: dstDays(year),
      warnings: warningsFor(mine),
      total: mine.length,
    });
  });

  // ── 3. סדרות שבועיות ──
  const seriesOut = (s) => ({
    id: s.id,
    activityId: s.activity_id ?? null,
    title: s.title || "",
    startDate: s.start_date,
    untilDate: s.until_date,
    everyWeeks: s.every_weeks,
    time: s.time || "",
    durationMin: s.duration_min ?? null,
    groupLabel: s.group_label || "",
    room: s.room || "",
    skips: JSON.parse(s.skips_json || "[]"),
  });
  const mySeries = (id, userId) => db.prepare("SELECT * FROM schedule_series WHERE id = ? AND user_id = ?").get(id, userId);

  app.get("/api/me/series", requireUser(), (req, res) => {
    const rows = db.prepare("SELECT * FROM schedule_series WHERE user_id = ? ORDER BY start_date DESC LIMIT 100").all(req.user.id);
    noStore(res).json(rows.map(seriesOut));
  });

  app.post("/api/me/series", requireUser(), limiter(15 * 60_000, 40), (req, res) => {
    const v = seriesSchema.parse(req.body ?? {});
    const { dates, truncated } = weeklyDates({ start: v.startDate, until: v.untilDate, everyWeeks: v.everyWeeks });
    if (!dates.length) return bad(res, "VALIDATION", "תאריך הסיום חייב להיות אחרי תאריך ההתחלה");
    if (v.activityId && !db.prepare("SELECT 1 FROM activities WHERE id = ?").get(v.activityId)) return notFound(res, "הפעולה לא נמצאה במאגר");
    const gear = cleanGear(v.gear);
    let sid = null;
    if (!v.preview) {
      sid = Number(
        db
          .prepare("INSERT INTO schedule_series (user_id, activity_id, title, start_date, until_date, every_weeks, time, duration_min, group_label, note, remind_days, room, gear_json, gear_qty_json, skips_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'[]',?)")
          .run(req.user.id, v.activityId ?? null, v.title || null, v.startDate, v.untilDate, v.everyWeeks, v.time || null, v.durationMin ?? null, v.groupLabel || null, v.note || null, v.remindDays ?? null, v.room || null, gear.length ? JSON.stringify(gear) : null, qtyJson(gear, v.gearQty), nowIso()).lastInsertRowid,
      );
    }
    const items = dates.map((date) => ({ ...itemFields.parse(req.body), date, gear, gearQty: v.gearQty, seriesId: sid, seriesDate: date }));
    let out;
    try {
      out = runBatch(db, req.user, items, { onClash: v.onClash, onBlocked: v.onBlocked, preview: !!v.preview });
    } catch (e) {
      if (sid) db.prepare("DELETE FROM schedule_series WHERE id = ?").run(sid);
      throw e;
    }
    if (sid && (out.blockedAll || out.created.length === 0)) db.prepare("DELETE FROM schedule_series WHERE id = ?").run(sid);
    if (out.blockedAll) return conflict(res, out, !!v.preview);
    if (!v.preview && out.created.length === 0) return res.status(409).json({ ...fail("NOTHING_CREATED", "לא נוצר אף מופע (הכול נדלג בגלל התנגשות או חסימה)"), skipped: out.skipped });
    if (sid) audit(db, req.user.username, "series.add", { id: sid, n: out.created.length });
    res.status(v.preview ? 200 : 201).json({ preview: !!v.preview, seriesId: sid, dates, wouldCreate: dates.length, created: out.created.length, truncated, skipped: out.skipped, clashes: out.clashes, blocked: out.blocked });
  });

  app.patch("/api/me/series/:id", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const ser = mySeries(Number(req.params.id), req.user.id);
    if (!ser) return notFound(res, "הסדרה לא נמצאה");
    const p = seriesPatch.parse(req.body ?? {});
    const today = israelToday();
    const next = {
      title: p.title !== undefined ? p.title || null : ser.title,
      time: p.time !== undefined ? p.time || null : ser.time,
      duration_min: p.durationMin !== undefined ? p.durationMin : ser.duration_min,
      group_label: p.groupLabel !== undefined ? p.groupLabel || null : ser.group_label,
      note: p.note !== undefined ? p.note || null : ser.note,
      remind_days: p.remindDays !== undefined ? p.remindDays : ser.remind_days,
      room: p.room !== undefined ? p.room || null : ser.room,
      gear_json: p.gear !== undefined ? (cleanGear(p.gear).length ? JSON.stringify(cleanGear(p.gear)) : null) : ser.gear_json,
      gear_qty_json: null,
    };
    next.gear_qty_json = p.gear !== undefined || p.gearQty !== undefined ? qtyJson(JSON.parse(next.gear_json || "[]"), p.gearQty ?? parseGearQty(ser.gear_qty_json)) : ser.gear_qty_json ?? null;
    if (p.untilDate && p.untilDate < ser.start_date) return bad(res, "VALIDATION", "תאריך הסיום לפני תחילת הסדרה");
    const shorten = !!p.untilDate && p.untilDate < ser.until_date;
    // מופעים שהקיצור עומד למחוק לא נבדקים ולא מתעדכנים (וגם לא נספרים כ"עודכנו")
    const future = db.prepare("SELECT id, date, activity_id FROM schedule WHERE series_id = ? AND user_id = ? AND date >= ?").all(ser.id, req.user.id, today).filter((f) => !shorten || f.date <= p.untilDate);
    // שינוי שעה, משך, חדר או ציוד נבדק מול נעילת ההתנגשויות בכל מופע עתידי
    if (["time", "durationMin", "room", "gear", "gearQty"].some((k) => p[k] !== undefined) && !p.force) {
      const gear = JSON.parse(next.gear_json || "[]");
      const hit = [];
      for (const f of future) {
        const dur = next.duration_min ?? (ser.activity_id ? db.prepare("SELECT duration_min AS d FROM activities WHERE id = ?").get(ser.activity_id)?.d : null) ?? null;
        const cl = clashesFor(db, { userId: req.user.id, date: f.date, time: next.time || "", durationMin: dur, room: next.room || "", gear, gearQty: parseGearQty(next.gear_qty_json), excludeId: f.id });
        if (cl.length) hit.push({ date: f.date, text: cl.map(clashText).join("; "), clashes: cl });
      }
      if (hit.length) return res.status(409).json({ ...fail("RESOURCE_CLASH", `יש התנגשות ב-${hit.length} מופעים. אפשר לאשר "לשבץ בכל זאת"`), clashes: hit });
    }
    db.prepare("UPDATE schedule_series SET title=?, time=?, duration_min=?, group_label=?, note=?, remind_days=?, room=?, gear_json=?, gear_qty_json=? WHERE id=?").run(next.title, next.time, next.duration_min ?? null, next.group_label, next.note, next.remind_days ?? null, next.room, next.gear_json, next.gear_qty_json, ser.id);
    const changedFields = ["title", "time", "durationMin", "groupLabel", "note", "remindDays", "room", "gear", "gearQty"].some((k) => p[k] !== undefined);
    let updated = 0;
    if (changedFields) {
      const upd = db.prepare("UPDATE schedule SET title=?, time=?, duration_min=?, group_label=?, note=?, remind_days=?, room=?, gear_json=?, gear_qty_json=? WHERE id=? AND user_id=?");
      for (const f of future) {
        upd.run(next.title, next.time, next.duration_min ?? null, next.group_label, next.note, next.remind_days ?? null, next.room, next.gear_json, next.gear_qty_json, f.id, req.user.id);
        updated++;
      }
    }
    // הארכה או קיצור
    let added = 0;
    let removed = 0;
    let extra = { skipped: [], clashes: [], blocked: [] };
    if (p.untilDate && p.untilDate !== ser.until_date) {
      if (shorten) {
        removed = db.prepare("DELETE FROM schedule WHERE series_id = ? AND user_id = ? AND date > ?").run(ser.id, req.user.id, p.untilDate).changes;
      } else {
        const have = new Set(db.prepare("SELECT series_date FROM schedule WHERE series_id = ?").all(ser.id).map((r) => r.series_date));
        const skips = JSON.parse(ser.skips_json || "[]");
        const { dates } = weeklyDates({ start: ser.start_date, until: p.untilDate, everyWeeks: ser.every_weeks, skips });
        const fresh = dates.filter((d) => d > ser.until_date && !have.has(d));
        const items = fresh.map((date) => ({ activityId: ser.activity_id, title: next.title || "", date, time: next.time || "", durationMin: next.duration_min, groupLabel: next.group_label || "", note: next.note || "", remindDays: next.remind_days, room: next.room || "", gear: JSON.parse(next.gear_json || "[]"), gearQty: parseGearQty(next.gear_qty_json), seriesId: ser.id, seriesDate: date }));
        const out = items.length ? runBatch(db, req.user, items, { onClash: p.onClash, onBlocked: p.onBlocked }) : { created: [], skipped: [], clashes: [], blocked: [], blockedAll: false };
        if (out.blockedAll) return res.status(409).json(batchConflictBody(fail, out));
        added = out.created.length;
        extra = { skipped: out.skipped, clashes: out.clashes, blocked: out.blocked };
      }
      db.prepare("UPDATE schedule_series SET until_date = ? WHERE id = ?").run(p.untilDate, ser.id);
    }
    res.json({ ...seriesOut(mySeries(ser.id, req.user.id)), updated, added, removed, ...extra });
  });

  app.delete("/api/me/series/:id", requireUser(), (req, res) => {
    const ser = mySeries(Number(req.params.id), req.user.id);
    if (!ser) return notFound(res, "הסדרה לא נמצאה");
    // מוחקים את המופעים מהיום והלאה. מופעים שכבר עברו נשארים ביומן כאירועים רגילים (כדי לא למחוק היסטוריה)
    const removed = db.prepare("DELETE FROM schedule WHERE series_id = ? AND user_id = ? AND date >= ?").run(ser.id, req.user.id, req.query.all === "1" ? "0000-01-01" : israelToday()).changes;
    db.prepare("UPDATE schedule SET series_id = NULL WHERE series_id = ?").run(ser.id);
    db.prepare("DELETE FROM schedule_series WHERE id = ?").run(ser.id);
    audit(db, req.user.username, "series.delete", { id: ser.id, removed });
    res.json({ ok: true, removed });
  });

  // ── 19. חסימת תאריכים ──
  app.get("/api/me/blocks", requireUser(), (req, res) => {
    const from = isDate(String(req.query.from)) ? String(req.query.from) : addDays(israelToday(), -30);
    const to = isDate(String(req.query.to)) ? String(req.query.to) : addDays(israelToday(), 400);
    noStore(res).json(blocksInRange(db, req.user.id, from, to));
  });

  app.post("/api/me/blocks", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const v = blockSchema.parse(req.body ?? {});
    const dateTo = v.dateTo ?? v.dateFrom;
    if (dateTo < v.dateFrom) return bad(res, "VALIDATION", "תאריך הסיום לפני ההתחלה");
    if (daysBetween(v.dateFrom, dateTo) > 366) return bad(res, "VALIDATION", "אפשר לחסום עד שנה בחסימה אחת");
    if (v.scope === "tribe" && req.user.role !== "ADMIN") return res.status(403).json(fail("FORBIDDEN", "חסימה לכל השבט היא לאדמין בלבד"));
    const owner = v.scope === "tribe" ? null : req.user.id;
    if (owner && db.prepare("SELECT COUNT(*) AS c FROM cal_blocks WHERE user_id = ?").get(owner).c >= 150) return res.status(409).json(fail("LIMIT", "אפשר עד 150 חסימות. מחקו ישנות"));
    const r = db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(owner, v.dateFrom, dateTo, v.label, v.kind, req.user.username, nowIso());
    // כמה אירועים שכבר משובצים נמצאים בתוך החסימה: מדווחים, לא מוחקים
    const affected = db.prepare("SELECT COUNT(*) AS c FROM schedule WHERE user_id = ? AND date >= ? AND date <= ?").get(req.user.id, v.dateFrom, dateTo).c;
    audit(db, req.user.username, "block.add", { id: Number(r.lastInsertRowid), scope: v.scope });
    res.status(201).json({ id: Number(r.lastInsertRowid), dateFrom: v.dateFrom, dateTo, label: v.label, kind: v.kind, scope: v.scope, affected });
  });

  app.post("/api/me/blocks/holidays", requireUser(), limiter(15 * 60_000, 20), (req, res) => {
    const v = z.object({ year: z.number().int().min(2020).max(2100), scope: z.enum(["mine", "tribe"]).default("mine") }).strict().parse(req.body ?? {});
    if (v.scope === "tribe" && req.user.role !== "ADMIN") return res.status(403).json(fail("FORBIDDEN", "חסימה לכל השבט היא לאדמין בלבד"));
    const owner = v.scope === "tribe" ? null : req.user.id;
    const has = db.prepare("SELECT 1 FROM cal_blocks WHERE user_id IS ? AND date_from = ? AND label = ?");
    const ins = db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,'holiday',?,?)");
    let added = 0;
    for (const h of restDays(v.year)) {
      if (has.get(owner, h.date, h.name)) continue;
      ins.run(owner, h.date, h.date, h.name, req.user.username, nowIso());
      added++;
    }
    res.status(201).json({ year: v.year, added });
  });

  app.delete("/api/me/blocks/:id", requireUser(), (req, res) => {
    const b = db.prepare("SELECT id, user_id FROM cal_blocks WHERE id = ?").get(Number(req.params.id));
    if (!b || (b.user_id !== req.user.id && !(b.user_id === null && req.user.role === "ADMIN"))) return notFound(res, "החסימה לא נמצאה");
    db.prepare("DELETE FROM cal_blocks WHERE id = ?").run(b.id);
    res.json({ ok: true });
  });

  // ── 13. הערות ליום ──
  app.get("/api/me/day-notes", requireUser(), (req, res) => {
    const r = range(req, res, 400);
    if (!r) return;
    noStore(res).json(db.prepare("SELECT id, date, text FROM cal_notes WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date, id LIMIT 800").all(req.user.id, r.from, r.to));
  });
  app.post("/api/me/day-notes", requireUser(), limiter(15 * 60_000, 120), (req, res) => {
    const v = notesSchema.parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM cal_notes WHERE user_id = ? AND date = ?").get(req.user.id, v.date).c >= 5) return res.status(409).json(fail("LIMIT", "אפשר עד 5 הערות ליום"));
    if (db.prepare("SELECT COUNT(*) AS c FROM cal_notes WHERE user_id = ?").get(req.user.id).c >= 600) return res.status(409).json(fail("LIMIT", "הגעתם ל-600 הערות. מחקו ישנות"));
    const r = db.prepare("INSERT INTO cal_notes (user_id, date, text, created_at) VALUES (?,?,?,?)").run(req.user.id, v.date, v.text, nowIso());
    res.status(201).json({ id: Number(r.lastInsertRowid), date: v.date, text: v.text });
  });
  app.delete("/api/me/day-notes/:id", requireUser(), (req, res) => {
    const r = db.prepare("DELETE FROM cal_notes WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res, "ההערה לא נמצאה");
    res.json({ ok: true });
  });

  // ── 5. הגדרות תזכורת ──
  app.get("/api/me/cal-prefs", requireUser(), (req, res) => {
    const p = prefsOf(db, req.user.id);
    const wa = db.prepare("SELECT 1 FROM wa_contacts WHERE user_id = ? AND opted_out = 0").get(req.user.id);
    noStore(res).json({ ...p, waLinked: !!wa });
  });
  app.put("/api/me/cal-prefs", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const v = prefsSchema.parse(req.body ?? {});
    const cur = prefsOf(db, req.user.id);
    const next = { remind24: v.remind24 ?? cur.remind24, wa24: v.wa24 ?? cur.wa24 };
    db.prepare("INSERT INTO cal_prefs (user_id, remind24, wa24, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET remind24 = excluded.remind24, wa24 = excluded.wa24, updated_at = excluded.updated_at").run(req.user.id, next.remind24 ? 1 : 0, next.wa24 ? 1 : 0, nowIso());
    const wa = db.prepare("SELECT 1 FROM wa_contacts WHERE user_id = ? AND opted_out = 0").get(req.user.id);
    res.json({ ...next, waLinked: !!wa });
  });

  // ── שיבוץ מרוכז ──
  app.post("/api/me/schedule/batch", requireUser(), limiter(15 * 60_000, 40), (req, res) => {
    const v = batchSchema.parse(req.body ?? {});
    const out = runBatch(db, req.user, v.items, { onClash: v.onClash, onBlocked: v.onBlocked, preview: !!v.preview });
    if (out.blockedAll) return conflict(res, out, !!v.preview);
    res.status(v.preview ? 200 : 201).json({ preview: !!v.preview, created: out.created, skipped: out.skipped, clashes: out.clashes, blocked: out.blocked });
  });

  // ── 15. שכפול שבוע או חודש (גם לשנה הבאה) ──
  app.post("/api/me/schedule/copy", requireUser(), limiter(15 * 60_000, 30), (req, res) => {
    const v = copySchema.parse(req.body ?? {});
    if (v.to < v.from) return bad(res, "VALIDATION", "הטווח הפוך");
    if (daysBetween(v.from, v.to) > 62) return bad(res, "VALIDATION", "אפשר לשכפל עד 62 ימים בבת אחת");
    const shift = v.shiftDays ?? (v.preset === "year" ? YEAR_SHIFT_DAYS : v.preset === "week" ? 7 : v.preset === "month" ? 28 : null);
    if (!shift) return bad(res, "VALIDATION", "בחרו להזיז בכמה ימים (shiftDays) או הגדרה מוכנה (preset)");
    const rows = db.prepare(`${SCHEDULE_SELECT} WHERE s.user_id = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date, s.time, s.id LIMIT 200`).all(req.user.id, v.from, v.to);
    if (!rows.length) return bad(res, "EMPTY", "אין אירועים בטווח שבחרתם");
    const items = rows.map((r) => ({
      activityId: r.activity_id ?? null,
      title: r.title || "",
      date: addDays(r.date, shift),
      time: r.time || "",
      durationMin: r.duration_min ?? null,
      groupLabel: r.group_label || "",
      note: r.note || "",
      remindDays: r.remind_days ?? null,
      room: r.room || "",
      gear: JSON.parse(r.gear_json || "[]"),
      gearQty: parseGearQty(r.gear_qty_json),
    }));
    const out = runBatch(db, req.user, items, { onClash: v.onClash, onBlocked: v.onBlocked, preview: !!v.preview });
    if (out.blockedAll) return conflict(res, out, !!v.preview);
    let guidesCopied = 0;
    if (v.withGuides && !v.preview) {
      const ins = db.prepare("INSERT OR IGNORE INTO schedule_guides (schedule_id, user_id, status, assigned_by, created_at) VALUES (?,?, 'pending', ?, ?)");
      for (const c of out.created) {
        for (const g of db.prepare("SELECT g.user_id FROM schedule_guides g JOIN users u ON u.id = g.user_id WHERE g.schedule_id = ? AND u.disabled = 0").all(rows[c.index].id)) {
          ins.run(c.id, g.user_id, req.user.id, nowIso());
          guidesCopied++;
        }
      }
    }
    res.status(v.preview ? 200 : 201).json({ preview: !!v.preview, shiftDays: shift, source: rows.length, created: out.created.length, guidesCopied, skipped: out.skipped, clashes: out.clashes, blocked: out.blocked });
  });

  // ── 17. ייבוא לוח זמנים מ-CSV ──
  app.post("/api/me/schedule/import", requireUser(), limiter(15 * 60_000, 20), (req, res) => {
    const v = importSchema.parse(req.body ?? {});
    const parsed = parseCsv(v.csv);
    const mapped = mapScheduleCsv(parsed);
    // שם שזהה בדיוק לפעולה במאגר מתחבר אליה (כך שמקבלים ציוד, ערכים ותזכורות)
    const lib = new Map(db.prepare("SELECT id, title FROM activities WHERE status = 'PUBLISHED'").all().map((a) => [normKey(a.title), a.id]));
    const items = mapped.items.map((it) => ({ ...it, activityId: lib.get(normKey(it.title)) ?? null }));
    if (mapped.errors.length && !v.partial && !v.preview) return res.status(400).json({ ...fail("CSV_ERRORS", `${mapped.errors.length} שורות לא תקינות. תקנו אותן או אשרו ייבוא חלקי`), errors: mapped.errors });
    if (!items.length) return res.status(400).json({ ...fail("CSV_EMPTY", "לא נמצאו שורות תקינות לייבוא"), errors: mapped.errors });
    const out = runBatch(db, req.user, items, { onClash: v.onClash, onBlocked: v.onBlocked, preview: !!v.preview });
    const rowOf = (index) => items[index]?.row ?? null;
    if (out.blockedAll) return conflict(res, out, !!v.preview, { errors: mapped.errors, clashes: out.clashes.map((c) => ({ ...c, row: rowOf(c.index) })), blocked: out.blocked.map((b) => ({ ...b, row: rowOf(b.index) })) });
    res.status(v.preview ? 200 : 201).json({
      preview: !!v.preview,
      parsed: items.length,
      matched: items.filter((i) => i.activityId).length,
      created: out.created.length,
      errors: mapped.errors,
      skipped: out.skipped.map((s) => ({ ...s, row: rowOf(s.index) })),
      clashes: out.clashes.map((c) => ({ ...c, row: rowOf(c.index) })),
      blocked: out.blocked.map((b) => ({ ...b, row: rowOf(b.index) })),
      delimiter: parsed.delimiter,
    });
  });

  // ── 10. תכנון אחורה מאירוע מרכזי ──
  app.post("/api/me/plan-backward", requireUser(), limiter(15 * 60_000, 60), (req, res) => {
    const v = planSchema.parse(req.body ?? {});
    const today = israelToday();
    const blockedSet = (date) => blocksInRange(db, req.user.id, date, date).length > 0;
    const plan = backwardPlan({ eventDate: v.eventDate, title: v.title, kind: v.kind, weekday: v.weekday ?? null, today, blocked: blockedSet });
    const like = db.prepare("SELECT id, title FROM activities WHERE status = 'PUBLISHED' AND title LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 3");
    const steps = plan.steps.map((s) => ({ ...s, suggestions: s.search ? like.all(`%${s.search.replace(/[\\%_]/g, "\\$&")}%`) : [] }));
    noStore(res).json({ kinds: PLAN_KINDS, eventDate: v.eventDate, kind: v.kind, weeksAvailable: plan.weeksAvailable, warnings: plan.warnings, steps });
  });
}
