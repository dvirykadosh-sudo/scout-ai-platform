// שלב 91: CSP עם nonce לכל תגובת HTML, מאחורי הדגל CSP_NONCE=1 (כבוי כברירת מחדל).
// העמודים של Next.js נבנים מראש (סטטיים), ולכן אין להם nonce משלהם. כאן השרת מוסיף nonce אקראי לכל בקשה,
// רק לתגיות script שמוכרות כשלנו: קבצים מ-/_next/ וסקריפטים פנימיים של Next.js ושל מעטפת האתר (לפי תחילתם).
// כל תגית script אחרת (למשל כזו שהוזרקה דרך תוכן) לא מקבלת nonce, והדפדפן חוסם אותה. unsafe-inline יוצא מ-script-src.
import crypto from "node:crypto";
import { flags } from "./sec91.js";

/** תחילות מוכרות של סקריפטים פנימיים (Next.js, React streaming, מעטפת האתר) */
export const KNOWN_INLINE = [
  /^\(self\.__next_f=self\.__next_f\|\|\[\]\)\.push\(/,
  /^self\.__next_f\.push\(/,
  /^requestAnimationFrame\(function\(\)\{\$RT=/,
  /^\$R[BCSX]=?/,
  /^\$RC\(/,
  /^try\{var d=document\.documentElement/,
  /^\(globalThis\["TURBOPACK"\]/, // מריץ ה-chunks של Turbopack (תגית עם id="_R_")
];

/** מוסיף nonce לתגיות script מוכרות. מחזיר את ה-HTML המעודכן */
export function addNonce(html, nonce) {
  return html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (all, attrs, body) => {
    if (/\snonce=/.test(attrs)) return all;
    if (/type="application\/(ld\+)?json"/.test(attrs)) return all; // נתונים, לא קוד
    const src = /\ssrc="([^"]*)"/.exec(attrs)?.[1];
    const ok = src ? src.startsWith("/_next/") || src.startsWith("/") : KNOWN_INLINE.some((re) => re.test(body.trimStart()));
    return ok ? `<script nonce="${nonce}"${attrs}>${body}</script>` : all;
  });
}

/** מחליף את script-src בכותרת ה-CSP: nonce במקום unsafe-inline */
export function cspWithNonce(csp, nonce) {
  const s = String(csp ?? "");
  const dir = `script-src 'self' 'nonce-${nonce}'`;
  return /script-src [^;]*/.test(s) ? s.replace(/script-src [^;]*/, dir) : `${s}${s ? ";" : ""}${dir}`;
}

/**
 * עוטף תגובת עמוד: כשהדגל פעיל ותוכן התגובה HTML, הגוף נאסף, מקבל nonce ונשלח עם CSP מעודכן.
 * תגובות שאינן HTML (קבצי JS, תמונות) עוברות כמו שהן.
 */
export function cspNonce(req, res) {
  if (!flags.cspNonce() || req.method !== "GET" || req.path?.startsWith?.("/api/") || req.url.startsWith("/api/") || req.url.startsWith("/_next/")) return;
  const nonce = crypto.randomBytes(16).toString("base64");
  delete req.headers["accept-encoding"]; // בלי דחיסה מ-Next, כדי שאפשר לערוך את הגוף
  const nativeHead = res.writeHead.bind(res);
  const nativeWrite = res.write.bind(res);
  const nativeEnd = res.end.bind(res);
  let mode = null; // null עד שיודעים, "pass" או "buf"
  const chunks = [];
  const decide = () => (mode ??= /text\/html/i.test(String(res.getHeader("content-type") ?? "")) ? "buf" : "pass");
  res.writeHead = (code, msg, hdrs) => {
    if (msg && typeof msg === "object") [hdrs, msg] = [msg, undefined];
    if (hdrs && !Array.isArray(hdrs)) for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
    res.statusCode = code;
    if (typeof msg === "string") res.statusMessage = msg;
    return decide() === "pass" ? nativeHead(res.statusCode) : res;
  };
  res.write = (chunk, enc, cb) => {
    if (decide() === "pass") return nativeWrite(chunk, enc, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof enc === "string" ? enc : "utf8"));
    if (typeof enc === "function") enc();
    else if (typeof cb === "function") cb();
    return true;
  };
  res.end = (chunk, enc, cb) => {
    if (decide() === "pass") return nativeEnd(chunk, enc, cb);
    if (chunk && typeof chunk !== "function") chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof enc === "string" ? enc : "utf8"));
    const body = Buffer.from(addNonce(Buffer.concat(chunks).toString("utf8"), nonce), "utf8");
    res.setHeader("Content-Security-Policy", cspWithNonce(res.getHeader("content-security-policy"), nonce));
    res.removeHeader("Content-Encoding");
    res.setHeader("Content-Length", body.length);
    res.removeHeader("Transfer-Encoding");
    nativeHead(res.statusCode);
    return nativeEnd(body, typeof chunk === "function" ? chunk : typeof enc === "function" ? enc : cb);
  };
}
