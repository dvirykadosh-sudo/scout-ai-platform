// שלב 79 – גישה לנתונים של "וואטסאפ והורים". רק SQL, כמו repo.js: בלי החלטות עסקיות ובלי הרשאות.
const now = () => new Date().toISOString();
const one = (db, sql, ...p) => db.prepare(sql).get(...p) ?? null;
const all = (db, sql, ...p) => db.prepare(sql).all(...p);
const run = (db, sql, ...p) => db.prepare(sql).run(...p);

// ───────────── קצב ותור ─────────────
/** זמני שליחה (מילישניות) מאז רגע נתון: לסימולציה של הרצה יבשה. */
export const recentSentTimes = (db, sinceMs) =>
  all(db, "SELECT sent_at FROM wa_jobs WHERE status = 'sent' AND sent_at >= ? ORDER BY sent_at", new Date(sinceMs).toISOString()).map((r) => Date.parse(r.sent_at));

const stuckOut = (r) => ({ id: r.id, contactName: r.contact_name, status: r.status, attempts: r.attempts, maxAttempts: r.max_attempts, error: r.error, runAt: r.run_at, leaseUntil: r.lease_until, source: r.source, urgent: !!r.urgent, createdAt: r.created_at });
/** משימות "תקועות": באיחור, בניסיון חוזר, בחכירה שפגה, או שנכשלו ב-3 הימים האחרונים. */
export function stuckRows(db, { nowIso, overdueIso, failedSinceIso }) {
  return {
    overdue: all(db, "SELECT * FROM wa_jobs WHERE status = 'queued' AND attempts = 0 AND run_at <= ? ORDER BY run_at LIMIT 100", overdueIso).map(stuckOut),
    retrying: all(db, "SELECT * FROM wa_jobs WHERE status = 'queued' AND attempts > 0 ORDER BY run_at LIMIT 100").map(stuckOut),
    leases: all(db, "SELECT * FROM wa_jobs WHERE status = 'leased' AND lease_until < ? ORDER BY lease_until LIMIT 100", nowIso).map(stuckOut),
    failed: all(db, "SELECT * FROM wa_jobs WHERE status = 'failed' AND created_at >= ? ORDER BY id DESC LIMIT 100", failedSinceIso).map(stuckOut),
  };
}
export const retryFailedJobs = (db, runAtIso, sinceIso) => run(db, "UPDATE wa_jobs SET status = 'queued', attempts = 0, error = NULL, run_at = ? WHERE status = 'failed' AND created_at >= ?", runAtIso, sinceIso).changes;

// ───────────── אישורי הגעה ─────────────
/** מי כבר קיבל הודעה עם בקשת תשובה לאירוע (נשלחה בפועל), כולל מזהה הקישור לתזכורת. */
export const eventRecipients = (db, eventKey) =>
  all(db, "SELECT DISTINCT contact_id, MAX(contact_name) AS name FROM wa_jobs WHERE event_key = ? AND expects_rsvp = 1 AND status = 'sent' AND contact_id IS NOT NULL GROUP BY contact_id", eventKey);
export const eventTitleOf = (db, eventKey) =>
  one(db, "SELECT MAX(event_title) AS t FROM wa_jobs WHERE event_key = ? AND event_title IS NOT NULL", eventKey)?.t ?? one(db, "SELECT title FROM wa_events WHERE key = ?", eventKey)?.title ?? null;
export const answeredContacts = (db, eventKey) => new Set(all(db, "SELECT contact_id FROM wa_rsvp WHERE event_key = ?", eventKey).map((r) => r.contact_id));
export const hasRsvpRow = (db, eventKey, contactId) => !!one(db, "SELECT 1 FROM wa_rsvp WHERE event_key = ? AND contact_id = ?", eventKey, contactId);

