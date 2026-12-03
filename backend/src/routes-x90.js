// שלב 90: אינטגרציות וייצוא.
//  • ייצוא פעולה: Markdown, טקסט פשוט, טקסט מעוצב למייל ולטלגרם, QR כ-SVG, עמוד הדפסה (חלופה ל-PDF כשאין soffice).
//  • "הוסף ליומן" לאירוע אחד: קישור Google וקובץ ICS (לאפל ולאאוטלוק).
//  • ייבוא הדבקה מ-Google Docs (כותרות ורשימות), וייבוא Markdown.
//  • API ציבורי לקריאה בלבד עם אסימון אישי (/api/v1), מגבלת קצב ותיעוד ב-OpenAPI.
//  • Webhooks לאירועים (פעולה נוצרה, אישור הגעה) עם חתימת HMAC, ניסיונות חוזרים והגנה מ-SSRF.
//  • גיבוי אישי (כל הפעולות והמסמכים שלי) וייבוא עם מיזוג בטוח, בלי דריסה.
//  • CSV של השבט לפי הרשאה עם רישום ביומן, vCard לאנשי קשר לחירום של טופס הצהרות, הטמעה לקריאה בלבד,
//    קישורים קצרים פנימיים, ותור ייצוא ברקע עם הודעה כשהקובץ מוכן.
import { openField } from "./sec91.js";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { getActivity, insertActivity, rowToActivity } from "./activities.js";
import { buildBookletDocx } from "./docx.js";
import { buildIcs } from "./organizer.js";
import { notify } from "./notify.js";
import { heavyJobs } from "./perf88-core.js";
import { newActivityStatus } from "./routes-extra.js";
import { setX90Sender } from "./x90-events.js";
import { activityMarkdown, activityText, blocksToActivity, embedHtml, googleCalendarUrl, markdownToActivity, parsePastedHtml, shareText, signWebhook, vcards, webhookUrlOk } from "./x90.js";

export const X90_SCHEMA = `
CREATE TABLE IF NOT EXISTS x90_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_x90_tokens_user ON x90_tokens(user_id);
CREATE TABLE IF NOT EXISTS x90_hooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  secret TEXT NOT NULL,
  created_at TEXT NOT NULL,
  disabled_at TEXT,
  fails INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_x90_hooks_user ON x90_hooks(user_id);
CREATE TABLE IF NOT EXISTS x90_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hook_id INTEGER NOT NULL REFERENCES x90_hooks(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  status INTEGER,
  error TEXT,
  attempt INTEGER NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_x90_deliveries_hook ON x90_deliveries(hook_id, id);
CREATE TABLE IF NOT EXISTS x90_links (
  code TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  user_id INTEGER,
  hits INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_x90_links_path ON x90_links(path);
`;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
/** שלבי מסמך מקובץ חיצוני (גיבוי, ייבוא): רק השדות המוכרים, באורכים המותרים, עד 60 שלבים */
export const safeBlocks = (blocks) =>
  (Array.isArray(blocks) ? blocks : []).slice(0, 60).map((b) => ({
    id: crypto.randomBytes(5).toString("hex"),
    title: str(b?.title, 120),
    kind: "free",
    minutes: Number.isInteger(b?.minutes) && b.minutes >= 0 && b.minutes <= 300 ? b.minutes : null,
    text: str(b?.text, 20000),
    note: str(b?.note, 5000),
    done: false,
  }));
export const HOOK_EVENTS = ["activity.created", "rsvp.new"];
const originOf = (req) => `${req.protocol}://${req.get("host")}`;

/* ───────────── אירועים ו-Webhooks ───────────── */

/** שולח אירוע לכל ה-Webhooks הפעילים של המשתמש שנרשמו אליו. לא חוסם את הבקשה. */
export function emitX90(db, userId, event, data, { fetchImpl = globalThis.fetch, resolve = dns.lookup } = {}) {
  if (!userId || !db.__x90) return;
  const hooks = db.prepare("SELECT * FROM x90_hooks WHERE user_id = ? AND disabled_at IS NULL").all(userId).filter((h) => h.events.split(",").includes(event));
  for (const h of hooks) void deliver(db, h, event, data, { fetchImpl, resolve });
}

