// שלב 80: זירת משחק, חידונים ומקרן. טיפוסים ועזרים טהורים לצד הלקוח. תחביר "מחיק" וללא ייבוא מקבצים אחרים.
// השרת הוא מקור האמת לזמן ולניקוד. כאן רק מתרגמים את השעון של השרת לשעון של המכשיר ומציגים.

export type QKind = "mcq" | "tf" | "order" | "number";
export type AgeBand = "all" | "7-9" | "10-12" | "13-15" | "16+";
export const KIND_LABEL: Record<QKind, string> = { mcq: "רב-ברירה", tf: "נכון או לא נכון", order: "סידור", number: "ניחוש מספר" };
export const AGE_LABEL: Record<AgeBand, string> = { all: "כל הגילאים", "7-9": "גילאי 7–9", "10-12": "גילאי 10–12", "13-15": "גילאי 13–15", "16+": "גיל 16 ומעלה" };
export const AGE_BANDS: AgeBand[] = ["all", "7-9", "10-12", "13-15", "16+"];
/** אותיות וצורות לתשובות: הצבע אף פעם לא נושא את המשמעות לבד. */
export const LETTERS = ["א", "ב", "ג", "ד", "ה"];
export const SHAPES = ["▲", "◆", "●", "■", "★"];

export interface NumberAnswer {
  value: number;
  range: number;
  tol: number;
}
export interface QuestionOut {
  id: number;
  kind: QKind;
  topic: string;
  ageBand: AgeBand;
  prompt: string;
  options: string[];
  answer: number | NumberAnswer | number[];
  secs: number;
  explain: string;
  imageUrl: string;
  imageId: number | null;
  image: string;
  source: string;
}
export interface Team {
  index: number;
  name: string;
  color: string;
  shape: string;
}
export interface TeamRow extends Team {
  players: number;
  sum: number;
  avg: number;
  points: number;
  place: number;
}
export interface PlayerRow {
  id: number;
  nick: string;
  team: number | null;
  score: number;
  place: number;
  answered: boolean;
}
export interface HostQuestion {
  kind: QKind;
  prompt: string;
  image: string;
  secs: number;
  options: string[];
  startsAt: number;
  endsAt: number;
  topic: string;
}
export interface QStats {
  qi: number;
  prompt: string;
  topic: string;
  kind: QKind;
  answered: number;
  correct: number;
  dist: number[] | null;
  medianMs: number | null;
}
export interface HostView {
  id?: number;
  code: string;
  v: number;
  serverNow: number;
  state: "lobby" | "question" | "reveal" | "end";
  title: string;
  mode: "solo" | "teams";
  teamScoring?: "sum" | "avg";
  qi: number;
  total: number;
  maxPlayers: number;
  players: PlayerRow[];
  counts: { players: number; answered: number };
  teams: TeamRow[];
  leadMs: number;
  teamPass?: string[];
  question?: HostQuestion;
  reveal?: { answer: number | NumberAnswer | number[]; explain: string; stats: QStats };
}
export interface PlayerQuestion {
  kind: QKind;
  prompt: string;
  image: string;
  secs: number;
  startsAt: number;
  endsAt: number;
  options: string[];
  answered: boolean;
}
export interface PlayerReveal {
  correct: boolean;
  answered: boolean;
  points: number;
  score: number;
  place: number | null;
  of: number;
  explain: string;
  rightView: number | null;
  rightOrder: string[] | null;
  rightNumber: number | null;
  top: { nick: string; score: number; place: number }[];
  teams: TeamRow[] | null;
}
export interface PlayerView {
  v: number;
  serverNow: number;
  state: "lobby" | "question" | "reveal" | "end";
  title: string;
  mode: "solo" | "teams";
  total: number;
  qi: number;
  me: { nick: string; team: number | null; score: number };
  teams: Team[];
  players?: number;
  question?: PlayerQuestion;
  reveal?: PlayerReveal;
  end?: { place: number | null; of: number; score: number; top: { nick: string; score: number; place: number }[]; teams: TeamRow[] | null };
  fun?: { rated: boolean };
}
export interface PublicInfo {
  code: string;
  title: string;
  state: "lobby" | "question" | "reveal" | "end";
  mode: "solo" | "teams";
  teams: Team[];
  needsPass: boolean;
  players: number;
  max: number;
  joinable: boolean;
  nickHint: string;
}

// ───────────── שעון ─────────────

/** ההפרש בין השעון של השרת לשעון של המכשיר, מחושב ברגע שהתשובה הגיעה. */
export const clockOffset = (serverNow: number, receivedAt: number): number => serverNow - receivedAt;
/** כמה מילישניות נשארו עד שהזמן נגמר, לפי השעון של השרת. */
export const remainingMs = (endsAt: number, offset: number, now: number): number => Math.max(0, endsAt - (now + offset));
export type Phase = "lead" | "open" | "over";
export function phaseOf(startsAt: number, endsAt: number, offset: number, now: number): Phase {
  const t = now + offset;
  return t < startsAt ? "lead" : t < endsAt ? "open" : "over";
}
/** שניות שלמות כלפי מעלה (3,2,1), כמו בספירה לאחור. */
export const secsCeil = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

// ───────────── כתובות וקודים ─────────────

export const normalizeCode = (raw: string): string => String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
export const CODE_OK = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
export const joinUrl = (origin: string, code: string): string => `${origin.replace(/\/+$/, "")}/play/${code}`;
export const screenUrl = (origin: string, code: string): string => `${origin.replace(/\/+$/, "")}/play/${code}/screen`;
/** קוד חדר לתצוגה: שלוש ושלוש, כדי שיהיה קל להקריא. */
export const codeSpaced = (code: string): string => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