// ───────────── סטטיסטיקה (בלי שמות) ─────────────
/** שליחות לפי אירוע וסוג הודעה. אין כאן שם או טלפון: רק ספירות. */
export const jobsByEvent = (db, sinceIso) =>
  all(db, `SELECT event_key AS key, MAX(event_title) AS title, MIN(created_at) AS firstAt,
      COUNT(*) AS total, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(urgent = 1) AS urgent
    FROM wa_jobs WHERE event_key IS NOT NULL AND expects_rsvp = 1 AND created_at >= ? GROUP BY event_key ORDER BY firstAt DESC LIMIT 40`, sinceIso);
export const answersByEvent = (db, sinceIso) =>
  all(db, "SELECT r.event_key AS key, r.answer, r.via, COUNT(*) AS n FROM wa_rsvp r WHERE r.event_key IN (SELECT DISTINCT event_key FROM wa_jobs WHERE event_key IS NOT NULL AND created_at >= ?) OR r.at >= ? GROUP BY r.event_key, r.answer, r.via", sinceIso, sinceIso);
export const jobsBySource = (db, sinceIso) =>
  all(db, "SELECT source, COUNT(*) AS total, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(urgent = 1) AS urgent, SUM(expects_rsvp = 1) AS asked FROM wa_jobs WHERE created_at >= ? GROUP BY source ORDER BY total DESC", sinceIso);
/** זמן מענה בדקות: מהשליחה האחרונה לאיש הקשר באירוע ועד התשובה. בלי שמות. */
export const responseMinutes = (db, sinceIso) =>
  all(db, `SELECT r.event_key AS key, r.answer, ROUND((julianday(r.at) - julianday(j.sent)) * 1440) AS minutes
    FROM wa_rsvp r JOIN (SELECT event_key, contact_id, MAX(sent_at) AS sent FROM wa_jobs WHERE expects_rsvp = 1 AND status = 'sent' GROUP BY event_key, contact_id) j
      ON j.event_key = r.event_key AND j.contact_id = r.contact_id
    WHERE r.via != 'manual' AND r.at >= ? AND j.sent <= r.at`, sinceIso);

// ───────────── קישורים קצרים ─────────────
export const linkByCode = (db, code) => one(db, "SELECT code, url, created_at AS createdAt FROM wa_links WHERE code = ?", code);
export const linkByUrl = (db, url) => one(db, "SELECT code, url, created_at AS createdAt FROM wa_links WHERE url = ?", url);
export const countLinks = (db) => one(db, "SELECT COUNT(*) AS c FROM wa_links").c;
export const insertLink = (db, code, url, by) => run(db, "INSERT INTO wa_links (code, url, created_by, created_at) VALUES (?,?,?,?)", code, url, by ?? null, now()).changes;
export const listLinks = (db) => all(db, "SELECT code, url, created_at AS createdAt FROM wa_links ORDER BY created_at DESC LIMIT 200");
export const deleteLink = (db, code) => run(db, "DELETE FROM wa_links WHERE code = ?", code).changes;

// ───────────── טיוטות שבועיות ─────────────
const draftOut = (r) => r && { id: r.id, kind: r.kind, weekStart: r.week_start, title: r.title, body: r.body, status: r.status, auto: !!r.auto, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at, approvedAt: r.approved_at, sentAt: r.sent_at };
export const getDraft = (db, id) => draftOut(one(db, "SELECT * FROM wa_drafts WHERE id = ?", id));
export const draftByWeek = (db, kind, weekStart) => draftOut(one(db, "SELECT * FROM wa_drafts WHERE kind = ? AND week_start = ?", kind, weekStart));
export const listDrafts = (db, limit = 20) => all(db, "SELECT * FROM wa_drafts ORDER BY week_start DESC, id DESC LIMIT ?", limit).map(draftOut);
export function insertDraft(db, d) {
  const t = now();
  return Number(run(db, "INSERT INTO wa_drafts (kind, week_start, title, body, status, auto, created_by, created_at, updated_at) VALUES (?,?,?,?, 'draft', ?,?,?,?)", d.kind ?? "weekly", d.weekStart, d.title, d.body, d.auto ? 1 : 0, d.createdBy ?? null, t, t).lastInsertRowid);
}
/** עדכון טקסט הטיוטה. טיוטה שאושרה או נשלחה לא משתנה בשקט: חוזרת למצב "טיוטה". */
export const updateDraft = (db, id, { title, body }) => run(db, "UPDATE wa_drafts SET title = ?, body = ?, status = CASE WHEN status = 'sent' THEN 'sent' ELSE 'draft' END, approved_at = CASE WHEN status = 'sent' THEN approved_at ELSE NULL END, updated_at = ? WHERE id = ?", title, body, now(), id).changes;
export const approveDraft = (db, id) => run(db, "UPDATE wa_drafts SET status = 'approved', approved_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'", now(), now(), id).changes;
export const markDraftSent = (db, id) => run(db, "UPDATE wa_drafts SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ? AND status = 'approved'", now(), now(), id).changes;
export const discardDraft = (db, id) => run(db, "DELETE FROM wa_drafts WHERE id = ? AND status != 'sent'", id).changes;

