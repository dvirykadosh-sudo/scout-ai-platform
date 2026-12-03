// שלב 78: לוגיקה טהורה למצב שטח ובטיחות. תחביר "מחיק" וללא ייבוא מקבצים אחרים, כדי שבדיקות השרת יטענו אותו ישירות.
// כאן אין שום ניסוח רפואי: רק לוגיסטיקה (ספירה, מים, זמנים, קישורים), ולצידה קישורים למקורות הרשמיים.

// ───────────────────────── קואורדינטות וקישורי ניווט ─────────────────────────

export interface Coord {
  lat: number;
  lon: number;
}

export const validCoord = (c: Coord | null | undefined): c is Coord => !!c && Number.isFinite(c.lat) && Number.isFinite(c.lon) && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180;

/** "31.97, 34.79" או "31.97 34.79" (גם עם פסיק עברי/רווחים מיותרים). מחזיר null אם אין שני מספרים תקינים. */
export function parseCoords(raw: string): Coord | null {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(raw ?? ""));
  if (!m) return null;
  const c = { lat: Number(m[1]), lon: Number(m[2]) };
  return validCoord(c) ? c : null;
}

const p6 = (n: number) => n.toFixed(6);
export const wazeUrl = (c: Coord): string => `https://waze.com/ul?ll=${p6(c.lat)},${p6(c.lon)}&navigate=yes`;
export const gmapsUrl = (c: Coord): string => `https://www.google.com/maps/search/?api=1&query=${p6(c.lat)},${p6(c.lon)}`;
export const wazeSearchUrl = (q: string): string => `https://waze.com/ul?q=${encodeURIComponent(q.trim().slice(0, 120))}&navigate=yes`;
export const gmapsSearchUrl = (q: string): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.trim().slice(0, 120))}`;

/** קישורים לנקודת מפגש: לפי קואורדינטות אם יש, אחרת לפי טקסט (כתובת או שם מקום). */
export function meetingLinks(point: { text?: string; coord?: Coord | null }): { waze: string; google: string } | null {
  if (validCoord(point.coord)) return { waze: wazeUrl(point.coord), google: gmapsUrl(point.coord) };
  const t = (point.text ?? "").trim();
  if (t.length >= 2) return { waze: wazeSearchUrl(t), google: gmapsSearchUrl(t) };
  return null;
}

// ───────────────────────── זריחה ושקיעה (בלי רשת) ─────────────────────────
// אלגוריתם Almanac for Computers (Ed Williams): דיוק של כדקה-שתיים בקווי הרוחב של ישראל. לא מתאים לאזורי קוטב.

const D2R = Math.PI / 180;
const norm = (x: number, m: number) => ((x % m) + m) % m;

function sunEvent(y: number, mo: number, d: number, lat: number, lon: number, zenithDeg: number, rising: boolean): number | null {
  const n1 = Math.floor((275 * mo) / 9);
  const n2 = Math.floor((mo + 9) / 12);
  const n3 = 1 + Math.floor((y - 4 * Math.floor(y / 4) + 2) / 3);
  const dayOfYear = n1 - n2 * n3 + d - 30;
  const lngHour = lon / 15;
  const t = dayOfYear + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  const L = norm(M + 1.916 * Math.sin(M * D2R) + 0.02 * Math.sin(2 * M * D2R) + 282.634, 360);
  let RA = norm(Math.atan(0.91764 * Math.tan(L * D2R)) / D2R, 360);
  RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90;
  RA /= 15;
  const sinDec = 0.39782 * Math.sin(L * D2R);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(zenithDeg * D2R) - sinDec * Math.sin(lat * D2R)) / (cosDec * Math.cos(lat * D2R));
  if (cosH > 1 || cosH < -1) return null;
  const H = (rising ? 360 - Math.acos(cosH) / D2R : Math.acos(cosH) / D2R) / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const ut = norm(T - lngHour, 24);
  return Date.UTC(y, mo - 1, d) + ut * 3_600_000;
}

export interface SunTimes {
  /** זמנים במילישניות (UTC), או null אם אין (אזורי קוטב) */
  sunrise: number | null;
  sunset: number | null;
  /** סוף דמדומי האזרחי: אחרי זה כבר חשוך, צריך פנס */
  lastLight: number | null;
  /** תחילת האור: דמדומי בוקר אזרחיים */
  firstLight: number | null;
}

/** date בפורמט YYYY-MM-DD (תאריך מקומי בישראל). */
export function sunTimes(date: string, lat: number, lon: number): SunTimes | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m || !validCoord({ lat, lon })) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return {
    sunrise: sunEvent(y, mo, d, lat, lon, 90.833, true),
    sunset: sunEvent(y, mo, d, lat, lon, 90.833, false),
    firstLight: sunEvent(y, mo, d, lat, lon, 96, true),
    lastLight: sunEvent(y, mo, d, lat, lon, 96, false),
  };
}

/** שעון קיר "HH:MM" באזור הזמן של ישראל. */
export function clock(ms: number | null, tz = "Asia/Jerusalem"): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(new Date(ms));
}

/** התאריך המקומי בישראל (YYYY-MM-DD) לרגע נתון. */
export const israelDate = (ms: number, tz = "Asia/Jerusalem"): string => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: tz }).format(new Date(ms));

/** כמה דקות נשארו עד האירוע (שלילי = כבר עבר). */
export const minutesUntil = (ms: number | null, now: number): number | null => (ms === null ? null : Math.round((ms - now) / 60_000));

// ───────────────────────── מים (הערכה בלבד) ─────────────────────────

export type Effort = "easy" | "normal" | "hard";

export interface WaterInput {
  people: number;
  hours: number;
  /** טמפרטורה בצל במעלות. null = לא ידוע (מניחים טווח בינוני) */
  tempC: number | null;
  effort: Effort;
  /** לינה בשטח: משתמשים בערכי הייחוס של אגף הבטיחות (לא בנוסחה שלנו) */
  overnight?: boolean;
  /** עומס חום לפי המדד הרשמי (המשתמש מסמן; אנחנו לא מחשבים אותו) */
  heatLoad?: boolean;
}

export interface WaterPlan {
  /** ליטרים לכל משתתף, בלי הגיבוי */
  perPersonL: number;
  /** גיבוי לקבוצה, ליטרים לכל משתתף */
  backupPerPersonL: number;
  totalL: number;
  /** בקבוקים של 1.5 ליטר (מעוגל כלפי מעלה) */
  bottles: number;
  /** האם המספרים הם ערכי ייחוס רשמיים (לינה) או הערכה שלנו */
  basis: "estimate" | "official-overnight";
  note: string;
}

const RATE_BANDS: [number, number][] = [
  [18, 0.2],
  [24, 0.3],
  [28, 0.4],
  [32, 0.55],
  [36, 0.7],
];
/** ליטר לשעה לאדם לפי טמפרטורה: מספרים כלליים להערכה, לא הנחיה רפואית. */
export function waterRate(tempC: number | null): number {
  if (tempC === null || !Number.isFinite(tempC)) return 0.4;
  for (const [limit, rate] of RATE_BANDS) if (tempC < limit) return rate;
  return 0.85;
}
const EFFORT_FACTOR: Record<Effort, number> = { easy: 0.8, normal: 1, hard: 1.25 };
const up = (x: number, step: number) => Math.ceil(x / step - 1e-9) * step;

export function waterPlan(i: WaterInput): WaterPlan {
  const people = Math.min(500, Math.max(1, Math.floor(i.people) || 1));
  const hours = Math.min(24, Math.max(0.5, Number(i.hours) || 1));
  if (i.overnight) {
    // ערכי הייחוס שמופיעים במסמך "ניהול משק מים בטיול בתנאי עומס חום" של אגף הבטיחות (משרד החינוך): מחנה לילה.
    const per = i.heatLoad ? 12 : 10;
    const backup = i.heatLoad ? 2 : 1.5;
    const total = people * (per + backup);
    return {
      perPersonL: per,
      backupPerPersonL: backup,
      totalL: total,
      bottles: Math.ceil(total / 1.5),
      basis: "official-overnight",
      note: "ערכי ייחוס למחנה לילה לפי מסמך אגף הבטיחות במשרד החינוך. בדקו את המסמך המלא ואת מדד העומס הרשמי.",
    };
  }
  const per = Math.max(0.5, up(hours * waterRate(i.tempC) * EFFORT_FACTOR[i.effort], 0.5));
  const backup = up(per * 0.2, 0.5);
  const total = people * (per + backup);
  return {
    perPersonL: per,
    backupPerPersonL: backup,
    totalL: total,
    bottles: Math.ceil(total / 1.5),
    basis: "estimate",
    note: "הערכה כללית בלבד, לא הנחיה רפואית. מי שצמא שותה, בלי הגבלה. בטיול או במסע פעלו לפי מסמך אגף הבטיחות.",
  };
}

// ───────────────────────── ספירת ראש ─────────────────────────

export type CountStatus = "ok" | "short" | "over";

export function evaluateCount(expected: number, counted: number): { status: CountStatus; diff: number } {
  const diff = Math.floor(counted) - Math.floor(expected);
  return { status: diff === 0 ? "ok" : diff < 0 ? "short" : "over", diff };
}

/** "HH:MM" לדקות מתחילת היום; null אם לא תקין */
export function parseHHMM(s: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
export const fmtHHMM = (min: number): string => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(Math.round(min) % 60).padStart(2, "0")}`;