// ───────────── עורך שאלות ─────────────

export interface Draft {
  kind: QKind;
  prompt: string;
  topic: string;
  ageBand: AgeBand;
  secs: number;
  explain: string;
  imageUrl: string;
  imageId: number | null;
  options: string[];
  /** רב-ברירה: אינדקס. נכון/לא נכון: 0 או 1. */
  right: number;
  numValue: string;
  numRange: string;
  numTol: string;
}
export const blankDraft = (kind: QKind = "mcq"): Draft => ({
  kind,
  prompt: "",
  topic: "",
  ageBand: "all",
  secs: 20,
  explain: "",
  imageUrl: "",
  imageId: null,
  options: kind === "order" ? ["", "", ""] : ["", ""],
  right: 0,
  numValue: "",
  numRange: "",
  numTol: "0",
});

export function draftFromQuestion(q: QuestionOut): Draft {
  const d = blankDraft(q.kind);
  d.prompt = q.prompt;
  d.topic = q.topic;
  d.ageBand = q.ageBand;
  d.secs = q.secs;
  d.explain = q.explain;
  d.imageUrl = q.imageUrl;
  d.imageId = q.imageId;
  if (q.kind === "number") {
    const a = q.answer as NumberAnswer;
    d.numValue = String(a.value);
    d.numRange = String(a.range);
    d.numTol = String(a.tol);
  } else {
    d.options = q.kind === "tf" ? ["נכון", "לא נכון"] : q.options.slice();
    d.right = q.kind === "order" ? 0 : (q.answer as number);
  }
  return d;
}

/** גוף הבקשה לשרת. השרת מאמת שוב הכול, וזו רק המרה. */
export function draftToBody(d: Draft): Record<string, unknown> {
  const base: Record<string, unknown> = { kind: d.kind, prompt: d.prompt, topic: d.topic, ageBand: d.ageBand, secs: d.secs, explain: d.explain, imageUrl: d.imageUrl, imageId: d.imageId };
  if (d.kind === "tf") return { ...base, answer: d.right };
  if (d.kind === "number") return { ...base, answer: { value: Number(d.numValue), range: d.numRange === "" ? undefined : Number(d.numRange), tol: d.numTol === "" ? 0 : Number(d.numTol) } };
  const options = d.options.map((o) => o.trim()).filter(Boolean);
  // בסידור התשובה היא הסדר שנכתב. ברב-ברירה, מזיזים את האינדקס אחרי שמסירים שורות ריקות
  if (d.kind === "order") return { ...base, options };
  const kept = d.options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
  return { ...base, options, answer: Math.max(0, kept.findIndex((x) => x.i === d.right)) };
}

/** בדיקה ידידותית לפני שליחה (השרת בודק שוב). מחזיר הודעה בעברית או "". */
export function draftProblem(d: Draft): string {
  if (d.prompt.trim().length < 3) return "כתבו את השאלה";
  if (d.kind === "number") {
    if (d.numValue.trim() === "" || !Number.isFinite(Number(d.numValue))) return "כתבו את המספר הנכון";
    return "";
  }
  if (d.kind === "tf") return "";
  const filled = d.options.map((o) => o.trim()).filter(Boolean);
  if (new Set(filled.map((o) => o.toLowerCase())).size !== filled.length) return "יש שתי תשובות זהות";
  if (d.kind === "order") return filled.length < 3 ? "בשאלת סידור צריך לפחות שלושה פריטים, לפי הסדר הנכון" : "";
  if (filled.length < 2) return "צריך לפחות שתי תשובות";
  if (!d.options[d.right]?.trim()) return "סמנו תשובה נכונה שיש בה טקסט";
  return "";
}

export const CSV_TEMPLATE = [
  "סוג,נושא,גיל,שאלה,תשובה נכונה,שגויה 1,שגויה 2,שגויה 3,שניות,הסבר,תמונה",
  "רב-ברירה,טבע,7-9,מה גדול יותר,פיל,נמלה,,,20,,",
  "נכון או לא נכון,טבע,,השמש היא כוכב,נכון,,,,10,,",
  "סידור,טבע,10-12,סדרו מהקטן לגדול,נמלה; חתול; פיל,,,,25,,",
  "מספר,מספרים,,כמה ימים יש בשבוע,7,5,0,,20,טווח ניקוד חלקי ואז טעות מותרת,",
].join("\n");

// ───────────── משחק: עזרים לתצוגה ─────────────

export const pct = (a: number, b: number): number => (b > 0 ? Math.round((a / b) * 100) : 0);
/** טקסט של מקום: "מקום 1 מתוך 12". */
export const placeText = (place: number | null, of: number): string => (place ? `מקום ${place} מתוך ${of}` : "");

/** מה לומר בקול ללקוח קורא מסך כשהשאלה מתחילה. */
export const announce = (state: string, qi: number, total: number): string =>
  state === "question" ? `שאלה ${qi + 1} מתוך ${total}` : state === "reveal" ? "התשובה נחשפה" : state === "end" ? "המשחק נגמר" : "ממתינים להתחלה";

/** סדר הפריטים בשאלת סידור כפי שהשחקן בנה: מערך של אינדקסים בתצוגה. מזיז פריט למעלה או למטה. */
export function moveItem(order: number[], from: number, dir: -1 | 1): number[] {
  const to = from + dir;
  if (to < 0 || to >= order.length) return order;
  const out = order.slice();
  [out[from], out[to]] = [out[to], out[from]];
  return out;
}
