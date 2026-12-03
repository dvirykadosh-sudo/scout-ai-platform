// שלב 92: פרטיות, הורים וציות. מפת נתונים, ייצוא מלא, מחיקה עם 30 יום לחרטה, מדיניות שמירה (בהגדרות),
// הסכמות עם גרסה ותאריך, הסכמות הורים לצילום, מצב פרטיות מוגבר, תצוגה של מה שנשלח ל-AI, וקיצור IP.
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { verifyPassword } from "./auth.js";
import { getSet, putSet } from "./ops.js";
import { TERMS_VERSION } from "./security.js";
import { scrubPII } from "./chat-parse.js";
import { DATA_MAP, VENDORS, minorsScan, privacyCtx, shortenIp } from "./p92.js";

export const P92_SCHEMA = `
CREATE TABLE IF NOT EXISTS p92_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_p92_consents_user ON p92_consents(user_id, kind);
CREATE TABLE IF NOT EXISTS p92_photo_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  child_alias TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('yes','no','internal')),
  scope TEXT,
  signed_on TEXT NOT NULL,
  expires_on TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_p92_photo_owner ON p92_photo_consents(owner_id);
CREATE TABLE IF NOT EXISTS p92_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  strict INTEGER NOT NULL DEFAULT 0,
  no_telemetry INTEGER NOT NULL DEFAULT 0,
  delete_after TEXT,
  updated_at TEXT NOT NULL
);
`;
export const PRIVACY_VERSION = "2026-12";
export const p92Settings = (db) => {
  let s = {};
  try {
    s = JSON.parse(getSet(db, "p92", "{}") || "{}");
  } catch {
    /* ברירות מחדל */
  }
  // כל החלטת שמירה נשארת בידי האדמין. ברירות המחדל שמרניות: לא מוחקים תוכן של משתמשים בלי שביקשו
  return { ipShortenDays: 7, staleDraftDays: 0, guestDays: 30, ...s };
};

