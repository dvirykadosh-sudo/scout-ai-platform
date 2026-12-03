// שלב 85 (ליבה): נייד, PWA ועבודה בלי קליטה. כללים טהורים בלי מסד:
// מפתחות מניעת כפילות לתור השינויים הלא מקוון, אימות כתובת Push (רק שירותי Push מוכרים, כדי שהשרת לא ישמש לשליחת בקשות לכל כתובת),
// חתימת VAPID (ES256) לשליחת Push בלי תוכן (בלי הצפנה ובלי ספרייה חיצונית), ובחירת התזכורות שהגיע זמנן.
import crypto from "node:crypto";

/** מפתח מניעת כפילות: 8–64 תווים בטוחים (הלקוח מייצר UUID לכל שינוי בתור) */
export const IDEM_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const IDEM_TTL_MS = 24 * 3_600_000;
export const IDEM_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** שירותי ה-Push של הדפדפנים. כתובת מנוי שלא שייכת לאחד מהם נדחית. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[\w-]+\.push\.apple\.com$/, /^web\.push\.apple\.com$/, /^[\w.-]+\.notify\.windows\.com$/, /^[\w.-]+\.push\.services\.mozilla\.com$/];
export function validPushEndpoint(raw) {
  let u;
  try {
    u = new URL(String(raw ?? ""));
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
  if (String(raw).length > 700) return false;
  return PUSH_HOSTS.some((rx) => rx.test(u.hostname));
}

const b64u = (buf) => Buffer.from(buf).toString("base64url");

/** זוג מפתחות VAPID חדש. publicKey: 65 בתים (0x04‖x‖y) ב-base64url, כמו שהדפדפן מצפה ב-applicationServerKey */
export function generateVapid() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  return { publicKey: b64u(pub), privateJwk: privateKey.export({ format: "jwk" }) };
}

/** כותרת Authorization של VAPID לכתובת מנוי (תקף 12 שעות) */
export function vapidHeader(endpoint, keys, subject = "mailto:admin@maoz.local", nowSec = Math.floor(Date.now() / 1000)) {
  const aud = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const payload = b64u(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: subject }));
  const key = crypto.createPrivateKey({ key: keys.privateJwk, format: "jwk" });
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${payload}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${payload}.${b64u(sig)}, k=${keys.publicKey}`;
}
/** אימות חתימה (לבדיקות): האם ה-JWT נחתם במפתח הציבורי */
export function verifyVapid(headerValue, publicKey) {
  const m = /t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)/.exec(headerValue);
  if (!m || m[4] !== publicKey) return null;
  const raw = Buffer.from(publicKey, "base64url");
  const key = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)) }, format: "jwk" });
  const ok = crypto.verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url"));
  return ok ? JSON.parse(Buffer.from(m[2], "base64url").toString()) : null;
}

/** שעת ישראל ל-UTC (תאריך + HH:MM). מחשבים את הפרש אזור הזמן לפי Intl, כדי שגם שעון קיץ יעבוד. */
export function ilToMs(date, time) {
  const [h, mi] = String(time).split(":").map(Number);
  const guess = Date.parse(`${date}T${String(h).padStart(2, "0")}:${String(mi || 0).padStart(2, "0")}:00Z`);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(guess));
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return guess - (shown - guess);
}

/**
 * אילו שיבוצים צריכים תזכורת עכשיו: מתחילים בעוד hoursBefore שעות או פחות, לא התחילו, לא נשלחו כבר,
 * ולא שובצו ממש עכשיו (פחות מ-10 דקות לפני התחלה אין טעם).
 */
export function dueReminders(rows, { nowMs = Date.now(), hoursBefore = 2, sent = new Set() } = {}) {
  const out = [];
  for (const r of rows) {
    if (!r.time || sent.has(r.id)) continue;
    const start = ilToMs(r.date, r.time);
    const left = start - nowMs;
    if (left <= 10 * 60_000 || left > hoursBefore * 3_600_000) continue;
    out.push({ ...r, start, minutes: Math.round(left / 60_000) });
  }
  return out;
}

/** תקציב משקל לעמוד הראשי (בתים שעוברים ברשת, אחרי דחיסה). נמדד בסבב הדפדפן של שלב 85. */
export const HOME_BUDGET = { js: 420 * 1024, total: 800 * 1024 };