/** שעות ספירה קבועות מההתחלה עד הסוף, כל everyMin דקות (כולל שתי הקצוות). עד 24 שעות ספירה. */
export function checkpoints(start: string, end: string, everyMin: number): string[] {
  const a = parseHHMM(start);
  const b = parseHHMM(end);
  const step = Math.floor(everyMin);
  if (a === null || b === null || !(step >= 5) || b < a) return [];
  const out: string[] = [];
  for (let t = a; t <= b && out.length < 24; t += step) out.push(fmtHHMM(t));
  return out;
}

export interface CountEntry {
  /** חותמת זמן במילישניות */
  at: number;
  expected: number;
  counted: number;
}

/** דקות מתחילת היום המקומי (Asia/Jerusalem) */
export function minuteOfDay(ms: number, tz = "Asia/Jerusalem"): number {
  const p = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).formatToParts(new Date(ms));
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0) % 24;
  return h * 60 + Number(p.find((x) => x.type === "minute")?.value ?? 0);
}

/** הספירה הקרובה הבאה (בתוך היום). null אם כל הספירות של היום כבר עברו. */
export function nextCheckpoint(list: string[], nowMin: number): { time: string; inMin: number } | null {
  let best: { time: string; inMin: number } | null = null;
  for (const t of list) {
    const m = parseHHMM(t);
    if (m === null || m < nowMin) continue;
    if (!best || m - nowMin < best.inMin) best = { time: t, inMin: m - nowMin };
  }
  return best;
}

