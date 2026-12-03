// שלב 78: מצב שטח ובטיחות, צד שרת. שלושה דברים בלבד נשמרים כאן, וכולם עם תפוגה:
//  1. הצהרות הורים לפעילות שטח (נמחקות אוטומטית X ימים אחרי הפעילות; X נקבע על ידי המדריך).
//  2. קישור מיקום זמני לצוות (פג תוך שעות).
//  3. נוסח האירוע שהאדמין אישר (טקסט לוגיסטי, בלי מידע אישי).
// לא נשמר ולא מתקבל כאן שום מידע רפואי, וגם לא רשימות קשר חירום של חניכים (אלה רק להדפסה, בדפדפן).
import { openField, sealField } from "./sec91.js";
import { z } from "zod";
import { audit } from "./db.js";
import { isDate } from "./cal76-core.js";
import { israelToday } from "./organizer.js";
import { ALERT_KINDS, CODE_RE } from "./field-rooms.js";
import { LIMITS, TOKEN_RE, cleanText, deleteOn, formOpen, newToken, purgeField78, readIncident, roundCoord, validPhone, writeIncident } from "./field78-core.js";

const dateStr = z.string().refine(isDate, "תאריך לא תקין");
const lat = z.number().min(-90).max(90);
const lon = z.number().min(-180).max(180);

const formBody = z
  .object({
    title: z.string().trim().min(2, "שם הפעילות קצר מדי").max(80),
    place: z.string().trim().max(80).optional(),
    statement: z.string().trim().max(400).optional(),
    eventDate: dateStr,
    keepDays: z.number().int().min(LIMITS.keepDaysMin, "מספר ימי השמירה: לפחות יום אחד").max(LIMITS.keepDaysMax, `מספר ימי השמירה: עד ${LIMITS.keepDaysMax}`),
  })
  .strict();
const formPatch = z.object({ closed: z.boolean() }).strict();

const answerBody = z
  .object({
    childName: z.string().trim().min(2, "שם החניך/ה קצר מדי").max(40),
    parentName: z.string().trim().min(2, "שם ההורה קצר מדי").max(40),
    phone: z.string().trim().max(20),
    pickupName: z.string().trim().max(40).optional(),
    agree: z.boolean().refine((v) => v === true, "כדי לשלוח צריך לאשר את ההצהרה"),
    website: z.string().max(200).optional(), // שדה פיתיון לבוטים: בני אדם לא רואים אותו
  })
  .strict();

const locBody = z.object({ lat, lon, label: z.string().trim().max(60).optional(), hours: z.number().int().min(LIMITS.locHoursMin).max(LIMITS.locHoursMax) }).strict();
const locPut = z.object({ lat, lon, label: z.string().trim().max(60).optional() }).strict();

const incidentBody = z
  .object({
    steps: z.array(z.string().trim().min(3, "סעיף קצר מדי").max(LIMITS.incidentStepLen)).min(1, "צריך לפחות סעיף אחד").max(LIMITS.incidentSteps),
    approve: z.boolean(),
  })
  .strict();
const alertBody = z.object({ cid: z.string().regex(/^[a-f0-9]{16}$/), kind: z.enum(ALERT_KINDS) }).strict();

const DEFAULT_STATEMENT = "אני מאשר/ת את השתתפות הילד/ה בפעילות, ומוסר/ת מספר טלפון שזמין בזמן הפעילות. בטופס הזה לא ממלאים מידע רפואי.";

