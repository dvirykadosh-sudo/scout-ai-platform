// שלב 85: ניקוי טקסט ששותף מוואטסאפ ומאפליקציות אחרות. וואטסאפ שם הכול (כולל הקישור) בשדה text,
// ומייצא הודעות עם תאריך ושם השולח בתחילת כל שורה. כאן מפרידים קישורים, מזהים קישור לפעולה באתר עצמו,
// ומסירים את התחיליות, הודעות מערכת ופרטי קשר (טלפונים ומיילים של אנשים בקבוצה).
export interface Shared {
  text: string;
  links: string[];
  own: { href: string; label: string } | null;
  short: boolean;
  removed: number;
}
const URL_RE = /https?:\/\/[^\s<>"']+/g;
const WA_PREFIX = /^‎?\[?\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AP]M)?\]?\s*(?:-\s*)?[^:\n]{1,40}:\s*/gm;
const WA_SYSTEM = /^‎?.*(<המדיה הושמטה>|<Media omitted>|הודעה זו נמחקה|This message was deleted|הוצפנו מקצה לקצה|end-to-end encrypted).*$/gm;
const PHONE = /(?:\+?972|0)[\s-]?(?:\d[\s-]?){8,9}/g;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

export function cleanShared(p: { title?: string | null; text?: string | null; url?: string | null }, origin: string): Shared {
  const raw = [p.title, p.text, p.url].filter(Boolean).join("\n\n");
  const links = [...new Set(raw.match(URL_RE) ?? [])].slice(0, 10);
  let own: Shared["own"] = null;
  for (const l of links) {
    try {
      const u = new URL(l);
      if (u.origin !== origin) continue;
      const m = /^\/(library|write\/view|field|stage)\/([\w-]+)/.exec(u.pathname);
      if (m) {
        own = { href: `/${m[1]}/${m[2]}`, label: m[1] === "library" ? "פתיחת הפעולה באתר" : "פתיחה באתר" };
        break;
      }
    } catch {
      /* קישור שבור */
    }
  }
  let removed = 0;
  let t = raw.replace(URL_RE, "").replace(WA_SYSTEM, () => (removed++, "")).replace(WA_PREFIX, () => (removed++, ""));
  t = t.replace(PHONE, () => (removed++, "[טלפון הוסר]")).replace(EMAIL, () => (removed++, "[מייל הוסר]"));
  t = t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 40000);
  return { text: t, links, own, short: t.length < 60, removed };
}