/**
 * ספירות שהיו אמורות להתקיים ולא נרשמה בהן ספירה. ספירה "מכסה" נקודה אם נרשמה בטווח של
 * coverBeforeMin דקות לפני הנקודה או בכל זמן אחריה. בלי גרייס קצר לא ניתן להתראה לצלצל בשנייה הראשונה.
 */
export function overdueCheckpoints(list: string[], nowMin: number, countMinutes: number[], graceMin = 5, coverBeforeMin = 10): string[] {
  const out: string[] = [];
  for (const t of list) {
    const m = parseHHMM(t);
    if (m === null || nowMin - m <= graceMin) continue;
    if (!countMinutes.some((c) => c >= m - coverBeforeMin)) out.push(t);
  }
  return out;
}

/** מחזיר טקסט התראה אם הספירה האחרונה לא תואמת, אחרת null. */
export function countAlertText(e: CountEntry | undefined): string | null {
  if (!e) return null;
  const r = evaluateCount(e.expected, e.counted);
  if (r.status === "ok") return null;
  return r.status === "short" ? `בספירה חסרים ${-r.diff}: נספרו ${e.counted} מתוך ${e.expected}. סופרים שוב ומדווחים לאחראי.` : `בספירה יש ${r.diff} יותר מהצפוי: נספרו ${e.counted} מתוך ${e.expected}. סופרים שוב ובודקים מי הצטרף.`;
}

