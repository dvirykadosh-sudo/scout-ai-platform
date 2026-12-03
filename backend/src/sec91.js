// שלב 91: אבטחת חשבונות ב'. שני הממצאים הפתוחים מבדיקת החדירה של שלב 73, מאחורי דגלי סביבה (כבויים כברירת מחדל):
//  • COOKIE_AUTH=1: אסימון ההתחברות בעוגיית HttpOnly + Secure + SameSite=Lax, ולא ב-localStorage. כל בקשת כתיבה דורשת
//    כותרת X-CSRF-Token ששווה לעוגיית maoz_csrf (double submit). אסימון קצר (15 דקות) עם חידוש מסתובב: כל חידוש מבטל את הקודם,
//    ושימוש חוזר באסימון חידוש ישן מבטל את כל המשפחה (החיבור) ושולח התראה.
//  • CSP_NONCE=1: CSP עם nonce לכל תגובת HTML, בלי unsafe-inline לסקריפטים (ראו all.js ו-layout.tsx).
// ועוד: חובת 2FA לאדמינים (הגדרה), אישור מחדש בסיסמה לפעולות רגישות, תפוגה מחייבת לקישורי שיתוף, ניקוי אסימוני תוסף,
// והצפנה במנוחה של טלפונים בטופסי הצהרות.
import crypto from "node:crypto";
import { sealSecret, openSecret } from "./accounts.js";

export const flags = {
  cookieAuth: () => process.env.COOKIE_AUTH === "1",
  cspNonce: () => process.env.CSP_NONCE === "1",
};

export const COOKIE = { session: "maoz_sess", csrf: "maoz_csrf", refresh: "maoz_ref" };
export const ACCESS_MIN = 15;
export const REFRESH_DAYS = 30;

export const SEC91_SCHEMA = `
CREATE TABLE IF NOT EXISTS sec91_refresh (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sid TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  used_at TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sec91_refresh_sid ON sec91_refresh(sid);
`;

/** פענוח כותרת Cookie בלי תלות בספרייה */
export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(k)) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* ערך שבור */
    }
  }
  return out;
}

/** מחרוזת Set-Cookie. secure=true תמיד חוץ מבפיתוח מקומי (http://localhost) */
export function cookieStr(name, value, { maxAge, httpOnly = true, path = "/", secure = true, sameSite = "Lax" } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
const secureFor = (req) => req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";

export const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const safeEq = (a, b) => {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

/** קובע את עוגיות ההתחברות: אסימון גישה, CSRF וחידוש */
export function setAuthCookies(req, res, { access, refresh }) {
  const secure = secureFor(req);
  const csrf = crypto.randomBytes(18).toString("base64url");
  const list = [
    cookieStr(COOKIE.session, access, { maxAge: ACCESS_MIN * 60, secure }),
    cookieStr(COOKIE.csrf, csrf, { maxAge: REFRESH_DAYS * 86400, httpOnly: false, secure }),
  ];
  if (refresh) list.push(cookieStr(COOKIE.refresh, refresh, { maxAge: REFRESH_DAYS * 86400, path: "/api/auth", secure, sameSite: "Strict" }));
  res.append("Set-Cookie", list);
  return csrf;
}
export function clearAuthCookies(req, res) {
  const secure = secureFor(req);
  res.append("Set-Cookie", [cookieStr(COOKIE.session, "", { maxAge: 0, secure }), cookieStr(COOKIE.csrf, "", { maxAge: 0, httpOnly: false, secure }), cookieStr(COOKIE.refresh, "", { maxAge: 0, path: "/api/auth", secure, sameSite: "Strict" })]);
}

/* ───────────── חידוש מסתובב ───────────── */

export function issueRefresh(db, sid, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  db.prepare("INSERT INTO sec91_refresh (sid, user_id, token_hash, created_at, expires_at) VALUES (?,?,?,?,?)").run(sid, userId, sha(token), new Date().toISOString(), new Date(Date.now() + REFRESH_DAYS * 86_400_000).toISOString());
  return token;
}

/**
 * מחליף אסימון חידוש בחדש. מחזיר { ok, sid, userId, refresh } או { ok:false, reuse } כשנעשה שימוש חוזר:
 * אז כל המשפחה (החיבור sid) מבוטלת, כי מישהו כנראה גנב אסימון ישן.
 */
export function rotateRefresh(db, token) {
  const row = db.prepare("SELECT * FROM sec91_refresh WHERE token_hash = ?").get(sha(token));
  if (!row) return { ok: false };
  if (row.used_at) {
    const now = new Date().toISOString();
    db.prepare("UPDATE auth_sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?").run(now, row.sid);
    db.prepare("UPDATE sec91_refresh SET used_at = COALESCE(used_at, ?), expires_at = ? WHERE sid = ?").run(now, now, row.sid);
    return { ok: false, reuse: true, sid: row.sid, userId: row.user_id };
  }
  if (row.expires_at < new Date().toISOString()) return { ok: false };
  const s = db.prepare("SELECT revoked_at FROM auth_sessions WHERE id = ?").get(row.sid);
  if (!s || s.revoked_at) return { ok: false };
  db.prepare("UPDATE sec91_refresh SET used_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  return { ok: true, sid: row.sid, userId: row.user_id, refresh: issueRefresh(db, row.sid, row.user_id) };
}

/* ───────────── אישור מחדש לפעולות רגישות ───────────── */

const recent = new Map(); // sid → עד מתי
export const REAUTH_MIN = 10;
export const markReauth = (sid) => recent.set(sid, Date.now() + REAUTH_MIN * 60_000);
export const hasReauth = (sid) => (recent.get(sid) ?? 0) > Date.now();
/** פעולות ניהול שדורשות סיסמה מחדש (כשההגדרה פעילה) */
export const SENSITIVE = [
  ["DELETE", /^\/api\/admin\/users\/\d+$/],
  ["POST", /^\/api\/admin\/users\/\d+\/(role|staff-role|disable|suspend|reset-password|tribe-role)$/],
  ["POST", /^\/api\/admin\/users\/bulk$/],
  ["POST", /^\/api\/admin\/backup\/restore/],
  ["POST", /^\/api\/admin\/sessions\/revoke-all$/],
  ["PUT", /^\/api\/admin\/security\/settings$/],
];
export const isSensitive = (method, path) => SENSITIVE.some(([m, re]) => m === method && re.test(path));

/* ───────────── הצפנה במנוחה ───────────── */

const ENC = "enc1:";
/** מצפין שדה רגיש (AES-256-GCM, עם TOTP_KEY או JWT_SECRET). ערך ישן לא מוצפן נקרא כמו שהוא. */
export const sealField = (v) => (v == null || v === "" || String(v).startsWith(ENC) ? v : ENC + sealSecret(String(v)));
export const openField = (v) => (typeof v === "string" && v.startsWith(ENC) ? (openSecret(v.slice(ENC.length)) ?? "") : v);
