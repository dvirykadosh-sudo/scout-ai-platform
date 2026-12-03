// שלב 79 – וואטסאפ והורים: תזכורת אחת למי שלא ענה, סימון ידני "ההורה אישר", שליחת טיוטה שבועית שאושרה,
// סטטיסטיקה בלי שמות, ניוזלטר במייל, והתראה כשהגשר מתנתק.
import crypto from "node:crypto";
import * as repo from "./repo.js";
import * as repo79 from "./repo79.js";
import { enqueueMany } from "./queue.js";
import { reminderFor, LANGS } from "./library79.js";
import { bridgeIsUp, liveStatus } from "./status.js";
import { escapeHtml } from "../email.js";

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

// ───────────── אישורי הגעה ואישורי הורים ─────────────
/** תיאור האירוע לתצוגה: כותרת, סוג (rsvp או approval) וסיכום. null אם האירוע לא קיים. */
export function eventDetail(db, key) {
  const ev = repo.eventByKey(db, key);
  const title = ev?.title ?? repo79.eventTitleOf(db, key);
  const summary = repo.rsvpSummary(db, key);
  if (!ev && !title && !summary.people.length) return null; // אירוע בלי כותרת (למשל משידור ישן) עדיין מוצג לפי המפתח, אם יש בו הודעות או תשובות
  return { key, title: title || key, kind: ev?.kind ?? (String(key).startsWith("ap:") ? "approval" : "rsvp"), summary };
}

/**
 * תזכורת אחת למי שעוד לא ענה. מפתח הכפילות קבוע לכל (אירוע, איש קשר), ולכן גם אם לוחצים פעמיים
 * או חוזרים אחרי שבוע, לאף אחד לא נשלחת תזכורת שנייה.
 */
export function remindNonResponders(db, settings, key, { lang = "he", text, urgent = false, by } = {}) {
  const ev = eventDetail(db, key);
  if (!ev) return { error: "האירוע לא נמצא" };
  const none = ev.summary.people.filter((p) => !p.answer);
  if (!none.length) return { queued: 0, skipped: [], note: "כולם ענו, אין למי לשלוח תזכורת." };
  if (!(lang in LANGS)) return { error: "שפה לא נתמכת" };
  const body = String(text || "").trim() || reminderFor({ kind: ev.kind, lang, title: ev.title });
  const contacts = none.map((p) => repo.getContact(db, p.id)).filter(Boolean);
  const out = enqueueMany(db, settings, contacts, () => ({ text: body }), {
    source: "rsvp-remind", eventKey: key, eventTitle: ev.title, expectsRsvp: true, dedupeKey: `rsvp-remind:${key}`, urgent, createdBy: by,
  });
  return { queued: out.created.length, skipped: out.skipped, text: body };
}

/** סימון ידני: ההורה אישר (yes), סירב (no), אולי (maybe), או ביטול הסימון (null). נרשם עם via=manual. */
export function markAnswer(db, key, contactId, answer) {
  if (!eventDetail(db, key)) return { error: "האירוע לא נמצא" };
  if (!repo.getContact(db, contactId)) return { error: "איש הקשר לא נמצא" };
  if (answer === null) repo.clearRsvp(db, key, contactId);
  else repo.setRsvp(db, key, contactId, answer, "manual");
  return { ok: true, summary: repo.rsvpSummary(db, key) };
}

// ───────────── טיוטה שבועית: שליחה אחרי אישור ─────────────
/** שולח טיוטה שאושרה לנמענים שנבחרו. מפתח כפילות לכל (שבוע, איש קשר): שליחה שנייה של אותו שבוע לא תיצור כפילות. */
export function sendDraft(db, settings, draft, contacts, { urgent = false, by } = {}) {
  if (draft.status !== "approved") return { error: draft.status === "sent" ? "הטיוטה כבר נשלחה" : "הטיוטה עוד לא אושרה" };
  const out = enqueueMany(db, settings, contacts, () => ({ text: draft.body }), { source: "weekly", dedupeKey: `weekly:${draft.weekStart}`, urgent, createdBy: by });
  if (out.created.length) repo79.markDraftSent(db, draft.id);
  return out;
}

// ───────────── סטטיסטיקה בלי שמות ─────────────
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const pct = (n, d) => (d ? Math.round((n / d) * 100) : null);

/**
 * שיעורי מענה לפי אירוע ולפי סוג הודעה, ב-N ימים אחרונים. הפלט כולל רק ספירות וממוצעים:
 * אין בו שם, טלפון או מזהה של איש קשר, ולכן אפשר להציג אותו לכל מי שרואה את המסך.
 */
