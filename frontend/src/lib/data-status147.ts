// שלב 147: הניסוח והעיצוב של כרטיס "מצב הנתונים" (components/h147/DataStatus.tsx). פונקציות טהורות, כדי שאפשר יהיה לבדוק כל משפט בלי דפדפן.
import type { DataStatus, DrillCheck, DrillLevel, DrillResult } from "./types";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** מילה לכל רמה, כדי שהמצב לא יישען על צבע או על אייקון בלבד. */
export const LEVEL_WORD: Record<DrillLevel | "info", string> = { ok: "תקין", warn: "לתשומת לב", fail: "בעיה", info: "הערה" };
export const LEVEL_GLYPH: Record<DrillLevel | "info", string> = { ok: "✓", warn: "!", fail: "✕", info: "i" };
/** תוצאת תרגיל, ותוצאת בדיקה בודדת. */
export const DRILL_WORD: Record<DrillLevel, string> = { ok: "עבר", warn: "עבר עם הערה", fail: "נכשל" };
export const CHECK_WORD: Record<DrillLevel, string> = { ok: "תקין", warn: "הערה", fail: "נכשל" };
export const SOURCE_LABEL: Record<string, string> = { github: "הגיבוי ב-GitHub", local: "הגיבוי המקומי האחרון", snapshot: "צילום טרי של המסד החי", file: "קובץ גיבוי" };
/** שמות הטבלאות שמשווים בין הגיבוי למסד החי. אותם שמות כמו CORE_TABLES בשרת (backend/src/drill147.js). */
export const COUNT_LABEL: Record<string, string> = { users: "משתמשים", activities: "פעולות", write_docs: "מסמכי כתיבה", runs: "הפעלות ביומן", ratings: "דירוגים", team_events: "אירועי צוות" };
/** שם כל בדיקה. אותו עותק כמו CHECK_LABELS בשרת (backend/src/drill147.js), ובדיקה מוודאת שהם זהים. משמש להיסטוריה, שבה נשמרים רק מזהים. */
export const CHECK_LABEL: Record<string, string> = {
  file: "הקובץ",
  integrity: "בדיקת תקינות מלאה",
  tables: "טבלאות היסוד",
  admin: "אדמין פעיל",
  library: "פעולות מפורסמות",
  content: "קריאת הפעולות ומסמכי הכתיבה",
  counts: "השוואה למסד החי",
  fresh: "עדכניות הגיבוי",
  schema: "גרסת הסכמה",
  boot: "עלייה מדומה של השרת",
  download: "השגת הגיבוי",
  read: "קריאת הגיבוי",
};

const toMs = (v: number | string | null | undefined): number => (typeof v === "number" ? v : v ? Date.parse(v) : Number.NaN);

/** "לפני שעתיים", "לפני 3 ימים", "ממש עכשיו". null או תאריך לא תקין: "עדיין לא". */
export function agoHe(then: number | string | null | undefined, now: number = Date.now()): string {
  const t = toMs(then);
  if (!Number.isFinite(t)) return "עדיין לא";
  const d = now - t;
  if (d < MIN) return "ממש עכשיו";
  if (d < HOUR) {
    const m = Math.floor(d / MIN);
    return m === 1 ? "לפני דקה" : m === 2 ? "לפני שתי דקות" : `לפני ${m} דקות`;
  }
  if (d < DAY) {
    const h = Math.floor(d / HOUR);
    return h === 1 ? "לפני שעה" : h === 2 ? "לפני שעתיים" : `לפני ${h} שעות`;
  }
  const days = Math.floor(d / DAY);
  return days === 1 ? "לפני יום" : days === 2 ? "לפני יומיים" : `לפני ${days} ימים`;
}

/** "בעוד שעתיים", "בעוד 5 ימים". זמן שכבר עבר: "עכשיו". */
export function inHe(then: number | string | null | undefined, now: number = Date.now()): string {
  const t = toMs(then);
  if (!Number.isFinite(t) || t <= now) return "עכשיו";
  const d = t - now;
  if (d < HOUR) {
    const m = Math.max(1, Math.ceil(d / MIN));
    return m === 1 ? "בעוד דקה" : m === 2 ? "בעוד שתי דקות" : `בעוד ${m} דקות`;
  }
  if (d < DAY) {
    const h = Math.round(d / HOUR);
    return h <= 1 ? "בעוד שעה" : h === 2 ? "בעוד שעתיים" : `בעוד ${h} שעות`;
  }
  const days = Math.round(d / DAY);
  return days <= 1 ? "בעוד יום" : days === 2 ? "בעוד יומיים" : `בעוד ${days} ימים`;
}