export function registerField78Routes(app, { db, limiter, fail, requireUser, requireAdmin }) {
  const readLim = limiter(60_000, 120);
  const writeLim = limiter(60_000, 60);
  const pubGetLim = limiter(60_000, 60);
  const pubPostLim = limiter(15 * 60_000, 20);
  const alertLim = limiter(60_000, 60);
  const noStore = (res) => res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" });
  const pid = (req, key = "id") => {
    const n = Number(req.params[key]);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const owned = (id, uid) => {
    const f = db.prepare("SELECT * FROM f78_forms WHERE id = ? AND owner_id = ?").get(id, uid);
    return f ?? null;
  };
  const formOut = (f, count) => ({
    id: f.id,
    token: f.token,
    title: f.title,
    place: f.place || "",
    statement: f.statement || "",
    eventDate: f.event_date,
    keepDays: f.keep_days,
    deleteOn: f.delete_on,
    closed: !!f.closed,
    open: formOpen(f),
    answers: count,
    createdAt: f.created_at,
  });

  // ───────── נוסח אירוע מאושר ─────────
  app.get("/api/field78/incident", readLim, (req, res) => {
    res.set("Cache-Control", "no-cache");
    res.json(readIncident(db));
  });
  app.put("/api/field78/incident", requireAdmin(), writeLim, (req, res) => {
    const v = incidentBody.parse(req.body ?? {});
    const at = new Date().toISOString();
    writeIncident(db, { steps: v.steps.map((s) => cleanText(s, LIMITS.incidentStepLen)), approved: v.approve, by: req.user.username, at });
    audit(db, req.user.username, "field78.incident", { steps: v.steps.length, approved: v.approve });
    res.json(readIncident(db));
  });

  // ───────── התראת צוות בחדר שטח (SSE קיים) ─────────
  app.post("/api/field/rooms/:code/incident", alertLim, (req, res) => {
    noStore(res);
    const code = String(req.params.code || "").toUpperCase();
    const v = alertBody.safeParse(req.body ?? {});
    if (!v.success || !CODE_RE.test(code)) return res.status(400).json(fail("BAD_REQUEST", "ההתראה אינה תקינה"));
    const members = app.locals.fieldRooms?.alert(code, v.data.cid, v.data.kind);
    if (!members) return res.status(409).json(fail("NOT_CONNECTED", "אין חיבור פעיל לחדר"));
    res.json({ ok: true, members });
  });

  // ───────── הצהרות הורים: צד המדריך ─────────
  app.get("/api/field78/forms", requireUser(), readLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const rows = db.prepare("SELECT f.*, (SELECT COUNT(*) FROM f78_answers a WHERE a.form_id = f.id) AS n FROM f78_forms f WHERE f.owner_id = ? ORDER BY f.event_date DESC, f.id DESC").all(req.user.id);
    res.json({ forms: rows.map((f) => formOut(f, f.n)), limits: { keepDaysMax: LIMITS.keepDaysMax, forms: LIMITS.formsPerUser }, defaultStatement: DEFAULT_STATEMENT });
  });

  app.post("/api/field78/forms", requireUser(), writeLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const v = formBody.parse(req.body ?? {});
    const today = israelToday();
    if (v.eventDate < today) return res.status(400).json(fail("BAD_DATE", "תאריך הפעילות כבר עבר"));
    if (v.eventDate > deleteOn(today, 400)) return res.status(400).json(fail("BAD_DATE", "תאריך הפעילות רחוק מדי"));
    if (db.prepare("SELECT COUNT(*) AS c FROM f78_forms WHERE owner_id = ?").get(req.user.id).c >= LIMITS.formsPerUser) return res.status(409).json(fail("LIMIT", `אפשר להחזיק עד ${LIMITS.formsPerUser} טפסים בו זמנית. מחקו טופס ישן.`));
    const now = new Date().toISOString();
    const token = newToken();
    const id = Number(
      db
        .prepare("INSERT INTO f78_forms (owner_id, token, title, place, statement, event_date, keep_days, delete_on, closed, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)")
        .run(req.user.id, token, cleanText(v.title, 80), cleanText(v.place, 80) || null, cleanText(v.statement, 400) || null, v.eventDate, v.keepDays, deleteOn(v.eventDate, v.keepDays), now).lastInsertRowid,
    );
    audit(db, req.user.username, "field78.form.create", { id, keepDays: v.keepDays });
    res.status(201).json(formOut(owned(id, req.user.id), 0));
  });

  app.get("/api/field78/forms/:id", requireUser(), readLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const id = pid(req);
    const f = id && owned(id, req.user.id);
    if (!f) return res.status(404).json(fail("NOT_FOUND", "הטופס לא נמצא (ייתכן שכבר נמחק אוטומטית)"));
    const rows = db.prepare("SELECT id, child_name, parent_name, phone, pickup_name, created_at FROM f78_answers WHERE form_id = ? ORDER BY child_name COLLATE NOCASE, id").all(f.id).map((r) => ({ ...r, phone: openField(r.phone) }));
    res.json({
      ...formOut(f, rows.length),
      list: rows.map((r) => ({ id: r.id, childName: r.child_name, parentName: r.parent_name, phone: r.phone, pickupName: r.pickup_name || "", at: r.created_at })),
    });
  });

  app.patch("/api/field78/forms/:id", requireUser(), writeLim, (req, res) => {
    noStore(res);
    const id = pid(req);
    const f = id && owned(id, req.user.id);
    if (!f) return res.status(404).json(fail("NOT_FOUND", "הטופס לא נמצא"));
    const v = formPatch.parse(req.body ?? {});
    db.prepare("UPDATE f78_forms SET closed = ? WHERE id = ?").run(v.closed ? 1 : 0, f.id);
    res.json(formOut(owned(f.id, req.user.id), db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c));
  });

  app.delete("/api/field78/forms/:id", requireUser(), writeLim, (req, res) => {
    noStore(res);
    const id = pid(req);
    const f = id && owned(id, req.user.id);
    if (!f) return res.status(404).json(fail("NOT_FOUND", "הטופס לא נמצא"));
    const n = db.prepare("DELETE FROM f78_answers WHERE form_id = ?").run(f.id).changes;
    db.prepare("DELETE FROM f78_forms WHERE id = ?").run(f.id);
    audit(db, req.user.username, "field78.form.delete", { id: f.id, answers: n });
    res.json({ ok: true, deletedAnswers: n });
  });

  app.delete("/api/field78/forms/:id/answers/:aid", requireUser(), writeLim, (req, res) => {
    noStore(res);
    const id = pid(req);
    const aid = pid(req, "aid");
    const f = id && owned(id, req.user.id);
    if (!f || !aid) return res.status(404).json(fail("NOT_FOUND", "לא נמצא"));
    const n = db.prepare("DELETE FROM f78_answers WHERE id = ? AND form_id = ?").run(aid, f.id).changes;
    if (!n) return res.status(404).json(fail("NOT_FOUND", "לא נמצא"));
    res.json({ ok: true });
  });

  // ───────── הצהרות הורים: צד ההורה (ציבורי, לפי אסימון) ─────────
  app.get("/api/field78/decl/:token", pubGetLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const t = String(req.params.token || "");
    const f = TOKEN_RE.test(t) ? db.prepare("SELECT * FROM f78_forms WHERE token = ?").get(t) : null;
    if (!f) return res.status(404).json(fail("NOT_FOUND", "הטופס לא נמצא או שכבר נמחק"));
    res.json({ title: f.title, place: f.place || "", statement: f.statement || DEFAULT_STATEMENT, eventDate: f.event_date, deleteOn: f.delete_on, keepDays: f.keep_days, open: formOpen(f) });
  });

  app.post("/api/field78/decl/:token", pubPostLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const t = String(req.params.token || "");
    const f = TOKEN_RE.test(t) ? db.prepare("SELECT * FROM f78_forms WHERE token = ?").get(t) : null;
    if (!f) return res.status(404).json(fail("NOT_FOUND", "הטופס לא נמצא או שכבר נמחק"));
    const v = answerBody.parse(req.body ?? {});
    if (v.website) return res.json({ ok: true }); // בוט: מעמידים פנים שהתקבל, לא שומרים
    if (!formOpen(f)) return res.status(409).json(fail("CLOSED", "הטופס סגור להגשה"));
    const phone = cleanText(v.phone, 20);
    if (!validPhone(phone)) return res.status(400).json(fail("BAD_PHONE", "מספר הטלפון לא תקין", { phone: "מספר הטלפון לא תקין" }));
    const child = cleanText(v.childName, 40);
    if (db.prepare("SELECT COUNT(*) AS c FROM f78_answers WHERE form_id = ?").get(f.id).c >= LIMITS.answersPerForm) return res.status(409).json(fail("FULL", "הטופס התמלא. פנו למדריך."));
    // שלב 91: הטלפון נשמר מוצפן, ולכן בדיקת הכפילות משווה אחרי פענוח
    if (db.prepare("SELECT phone FROM f78_answers WHERE form_id = ? AND lower(child_name) = lower(?)").all(f.id, child).some((r) => openField(r.phone) === phone)) return res.status(409).json(fail("DUPLICATE", "כבר התקבלה הצהרה לחניך/ה הזה. אין צורך לשלוח שוב."));
    db.prepare("INSERT INTO f78_answers (form_id, child_name, parent_name, phone, pickup_name, created_at) VALUES (?,?,?,?,?,?)").run(f.id, child, cleanText(v.parentName, 40), sealField(phone), cleanText(v.pickupName, 40) || null, new Date().toISOString());
    res.status(201).json({ ok: true, deleteOn: f.delete_on });
  });

  // ───────── קישור מיקום זמני לצוות ─────────
  const locOut = (r, now = Date.now()) => ({ token: r.token, lat: r.lat, lon: r.lon, label: r.label || "", createdAt: r.created_at, updatedAt: r.updated_at, expiresAt: r.expires_at, minutesLeft: Math.max(0, Math.ceil((r.expires_at - now) / 60_000)) });

  app.get("/api/field78/locs", requireUser(), readLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    res.json({ locs: db.prepare("SELECT * FROM f78_locs WHERE owner_id = ? ORDER BY created_at DESC").all(req.user.id).map((r) => locOut(r)), limits: { hoursMax: LIMITS.locHoursMax, active: LIMITS.locsPerUser } });
  });

  app.post("/api/field78/locs", requireUser(), writeLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const v = locBody.parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM f78_locs WHERE owner_id = ?").get(req.user.id).c >= LIMITS.locsPerUser) return res.status(409).json(fail("LIMIT", `אפשר להחזיק עד ${LIMITS.locsPerUser} קישורי מיקום פעילים. בטלו אחד.`));
    const now = Date.now();
    const token = newToken();
    db.prepare("INSERT INTO f78_locs (token, owner_id, lat, lon, label, created_at, updated_at, expires_at) VALUES (?,?,?,?,?,?,?,?)").run(token, req.user.id, roundCoord(v.lat), roundCoord(v.lon), cleanText(v.label, 60) || null, now, now, now + v.hours * 3_600_000);
    res.status(201).json(locOut(db.prepare("SELECT * FROM f78_locs WHERE token = ?").get(token), now));
  });

  app.put("/api/field78/locs/:token", requireUser(), writeLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const t = String(req.params.token || "");
    const row = TOKEN_RE.test(t) ? db.prepare("SELECT * FROM f78_locs WHERE token = ? AND owner_id = ?").get(t, req.user.id) : null;
    if (!row) return res.status(404).json(fail("NOT_FOUND", "הקישור לא נמצא או שכבר פג"));
    const v = locPut.parse(req.body ?? {});
    db.prepare("UPDATE f78_locs SET lat = ?, lon = ?, label = ?, updated_at = ? WHERE token = ?").run(roundCoord(v.lat), roundCoord(v.lon), v.label === undefined ? row.label : cleanText(v.label, 60) || null, Date.now(), t);
    res.json(locOut(db.prepare("SELECT * FROM f78_locs WHERE token = ?").get(t)));
  });

  app.delete("/api/field78/locs/:token", requireUser(), writeLim, (req, res) => {
    noStore(res);
    const t = String(req.params.token || "");
    const n = TOKEN_RE.test(t) ? db.prepare("DELETE FROM f78_locs WHERE token = ? AND owner_id = ?").run(t, req.user.id).changes : 0;
    if (!n) return res.status(404).json(fail("NOT_FOUND", "הקישור לא נמצא"));
    res.json({ ok: true });
  });

  app.get("/api/field78/loc/:token", pubGetLim, (req, res) => {
    purgeField78(db);
    noStore(res);
    const t = String(req.params.token || "");
    const row = TOKEN_RE.test(t) ? db.prepare("SELECT * FROM f78_locs WHERE token = ?").get(t) : null;
    if (!row) return res.status(404).json(fail("NOT_FOUND", "הקישור פג או בוטל"));
    const o = locOut(row);
    res.json({ lat: o.lat, lon: o.lon, label: o.label, updatedAt: o.updatedAt, expiresAt: o.expiresAt, minutesLeft: o.minutesLeft });
  });
}