export function answerStats(db, nowMs = Date.now(), days = 60) {
  const since = iso(nowMs - Math.min(365, Math.max(1, days)) * DAY);
  const events = repo79.jobsByEvent(db, since);
  const ans = repo79.answersByEvent(db, since);
  const mins = repo79.responseMinutes(db, since);
  const byEvent = events.map((e) => {
    const a = ans.filter((x) => x.key === e.key);
    const n = (k) => a.filter((x) => x.answer === k).reduce((s, x) => s + x.n, 0);
    const answered = a.reduce((s, x) => s + x.n, 0);
    const kind = repo.eventByKey(db, e.key)?.kind ?? (String(e.key).startsWith("ap:") ? "approval" : "rsvp");
    return {
      key: e.key, title: e.title || "ללא כותרת", kind, sent: e.sent ?? 0, failed: e.failed ?? 0, urgent: e.urgent ?? 0,
      yes: n("yes"), no: n("no"), maybe: n("maybe"), answered, rate: pct(answered, e.sent ?? 0),
      manual: a.filter((x) => x.via === "manual").reduce((s, x) => s + x.n, 0),
      medianMinutes: median(mins.filter((m) => m.key === e.key).map((m) => m.minutes)),
    };
  });
  const bySource = repo79.jobsBySource(db, since).map((r) => ({ source: r.source, total: r.total, sent: r.sent ?? 0, failed: r.failed ?? 0, urgent: r.urgent ?? 0, asked: r.asked ?? 0 }));
  const totalSent = byEvent.reduce((s, e) => s + e.sent, 0);
  const totalAnswered = byEvent.reduce((s, e) => s + Math.min(e.answered, e.sent), 0);
  return { days, since, byEvent, bySource, overall: { sent: totalSent, answered: totalAnswered, rate: pct(totalAnswered, totalSent), medianMinutes: median(mins.map((m) => m.minutes)) } };
}

