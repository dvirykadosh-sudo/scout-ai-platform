// שלב 79 – נתיבי "וואטסאפ והורים". כולם לאדמין בלבד (requireAdmin), חוץ משני נתיבים ציבוריים בלי מידע אישי:
//   GET /l/:code            הפניה מקישור קצר. בלי יומן ובלי ספירת קליקים
//   GET /api/wa/unsub/:token  הסרה מניוזלטר לפי קוד אישי שנשלח במייל
import { z } from "zod";
import * as repo from "./repo.js";
import * as repo79 from "./repo79.js";
import { loadSettings } from "./settings.js";
import { validateTemplate } from "./templates.js";
import { KINDS, LANGS, PARENT_LIBRARY } from "./library79.js";
import { board, dryRun, stuck } from "./antiban79.js";
import { bridgeIsUp } from "./status.js";
import { createWeeklyDraft, weekStartFor } from "./weekly79.js";
import { addEmails, answerStats, eventDetail, markAnswer, newsletterCandidates, remindNonResponders, renderNewsletter, sendDraft, sendNewsletter } from "./parents79.js";
import { isCode, resolve, shorten } from "./links79.js";
import { addDays } from "./site-data.js";
import { DEFAULT_TEMPLATES } from "./defaults.js";
import { ilParts } from "./il-time.js";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const item = z.object({ title: z.string().trim().min(1).max(100), summary: z.string().trim().max(400).default(""), date: date.optional().or(z.literal("")).default("") }).strict();
const idList = z.array(z.number().int()).min(1).max(60);