// ───────────────────────── טיימר ששורד רענון ─────────────────────────

export interface SavedTimer {
  v: 1;
  activityId: number;
  idx: number;
  running: boolean;
  endAt: number;
  remaining: number;
  savedAt: number;
}

export const TIMER_MAX_AGE_MS = 12 * 3_600_000;
export const TIMER_KEY = "scout.f78.timer";

export function makeSaved(s: { activityId: number; idx: number; running: boolean; remaining: number; now: number }): SavedTimer {
  const remaining = Math.round(s.remaining);
  return { v: 1, activityId: s.activityId, idx: s.idx, running: s.running, endAt: s.now + remaining * 1000, remaining, savedAt: s.now };
}

export interface RestoredTimer {
  idx: number;
  running: boolean;
  remaining: number;
  /** רץ והזמן כבר נגמר בזמן שהדף היה סגור */
  overdue: boolean;
}

/** מפענח ובודק מצב שמור. כל שדה שלא תקין, או מצב ישן מ-12 שעות, או מפעולה אחרת: null (מתחילים מהתחלה). */
export function restoreTimer(raw: unknown, ctx: { activityId: number; stages: number; now: number }): RestoredTimer | null {
  let o: unknown = raw;
  if (typeof raw === "string") {
    try {
      o = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!o || typeof o !== "object") return null;
  const s = o as Record<string, unknown>;
  if (s.v !== 1 || s.activityId !== ctx.activityId || typeof s.running !== "boolean") return null;
  const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  if (!num(s.idx) || !Number.isInteger(s.idx) || s.idx < 0 || s.idx >= ctx.stages) return null;
  if (!num(s.endAt) || !num(s.remaining) || !num(s.savedAt)) return null;
  if (s.savedAt > ctx.now + 60_000 || ctx.now - s.savedAt > TIMER_MAX_AGE_MS) return null;
  const remaining = s.running ? Math.max(-3600, Math.round((s.endAt - ctx.now) / 1000)) : Math.round(s.remaining);
  return { idx: s.idx, running: s.running, remaining, overdue: s.running && remaining <= 0 };
}

// ───────────────────────── יומן אירועי שטח ─────────────────────────

export type LogKind = "incident" | "all_clear" | "count" | "departure" | "weather" | "note" | "split" | "system";
export interface LogEntry {
  id: string;
  at: number;
  kind: LogKind;
  /** טקסט קצר. נשמר במכשיר בלבד. */
  text: string;
}
export const LOG_MAX = 200;
export const LOG_MAX_AGE_MS = 3 * 24 * 3_600_000;
export const LOG_KEY = "scout.f78.log";
export const LOG_KIND_LABEL: Record<LogKind, string> = { incident: "אירוע", all_clear: "סיום אירוע", count: "ספירת ראש", departure: "יציאה", weather: "מזג אוויר", note: "הערה", split: "חלוקה", system: "מערכת" };

const KINDS = new Set<string>(Object.keys(LOG_KIND_LABEL));

export function pruneLog(list: LogEntry[], now: number): LogEntry[] {
  return list
    .filter((e) => e && typeof e.at === "number" && now - e.at <= LOG_MAX_AGE_MS && e.at <= now + 60_000 && KINDS.has(e.kind) && typeof e.text === "string")
    .sort((a, b) => a.at - b.at)
    .slice(-LOG_MAX);
}

export function addLog(list: LogEntry[], e: { id: string; at: number; kind: LogKind; text: string }, now: number): LogEntry[] {
  const text = e.text.replace(/\s+/g, " ").trim().slice(0, 160);
  if (!text) return pruneLog(list, now);
  return pruneLog([...list, { id: e.id, at: e.at, kind: e.kind, text }], now);
}

/** מפענח יומן שמור (מחרוזת JSON) בבטחה. */
export function parseLog(raw: string | null | undefined, now: number): LogEntry[] {
  if (!raw) return [];
  try {
    const a: unknown = JSON.parse(raw);
    if (!Array.isArray(a)) return [];
    return pruneLog(
      a.filter((x): x is LogEntry => !!x && typeof x === "object" && typeof (x as LogEntry).id === "string"),
      now,
    );
  } catch {
    return [];
  }
}

export const logLine = (e: LogEntry, tz = "Asia/Jerusalem"): string => `${clock(e.at, tz)} · ${LOG_KIND_LABEL[e.kind]}: ${e.text}`;

/** בסיס לסיכום פעולה: כותרת ושורות היומן לפי הזמן. */
export function logToText(list: LogEntry[], title: string, tz = "Asia/Jerusalem"): string {
  const head = title.trim() ? `${title.trim()}\n` : "";
  return head + list.map((e) => logLine(e, tz)).join("\n");
}

// ───────────────────────── נוסח אירוע ורשימת יציאה (ברירות מחדל לוגיסטיות בלבד) ─────────────────────────

export const EMERGENCY_NUMBERS: { label: string; number: string }[] = [
  { label: "מד״א (אמבולנס)", number: "101" },
  { label: "משטרה", number: "100" },
  { label: "כבאות והצלה", number: "102" },
];

/**
 * נוסח ברירת מחדל: טיוטה לוגיסטית בלבד, בלי שום הוראה רפואית. הנוסח הסופי אמור לבוא מנוהלי התנועה
 * ומאושר על ידי האחראי בשבט (אדמין). עד האישור מוצג בבירור כטיוטה.
 */
export const INCIDENT_STEPS_DEFAULT: string[] = [
  "עוצרים את הפעילות, מרגיעים את הקבוצה ומרחיקים את החניכים ממקור הסכנה.",
  "מי שאחראי על המקרה נשאר במקום. מדריך אחר לוקח את שאר הקבוצה למקום בטוח.",
  "מזעיקים עזרה לפי הצורך (מספרי החירום למעלה). אומרים בבירור איפה אנחנו: כתובת או נקודת ציון.",
  "ספירת ראש מיידית של כל החניכים. כל מי שחסר מדווחים מיד.",
  "מעדכנים את האחראי בשבט לפי נוהל התנועה. לא מוסרים פרטים לגורמים אחרים לפני כן.",
  "רושמים ביומן האירועים: מה קרה, באיזו שעה ומי היה נוכח.",
];

export const INCIDENT_MAX_STEPS = 12;
export const INCIDENT_MAX_LEN = 300;

/** מנקה נוסח שהוזן (או הגיע מהשרת): שורות לא ריקות, אורך מוגבל, מספר מוגבל. */
export function cleanSteps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.replace(/\s+/g, " ").trim().slice(0, INCIDENT_MAX_LEN))
    .filter(Boolean)
    .slice(0, INCIDENT_MAX_STEPS);
}