// ───────────── ניוזלטר במייל ─────────────
const EMAIL = /^[^\s@<>"',;()]{1,64}@[^\s@<>"',;()]{1,80}\.[A-Za-z]{2,}$/;
export const MAX_EMAILS = 300;
export const validEmail = (e) => EMAIL.test(String(e ?? "").trim()) && String(e).length <= 120;

/** מוסיף כתובות מייל (אחת בכל שורה או מופרדות בפסיק). כתובת קיימת לא נוספת שוב, ומי שהסיר את עצמו נשאר מוסר. */
export function addEmails(db, raw) {
  const parts = String(raw ?? "").split(/[\n,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out = { added: 0, existing: 0, invalid: [], limit: false };
  for (const p of parts) {
    const m = /^(.*?)<([^>]+)>$/.exec(p);
    const email = (m ? m[2] : p).trim();
    const name = m ? m[1].trim().slice(0, 60) : "";
    if (!validEmail(email)) { out.invalid.push(p.slice(0, 40)); continue; }
    if (repo79.emailByAddr(db, email)) { out.existing++; continue; }
    if (repo79.countEmails(db) >= MAX_EMAILS) { out.limit = true; break; }
    repo79.insertEmail(db, { email, name, token: crypto.randomBytes(16).toString("hex") });
    out.added++;
  }
  return out;
}

/** פעולות מהשבועיים האחרונים שאפשר לצרף לניוזלטר: כותרת, תאריך וסיכום (ממצא הפעולה או הערך המוביל). */
export function newsletterCandidates(db, from, to) {
  const seen = new Set();
  const out = [];
  for (const r of repo79.scheduleBetween(db, from, to)) {
    const k = `${r.date}|${r.title}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ date: r.date, title: r.title, group: r.groupLabel || "", summary: String(r.conclusion || (r.leadingValue ? `ערך מוביל: ${r.leadingValue}` : "")).slice(0, 400), hasSummary: !!r.conclusion });
  }
  return out;
}

const SIG = "צוות שבט מעוז";
/** בונה את המייל. כל טקסט עובר escapeHtml, ובתחתית קישור הסרה אישי. */
export function renderNewsletter({ subject, intro, items, unsubUrl }) {
  const li = items.map((i) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e6e0f5"><b style="color:#3b1f7a">${escapeHtml(i.title)}</b>${i.date ? `<span style="color:#7a6aa8;font-size:13px"> · ${escapeHtml(i.date.split("-").reverse().slice(0, 2).join("."))}</span>` : ""}${i.summary ? `<div style="margin-top:4px;color:#2b2540">${escapeHtml(i.summary)}</div>` : ""}</td></tr>`).join("");
  const html = `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f6f3fc;font-family:Arial,sans-serif"><div style="max-width:560px;margin:24px auto;background:#ffffff;border-radius:14px;padding:24px;color:#1b1630"><h2 style="margin-top:0;color:#3b1f7a">${escapeHtml(subject)}</h2>${intro ? `<p style="font-size:16px;line-height:1.6">${escapeHtml(intro).replace(/\n/g, "<br>")}</p>` : ""}<table style="width:100%;border-collapse:collapse;font-size:15px">${li}</table><p style="margin-top:20px">${SIG}</p><p style="font-size:12px;color:#6b5f8f;margin-bottom:0">קיבלתם את המכתב כי נרשמתם לעדכוני ההורים. להסרה מהרשימה: <a href="${escapeHtml(unsubUrl)}">לחצו כאן</a>.</p></div></body></html>`;
  const text = `${subject}\n\n${intro ? `${intro}\n\n` : ""}${items.map((i) => `• ${i.title}${i.summary ? ` — ${i.summary}` : ""}`).join("\n")}\n\n${SIG}\nלהסרה מהרשימה: ${unsubUrl}`;
  return { html, text };
}

/** שולח ניוזלטר דרך תור המיילים של האתר. אותו תוכן לא יישלח פעמיים בתוך 24 שעות. */
export function sendNewsletter(db, mailer, { subject, intro = "", items, by, publicUrl, nowMs = Date.now() }) {
  const subj = String(subject ?? "").trim();
  if (subj.length < 3 || subj.length > 120) return { error: "הנושא צריך להיות בין 3 ל-120 תווים" };
  if (!items?.length || items.length > 15) return { error: "צריך לבחור בין פעולה אחת ל-15 פעולות" };
  if (!publicUrl) return { error: "כתובת האתר הציבורית לא מוגדרת (PUBLIC_URL), ולכן אי אפשר ליצור קישור הסרה" };
  const recipients = repo79.listEmails(db).filter((e) => !e.optedOut);
  if (!recipients.length) return { error: "אין נמענים פעילים ברשימה" };
  const hash = crypto.createHash("sha1").update(JSON.stringify([subj, intro, items])).digest("hex");
  if (repo79.newsletterSince(db, hash, iso(nowMs - DAY))) return { error: "אותו מכתב כבר נשלח ב-24 השעות האחרונות. לא נשלח שוב." };
  const base = publicUrl.replace(/\/+$/, "");
  for (const r of recipients) {
    const { html } = renderNewsletter({ subject: subj, intro, items, unsubUrl: `${base}/api/wa/unsub/${r.token}` });
    mailer.enqueue(subj, html, r.email);
  }
  repo79.insertNewsletter(db, { subject: subj, hash, recipients: recipients.length, by });
  return { queued: recipients.length };
}

// ───────────── התראה כשהגשר מתנתק ─────────────
const GRACE_MS = 90_000; // התנתקות קצרה (הפעלה מחדש של השרת או של הגשר) לא מתריעה
const RECENT_USE_MS = DAY; // מתריעים רק אם הגשר נראה בשבוע האחרון (פי 7 מהקבוע הזה, ראו bridgeAlert)
const BOOT_MS = process.env.NODE_ENV === "test" ? 0 : Date.now(); // אחרי הפעלה מחדש של השרת הגשר צריך כמה שניות להתחבר
let watch = { downSince: null, alerted: false };
export const resetBridgeWatch = () => { watch = { downSince: null, alerted: false }; };

/** האם להציג התראת "הגשר מנותק": הגשר התחבר לאחרונה ועכשיו לא, כבר יותר מ-90 שניות. */
export function bridgeAlert(db, nowMs = Date.now()) {
  const bridges = repo.listBridges(db).filter((b) => !b.revokedAt);
  const lastSeen = Math.max(0, ...bridges.map((b) => Date.parse(b.lastSeenAt || 0) || 0));
  const used = lastSeen && nowMs - lastSeen < RECENT_USE_MS * 7; // הגשר נראה בשבוע האחרון
  const up = bridgeIsUp(nowMs);
  const since = !up && used ? Math.max(lastSeen, 0) : null;
  const down = !!since && nowMs - since >= GRACE_MS && nowMs - BOOT_MS >= GRACE_MS * 2;
  return { down, sinceMs: down ? since : null, state: liveStatus(nowMs).state, queued: repo.queuedCount(db) };
}

/** נקרא בכל פעימת תזמון. שולח התראה לאדמינים פעם אחת בכל ניתוק, ועוד הודעה אחת כשהגשר חוזר. */
export function bridgeWatchTick(db, nowMs, notify) {
  const a = bridgeAlert(db, nowMs);
  if (a.down) {
    watch.downSince ??= nowMs;
    if (!watch.alerted) {
      watch.alerted = true;
      notify?.(db, "wa", `הגשר של הוואטסאפ מנותק${a.queued ? ` ו-${a.queued} הודעות ממתינות בתור` : ""}. בדקו שהמחשב דלוק, שהאפליקציה של הגשר רצה, ושהטלפון מחובר לאינטרנט.`, "/whatsapp");
      return "alerted";
    }
  } else if (watch.alerted && bridgeIsUp(nowMs)) {
    notify?.(db, "wa", "הגשר של הוואטסאפ חזר לפעול. ההודעות בתור ימשיכו לצאת.", "/whatsapp");
    resetBridgeWatch();
    return "recovered";
  } else if (!a.down && !watch.alerted) {
    watch.downSince = null;
  }
  return null;
}