// ───────────── מיילים להורים וניוזלטר ─────────────
const mailOut = (r) => r && { id: r.id, email: r.email, name: r.name || "", optedOut: !!r.opted_out, token: r.token, createdAt: r.created_at };
export const listEmails = (db) => all(db, "SELECT * FROM wa_emails ORDER BY email LIMIT 500").map(mailOut);
export const countEmails = (db) => one(db, "SELECT COUNT(*) AS c FROM wa_emails").c;
export const emailByAddr = (db, email) => mailOut(one(db, "SELECT * FROM wa_emails WHERE email = ?", email));
export const emailByToken = (db, token) => mailOut(one(db, "SELECT * FROM wa_emails WHERE token = ?", token));
export const insertEmail = (db, { email, name, token }) => run(db, "INSERT INTO wa_emails (email, name, token, opted_out, created_at) VALUES (?,?,?,0,?)", email, name ?? null, token, now()).changes;
export const setEmailOptOut = (db, id, v) => run(db, "UPDATE wa_emails SET opted_out = ? WHERE id = ?", v ? 1 : 0, id).changes;
export const deleteEmail = (db, id) => run(db, "DELETE FROM wa_emails WHERE id = ?", id).changes;
export const insertNewsletter = (db, { subject, hash, recipients, by }) => Number(run(db, "INSERT INTO wa_newsletters (subject, hash, recipients, created_by, created_at) VALUES (?,?,?,?,?)", subject, hash, recipients, by ?? null, now()).lastInsertRowid);
export const newsletterSince = (db, hash, sinceIso) => one(db, "SELECT id, created_at AS createdAt FROM wa_newsletters WHERE hash = ? AND created_at >= ?", hash, sinceIso);
export const listNewsletters = (db) => all(db, "SELECT id, subject, recipients, created_at AS createdAt FROM wa_newsletters ORDER BY id DESC LIMIT 20");

// ───────────── סיכומי פעולות (לניוזלטר) ─────────────
/** פעולות מהיומנים של כולם בטווח תאריכים, עם הסיכום (conclusion_note) והערך המוביל. כל פעולה פעם אחת. */
export const scheduleBetween = (db, from, to) =>
  all(db, `SELECT s.date, s.time, s.group_label AS groupLabel, COALESCE(s.title, a.title) AS title, a.leading_value AS leadingValue, a.conclusion_note AS conclusion, a.id AS activityId
    FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id
    WHERE s.date >= ? AND s.date <= ? AND s.dismissed = 0 AND COALESCE(s.title, a.title) IS NOT NULL
    ORDER BY s.date, s.time, s.id LIMIT 300`, from, to);
export const teamEventsBetween = (db, from, to) =>
  all(db, "SELECT date, title, age_group AS groupLabel, note FROM team_events WHERE date >= ? AND date <= ? ORDER BY date, id LIMIT 100", from, to);