/** כתובת פרטית אחרי פענוח DNS (הגנה מ-DNS rebinding): בודקים את ה-IP שהשם באמת מצביע עליו */
const privateIp = (ip) => {
  if (net.isIPv6(ip)) return ip === "::1" || /^f[cd]|^fe80|^::ffff:(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
};

export async function deliver(db, h, event, data, { fetchImpl = globalThis.fetch, resolve = dns.lookup, attempts = 3, backoffMs = 2000 } = {}) {
  const body = JSON.stringify({ event, at: nowIso(), data });
  const log = (attempt, status, error) => db.prepare("INSERT INTO x90_deliveries (hook_id, event, status, error, attempt, at) VALUES (?,?,?,?,?,?)").run(h.id, event, status ?? null, error ?? null, attempt, nowIso());
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const host = new URL(h.url).hostname;
      const addr = net.isIP(host) ? host : (await resolve(host)).address;
      if (privateIp(addr)) {
        log(attempt, null, "PRIVATE_ADDRESS");
        return false;
      }
      const sig = signWebhook(h.secret, body);
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetchImpl(h.url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "ShevetMaoz-Webhook/1", "x-maoz-event": event, "x-maoz-signature": sig.header }, body, redirect: "manual", signal: ctrl.signal }).finally(() => clearTimeout(t));
      log(attempt, r.status, r.ok ? null : `HTTP ${r.status}`);
      if (r.ok) {
        db.prepare("UPDATE x90_hooks SET fails = 0 WHERE id = ?").run(h.id);
        return true;
      }
      if (r.status < 500 && r.status !== 429) break; // שגיאת לקוח: אין טעם לנסות שוב
    } catch (e) {
      log(attempt, null, String(e?.name === "AbortError" ? "TIMEOUT" : e?.code || e?.message || e).slice(0, 120));
    }
    if (attempt < attempts) await new Promise((r) => setTimeout(r, backoffMs * attempt));
  }
  // 10 כישלונות רצופים: ה-Webhook מושבת, והבעלים מקבל הודעה
  const f = db.prepare("UPDATE x90_hooks SET fails = fails + 1 WHERE id = ? RETURNING fails").get(h.id)?.fails ?? 0;
  if (f >= 10) {
    db.prepare("UPDATE x90_hooks SET disabled_at = ? WHERE id = ?").run(nowIso(), h.id);
    notify(db, h.user_id, "system", "Webhook הושבת אחרי 10 כישלונות רצופים. אפשר להפעיל אותו מחדש באזור האינטגרציות.", "/account#integrations");
  }
  return false;
}

/* ───────────── הרשמה ───────────── */

