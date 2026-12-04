// שלב 92: פרטיות, הורים וציות. פונקציות טהורות ומפת נתונים.
//  • מפת נתונים: מה נשמר, איפה, כמה זמן, למה ומי רואה (גם מוצגת באתר).
//  • הקשר פרטיות לבקשה (AsyncLocalStorage): "מצב פרטיות מוגבר" חוסם קריאה לספקי AI חיצוניים בתוך הבקשה.
//  • הסרת מטא-דאטה (EXIF, מיקום, טקסט) מתמונות JPEG ו-PNG בהעלאה.
//  • קיצור כתובות IP, וזיהוי שמות וטלפונים של קטינים בטקסט חופשי.
import { AsyncLocalStorage } from "node:async_hooks";

/* ───────────── הקשר לבקשה ───────────── */
export const privacyCtx = new AsyncLocalStorage();
/** האם בבקשה הנוכחית אסור לשלוח טקסט לספק AI חיצוני (המשתמש בחר "מצב פרטיות מוגבר") */
export const noExternalAi = () => !!privacyCtx.getStore()?.noAi;

/* ───────────── מפת נתונים ───────────── */
// days: כמה זמן נשמר. null = עד שהמשתמש מוחק. who: מי רואה. sensitive: נתון רגיש (קטינים, קשר, מיקום)
export const DATA_MAP = [
  { area: "עזרה", table: "learn96_helpful", what: "תשובה אנונימית ל'האם זה עזר?' והערה קצרה (בלי שם, בלי חשבון, בלי IP; מיילים וטלפונים מוסרים)", why: "שיפור טקסטי העזרה", days: 400, who: "אדמין", sensitive: false },
  { area: "עזרה", table: "learn96_unanswered", what: "ביטויי חיפוש בעזרה שלא נמצאה להם תשובה (בלי שם ובלי חשבון, עד 500)", why: "לדעת מה חסר בעזרה", days: null, who: "אדמין", sensitive: false },
  { area: "עזרה", table: "learn96_state", what: "האם סיימתם את הסיור, ואיזו גרסה של 'מה חדש' ראיתם", why: "לא להציג שוב את מה שכבר ראיתם", days: null, who: "המשתמש", sensitive: false },
  { area: "צוות", table: "t97_teams, t97_members, t97_invites", what: "שם הצוות, חברים ותפקידיהם, והזמנות (נשמר רק גיבוב של קישור ההזמנה; הקישור עצמו מוצג פעם אחת)", why: "עבודה משותפת של מדריכים", days: null, who: "חברי הצוות; מנהל מנהל את החברים", sensitive: false },
  { area: "צוות", table: "t97_activities, t97_comments, t97_tasks, t97_schedule, t97_attendance, t97_year", what: "פעולות ששותפו לצוות, הערות, משימות, יומן, נוכחות מדריכים (שמות מדריכים בלבד, בלי חניכים) ותבנית שנה", why: "תכנון משותף של הצוות", days: null, who: "חברי הצוות בלבד (מי שאינו חבר לא רואה כלום)", sensitive: false },
  { area: "צוות", table: "t97_log", what: "יומן פעולות הצוות: מי עשה מה ומתי, בלי תוכן טיוטות והערות (עד 1000 רשומות לצוות)", why: "שקיפות והבנת שינויים", days: null, who: "מנהל הצוות", sensitive: false },
  { area: "חשבון", table: "users", what: "שם משתמש, שם תצוגה, מייל וטלפון (רשות), גיבוב סיסמה, סוד 2FA מוצפן", why: "כניסה ושחזור חשבון", days: null, who: "המשתמש והאדמין", sensitive: false },
  { area: "חיבורים", table: "auth_sessions", what: "מכשיר, דפדפן, כתובת IP, זמן אחרון", why: "המכשירים שלי, ניתוק מרחוק, אבטחה", days: 90, who: "המשתמש והאדמין", sensitive: false },
  { area: "יומן גישה", table: "access_log", what: "כניסות, כישלונות, כתובת IP (מקוצרת אחרי 7 ימים), מדינה", why: "זיהוי פריצות", days: "לפי ההגדרה (ברירת מחדל 180)", who: "אדמין", sensitive: false },
  { area: "יומן ביקורת", table: "audit_log", what: "מי עשה איזו פעולה ניהולית ומתי", why: "אחריות ובקרה", days: 400, who: "אדמין", sensitive: false },
  { area: "פעולות", table: "activities", what: "תוכן הפעולות שכתבתם", why: "המאגר", days: null, who: "כולם (פעולה שפורסמה) או רק אתם", sensitive: false },
  { area: "מסמכים", table: "write_docs", what: "טיוטות בעורך, גרסאות וסל מחזור (30 יום)", why: "כתיבה", days: null, who: "רק אתם ומי ששיתפתם", sensitive: false },
  { area: "הצהרות הורים", table: "f78_answers", what: "שם הילד, שם ההורה, טלפון (מוצפן), מי אוסף", why: "בטיחות בטיול", days: "1 עד 60 ימים, לפי המדריך", who: "רק המדריך שיצר את הטופס", sensitive: true },
  { area: "מיקום חי", table: "f78_locs", what: "מיקום ששותף בטיול", why: "בטיחות בשטח", days: "שעות ספורות", who: "מי שקיבל את הקישור", sensitive: true },
  { area: "משחק חי", table: "qz_players / qz_answers", what: "כינוי ותשובות של חניכים", why: "חידון בפעולה", days: "עד סוף החדר", who: "המדריך המנחה", sensitive: true },
  { area: "הסכמות הורים לצילום", table: "p92_photo_consents", what: "כינוי הילד, שם ההורה, כן/לא, תאריך", why: "שימוש בתמונות מהפעולה", days: "עד שהמדריך מוחק, ולכל היותר שנה", who: "רק המדריך", sensitive: true },
  { area: "הסכמות לתנאים", table: "p92_consents", what: "איזו גרסה של התנאים והפרטיות אושרה ומתי", why: "תיעוד הסכמה", days: null, who: "המשתמש והאדמין", sensitive: false },
  { area: "קישורי שיתוף ולוח הורים", table: "cal_links", what: "גיבוב הקישור (לא הקישור עצמו), כותרת והודעה להורים (נבדקת: בלי טלפונים, קישורים ושמות חניכים), תאריכי יצירה ופקיעה", why: "שיתוף שבוע עם מחליף או עם הורים, בצפייה בלבד", days: "60 ימים כברירת מחדל (עד 180), או עד ביטול", who: "מי שמחזיק בקישור רואה רק יום, שעה, משך, קבוצה ומקום", sensitive: false },
  { area: "ביצועים", table: "web_vitals", what: "מהירות טעינה ותגובה (בלי פרטים אישיים)", why: "שיפור האתר", days: 30, who: "אדמין", sensitive: false },
  { area: "שגיאות", table: "client_errors", what: "הודעת שגיאה, עמוד ודפדפן", why: "תיקון תקלות", days: 60, who: "אדמין", sensitive: false },
  { area: "צ'אט ועוזר", table: "(לא נשמר)", what: "טקסט שנשלח לניתוח, אחרי הסתרת שמות וטלפונים", why: "הצעות לניסוח", days: 0, who: "ספק ה-AI בזמן הבקשה בלבד", sensitive: true },
];