export const bytesHe = (n: number | null | undefined): string => (n == null ? "—" : n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
export const msHe = (ms: number): string => (ms < 1000 ? "פחות משנייה" : `${(ms / 1000).toFixed(1)} שניות`);
export const countHe = (n: number | null | undefined): string => (n == null ? "—" : n.toLocaleString("he-IL"));
const everyHe = (days: number) => (days === 7 ? "פעם בשבוע" : days === 1 ? "בכל יום" : `כל ${days} ימים`);

/** תשובה לשאלה "איפה הנתונים נשמרים?", לשורה בכרטיס. */
export function storageLine(s: DataStatus["storage"], now: number = Date.now()): string {
  if (s.mode === "github") {
    if (s.blocked) return "ב-GitHub, אבל השמירה עצורה כדי לא לדרוס את הגיבוי הקיים";
    const enc = s.encrypted === true ? " (מוצפן)" : s.encrypted === false ? " (לא מוצפן)" : "";
    return `ב-GitHub${enc}. שמירה תקינה אחרונה: ${s.lastGoodAt ? agoHe(s.lastGoodAt, now) : "עוד לא נשמר מאז שהשרת עלה"}`;
  }
  if (s.mode === "disk") return "על דיסק קבוע בשרת, בלי עותק חיצוני ב-GitHub";
  return "רק בקובץ המסד של השרת, בלי שמירה חיצונית";
}

/** חצי המשפט הראשון בשורה שמתחת לכותרת. */
function storageShort(s: DataStatus["storage"], now: number): string {
  if (s.mode === "github") {
    if (s.blocked) return "השמירה ל-GitHub עצורה";
    return s.lastGoodAt ? `שמירה אחרונה ל-GitHub ${agoHe(s.lastGoodAt, now)}` : "עוד לא נשמר ל-GitHub מאז שהשרת עלה";
  }
  return s.mode === "disk" ? "הנתונים על דיסק קבוע בשרת" : "אין שמירה מחוץ לשרת";
}

/** "עבר לפני יומיים · הגיבוי ב-GitHub · פחות משנייה". */
export function drillLine(last: DrillResult | null, now: number = Date.now()): string {
  if (!last) return "עוד לא רץ";
  return `${DRILL_WORD[last.level]} ${agoHe(last.at, now)} · ${SOURCE_LABEL[last.source] ?? last.source} · ${msHe(last.ms)}`;
}

/** מתי ירוץ התרגיל הבא. */
export function nextDrillText(drill: DataStatus["drill"], now: number = Date.now()): string {
  if (!drill.last || !drill.nextDueAt) return `אפשר להריץ את הראשון עכשיו. אחר כך התרגיל ירוץ לבד ${everyHe(drill.everyDays)}.`;
  if (Date.parse(drill.nextDueAt) <= now) return "הגיע הזמן לתרגיל הבא. הוא ירוץ לבד בבדיקה הקרובה של השרת.";
  if (!drill.last.ok) return `אחרי כישלון התרגיל ינסה שוב לבד ${inHe(drill.nextDueAt, now)}.`;
  return `התרגיל ירוץ לבד ${everyHe(drill.everyDays)}. הבא בתור ${inHe(drill.nextDueAt, now)}.`;
}

/** שורה אחת מתחת לכותרת: מתי נשמר לאחרונה ומה התרגיל האחרון מצא. */
export function summaryLine(d: DataStatus, now: number = Date.now()): string {
  const drill = d.drill.last ? `תרגיל השחזור האחרון ${DRILL_WORD[d.drill.last.level]} ${agoHe(d.drill.last.at, now)}` : "תרגיל השחזור עוד לא רץ";
  return `${storageShort(d.storage, now)}. ${drill}.`;
}

export function integrityLine(live: DataStatus["live"], now: number = Date.now()): string {
  const size = bytesHe(live.dbBytes);
  if (!live.integrity) return `${size}. בדיקת התקינות של המסד החי עוד לא רצה`;
  if (live.integrity.ok) return `${size}. המסד החי תקין (נבדק ${agoHe(live.integrity.at, now)})`;
  return `${size}. המסד החי לא עבר בדיקת תקינות: ${live.integrity.result}`;
}

export function localLine(lb: DataStatus["localBackup"], now: number = Date.now()): string {
  if (!lb.count || !lb.newest) return "אין גיבוי מקומי";
  return `${lb.count === 1 ? "גיבוי אחד" : `${lb.count} גיבויים`}, האחרון ${agoHe(lb.newest.createdAt, now)} (${bytesHe(lb.newest.size)})`;
}

/** הבדיקה הראשונה שנכשלה, ואם אין כזו ההערה הראשונה: "השוואה: פירוט". כמו firstProblem בשרת. */
export function firstProblem(r: Pick<DrillResult, "checks"> | null | undefined): string {
  const c: DrillCheck | undefined = r?.checks?.find((x) => x.level === "fail") ?? r?.checks?.find((x) => x.level === "warn");
  return c ? `${c.label}: ${c.detail}`.replace(/: $/, "") : "";
}

/** ההודעה שמוצגת וקוראים אותה בקול אחרי לחיצה על "הפעל תרגיל". ok: false מוקרא כהתראה. */
export function resultMessage(r: DrillResult): { ok: boolean; text: string } {
  if (r.level === "ok") return { ok: true, text: `התרגיל עבר: כל ${r.checks.length} הבדיקות תקינות (${msHe(r.ms)}). אפשר לשחזר מהגיבוי.` };
  if (r.level === "warn") return { ok: true, text: `התרגיל עבר עם הערה: ${firstProblem(r)}` };
  return { ok: false, text: `התרגיל מצא בעיה: ${firstProblem(r)}` };
}

/** שמות הבדיקות שנכשלו בריצה מההיסטוריה, בעברית. */
export const failedText = (ids: string[]): string => ids.map((id) => CHECK_LABEL[id] ?? id).join(", ");