export function registerX90Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth }) {
  db.exec(X90_SCHEMA);
  db.__x90 = true;
  setX90Sender((d, userId, event, data) => emitX90(d, userId, event, data, { fetchImpl: app.locals.x90Fetch ?? globalThis.fetch, resolve: app.locals.x90Resolve ?? dns.lookup }));
  const notFound = (res, msg = "לא נמצא") => res.status(404).json(fail("NOT_FOUND", msg));
  const noStore = (res) => res.set("Cache-Control", "private, no-store");
  const lim = limiter(60_000, 60);
  const writeLim = limiter(15 * 60_000, 30);
  const text = (n) => z.string().trim().max(n);

  /** פעולה שמותר לראות: פורסמה, או שהיא של המשתמש עצמו */
  const visible = (id, userId = null) => {
    const a = getActivity(db, id);
    if (!a) return null;
    if (a.status === "PUBLISHED" || (userId && a.ownerId === userId)) return a;
    return null;
  };
  const userOf = (req) => {
    try {
      return optionalAuth?.(req) ?? null;
    } catch {
      return null;
    }
  };
  const fname = (a, ext) => `filename="activity-${a.id}.${ext}"; filename*=UTF-8''${encodeURIComponent(a.title)}.${ext}`;

  // ── ייצוא פעולה ──
  app.get("/api/x90/activities/:id/export.:fmt", lim, async (req, res) => {
    const fmt = String(req.params.fmt);
    if (!["md", "txt", "svg", "html"].includes(fmt)) return notFound(res, "פורמט לא מוכר");
    const a = visible(Number(req.params.id), userOf(req)?.id);
    if (!a) return notFound(res, "הפעולה לא נמצאה");
    const origin = originOf(req);
    if (fmt === "md") return res.set({ "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; ${fname(a, "md")}` }).send(activityMarkdown(a, { origin }));
    if (fmt === "txt") return res.set({ "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; ${fname(a, "txt")}` }).send(activityText(a, { origin }));
    if (fmt === "svg") {
      const QR = (await import("qrcode")).default;
      const svg = await QR.toString(`${origin}/library/${a.id}`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
      return res.set({ "Content-Type": "image/svg+xml; charset=utf-8", "Content-Disposition": `attachment; filename="qr-activity-${a.id}.svg"` }).send(svg);
    }
    // html: עמוד הדפסה. חלופה ל-PDF בשרת: הדפדפן שומר כ-PDF ("הדפסה" → "שמירה כ-PDF")
    res.set({ "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
    res.send(embedHtml(a, { origin }).replace("</style>", "@media print{footer{display:none}}@page{margin:16mm}</style>"));
  });

  app.get("/api/x90/activities/:id/share", lim, (req, res) => {
    const a = visible(Number(req.params.id), userOf(req)?.id);
    if (!a) return notFound(res, "הפעולה לא נמצאה");
    const fmt = req.query.fmt === "telegram" ? "telegram" : "email";
    const out = shareText(a, fmt, { origin: originOf(req) });
    res.json(fmt === "telegram" ? { fmt, text: out, url: `https://t.me/share/url?url=${encodeURIComponent(`${originOf(req)}/library/${a.id}`)}&text=${encodeURIComponent(a.title)}` } : { fmt, ...out, mailto: `mailto:?subject=${encodeURIComponent(out.subject)}&body=${encodeURIComponent(out.body)}` });
  });

  // ── הוסף ליומן: אירוע אחד מהיומן שלי ──
  const myEvent = (req) => db.prepare("SELECT s.*, a.title AS a_title, a.duration_min AS a_duration FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id WHERE s.id = ? AND s.user_id = ?").get(Number(req.params.id), req.user.id);
  app.get("/api/x90/schedule/:id/calendar", requireUser(), lim, (req, res) => {
    const s = myEvent(req);
    if (!s) return notFound(res, "האירוע לא נמצא");
    const title = s.title || s.a_title || "פעולה";
    const durationMin = s.duration_min ?? s.a_duration ?? 60;
    const details = s.activity_id ? `${originOf(req)}/library/${s.activity_id}` : "";
    noStore(res).json({ google: googleCalendarUrl({ title, date: s.date, time: s.time || "", durationMin, details, location: s.room || "" }), ics: `/api/x90/schedule/${s.id}/event.ics` });
  });
  app.get("/api/x90/schedule/:id/event.ics", requireUser(), lim, (req, res) => {
    const s = myEvent(req);
    if (!s) return notFound(res, "האירוע לא נמצא");
    const ics = buildIcs([{ id: s.id, title: s.title || s.a_title || "פעולה", date: s.date, time: s.time || "", durationMin: s.duration_min ?? s.a_duration ?? 60, activityId: s.activity_id, note: s.note, groupLabel: s.group_label, room: s.room, remindDays: s.remind_days }], { origin: originOf(req), calendarName: "שבט מעוז" });
    noStore(res).set({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="event-${s.id}.ics"` }).send(ics);
  });

  // ── ייבוא הדבקה ו-Markdown ──
  app.post("/api/x90/import/parse", requireUser(), writeLim, (req, res) => {
    const v = z.object({ html: z.string().max(300_000).optional(), markdown: z.string().max(200_000).optional(), text: z.string().max(200_000).optional() }).strict().parse(req.body ?? {});
    if (v.markdown) {
      const a = markdownToActivity(v.markdown);
      return noStore(res).json({ source: "markdown", title: a.title, stages: a.stages, intro: "" });
    }
    const blocks = parsePastedHtml(v.html ?? (v.text ?? "").replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]));
    const a = blocksToActivity(blocks);
    noStore(res).json({ source: v.html ? "html" : "text", title: a.title, stages: a.stages, intro: a.intro, blocks: blocks.slice(0, 400) });
  });

  // ייבוא ישר למסמך בעורך: הכותרת הראשונה היא השם, וכל כותרת אחריה שלב
  app.post("/api/x90/import/doc", requireUser(), writeLim, (req, res) => {
    const v = z.object({ html: z.string().max(300_000).optional(), markdown: z.string().max(200_000).optional(), title: text(120).optional() }).strict().parse(req.body ?? {});
    const a = v.markdown ? markdownToActivity(v.markdown) : blocksToActivity(parsePastedHtml(v.html ?? ""));
    if (!a.stages.length && !a.intro) return res.status(400).json(fail("EMPTY", "לא נמצא תוכן לייבוא"));
    if (db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ?").get(req.user.id).c >= 100) return res.status(409).json(fail("LIMIT", "אפשר לשמור עד 100 מסמכים. מחקו ישנים"));
    const blocks = safeBlocks([...(a.intro ? [{ title: "פתיחה", text: a.intro }] : []), ...a.stages.map((st) => ({ title: st.name, minutes: st.minutes, text: st.content }))]);
    const at = nowIso();
    const r = db.prepare("INSERT INTO write_docs (owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at) VALUES (?,?,?,?,1,0,?,?)").run(req.user.id, (v.title || a.title || "מסמך מיובא").slice(0, 120), "{}", JSON.stringify(blocks), at, at);
    audit(db, req.user.username, "write.import.paste", { id: Number(r.lastInsertRowid), blocks: blocks.length });
    res.status(201).json({ id: Number(r.lastInsertRowid), title: a.title, blocks: blocks.length });
  });

  // ── אסימונים אישיים ו-API לקריאה בלבד ──
  app.get("/api/x90/tokens", requireUser(), (req, res) => {
    noStore(res).json(db.prepare("SELECT id, label, prefix, created_at AS createdAt, last_used_at AS lastUsedAt FROM x90_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC").all(req.user.id));
  });
  app.post("/api/x90/tokens", requireUser(), writeLim, (req, res) => {
    const v = z.object({ label: text(60).min(1) }).strict().parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM x90_tokens WHERE user_id = ? AND revoked_at IS NULL").get(req.user.id).c >= 5) return res.status(409).json(fail("LIMIT", "אפשר עד 5 אסימונים פעילים"));
    const token = `smz_${crypto.randomBytes(24).toString("base64url")}`;
    const r = db.prepare("INSERT INTO x90_tokens (user_id, label, token_hash, prefix, created_at) VALUES (?,?,?,?,?)").run(req.user.id, v.label, sha(token), token.slice(0, 8), nowIso());
    audit(db, req.user.username, "api-token.add", { id: Number(r.lastInsertRowid) });
    // האסימון המלא מוצג פעם אחת בלבד. בשרת נשמר רק גיבוב
    noStore(res).status(201).json({ id: Number(r.lastInsertRowid), token, label: v.label });
  });
  app.delete("/api/x90/tokens/:id", requireUser(), (req, res) => {
    const r = db.prepare("UPDATE x90_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").run(nowIso(), Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res);
    audit(db, req.user.username, "api-token.revoke", { id: Number(req.params.id) });
    res.json({ ok: true });
  });

  // מגבלת קצב לכל אסימון: 60 קריאות בדקה
  const buckets = new Map();
  const tokenAuth = (req, res, next) => {
    const m = /^(?:Token|Bearer)\s+(smz_[A-Za-z0-9_-]{32})$/.exec(String(req.headers.authorization ?? ""));
    if (!m) return res.status(401).json(fail("UNAUTHORIZED", "נדרש אסימון אישי בכותרת Authorization: Token smz_..."));
    const row = db.prepare("SELECT t.id, t.user_id, u.disabled, u.suspended_until FROM x90_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.revoked_at IS NULL").get(sha(m[1]));
    if (!row || row.disabled || (row.suspended_until && row.suspended_until > nowIso())) return res.status(401).json(fail("UNAUTHORIZED", "האסימון לא בתוקף"));
    const now = Date.now();
    const b = buckets.get(row.id) ?? { start: now, n: 0 };
    if (now - b.start > 60_000) {
      b.start = now;
      b.n = 0;
    }
    if (++b.n > 60) return res.status(429).set("Retry-After", String(Math.ceil((b.start + 60_000 - now) / 1000))).json(fail("RATE_LIMIT", "יותר מ-60 קריאות בדקה לאסימון"));
    buckets.set(row.id, b);
    db.prepare("UPDATE x90_tokens SET last_used_at = ? WHERE id = ?").run(nowIso(), row.id);
    req.apiUser = { id: row.user_id };
    res.set({ "Cache-Control": "private, no-store", "X-RateLimit-Limit": "60", "X-RateLimit-Remaining": String(Math.max(0, 60 - b.n)) });
    next();
  };
  const pub = (a) => ({ id: a.id, title: a.title, ageGroup: a.ageGroup, durationMin: a.durationMin, leadingValue: a.leadingValue, kind: a.kind, tags: a.tags, methods: a.methods, stages: a.stages, equipment: a.equipment, safetyNotes: a.safetyNotes, updatedAt: a.updatedAt });
  app.get("/api/v1/activities", tokenAuth, (req, res) => {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const after = Math.max(0, Number(req.query.after) || 0); // עימוד בסמן: id אחרון שהתקבל
    const rows = db.prepare("SELECT * FROM activities WHERE (status = 'PUBLISHED' OR owner_id = ?) AND id > ? ORDER BY id LIMIT ?").all(req.apiUser.id, after, limit).map(rowToActivity);
    res.json({ items: rows.map(pub), next: rows.length === limit ? rows[rows.length - 1].id : null });
  });
  app.get("/api/v1/activities/:id", tokenAuth, (req, res) => {
    const a = visible(Number(req.params.id), req.apiUser.id);
    if (!a) return notFound(res, "הפעולה לא נמצאה");
    res.json(pub(a));
  });
  app.get("/api/v1/me/schedule", tokenAuth, (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? String(req.query.from) : new Date().toISOString().slice(0, 10);
    res.json(db.prepare("SELECT id, activity_id AS activityId, title, date, time, duration_min AS durationMin, group_label AS groupLabel FROM schedule WHERE user_id = ? AND date >= ? ORDER BY date, time LIMIT 200").all(req.apiUser.id, from));
  });

  // ── Webhooks ──
  const hookOut = (h) => ({ id: h.id, url: h.url, events: h.events.split(","), createdAt: h.created_at, disabled: !!h.disabled_at, fails: h.fails });
  app.get("/api/x90/hooks", requireUser(), (req, res) => {
    const hooks = db.prepare("SELECT * FROM x90_hooks WHERE user_id = ? ORDER BY id DESC").all(req.user.id).map(hookOut);
    for (const h of hooks) h.recent = db.prepare("SELECT event, status, error, attempt, at FROM x90_deliveries WHERE hook_id = ? ORDER BY id DESC LIMIT 5").all(h.id);
    noStore(res).json({ events: HOOK_EVENTS, hooks });
  });
  app.post("/api/x90/hooks", requireUser(), writeLim, (req, res) => {
    const v = z.object({ url: z.string().url().max(400), events: z.array(z.enum(HOOK_EVENTS)).min(1).max(HOOK_EVENTS.length) }).strict().parse(req.body ?? {});
    if (!webhookUrlOk(v.url)) return res.status(400).json(fail("BAD_URL", "כתובת לא מותרת: רק https לשרת ציבורי, בלי כתובות פנימיות"));
    if (db.prepare("SELECT COUNT(*) AS c FROM x90_hooks WHERE user_id = ?").get(req.user.id).c >= 5) return res.status(409).json(fail("LIMIT", "אפשר עד 5 Webhooks"));
    const secret = crypto.randomBytes(24).toString("base64url");
    const r = db.prepare("INSERT INTO x90_hooks (user_id, url, events, secret, created_at) VALUES (?,?,?,?,?)").run(req.user.id, v.url, [...new Set(v.events)].join(","), secret, nowIso());
    audit(db, req.user.username, "webhook.add", { id: Number(r.lastInsertRowid), host: new URL(v.url).host });
    noStore(res).status(201).json({ id: Number(r.lastInsertRowid), secret, events: v.events, url: v.url });
  });
  app.post("/api/x90/hooks/:id/enable", requireUser(), writeLim, (req, res) => {
    const r = db.prepare("UPDATE x90_hooks SET disabled_at = NULL, fails = 0 WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res);
    res.json({ ok: true });
  });
  app.delete("/api/x90/hooks/:id", requireUser(), (req, res) => {
    const r = db.prepare("DELETE FROM x90_hooks WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return notFound(res);
    audit(db, req.user.username, "webhook.remove", { id: Number(req.params.id) });
    res.json({ ok: true });
  });
  app.post("/api/x90/hooks/:id/test", requireUser(), writeLim, async (req, res) => {
    const h = db.prepare("SELECT * FROM x90_hooks WHERE id = ? AND user_id = ?").get(Number(req.params.id), req.user.id);
    if (!h) return notFound(res);
    const ok = await deliver(db, h, "ping", { message: "בדיקה משבט מעוז" }, { attempts: 1, fetchImpl: app.locals.x90Fetch ?? globalThis.fetch, resolve: app.locals.x90Resolve ?? dns.lookup });
    res.json({ ok });
  });

  // ── גיבוי אישי וייבוא עם מיזוג בטוח ──
  const contentKey = (title, body) => sha(`${String(title).trim()}\n${body}`);
  app.get("/api/x90/backup", requireUser(), limiter(15 * 60_000, 10), (req, res) => {
    const id = req.user.id;
    const data = {
      format: "shevet-maoz-backup",
      version: 1,
      exportedAt: nowIso(),
      activities: db.prepare("SELECT * FROM activities WHERE owner_id = ? ORDER BY id").all(id).map(rowToActivity).map(({ id: _i, ownerId: _o, isSeed: _s, verified: _v, ...a }) => a),
      docs: db.prepare("SELECT title, meta_json, blocks_json, created_at, updated_at FROM write_docs WHERE owner_id = ? ORDER BY id").all(id).map((d) => ({ title: d.title, meta: JSON.parse(d.meta_json || "{}"), blocks: JSON.parse(d.blocks_json || "[]"), createdAt: d.created_at, updatedAt: d.updated_at })),
      schedule: db.prepare("SELECT activity_id AS activityId, title, date, time, duration_min AS durationMin, group_label AS groupLabel, note FROM schedule WHERE user_id = ? ORDER BY date").all(id),
    };
    audit(db, req.user.username, "me.backup", { activities: data.activities.length, docs: data.docs.length });
    noStore(res).set({ "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="maoz-backup-${new Date().toISOString().slice(0, 10)}.json"` }).send(JSON.stringify(data, null, 1));
  });
  const backupSchema = z.object({
    format: z.literal("shevet-maoz-backup"),
    version: z.literal(1),
    exportedAt: z.string().optional(),
    activities: z.array(z.record(z.string(), z.unknown())).max(500).default([]),
    docs: z.array(z.object({ title: z.string().max(200), meta: z.record(z.string(), z.unknown()).optional(), blocks: z.array(z.unknown()).max(200), createdAt: z.string().optional(), updatedAt: z.string().optional() })).max(100).default([]),
    schedule: z.array(z.unknown()).optional(),
  });
  app.post("/api/x90/backup/import", requireUser(), limiter(15 * 60_000, 5), (req, res) => {
    const v = backupSchema.safeParse(req.body ?? {});
    if (!v.success) return res.status(400).json(fail("BAD_BACKUP", "זה לא קובץ גיבוי של האתר, או שהוא פגום"));
    const dry = req.query.dry === "1";
    const id = req.user.id;
    // מה שכבר קיים (לפי כותרת ותוכן): לא מוסיפים שוב ולא דורסים
    const haveActs = new Set(db.prepare("SELECT title, stages_json FROM activities WHERE owner_id = ?").all(id).map((r) => contentKey(r.title, r.stages_json)));
    const norm = (bj) => JSON.stringify(safeBlocks(JSON.parse(bj || "[]")).map(({ id: _i, ...b }) => b));
    const haveDocs = new Set(db.prepare("SELECT title, blocks_json FROM write_docs WHERE owner_id = ?").all(id).map((r) => contentKey(r.title, norm(r.blocks_json))));
    const out = { activities: { added: 0, skipped: 0, invalid: 0 }, docs: { added: 0, skipped: 0 } };
    const docCount = db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ?").get(id).c;
    db.exec("BEGIN");
    try {
      for (const a of v.data.activities) {
        const key = contentKey(a.title ?? "", JSON.stringify(a.stages ?? []));
        if (haveActs.has(key)) {
          out.activities.skipped++;
          continue;
        }
        if (typeof a.title !== "string" || !Array.isArray(a.stages) || !a.stages.length) {
          out.activities.invalid++;
          continue;
        }
        if (!dry)
          insertActivity(db, {
            ...a,
            title: String(a.title).slice(0, 120),
            isSeed: false,
            ownerId: id,
            status: newActivityStatus(db, req.user), // כמו פעולה חדשה: מפורסמת או ממתינה לאישור לפי הגדרות השבט
          });
        haveActs.add(key);
        out.activities.added++;
      }
      for (const d of v.data.docs) {
        const blocks = JSON.stringify(safeBlocks(d.blocks).map(({ id: _i, ...b }) => b));
        const key = contentKey(d.title, blocks);
        if (haveDocs.has(key) || docCount + out.docs.added >= 100) {
          out.docs.skipped++;
          continue;
        }
        if (!dry) db.prepare("INSERT INTO write_docs (owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at) VALUES (?,?,?,?,1,0,?,?)").run(id, d.title.slice(0, 120), "{}", JSON.stringify(safeBlocks(d.blocks)), nowIso(), nowIso());
        haveDocs.add(key);
        out.docs.added++;
      }
      db.exec(dry ? "ROLLBACK" : "COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    if (!dry) audit(db, req.user.username, "me.backup.import", out);
    noStore(res).json({ dry, ...out });
  });

  // ── CSV של השבט לפי הרשאה ──
  const csvCell = (s) => {
    const t = String(s ?? "");
    const safe = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; // הגנה מהזרקת נוסחאות באקסל
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  app.get("/api/x90/tribe/activities.csv", requireAdmin(), limiter(15 * 60_000, 10), (req, res) => {
    const rows = db.prepare("SELECT a.id, a.title, a.age_group, a.duration_min, a.leading_value, a.status, a.created_at, COALESCE(u.display_name, u.username, '') AS owner, (SELECT COUNT(*) FROM runs r WHERE r.activity_id = a.id) AS runs FROM activities a LEFT JOIN users u ON u.id = a.owner_id WHERE a.is_seed = 0 ORDER BY a.id").all();
    const head = ["מזהה", "שם", "שכבה", "דקות", "ערך מוביל", "מצב", "נוצרה", "כותב/ת", "הפעלות"];
    const csv = "﻿" + [head, ...rows.map((r) => [r.id, r.title, r.age_group, r.duration_min, r.leading_value, r.status, r.created_at.slice(0, 10), r.owner, r.runs])].map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
    audit(db, req.user.username, "tribe.export.csv", { rows: rows.length });
    noStore(res).set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tribe-activities-${new Date().toISOString().slice(0, 10)}.csv"` }).send(csv);
  });

  // ── אנשי קשר לחירום של טופס הצהרות (רק בעלי הטופס) ──
  app.get("/api/x90/f78/forms/:id/contacts.vcf", requireUser(), limiter(15 * 60_000, 10), (req, res) => {
    const f = db.prepare("SELECT * FROM f78_forms WHERE id = ? AND owner_id = ?").get(Number(req.params.id), req.user.id);
    if (!f) return notFound(res, "הטופס לא נמצא");
    const rows = db.prepare("SELECT child_name AS childName, parent_name AS parentName, phone, pickup_name AS pickupName FROM f78_answers WHERE form_id = ? ORDER BY child_name").all(f.id).map((r) => ({ ...r, phone: openField(r.phone) }));
    audit(db, req.user.username, "f78.contacts.vcf", { form: f.id, n: rows.length });
    noStore(res).set({ "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": `attachment; filename="emergency-${f.id}.vcf"` }).send(vcards(rows, { note: `${f.title} ${f.event_date}. למחוק אחרי ${f.delete_on.slice(0, 10)}` }));
  });

  // ── הטמעה לקריאה בלבד ──
  app.get("/embed/activity/:id", limiter(60_000, 120), (req, res) => {
    const a = getActivity(db, Number(req.params.id));
    if (!a || a.status !== "PUBLISHED") return res.status(404).type("text/plain; charset=utf-8").send("הפעולה לא נמצאה");
    res.removeHeader("X-Frame-Options");
    res.set({
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *",
      "Cache-Control": "public, max-age=300",
      "Referrer-Policy": "no-referrer",
      // הטמעה באתר אחר: בלי CORP=same-origin ובלי COOP (אחרת הדפדפן חוסם את ה-iframe)
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    res.removeHeader("Cross-Origin-Opener-Policy");
    res.removeHeader("Strict-Transport-Security");
    res.send(embedHtml(a, { origin: originOf(req) }));
  });

  // ── קישורים קצרים פנימיים ──
  const PATH_OK = /^\/(library\/\d{1,9}|write\/\d{1,9}|calendar|stories|quiz\/[A-Za-z0-9_-]{1,40}|sub\/[A-Za-z0-9_-]{16,64})(\?[A-Za-z0-9=&_%-]{0,200})?$/;
  app.post("/api/x90/links", requireUser(), writeLim, (req, res) => {
    const v = z.object({ path: z.string().max(260) }).strict().parse(req.body ?? {});
    if (!PATH_OK.test(v.path)) return res.status(400).json(fail("BAD_PATH", "אפשר לקצר רק קישורים פנימיים של האתר"));
    const have = db.prepare("SELECT code FROM x90_links WHERE path = ?").get(v.path);
    if (have) return res.json({ code: have.code, url: `${originOf(req)}/s/${have.code}` });
    let code;
    for (let i = 0; i < 5; i++) {
      code = crypto.randomBytes(5).toString("base64url").replace(/[-_]/g, "x").slice(0, 7);
      if (!db.prepare("SELECT 1 FROM x90_links WHERE code = ?").get(code)) break;
    }
    db.prepare("INSERT INTO x90_links (code, path, user_id, created_at) VALUES (?,?,?,?)").run(code, v.path, req.user.id, nowIso());
    res.status(201).json({ code, url: `${originOf(req)}/s/${code}` });
  });
  app.get("/s/:code", limiter(60_000, 120), (req, res) => {
    const l = /^[A-Za-z0-9]{7}$/.test(req.params.code) ? db.prepare("SELECT path FROM x90_links WHERE code = ?").get(req.params.code) : null;
    if (!l || !PATH_OK.test(l.path)) return res.redirect(302, "/");
    db.prepare("UPDATE x90_links SET hits = hits + 1 WHERE code = ?").run(req.params.code);
    res.redirect(302, l.path);
  });

  // ── תור ייצוא ברקע: חוברת Word גדולה. מודיעים כשהקובץ מוכן, ושומרים אותו שעה ──
  const jobs = new Map();
  app.post("/api/x90/jobs", requireUser(), writeLim, (req, res) => {
    const v = z.object({ kind: z.literal("booklet"), ids: z.array(z.number().int().positive()).min(1).max(60), title: text(80).optional() }).strict().parse(req.body ?? {});
    if ([...jobs.values()].filter((j) => j.userId === req.user.id && j.state === "running").length >= 2) return res.status(429).json(fail("BUSY", "כבר יש שתי הפקות בתור. חכו שאחת תסתיים"));
    const list = v.ids.map((i) => visible(i, req.user.id)).filter(Boolean);
    if (!list.length) return res.status(400).json(fail("EMPTY", "לא נמצאו פעולות להפקה"));
    const id = crypto.randomBytes(9).toString("base64url");
    const job = { id, userId: req.user.id, state: "running", createdAt: Date.now(), count: list.length, title: v.title || "חוברת פעולות", buf: null, error: null };
    jobs.set(id, job);
    void heavyJobs(() => buildBookletDocx(list, v.title || "חוברת פעולות"))
      .then((buf) => {
        job.buf = buf;
        job.state = "done";
        notify(db, req.user.id, "system", `החוברת (${list.length} פעולות) מוכנה להורדה במאגר הפעולות. היא נשמרת שעה.`, "/library#ready");
      })
      .catch((e) => {
        job.state = "error";
        job.error = e?.code === "BUSY" ? "השרת עסוק. נסו שוב בעוד כמה דקות" : "ההפקה נכשלה";
      });
    for (const [k, j] of jobs) if (Date.now() - j.createdAt > 3600_000) jobs.delete(k);
    noStore(res).status(202).json({ id, state: job.state, statusUrl: `/api/x90/jobs/${id}` });
  });
  app.get("/api/x90/jobs", requireUser(), (req, res) => {
    noStore(res).json([...jobs.values()].filter((j) => j.userId === req.user.id && j.state === "done").map((j) => ({ id: j.id, count: j.count, title: j.title, fileUrl: `/api/x90/jobs/${j.id}/file` })));
  });
  app.get("/api/x90/jobs/:id", requireUser(), (req, res) => {
    const j = jobs.get(String(req.params.id));
    if (!j || j.userId !== req.user.id) return notFound(res, "ההפקה לא נמצאה");
    noStore(res).json({ id: j.id, state: j.state, count: j.count, error: j.error, fileUrl: j.state === "done" ? `/api/x90/jobs/${j.id}/file` : null });
  });
  app.get("/api/x90/jobs/:id/file", requireUser(), (req, res) => {
    const j = jobs.get(String(req.params.id));
    if (!j || j.userId !== req.user.id || j.state !== "done") return notFound(res, "הקובץ לא מוכן או שפג תוקפו");
    noStore(res).set({ "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": `attachment; filename="booklet-${j.id}.docx"` }).send(j.buf);
  });
}