/** ספקים חיצוניים ומה נשלח לכל אחד */
export const VENDORS = [
  { name: "Render", role: "אחסון השרת והמסד", gets: "כל המידע באתר (מוצפן בתעבורה, בשרת באירופה או בארה\"ב לפי ההגדרה)", optional: false },
  { name: "GitHub", role: "גיבוי מוצפן של המסד (אם הוגדר)", gets: "קובץ גיבוי מוצפן. בלי הצהרות הורים, מיקומים ותשובות של ילדים", optional: true },
  { name: "Google Gemini / Groq / Anthropic", role: "יצירת פעולות, עוזר כתיבה ונשר", gets: "הנושא והטקסט שביקשתם לשפר, אחרי הסתרת שמות, טלפונים, מיילים וקישורים. לא נשלח במצב פרטיות מוגבר", optional: true },
  { name: "ספק מייל (SMTP)", role: "קודי אימות והתראות", gets: "כתובת מייל ותוכן ההודעה", optional: true },
  { name: "שירות Push של הדפדפן", role: "תזכורות", gets: "כותרת קצרה של התזכורת, בלי שמות ילדים", optional: true },
];

/* ───────────── IP ───────────── */
/** קיצור כתובת: IPv4 → שלושת החלקים הראשונים (‎/24), IPv6 → ארבעת הראשונים (‎/64) */
export function shortenIp(ip) {
  const s = String(ip ?? "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return s.replace(/\.\d+$/, ".0");
  const v4 = /^::ffff:(\d+\.\d+\.\d+)\.\d+$/i.exec(s);
  if (v4) return `::ffff:${v4[1]}.0`;
  if (s.includes(":")) return s.split(":").slice(0, 4).join(":") + "::";
  return s;
}

/* ───────────── מטא-דאטה בתמונות ───────────── */
/** מסיר מ-JPEG את מקטעי APP1–APP15 (EXIF, XMP, מיקום) ואת ההערות, ומשאיר את התמונה עצמה */
export function stripJpeg(buf) {
  if (!(buf[0] === 0xff && buf[1] === 0xd8)) return buf;
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return buf; // מבנה לא צפוי: לא נוגעים
    const m = buf[i + 1];
    if (m === 0xda) {
      out.push(buf.subarray(i)); // תחילת הנתונים: מכאן הכול נשאר
      return Buffer.concat(out);
    }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      out.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    const seg = buf.subarray(i, i + 2 + len);
    const drop = (m >= 0xe1 && m <= 0xef) || m === 0xfe; // APP1..APP15, COM. APP0 (JFIF) נשאר
    if (!drop) out.push(seg);
    i += 2 + len;
  }
  return buf;
}
/** מסיר מ-PNG מקטעי טקסט וזמן ו-eXIf (tEXt, zTXt, iTXt, tIME, eXIf) */
export function stripPng(buf) {
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) return buf;
  const out = [SIG];
  let i = 8;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString("latin1", i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) return buf;
    if (!["tEXt", "zTXt", "iTXt", "tIME", "eXIf"].includes(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return Buffer.concat(out);
}
export const stripImage = (buf) => stripPng(stripJpeg(buf));
/** האם יש בתמונה מטא-דאטה מזהה (לבדיקות) */
export const hasExif = (buf) => buf.includes(Buffer.from("Exif\0\0")) || buf.includes(Buffer.from("eXIf")) || buf.includes(Buffer.from("tEXt"));

/* ───────────── שמות וטלפונים של קטינים בטקסט ───────────── */
const PHONE = /(?:\+972[-\s]?|0)(?:5\d|[2-489]|7[2-9])[-\s]?\d{3}[-\s]?\d{4}\b/g;
const KID_CONTEXT = /(?:החניך|החניכה|חניך|חניכה|הילד|הילדה|הבן של|הבת של|אמא של|אבא של)\s+([א-ת][א-ת'"]{1,14}(?:\s+[א-ת][א-ת'"]{1,14})?)/g;
/** מוצא שמות שמופיעים אחרי "החניך/הילד/אמא של..." ומספרי טלפון. מחזיר רשימה קצרה להתראה (לא חוסם) */
export function minorsScan(text) {
  const t = String(text ?? "");
  const out = [];
  for (const m of t.matchAll(KID_CONTEXT)) out.push({ kind: "name", text: m[1], index: m.index });
  for (const m of t.matchAll(PHONE)) out.push({ kind: "phone", text: m[0], index: m.index });
  return out.slice(0, 20);
}

/* ───────────── שדות רגישים ובדיקה שלא דולפים ───────────── */
export const SENSITIVE_KEYS = ["password", "newPassword", "currentPassword", "phone", "childName", "parentName", "pickupName", "otp", "code", "secret", "token", "totp"];
/** מנקה אובייקט לפני רישום ביומן: מחליף ערכים של שדות רגישים ב-[הוסר] */
export function redactForLog(v, depth = 0) {
  if (depth > 4 || v == null) return v;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => redactForLog(x, depth + 1));
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SENSITIVE_KEYS.some((s) => k.toLowerCase().includes(s.toLowerCase())) ? "[הוסר]" : redactForLog(x, depth + 1)]));
  if (typeof v === "string") return v.replace(PHONE, "[טלפון]");
  return v;
}
