// שלב 76: עזרים טהורים ליומן (תאריכים בלי תלות באזור הזמן של המכשיר, רשתות חודש ושנה, גרירה, קישורים).
// קובץ בלי תלות ברכיבי React ובלי ייבוא מקבצים אחרים, כדי שאפשר יהיה לבדוק אותו ישירות מהשרת (Node 22).

export const MONTH_NAMES = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
export const DAY_NAMES = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
export const DAY_NAMES_LONG = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

// ───────────────────────── תאריכים ─────────────────────────

export const pad = (n: number): string => String(n).padStart(2, "0");
export const isoOf = (y: number, m0: number, d: number): string => `${y}-${pad(m0 + 1)}-${pad(d)}`;
export const isIso = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && toUtc(s) !== null;

/** תאריך כ-UTC בצהריים (כך שמעבר שעון קיץ לא מזיז את היום). null אם התאריך לא קיים (30 בפברואר). */
function toUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? d : null;
}
const fromUtc = (d: Date): string => d.toISOString().slice(0, 10);

/** היום בישראל (Asia/Jerusalem), גם כשהמכשיר בפסגת אזור זמן אחר. בשעה 01:30 בישראל, UTC עדיין מראה את אתמול. */
export function israelToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts;
}

export function addDays(iso: string, n: number): string {
  const d = toUtc(iso);
  if (!d) return iso;
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}
export const daysBetween = (a: string, b: string): number => {
  const x = toUtc(a);
  const y = toUtc(b);
  return x && y ? Math.round((y.getTime() - x.getTime()) / 86_400_000) : 0;
};
/** 0 = ראשון */
export const weekdayOf = (iso: string): number => toUtc(iso)?.getUTCDay() ?? 0;
export const weekStart = (iso: string): string => addDays(iso, -weekdayOf(iso));
export const lastDayOfMonth = (y: number, m0: number): number => new Date(Date.UTC(y, m0 + 1, 0, 12)).getUTCDate();

export function shiftMonth(y: number, m0: number, delta: number): { year: number; month: number } {
  const t = y * 12 + m0 + delta;
  return { year: Math.floor(t / 12), month: ((t % 12) + 12) % 12 };
}
export const monthRange = (y: number, m0: number): { from: string; to: string } => ({ from: isoOf(y, m0, 1), to: isoOf(y, m0, lastDayOfMonth(y, m0)) });

