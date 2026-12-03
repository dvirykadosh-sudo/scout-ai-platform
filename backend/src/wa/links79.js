// שלב 79 – קישור קצר בלי מעקב.
// מה זה עושה: מחליף כתובת ארוכה בקוד קצר על הדומיין של האתר, ומסיר מהכתובת פרמטרים של מעקב (utm_*, fbclid ועוד).
// מה זה לא עושה: לא סופר קליקים, לא שומר מי לחץ ומתי, ולא שומר כתובת IP. בטבלה יש רק קוד וכתובת.
// הגבלות נגד ניצול כהפניה זדונית: רק אדמין יוצר קישורים, רק http/https, בלי שם משתמש וסיסמה בכתובת,
// בלי localhost, כתובות IP או דומיין פנימי, ועד 500 קישורים.
import crypto from "node:crypto";
import * as repo79 from "./repo79.js";

export const MAX_LINKS = 500;
export const MIN_SHORTEN_LEN = 36; // כתובות קצרות מזה לא כדאי לקצר
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // בלי תווים מבלבלים (i, l, o, 0, 1)
const CODE = /^[a-z2-9]{6,10}$/;
const TRACKING = /^(utm_|fbclid$|gclid$|dclid$|igshid$|mc_eid$|mc_cid$|_hsenc$|_hsmi$|yclid$|msclkid$|twclid$|ttclid$|ref_src$|spm$|si$|mkt_tok$)/i;
const URL_RX = /https?:\/\/[^\s<>"']+/gi;

export const isCode = (c) => CODE.test(String(c ?? ""));

/** מנקה כתובת: מסיר פרמטרי מעקב. מחזיר null אם הכתובת לא מתאימה לקיצור. */
export function cleanUrl(input) {
  let u;
  try { u = new URL(String(input ?? "").trim()); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || h === "localhost") return null;
  if (h.includes(":") || h.startsWith("[") || /^[\d.]+$/.test(h)) return null; // כתובות IP (גם IPv6)
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  const out = u.toString();
  return out.length <= 2000 ? out : null;
}

export function makeCode(rand = crypto.randomBytes) {
  const b = rand(7);
  let s = "";
  for (let i = 0; i < 7; i++) s += ALPHABET[b[i] % ALPHABET.length];
  return s;
}

/** יוצר (או מחזיר קיים) קישור קצר. מחזיר { ok, code, url } או { ok:false, reason }. */
export function shorten(db, rawUrl, by) {
  const url = cleanUrl(rawUrl);
  if (!url) return { ok: false, reason: "invalid" };
  const have = repo79.linkByUrl(db, url);
  if (have) return { ok: true, code: have.code, url, reused: true };
  if (repo79.countLinks(db) >= MAX_LINKS) return { ok: false, reason: "limit" };
  for (let i = 0; i < 5; i++) {
    const code = makeCode();
    try {
      repo79.insertLink(db, code, url, by);
      return { ok: true, code, url };
    } catch (e) {
      if (!/UNIQUE/i.test(String(e?.message))) throw e;
    }
  }
  return { ok: false, reason: "collision" };
}

/** מחליף בטקסט כתובות ארוכות בקישור קצר. base = כתובת האתר הציבורית. בלי base, הטקסט נשאר כמו שהוא. */
export function shortenInText(db, text, base, by) {
  const root = String(base ?? "").replace(/\/+$/, "");
  if (!root) return { text, links: [] };
  const links = [];
  const out = String(text).replace(URL_RX, (raw) => {
    const m = /[).,!?;:]+$/.exec(raw);
    const trail = m ? m[0] : "";
    const url = trail ? raw.slice(0, -trail.length) : raw;
    if (url.startsWith(`${root}/l/`) || url.length < MIN_SHORTEN_LEN) return raw;
    const r = shorten(db, url, by);
    if (!r.ok) return raw;
    const short = `${root}/l/${r.code}`;
    links.push({ from: url, to: short });
    return short + trail;
  });
  return { text: out, links };
}

/** מפענח קוד לכתובת. לא כותב כלום: אין ספירה ואין יומן. */
export const resolve = (db, code) => (isCode(code) ? repo79.linkByCode(db, code)?.url ?? null : null);