export const DEPARTURE_DEFAULT: string[] = [
  "ספירת ראש לפני היציאה, והמספר רשום",
  "אישורי הורים אצל המדריך האחראי (או רשימה מודפסת)",
  "מים לכל חניך וגיבוי לקבוצה",
  "ערכת עזרה ראשונה נבדקה ושלמה",
  "טלפון טעון לכל מדריך ומספרי חירום שמורים",
  "מדריך אחראי ונקודת מפגש ידועים לכולם",
  "האחראי בשבט יודע על היציאה",
  "נבדקה תחזית מזג האוויר והלבוש מתאים",
];

export interface Signoff {
  by: string;
  at: number;
  checked: number;
  total: number;
}

/** אפשר לחתום רק כשכל הסעיפים מסומנים ויש שם. */
export function canSign(checked: boolean[], by: string): boolean {
  return checked.length > 0 && checked.every(Boolean) && by.trim().length >= 2;
}

// ───────────────────────── קישורים רשמיים (קישורים בלבד) ─────────────────────────
// כל הקישורים נבדקו ב-2026-11. אין כאן העתקה של תוכן רפואי: רק הפניה למסמכים של הגופים הרשמיים.

export interface OfficialLink {
  title: string;
  by: string;
  url: string;
}
export const OFFICIAL_LINKS: OfficialLink[] = [
  { title: "אוגדן כרטיסי מידע: תנועות נוער (פעילות שטח וטיולים)", by: "משרד החינוך, אגף בטיחות ארצי", url: "https://meyda.education.gov.il/files/Bitachon/youth-movements-outdoor-activities-and-trips-booklet.pdf" },
  { title: "ניהול משק מים בטיול בתנאי עומס חום", by: "משרד החינוך, אגף בטיחות ארצי", url: "https://meyda.education.gov.il/files/Bitachon/emergency/Water-management-in-heat-stress-trip-for-tour-guides.pdf" },
  { title: "הנחיות בסיסיות לעזרה ראשונה: במקרה חירום חייגו 101", by: "משרד החינוך, מגן דוד אדום ומשרד הבריאות", url: "https://meyda.education.gov.il/files/mosdot/first_aid_instructions-heb.pdf" },
  { title: "אתר מגן דוד אדום", by: "מגן דוד אדום", url: "https://www.mda.org.il" },
];

