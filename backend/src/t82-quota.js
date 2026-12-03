// שלב 82: מכסות יומיות לפי תפקיד (בקשות AI ופעולות חדשות). 0 = בלי הגבלה.
// ההקשר של הבקשה (מי המשתמש) נשמר ב-AsyncLocalStorage, כדי שנתב ה-AI ושמירת פעולה יוכלו לבדוק מכסה בלי להעביר את req לכל מקום.
// קריאת AI שחורגת מהמכסה זורקת שגיאה, והקוראים כבר חוזרים למחולל המקומי (בדיוק כמו בתקרה הכללית של שלב 64).
import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_QUOTAS, cleanQuotas, quotaFor } from "./t82-core.js";
import { optionalAuth } from "./auth.js";

export const reqContext = new AsyncLocalStorage();
const QUOTA_KEY = "t82.quotas";

export class QuotaError extends Error {
  constructor(kind, limit) {
    super(kind === "ai" ? `הגעתם למכסת בקשות ה-AI היומית (${limit}). מחר היא מתאפסת, ובינתיים עובדים עם המחולל המקומי.` : `הגעתם למכסה היומית של פעולות חדשות (${limit}). אפשר לבקש הגדלה ממנהל השבט.`);
    this.code = "QUOTA";
    this.status = 429;
    this.kind = kind;
  }
}

export function readQuotas(db) {
  try {
    const raw = db.prepare("SELECT value FROM settings WHERE key = ?").get(QUOTA_KEY)?.value;
    return cleanQuotas(raw ? JSON.parse(raw) : DEFAULT_QUOTAS);
  } catch {
    return cleanQuotas(DEFAULT_QUOTAS);
  }
}
export const writeQuotas = (db, q) => db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(QUOTA_KEY, JSON.stringify(cleanQuotas(q)));

const day = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
export const usageOf = (db, uid, kind) => db.prepare("SELECT n FROM t82_usage WHERE user_id = ? AND day = ? AND kind = ?").get(uid, day(), kind)?.n ?? 0;

const userRow = (db, id) => {
  const u = db.prepare("SELECT id, role, tribe_role FROM users WHERE id = ?").get(id);
  return u ? { id: u.id, role: u.role, tribeRole: u.tribe_role || "guide" } : null;
};

/** מוריד אחד מהמכסה, או זורק QuotaError. בלי משתמש (אורח) או בלי מסד: לא נבדק כאן. */
export function takeQuota(db, kind, userId) {
  if (!db || !userId) return;
  const u = userRow(db, userId);
  if (!u) return;
  const limit = quotaFor(readQuotas(db), u, kind);
  if (limit === 0) return;
  const d = day();
  const r = db.prepare("INSERT INTO t82_usage (user_id, day, kind, n) VALUES (?,?,?,1) ON CONFLICT(user_id, day, kind) DO UPDATE SET n = n + 1 WHERE n < ?").run(u.id, d, kind, limit);
  if (!r.changes) throw new QuotaError(kind, limit);
  // ניקוי ימים ישנים מדי פעם
  if (Math.random() < 0.01) db.prepare("DELETE FROM t82_usage WHERE day < ?").run(new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10));
}

/** מכסת AI של המשתמש בבקשה הנוכחית (אם יש) */
export function takeAiQuotaFromContext() {
  const st = reqContext.getStore();
  const req = st?.req;
  if (!req?.db) return;
  const id = req.user?.id ?? optionalAuth(req)?.id ?? null;
  if (id) takeQuota(req.db, "ai", id);
}