/** מחיקה מלאה של חשבון (אחרי 30 יום, או מיד לפי בקשת אדמין). פעולות שפורסמו נשארות במאגר בלי שם */
export function purgeUser(db, userId) {
  const u = db.prepare("SELECT username, role FROM users WHERE id = ?").get(userId);
  if (!u || u.role === "ADMIN") return false;
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE activities SET owner_id = NULL, author = NULL, instructor = NULL WHERE owner_id = ? AND status = 'PUBLISHED'").run(userId);
    db.prepare("DELETE FROM activities WHERE owner_id = ? AND status != 'PUBLISHED'").run(userId);
    db.prepare("DELETE FROM users WHERE id = ?").run(userId); // שאר הטבלאות נמחקות ב-ON DELETE CASCADE
    // יומן הביקורת נשאר כמות שהוא (הוא append-only ונשמר 400 יום לצורכי אחריות); שם המשתמש בו לא מקושר עוד לחשבון
    db.prepare("UPDATE access_log SET username = NULL, user_id = NULL WHERE user_id = ?").run(userId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return true;
}

/** ניקוי לילי של שלב 92: קיצור IP, מחיקת חשבונות שהזמן שלהם עבר, וטיוטות זנוחות (רק אם הוגדר) */
export function privacySweep(db, now = Date.now()) {
  const s = p92Settings(db);
  const out = { ipShortened: 0, accountsPurged: 0, staleDrafts: 0 };
  const cut = new Date(now - s.ipShortenDays * 86_400_000).toISOString();
  const rows = db.prepare("SELECT id, ip FROM access_log WHERE ip IS NOT NULL AND at < ? AND ip NOT LIKE '%.0' AND ip NOT LIKE '%::' LIMIT 5000").all(cut);
  const upd = db.prepare("UPDATE access_log SET ip = ? WHERE id = ?");
  for (const r of rows) {
    const short = shortenIp(r.ip);
    if (short !== r.ip) {
      upd.run(short, r.id);
      out.ipShortened++;
    }
  }
  db.prepare("UPDATE auth_sessions SET ip = NULL WHERE ip IS NOT NULL AND last_seen_at < ?").run(new Date(now - 30 * 86_400_000).toISOString());
  for (const p of db.prepare("SELECT user_id FROM p92_prefs WHERE delete_after IS NOT NULL AND delete_after < ?").all(new Date(now).toISOString())) if (purgeUser(db, p.user_id)) out.accountsPurged++;
  if (s.staleDraftDays > 0) out.staleDrafts = db.prepare("DELETE FROM assist_drafts WHERE share_token IS NULL AND updated_at < ?").run(new Date(now - s.staleDraftDays * 86_400_000).toISOString()).changes;
  return out;
}

/** מצב פרטיות מוגבר: כל בקשה של משתמש שבחר בו רצה בהקשר שחוסם ספקי AI חיצוניים. נרשם מוקדם, לפני כל הנתיבים */
export function p92Middleware({ db, optionalAuth }) {
  db.exec(P92_SCHEMA);
  const q = db.prepare("SELECT strict FROM p92_prefs WHERE user_id = ?");
  return (req, res, next) => {
    if (!req.path.startsWith("/api/") || !req.headers.authorization) return next();
    let u = null;
    try {
      u = optionalAuth(req);
    } catch {
      u = null;
    }
    if (!u || !q.get(u.id)?.strict) return next();
    privacyCtx.run({ noAi: true, userId: u.id }, next);
  };
}

export function registerP92Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth }) {
  db.exec(P92_SCHEMA);
  const noStore = (res) => res.set("Cache-Control", "private, no-store");
  const lim = limiter(15 * 60_000, 60);
  const prefsOf = (id) => db.prepare("SELECT * FROM p92_prefs WHERE user_id = ?").get(id) ?? { strict: 0, no_telemetry: 0, delete_after: null };
  const putPrefs = (id, p) =>
    db.prepare("INSERT INTO p92_prefs (user_id, strict, no_telemetry, delete_after, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET strict = excluded.strict, no_telemetry = excluded.no_telemetry, delete_after = excluded.delete_after, updated_at = excluded.updated_at").run(id, p.strict ? 1 : 0, p.no_telemetry ? 1 : 0, p.delete_after ?? null, nowIso());

  // ── מפת נתונים וספקים (ציבורי: זו הצהרה) ──
  app.get("/api/p92/data-map", (req, res) => res.json({ version: PRIVACY_VERSION, map: DATA_MAP, vendors: VENDORS, retention: p92Settings(db) }));

  // ── העדפות פרטיות של המשתמש ──
  app.get("/api/p92/me", requireUser(), (req, res) => {
    const p = prefsOf(req.user.id);
    const consents = db.prepare("SELECT kind, version, at FROM p92_consents WHERE user_id = ? ORDER BY id DESC").all(req.user.id);
    noStore(res).json({ strict: !!p.strict, noTelemetry: !!p.no_telemetry, deleteAfter: p.delete_after, consents, currentVersions: { terms: TERMS_VERSION, privacy: PRIVACY_VERSION } });
  });
  app.put("/api/p92/me", requireUser(), lim, (req, res) => {
    const v = z.object({ strict: z.boolean().optional(), noTelemetry: z.boolean().optional() }).strict().parse(req.body ?? {});
    const p = prefsOf(req.user.id);
    putPrefs(req.user.id, { strict: v.strict ?? !!p.strict, no_telemetry: v.noTelemetry ?? !!p.no_telemetry, delete_after: p.delete_after });
    audit(db, req.user.username, "privacy.prefs", v);
    noStore(res).json({ ok: true });
  });
  // רישום הסכמה עם גרסה ותאריך
  app.post("/api/p92/consents", requireUser(), lim, (req, res) => {
    const v = z.object({ kind: z.enum(["terms", "privacy"]) }).strict().parse(req.body ?? {});
    const version = v.kind === "terms" ? TERMS_VERSION : PRIVACY_VERSION;
    db.prepare("INSERT INTO p92_consents (user_id, kind, version, at) VALUES (?,?,?,?)").run(req.user.id, v.kind, version, nowIso());
    if (v.kind === "terms") db.prepare("UPDATE users SET terms_version = ?, terms_accepted_at = ? WHERE id = ?").run(version, nowIso(), req.user.id);
    res.status(201).json({ kind: v.kind, version });
  });

  // ── ייצוא "כל המידע שלי": כל הטבלאות שיש בהן שורות של המשתמש ──
  app.get("/api/p92/me/export", requireUser(), limiter(15 * 60_000, 5), (req, res) => {
    const id = req.user.id;
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
    const SKIP_COLS = /password_hash|totp_secret|backup_codes|token_hash|secret|^token$|share_token/;
    const out = { format: "shevet-maoz-my-data", exportedAt: nowIso(), tables: {} };
    for (const t of tables) {
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      const key = t === "users" ? "id" : ["user_id", "owner_id"].find((c) => cols.includes(c));
      if (!key) continue;
      const rows = db.prepare(`SELECT * FROM ${t} WHERE ${key} = ? LIMIT 5000`).all(id);
      if (!rows.length) continue;
      out.tables[t] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !SKIP_COLS.test(k)).map(([k, v]) => [k, Buffer.isBuffer(v) || v instanceof Uint8Array ? `[קובץ ${v.length} בתים]` : v])));
    }
    out.audit = db.prepare("SELECT at, action FROM audit_log WHERE actor = ? ORDER BY id DESC LIMIT 1000").all(req.user.username);
    audit(db, req.user.username, "privacy.export", { tables: Object.keys(out.tables).length });
    noStore(res).set({ "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="my-data-${new Date().toISOString().slice(0, 10)}.json"` }).send(JSON.stringify(out, null, 1));
  });

  // ── מחיקת חשבון עם 30 יום לחרטה ──
  app.post("/api/p92/me/delete", requireUser(), limiter(60 * 60_000, 5), async (req, res) => {
    const v = z.object({ password: z.string().min(1).max(200), confirm: z.literal("מחיקה") }).strict().safeParse(req.body ?? {});
    if (!v.success) return res.status(400).json(fail("CONFIRM", 'כדי לאשר, כתבו את המילה "מחיקה" ואת הסיסמה'));
    const u = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (u.role === "ADMIN") return res.status(403).json(fail("ADMIN_DELETE", "חשבון אדמין נמחק רק על ידי אדמין ראשי אחר"));
    if (!(await verifyPassword(v.data.password, u.password_hash))) return res.status(400).json(fail("BAD_PASSWORD", "הסיסמה שגויה"));
    const when = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const p = prefsOf(u.id);
    putPrefs(u.id, { strict: !!p.strict, no_telemetry: !!p.no_telemetry, delete_after: when });
    audit(db, u.username, "privacy.delete.request", { at: when });
    noStore(res).json({ deleteAfter: when, message: "החשבון יימחק לגמרי בעוד 30 יום. עד אז אפשר לבטל באזור האישי." });
  });
  app.post("/api/p92/me/delete/cancel", requireUser(), lim, (req, res) => {
    const p = prefsOf(req.user.id);
    if (!p.delete_after) return res.status(400).json(fail("NONE", "אין בקשת מחיקה פעילה"));
    putPrefs(req.user.id, { strict: !!p.strict, no_telemetry: !!p.no_telemetry, delete_after: null });
    audit(db, req.user.username, "privacy.delete.cancel", {});
    res.json({ ok: true });
  });

  // ── מה נשלח לספק ה-AI: הטקסט אחרי הסתרת שמות, טלפונים, מיילים וקישורים ──
  app.post("/api/p92/ai-preview", limiter(60_000, 30), (req, res) => {
    const v = z.object({ text: z.string().max(5000) }).strict().parse(req.body ?? {});
    const u = optionalAuth(req);
    const strict = u ? !!db.prepare("SELECT strict FROM p92_prefs WHERE user_id = ?").get(u.id)?.strict : false;
    res.json({ sent: strict ? null : scrubPII(v.text), strict, note: strict ? "במצב פרטיות מוגבר שום טקסט לא נשלח לספק חיצוני" : "זה הטקסט שיוצא מהשרת. השמות, הטלפונים, המיילים והקישורים מוחלפים לפני השליחה" });
  });
  // ── בדיקת טקסט: שמות וטלפונים של קטינים (התראה, לא חסימה) ──
  app.post("/api/p92/scan", requireUser(), limiter(60_000, 60), (req, res) => {
    const v = z.object({ text: z.string().max(50_000) }).strict().parse(req.body ?? {});
    res.json({ findings: minorsScan(v.text) });
  });

  // ── הסכמות הורים לצילום (אצל המדריך) ──
  const photoOut = (r) => ({ id: r.id, childAlias: r.child_alias, parentName: r.parent_name, answer: r.answer, scope: r.scope ?? "", signedOn: r.signed_on, expiresOn: r.expires_on });
  app.get("/api/p92/photo-consents", requireUser(), (req, res) => {
    db.prepare("DELETE FROM p92_photo_consents WHERE expires_on < ?").run(new Date().toISOString().slice(0, 10)); // לכל היותר שנה
    audit(db, req.user.username, "privacy.photo.view", {});
    noStore(res).json(db.prepare("SELECT * FROM p92_photo_consents WHERE owner_id = ? ORDER BY child_alias").all(req.user.id).map(photoOut));
  });
  app.post("/api/p92/photo-consents", requireUser(), lim, (req, res) => {
    const v = z.object({ childAlias: z.string().trim().min(1).max(30), parentName: z.string().trim().min(2).max(40), answer: z.enum(["yes", "no", "internal"]), scope: z.string().trim().max(120).optional(), signedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict().parse(req.body ?? {});
    if (db.prepare("SELECT COUNT(*) AS c FROM p92_photo_consents WHERE owner_id = ?").get(req.user.id).c >= 300) return res.status(409).json(fail("LIMIT", "אפשר עד 300 הסכמות"));
    const exp = new Date(Date.parse(v.signedOn) + 365 * 86_400_000).toISOString().slice(0, 10);
    const r = db.prepare("INSERT INTO p92_photo_consents (owner_id, child_alias, parent_name, answer, scope, signed_on, expires_on, created_at) VALUES (?,?,?,?,?,?,?,?)").run(req.user.id, v.childAlias, v.parentName, v.answer, v.scope ?? null, v.signedOn, exp, nowIso());
    res.status(201).json(photoOut(db.prepare("SELECT * FROM p92_photo_consents WHERE id = ?").get(r.lastInsertRowid)));
  });
  app.delete("/api/p92/photo-consents/:id", requireUser(), (req, res) => {
    const r = db.prepare("DELETE FROM p92_photo_consents WHERE id = ? AND owner_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return res.status(404).json(fail("NOT_FOUND", "לא נמצא"));
    res.json({ ok: true });
  });

  // ── הגדרות שמירה (אדמין) ──
  app.get("/api/admin/p92", requireAdmin(), (req, res) => noStore(res).json(p92Settings(db)));
  app.put("/api/admin/p92", requireAdmin(), lim, (req, res) => {
    const v = z.object({ ipShortenDays: z.number().int().min(1).max(90).optional(), staleDraftDays: z.number().int().min(0).max(3650).optional(), guestDays: z.number().int().min(1).max(365).optional() }).strict().parse(req.body ?? {});
    const next = { ...p92Settings(db), ...v };
    putSet(db, "p92", JSON.stringify(next));
    audit(db, req.user.username, "privacy.retention", v);
    res.json(next);
  });
}