/** רשת חודש: שבועות של 7 תאים, ראשון עד שבת. null = תא ריק. */
export function monthGrid(y: number, m0: number): (string | null)[][] {
  const lead = weekdayOf(isoOf(y, m0, 1));
  const n = lastDayOfMonth(y, m0);
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: n }, (_, i) => isoOf(y, m0, i + 1))];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** "יום חמישי, 5.11" */
export function dayLabel(iso: string): string {
  const d = toUtc(iso);
  if (!d) return iso;
  return `יום ${DAY_NAMES_LONG[d.getUTCDay()]}, ${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}
export const dayShort = (iso: string): string => {
  const d = toUtc(iso);
  return d ? `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()}.${d.getUTCMonth() + 1}` : iso;
};
export const weekLabel = (start: string): string => `${dayShort(start).slice(3)} – ${dayShort(addDays(start, 6)).slice(3)}`;

/** שנת פעילות: מ-1 בספטמבר עד 31 באוגוסט. */
export function scoutYearEnd(today: string): string {
  const y = Number(today.slice(0, 4));
  return today.slice(5) >= "09-01" ? `${y + 1}-08-31` : `${y}-08-31`;
}

// ───────────────────────── נתוני היומן (מה שהשרת מחזיר) ─────────────────────────

export interface CalGuide {
  userId: number;
  name: string;
  status: "pending" | "yes" | "no" | "maybe";
  note: string;
}
export interface CalClash {
  id: number | null;
  mine: boolean;
  by: string;
  date: string;
  time: string;
  until: string;
  kind: "room" | "gear" | "stock";
  what: string;
  need?: number;
  have?: number;
  used?: number;
}
export interface GuideClash {
  id: number;
  title: string;
  time: string;
}
export interface CalEvent {
  id: number;
  activityId: number | null;
  title: string;
  date: string;
  time: string;
  durationMin: number | null;
  groupLabel: string;
  note: string;
  remindDays: number | null;
  dismissed: boolean;
  room: string;
  gear: string[];
  /** שלב 77: כמות מכל קבוצת ציוד (ברירת מחדל 1) */
  gearQty?: Record<string, number>;
  seriesId: number | null;
  seriesDate: string | null;
  mine: boolean;
  owner?: string;
  rsvp?: "pending" | "yes" | "no" | "maybe";
  clashes: CalClash[];
  guides: CalGuide[];
  guideClashes?: GuideClash[];
  energetic: boolean | null;
  value: string;
  methods: string[];
}
export interface CalNote {
  id: number;
  date: string;
  text: string;
}
export interface CalBlock {
  id: number;
  dateFrom: string;
  dateTo: string;
  label: string;
  kind: "vacation" | "holiday" | "other";
  scope: "mine" | "tribe";
}
export interface CalHoliday {
  date: string;
  name: string;
  kind: string;
  rest: boolean;
}
export interface CalTeam {
  id: number;
  title: string;
  date: string;
  leader: string;
  ageGroup: string;
}
export interface CalWarning {
  code: string;
  date: string;
  ids?: number[];
  message: string;
}
export interface CalendarData {
  from: string;
  to: string;
  today: string;
  events: CalEvent[];
  notes: CalNote[];
  blocks: CalBlock[];
  team: CalTeam[];
  holidays: CalHoliday[];
  warnings: CalWarning[];
}
export interface YearDay {
  n: number;
  a: number;
  clash: boolean;
  notes: number;
}
export interface YearData {
  year: number;
  today: string;
  days: Record<string, YearDay>;
  holidays: CalHoliday[];
  team: CalTeam[];
  blocks: CalBlock[];
  dst: { start: string; end: string };
  warnings: CalWarning[];
  total: number;
}
export interface SeriesInfo {
  id: number;
  activityId: number | null;
  title: string;
  startDate: string;
  untilDate: string;
  everyWeeks: number;
  time: string;
  durationMin: number | null;
  groupLabel: string;
  room: string;
  skips: string[];
}
export interface CalLink {
  id: number;
  kind: "week" | "ics" | "parents";
  label: string;
  note?: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  active: boolean;
}
export interface CoverageRow {
  dim: "value" | "method";
  key: string;
  target: number;
  done: number;
  planned: number;
  missing: number;
  perWeek: number;
  status: "met" | "open" | "impossible" | "missed";
}
export interface Coverage {
  today: string;
  from: string;
  end: string;
  weeksLeft: number;
  rows: CoverageRow[];
  untargeted: { dim: "value" | "method"; key: string; have: number }[];
  catalog: { value: string[]; method: string[] };
}
export interface PlanStep {
  weeksBefore: number;
  date: string;
  title: string;
  hint: string;
  search: string | null;
  main: boolean;
  status: "ok" | "moved-from-block" | "blocked" | "compressed" | "no-time";
  suggestions: { id: number; title: string }[];
}
export interface ParentDraft {
  id: number;
  month: string;
  groupLabel: string;
  text: string;
  status: "draft" | "approved";
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
}

// ───────────────────────── מיפויים לתצוגה ─────────────────────────

export function groupByDate<T extends { date: string }>(list: T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) {
    const a = m.get(x.date);
    if (a) a.push(x);
    else m.set(x.date, [x]);
  }
  return m;
}

/** תאריך -> חסימה, לכל יום בטווח של כל חסימה (עד 400 ימים לחסימה, כדי לא להיתקע על טווח שגוי). */
export function blockMap(blocks: CalBlock[], from: string, to: string): Map<string, CalBlock> {
  const m = new Map<string, CalBlock>();
  for (const b of blocks) {
    let d = b.dateFrom < from ? from : b.dateFrom;
    const end = b.dateTo > to ? to : b.dateTo;
    for (let i = 0; d <= end && i < 400; i++, d = addDays(d, 1)) if (!m.has(d)) m.set(d, b);
  }
  return m;
}

export const RSVP_LABEL: Record<string, string> = { pending: "ממתין לתשובה", yes: "מגיע/ה", no: "לא מגיע/ה", maybe: "אולי" };
export const RSVP_MARK: Record<string, string> = { pending: "?", yes: "✓", no: "✗", maybe: "~" };

export const PLAN_STATUS: Record<PlanStep["status"], string> = {
  ok: "",
  "moved-from-block": "הוזז שבוע אחורה כי התאריך חסום",
  blocked: "התאריך חסום. אפשר לשבץ בעקיפה מפורשת",
  compressed: "הוצמד לשבוע הקרוב כי נשאר מעט זמן",
  "no-time": "לא נשאר זמן לשלב הזה",
};

/** רמת צפיפות 0 עד 3 לתצוגת השנה (גם מספר וגם סימן, לא צבע בלבד). */
export const heatLevel = (n: number): 0 | 1 | 2 | 3 => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : 3);

// ───────────────────────── גרירה ─────────────────────────

export const DRAG_MIME = "application/x-maoz-cal";
export type DragPayload = { kind: "activity"; id: number; title: string } | { kind: "event"; id: number };

export const encodeDrag = (p: DragPayload): string => JSON.stringify(p);
/** פענוח בטוח: כל דבר שלא נראה בדיוק כמו מטען תקין נדחה (גרירה של טקסט או קובץ מבחוץ לא עושה כלום). */
export function decodeDrag(s: string): DragPayload | null {
  try {
    const v = JSON.parse(s) as Record<string, unknown>;
    if (v.kind === "activity" && Number.isInteger(v.id) && (v.id as number) > 0 && typeof v.title === "string") return { kind: "activity", id: v.id as number, title: v.title.slice(0, 120) };
    if (v.kind === "event" && Number.isInteger(v.id) && (v.id as number) > 0) return { kind: "event", id: v.id as number };
  } catch {
    /* לא JSON */
  }
  return null;
}

// ───────────────────────── קישורים, CSV, הדפסה ─────────────────────────

export const CSV_TEMPLATE = "תאריך,שעה,שם,משך,קבוצה,חדר,הערה\n2027-01-07,17:30,משחק היכרות,45,ו׳,חדר ראשי,להביא כדורים\n";

export function absoluteUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}
/** webcal:// פותח את אפליקציית היומן בטלפון (Apple ו-Google) במקום להוריד קובץ. */
export const webcalUrl = (httpUrl: string): string => httpUrl.replace(/^https?:\/\//, "webcal://");
export const googleSubscribeUrl = (httpUrl: string): string => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl(httpUrl))}`;

/** משך הזמן עד הפעולה בשעות לתצוגה ("בעוד 3 שעות"). */
export const hoursLabel = (h: number): string => (h < 1 ? "בפחות משעה" : h === 1 ? "בעוד שעה" : `בעוד ${Math.floor(h)} שעות`);