export function registerParents79Routes(app, { db, limiter, fail, requireAdmin, audit, mailer, publicUrl }) {
  const lim = limiter(60_000, 240);
  const A = requireAdmin();
  const bad = (res, msg, code = 400) => res.status(code).json(fail(code === 404 ? "NOT_FOUND" : "VALIDATION", msg));
  const idOf = (req) => Number(req.params.id);
  const keyOf = (req) => String(req.params.key).slice(0, 80);
  const who = (req) => req.user.username;

  // ───────────── ספריית תבניות להורים ─────────────
  app.get("/api/admin/wa/library79", lim, A, (req, res) => {
    const have = new Set(repo.listTemplates(db).map((t) => t.name));
    res.json({
      langs: LANGS,
      kinds: KINDS,
      items: PARENT_LIBRARY.map((t) => ({ id: t.id, kind: t.kind, lang: t.lang, dir: t.dir, name: t.name, body: t.body, rsvp: t.rsvp, fields: t.fields, installed: have.has(t.name) })),
      note: "הנוסחים נכתבו ביד ולא בתרגום מכונה. מומלץ שדובר/ת השפה יעבור/תעבור עליהם לפני השימוש הראשון.",
    });
  });
  app.post("/api/admin/wa/library79/install", lim, A, (req, res) => {
    const v = z.object({ ids: z.array(z.string().max(30)).max(40).optional(), lang: z.enum(["he", "ar", "ru", "en"]).optional() }).strict().parse(req.body ?? {});
    const pick = PARENT_LIBRARY.filter((t) => (v.ids ? v.ids.includes(t.id) : true) && (v.lang ? t.lang === v.lang : true));
    if (!pick.length) return bad(res, "לא נבחרו תבניות");
    // תבניות ברירת המחדל נוצרות רק כשהרשימה ריקה. בלי השורה הזו, התקנת הספרייה לפני הכניסה הראשונה ללשונית התבניות הייתה מדלגת עליהן לתמיד
    if (!repo.countTemplates(db)) for (const t of DEFAULT_TEMPLATES) repo.insertTemplate(db, t);
    const have = new Set(repo.listTemplates(db).map((t) => t.name));
    let added = 0, skipped = 0;
    for (const t of pick) {
      if (have.has(t.name)) { skipped++; continue; }
      const chk = validateTemplate(t.body);
      if (!chk.ok) return bad(res, `תבנית בספרייה לא תקינה: ${t.id}`, 500);
      repo.insertTemplate(db, { name: t.name, category: t.category, body: t.body });
      added++;
    }
    audit(db, who(req), "wa.library.install", { added });
    res.json({ added, skipped });
  });

  // ───────────── הודעה שבועית להורים ─────────────
  app.get("/api/admin/wa/drafts79", lim, A, (req, res) => res.json({ drafts: repo79.listDrafts(db), nextWeekStart: weekStartFor(), today: ilParts().date }));
  app.post("/api/admin/wa/drafts79/weekly", lim, A, (req, res) => {
    const v = z.object({ weekStart: date.optional(), rebuild: z.boolean().optional() }).strict().parse(req.body ?? {});
    const ws = v.weekStart ?? weekStartFor();
    if (ilParts(Date.parse(`${ws}T12:00:00Z`)).weekday !== 0) return bad(res, "שבוע מתחיל ביום ראשון");
    const r = createWeeklyDraft(db, { weekStart: ws, by: who(req), rebuild: v.rebuild });
    audit(db, who(req), "wa.draft.weekly", { weekStart: ws, created: r.created });
    res.status(r.created ? 201 : 200).json(r);
  });
  app.put("/api/admin/wa/drafts79/:id", lim, A, (req, res) => {
    const v = z.object({ title: z.string().trim().min(2).max(120), body: z.string().min(1).max(4000) }).strict().parse(req.body ?? {});
    const d = repo79.getDraft(db, idOf(req));
    if (!d) return bad(res, "הטיוטה לא נמצאה", 404);
    if (d.status === "sent") return bad(res, "טיוטה שנשלחה לא נערכת. אפשר ליצור הודעה חדשה", 409);
    repo79.updateDraft(db, d.id, v);
    res.json(repo79.getDraft(db, d.id));
  });
  app.post("/api/admin/wa/drafts79/:id/approve", lim, A, (req, res) => {
    const d = repo79.getDraft(db, idOf(req));
    if (!d) return bad(res, "הטיוטה לא נמצאה", 404);
    if (d.status !== "draft") return bad(res, d.status === "sent" ? "הטיוטה כבר נשלחה" : "הטיוטה כבר אושרה", 409);
    repo79.approveDraft(db, d.id);
    audit(db, who(req), "wa.draft.approve", { id: d.id });
    res.json(repo79.getDraft(db, d.id));
  });
  app.post("/api/admin/wa/drafts79/:id/send", lim, A, (req, res) => {
    const v = z.object({ contactIds: idList, confirmTrainees: z.boolean().optional(), urgent: z.boolean().optional() }).strict().parse(req.body ?? {});
    const d = repo79.getDraft(db, idOf(req));
    if (!d) return bad(res, "הטיוטה לא נמצאה", 404);
    const contacts = v.contactIds.map((id) => repo.getContact(db, id)).filter(Boolean);
    if (!contacts.length) return bad(res, "לא נמצאו אנשי קשר");
    if (contacts.some((c) => c.audience === "trainees") && !v.confirmTrainees) return bad(res, "בין הנמענים יש אנשי קשר מקהל חניכים. יש לאשר במפורש לפני שליחה.");
    const out = sendDraft(db, loadSettings(db), d, contacts, { urgent: !!v.urgent, by: who(req) });
    if (out.error) return bad(res, out.error, 409);
    audit(db, who(req), "wa.draft.send", { id: d.id, count: out.created.length });
    res.json({ ...out, draft: repo79.getDraft(db, d.id) });
  });
  app.delete("/api/admin/wa/drafts79/:id", lim, A, (req, res) => (repo79.discardDraft(db, idOf(req)) ? res.json({ ok: true }) : bad(res, "הטיוטה לא נמצאה או כבר נשלחה", 404)));

  // ───────────── אישורי הגעה ואישורי הורים ─────────────
  app.get("/api/admin/wa/rsvp79/:key", lim, A, (req, res) => {
    const d = eventDetail(db, keyOf(req));
    return d ? res.json(d) : bad(res, "האירוע לא נמצא", 404);
  });
  app.post("/api/admin/wa/rsvp79/:key/remind", lim, A, (req, res) => {
    const v = z.object({ lang: z.enum(["he", "ar", "ru", "en"]).default("he"), text: z.string().trim().max(1000).optional(), urgent: z.boolean().optional() }).strict().parse(req.body ?? {});
    const out = remindNonResponders(db, loadSettings(db), keyOf(req), { ...v, by: who(req) });
    if (out.error) return bad(res, out.error, 404);
    audit(db, who(req), "wa.rsvp.remind", { key: keyOf(req), queued: out.queued });
    res.json(out);
  });
  app.put("/api/admin/wa/rsvp79/:key/contacts/:id", lim, A, (req, res) => {
    const v = z.object({ answer: z.enum(["yes", "no", "maybe"]).nullable() }).strict().parse(req.body ?? {});
    const out = markAnswer(db, keyOf(req), idOf(req), v.answer);
    if (out.error) return bad(res, out.error, 404);
    audit(db, who(req), "wa.rsvp.mark", { key: keyOf(req), contactId: idOf(req), answer: v.answer });
    res.json(out);
  });
  app.get("/api/admin/wa/stats79", lim, A, (req, res) => res.json(answerStats(db, Date.now(), Math.min(365, Math.max(1, Number(req.query.days) || 60)))));

  // ───────────── לוח Anti-Ban, הרצה יבשה והודעות תקועות ─────────────
  app.get("/api/admin/wa/antiban79", lim, A, (req, res) => res.json(board(db, loadSettings(db))));
  app.post("/api/admin/wa/dryrun79", lim, A, (req, res) => {
    const v = z.object({ count: z.number().int().min(1).max(500).optional(), contactIds: z.array(z.number().int()).max(500).optional(), text: z.string().max(4000).default(""), sameText: z.boolean().default(true), urgent: z.boolean().default(false) }).strict().parse(req.body ?? {});
    let count = v.count ?? 0, skippedOptOut = 0;
    if (v.contactIds?.length) {
      const cs = v.contactIds.map((id) => repo.getContact(db, id)).filter(Boolean);
      skippedOptOut = cs.filter((c) => c.optedOut).length;
      count = cs.filter((c) => !c.optedOut).length;
    }
    if (!count) return bad(res, "לא נבחרו נמענים");
    res.json({ ...dryRun(db, loadSettings(db), { count, text: v.text, sameText: v.sameText, urgent: v.urgent, bridgeUp: bridgeIsUp() }), skippedOptOut });
  });
  app.get("/api/admin/wa/stuck79", lim, A, (req, res) => res.json(stuck(db, loadSettings(db))));
  app.post("/api/admin/wa/stuck79/retry-failed", lim, A, (req, res) => {
    const n = repo79.retryFailedJobs(db, new Date().toISOString(), new Date(Date.now() - 3 * 86_400_000).toISOString());
    audit(db, who(req), "wa.stuck.retry", { n });
    res.json({ retried: n });
  });

  // ───────────── קישורים קצרים בלי מעקב ─────────────
  app.get("/api/admin/wa/links79", lim, A, (req, res) => res.json({ links: repo79.listLinks(db), base: publicUrl || null }));
  app.post("/api/admin/wa/links79", lim, A, (req, res) => {
    const v = z.object({ url: z.string().trim().min(8).max(2000) }).strict().parse(req.body ?? {});
    if (!publicUrl) return bad(res, "כתובת האתר הציבורית לא מוגדרת (PUBLIC_URL)");
    const r = shorten(db, v.url, who(req));
    if (!r.ok) return bad(res, r.reason === "limit" ? "יש כבר 500 קישורים קצרים. מחקו ישנים" : "הכתובת לא מתאימה לקיצור (רק http או https, בלי שם משתמש, ובלי כתובת IP)");
    res.status(r.reused ? 200 : 201).json({ code: r.code, url: r.url, short: `${publicUrl.replace(/\/+$/, "")}/l/${r.code}`, reused: !!r.reused });
  });
  app.delete("/api/admin/wa/links79/:code", lim, A, (req, res) => (repo79.deleteLink(db, String(req.params.code)) ? res.json({ ok: true }) : bad(res, "הקישור לא נמצא", 404)));

  const redirectLim = limiter(60_000, 120);
  /** הפניה ציבורית. בכוונה לא כותבת שום דבר למסד או ליומן: אין ספירה, אין כתובת IP, אין מי-לחץ-מתי. */
  app.get("/l/:code", redirectLim, (req, res) => {
    const url = isCode(req.params.code) ? resolve(db, req.params.code) : null;
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" });
    if (!url) return res.status(404).type("text/plain; charset=utf-8").send("הקישור לא נמצא או שהוסר.");
    res.redirect(302, url);
  });

  // ───────────── מיילים להורים וניוזלטר ─────────────
  app.get("/api/admin/wa/emails79", lim, A, (req, res) => res.json({ emails: repo79.listEmails(db).map(({ token, ...e }) => e), newsletters: repo79.listNewsletters(db), mailReady: !!mailer }));
  app.post("/api/admin/wa/emails79", lim, A, (req, res) => {
    const v = z.object({ raw: z.string().max(20_000) }).strict().parse(req.body ?? {});
    const out = addEmails(db, v.raw);
    audit(db, who(req), "wa.emails.add", { added: out.added });
    res.status(out.added ? 201 : 200).json(out);
  });
  app.put("/api/admin/wa/emails79/:id", lim, A, (req, res) => {
    const v = z.object({ optedOut: z.boolean() }).strict().parse(req.body ?? {});
    return repo79.setEmailOptOut(db, idOf(req), v.optedOut) ? res.json({ ok: true }) : bad(res, "הכתובת לא נמצאה", 404);
  });
  app.delete("/api/admin/wa/emails79/:id", lim, A, (req, res) => (repo79.deleteEmail(db, idOf(req)) ? res.json({ ok: true }) : bad(res, "הכתובת לא נמצאה", 404)));
  app.get("/api/admin/wa/newsletter79/candidates", lim, A, (req, res) => {
    const to = date.safeParse(req.query.to).data ?? ilParts().date;
    const from = date.safeParse(req.query.from).data ?? addDays(to, -13);
    res.json({ from, to, items: newsletterCandidates(db, from, to) });
  });
  const nl = z.object({ subject: z.string().trim().min(3).max(120), intro: z.string().trim().max(1000).default(""), items: z.array(item).min(1).max(15) }).strict();
  app.post("/api/admin/wa/newsletter79/preview", lim, A, (req, res) => {
    const v = nl.parse(req.body ?? {});
    res.json(renderNewsletter({ ...v, unsubUrl: `${(publicUrl || "https://example.org").replace(/\/+$/, "")}/api/wa/unsub/PREVIEW` }));
  });
  app.post("/api/admin/wa/newsletter79/send", lim, A, (req, res) => {
    const v = nl.parse(req.body ?? {});
    if (!mailer) return bad(res, "שליחת מייל לא מוגדרת בשרת", 409);
    const out = sendNewsletter(db, mailer, { ...v, by: who(req), publicUrl });
    if (out.error) return bad(res, out.error, 409);
    audit(db, who(req), "wa.newsletter.send", { recipients: out.queued });
    res.json(out);
  });

  /** הסרה מהניוזלטר: ציבורי, לפי קוד אישי באורך 128 ביט. הדף פשוט בכוונה (מדיניות ה-API לא מאפשרת סגנון). */
  const unsubLim = limiter(60_000, 30);
  const page = (msg) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>הסרה מרשימת התפוצה</title></head><body><p>${msg}</p></body></html>`;
  app.get("/api/wa/unsub/:token", unsubLim, (req, res) => {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    const token = String(req.params.token);
    const row = /^[0-9a-f]{32}$/.test(token) ? repo79.emailByToken(db, token) : null;
    if (!row) return res.status(404).type("html").send(page("הקישור לא תקין או שכבר לא בתוקף."));
    if (!row.optedOut) repo79.setEmailOptOut(db, row.id, true);
    res.type("html").send(page("הוסרתם מרשימת התפוצה. לא תקבלו מאיתנו עוד מכתבים. תודה, צוות שבט מעוז."));
  });
}