/** קישור חיצוני שהמשתמש מדביק (נוהל התנועה שלו): רק https תקין. */
export function safeHttpsUrl(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (s.length < 10 || s.length > 300) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

// ───────────────────────── הצהרת הורים ─────────────────────────

/** התאריך האחרון שבו ההצהרה נשמרת: תאריך הפעילות + מספר הימים. אחריו נמחקת. YYYY-MM-DD */
export function declDeleteOn(eventDate: string, keepDays: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDate);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (!Number.isFinite(t)) return null;
  const days = Math.min(60, Math.max(1, Math.floor(keepDays) || 1));
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

// ───────────────────────── קשר חירום להדפסה (בלי שמירה בשרת) ─────────────────────────

export interface ContactRow {
  child: string;
  contact: string;
  phone: string;
}
export const CONTACT_MAX_ROWS = 80;

const cleanText = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const cleanPhone = (s: unknown) => String(s ?? "").replace(/[^\d+\-\s()]/g, "").replace(/\s+/g, " ").trim().slice(0, 20);

/** שורות לדף הדפסה: מסיר שורות ריקות ומנקה. בלי שדה רפואי: את זה לא אוספים. */
export function printableContacts(rows: ContactRow[]): ContactRow[] {
  return rows
    .map((r) => ({ child: cleanText(r.child, 40), contact: cleanText(r.contact, 40), phone: cleanPhone(r.phone) }))
    .filter((r) => r.child && (r.contact || r.phone))
    .slice(0, CONTACT_MAX_ROWS);
}

// ───────────────────────── חלוקות שמורות ושיתוף ─────────────────────────

export interface SavedSplit {
  id: string;
  at: number;
  label: string;
  groups: string[][];
}
export const SPLIT_KEY = "scout.f78.splits";
export const SPLIT_MAX = 8;

export const splitText = (label: string, groups: string[][]): string => [label.trim(), ...groups.map((g, i) => `קבוצה ${i + 1}: ${g.join(", ")}`)].filter(Boolean).join("\n");
/** קישור וואטסאפ עם טקסט מוכן (בלי שרת שלנו באמצע). הטקסט מוגבל כדי שהקישור לא יהיה ארוך מדי. */
export const whatsappUrl = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text.slice(0, 1500))}`;

export function addSplit(list: SavedSplit[], s: SavedSplit): SavedSplit[] {
  const clean: SavedSplit = {
    id: s.id,
    at: s.at,
    label: cleanText(s.label, 40) || "חלוקה",
    groups: s.groups.slice(0, 50).map((g) => g.slice(0, 200).map((n) => cleanText(n, 40))),
  };
  return [...list.filter((x) => x.id !== s.id), clean].sort((a, b) => b.at - a.at).slice(0, SPLIT_MAX);
}
