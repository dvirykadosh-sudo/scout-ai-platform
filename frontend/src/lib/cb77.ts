// שלב 77: עזרים טהורים לארון הציוד בצד הלקוח (בלי React ובלי ייבוא מקבצים אחרים, כדי שאפשר לבדוק אותם ישירות משרת הבדיקות).
// סוגי נתונים, תוויות בעברית, כתובת QR וקריאתה, פריסת דף תוויות A4, תור בדיקת שטח לא מקוון, וחישוב גודל לדחיסת תמונה.

export type Scope = "tribe" | "mine";
export type Role = "editor" | "member" | "viewer";
export type Stock = "ok" | "low" | "out" | "loaned";

export interface CbItem {
  id: number;
  scope: Scope;
  name: string;
  groupId: string | null;
  groupLabel: string;
  qty: number;
  damaged: number;
  min: number;
  unit: string;
  price: number | null;
  location: string;
  note: string;
  expiresAt: string | null;
  consumable: boolean;
  archived: boolean;
  rev: number;
  photoV: string | null;
  available: number;
  onLoan: number;
  sound: number;
  stock: Stock;
  alert: boolean;
  expiry: "expired" | "soon" | null;
  daysLeft: number | null;
  condition: "ok" | "partial" | "damaged";
  can: { edit: boolean; borrow: boolean };
}
export interface CbSummary {
  total: number;
  out: number;
  low: number;
  onLoan: number;
  expired: number;
  soon: number;
  damaged: number;
}
export interface CbEvent {
  id: number;
  type: string;
  delta: number;
  qtyAfter: number;
  damagedAfter: number;
  note: string | null;
  at: string;
  by: string | null;
}
export interface CbLoan {
  id: number;
  itemId: number;
  itemName: string;
  scope: Scope;
  borrower: string;
  mine: boolean;
  qty: number;
  outstanding: number;
  returnedQty: number;
  damaged: number;
  lost: number;
  takenAt: string;
  dueAt: string | null;
  returnedAt: string | null;
  overdue: boolean;
  note: string;
  canReturn: boolean;
}

export const STOCK_LABEL: Record<Stock, string> = { ok: "במלאי", low: "מלאי נמוך", out: "אזל", loaned: "הכול מושאל" };
export const CONDITION_LABEL: Record<CbItem["condition"], string> = { ok: "תקין", partial: "חלקו פגום", damaged: "פגום" };
export const ROLE_LABEL: Record<Role, string> = { editor: "עורך/ת הארון", member: "חבר/ה", viewer: "צפייה בלבד" };
export const ROLE_HINT: Record<Role, string> = {
  editor: "מוסיף ומעדכן פריטים של השבט, יוצר ערכות, מייבא קבצים וסופר בשטח",
  member: "רואה את ארון השבט, שואל ומחזיר, ומנהל ארון אישי",
  viewer: "רואה את ארון השבט בלבד, בלי להשאיל",
};

/** משפט להיסטוריה של פריט, לפי סוג האירוע. */
export function eventText(e: Pick<CbEvent, "type" | "delta" | "qtyAfter" | "note">): string {
  const n = Math.abs(e.delta);
  const units = (k: number) => (k === 1 ? "יחידה אחת" : `${k} יחידות`);
  switch (e.type) {
    case "create":
      return `נוסף לארון (${e.qtyAfter})`;
    case "buy":
      return `נקנו ${units(n)}`;
    case "use":
      return `נצרכו ${units(n)}`;
    case "found":
      return `נמצאו ${units(n)}`;
    case "adjust":
      return e.delta >= 0 ? `נוספו ${units(n)}` : `הופחתו ${units(n)}`;
    case "loan":
      return `הושאלו ${units(n)}`;
    case "return":
      return `הוחזרו ${units(n)}`;
    case "damaged":
      return `סומנו כפגומות: ${units(n)}`;
    case "fixed":
      return `תוקנו ${units(n)}`;
    case "lost":
      return `אבדו ${units(n)}`;
    case "discard":
      return `נזרקו ${units(n)}`;
    case "field":
      return e.delta === 0 ? "בדיקת שטח: הכול תואם" : e.delta < 0 ? `בדיקת שטח: חסרות ${units(n)}` : `בדיקת שטח: נמצאו ${units(n)} נוספות`;
    case "import":
      return "יובא או עודכן מקובץ";
    case "edit":
      return "פרטי הפריט עודכנו";
    case "archive":
      return "הועבר לארכיון";
    case "restore":
      return "הוחזר מהארכיון";
    default:
      return e.type;
  }
}

export function expiryText(i: Pick<CbItem, "expiry" | "daysLeft" | "expiresAt">): string {
  if (!i.expiry || i.daysLeft === null) return "";
  if (i.expiry === "expired") return i.daysLeft === -1 ? "פג תוקפו אתמול" : `פג תוקפו לפני ${-i.daysLeft} ימים`;
  return i.daysLeft === 0 ? "פג תוקפו היום" : i.daysLeft === 1 ? "יפוג מחר" : `יפוג בעוד ${i.daysLeft} ימים`;
}

export const fmtMoney = (n: number | null | undefined): string => (n === null || n === undefined ? "לא ידוע" : `${(Math.round(n * 100) / 100).toLocaleString("he-IL")} ₪`);

// ───────────────────────── QR ─────────────────────────

/** כתובת שמודפסת בתווית QR: פותחת את הפריט בארון (דורשת התחברות, כמו כל הארון). */
export const itemUrl = (origin: string, id: number): string => `${origin.replace(/\/+$/, "")}/cupboard?item=${id}`;

/**
 * מזהה פריט מתוך מה שנסרק או הוקלד: כתובת מלאה של האתר, נתיב `/cupboard?item=12`, או סתם מספר.
 * כתובת של אתר אחר נדחית (null), כדי שסריקה של QR זר לא תפתח דבר.
 */
export function parseItemCode(raw: string, origin?: string): number | null {
  const s = String(raw ?? "").trim();
  if (!s || s.length > 300) return null;
  if (/^\d{1,9}$/.test(s)) return Number(s) > 0 ? Number(s) : null;
  let u: URL;
  try {
    u = new URL(s, origin || "https://placeholder.invalid");
  } catch {
    return null;
  }
  if (origin && /^[a-z][a-z0-9+.-]*:/i.test(s) && u.origin !== new URL(origin).origin) return null;
  if (u.pathname.replace(/\/+$/, "") !== "/cupboard") return null;
  const id = u.searchParams.get("item");
  return id && /^\d{1,9}$/.test(id) && Number(id) > 0 ? Number(id) : null;
}

// ───────────────────────── דף תוויות A4 ─────────────────────────

export const LABEL_COLS = 3;
export const LABEL_ROWS = 8;
export const LABELS_PER_PAGE = LABEL_COLS * LABEL_ROWS;

/** מחלק לדפים של 24 תוויות (3 על 8, כל תווית 70 על 37 מ"מ). */
export function labelPages<T>(items: T[], perPage: number = LABELS_PER_PAGE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) out.push(items.slice(i, i + perPage));
  return out;
}

// ───────────────────────── תור בדיקת שטח (עובד בלי קליטה) ─────────────────────────

export interface FieldCount {
  counted: number;
  baseRev: number;
  force?: boolean;
}
export type FieldQueue = Record<string, FieldCount>;
export interface FieldState {
  batchId: string;
  queue: FieldQueue;
}

const BATCH_RE = /^[A-Za-z0-9_-]{8,64}$/;
export function newBatchId(rand: () => number = Math.random): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "b";
  for (let i = 0; i < 24; i++) s += a[Math.floor(rand() * a.length)];
  return s;
}

/** קורא את מצב התור מהאחסון המקומי, ומתעלם מכל מה שלא תקין (אחסון פגום או ישן לא שובר את המסך). */
export function parseFieldState(raw: string | null | undefined, mkId: () => string = newBatchId): FieldState {
  const fresh: FieldState = { batchId: mkId(), queue: {} };
  if (!raw) return fresh;
  try {
    const v = JSON.parse(raw) as { batchId?: unknown; queue?: unknown };
    const batchId = typeof v.batchId === "string" && BATCH_RE.test(v.batchId) ? v.batchId : fresh.batchId;
    const queue: FieldQueue = {};
    if (v.queue && typeof v.queue === "object" && !Array.isArray(v.queue)) {
      for (const [k, c] of Object.entries(v.queue as Record<string, unknown>)) {
        const o = c as { counted?: unknown; baseRev?: unknown; force?: unknown };
        if (/^\d{1,9}$/.test(k) && Number.isInteger(o?.counted) && (o.counted as number) >= 0 && (o.counted as number) <= 100_000 && Number.isInteger(o?.baseRev) && (o.baseRev as number) >= 1) {
          queue[k] = { counted: o.counted as number, baseRev: o.baseRev as number, ...(o.force === true ? { force: true } : {}) };
        }
      }
    }
    return { batchId, queue };
  } catch {
    return fresh;
  }
}

/** רושם ספירה לפריט. ספירה חדשה על אותו פריט מחליפה את הקודמת, ושומרת את גרסת הפריט מרגע תמונת המצב. */
export function setCount(state: FieldState, itemId: number, counted: number, baseRev: number): FieldState {
  const prev = state.queue[String(itemId)];
  return { ...state, queue: { ...state.queue, [String(itemId)]: { counted, baseRev: prev ? prev.baseRev : baseRev, ...(prev?.force ? { force: true } : {}) } } };
}
export function dropCount(state: FieldState, itemId: number): FieldState {
  const queue = { ...state.queue };
  delete queue[String(itemId)];
  return { ...state, queue };
}

/** גוף הבקשה לשרת. אותה אצווה נשלחת שוב ושוב עד שמגיעה תשובה, והשרת מחיל אותה פעם אחת בלבד. */
export function syncBody(state: FieldState): { batchId: string; counts: { itemId: number; counted: number; baseRev: number; force?: boolean }[] } {
  return {
    batchId: state.batchId,
    counts: Object.entries(state.queue)
      .slice(0, 300)
      .map(([id, c]) => ({ itemId: Number(id), counted: c.counted, baseRev: c.baseRev, ...(c.force ? { force: true } : {}) })),
  };
}

/** אחרי תשובה מהשרת: מסירים מהתור מה שטופל, ומשאירים קונפליקטים כדי שיוחלט עליהם במפורש. אצווה חדשה לשליחה הבאה. */
export function afterSync(state: FieldState, results: { itemId: number; status: string }[], mkId: () => string = newBatchId): FieldState {
  const queue = { ...state.queue };
  for (const r of results) if (r.status !== "conflict") delete queue[String(r.itemId)];
  return { batchId: mkId(), queue };
}

/** מאשר "כן, לדרוס" על קונפליקט: אותה ספירה נשלחת עם force. */
export function forceCount(state: FieldState, itemId: number): FieldState {
  const c = state.queue[String(itemId)];
  return c ? { ...state, queue: { ...state.queue, [String(itemId)]: { ...c, force: true } } } : state;
}

// ───────────────────────── תמונה ─────────────────────────

/** גודל יעד לדחיסת תמונה בדפדפן: צד ארוך עד max, בלי הגדלה, ויחס נשמר. */
export function fitSize(w: number, h: number, max = 320): { w: number; h: number } {
  if (!(w > 0) || !(h > 0)) return { w: max, h: max };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

// שם קובץ באנגלית בלבד: כך הדפדפנים ומערכות ההפעלה שומרים אותו בשם הנכון (שם עברי בתכונת download הפך ל-"download" בבדיקה)
export const csvFileName = (scope: Scope, today: string): string => `cupboard-${scope === "tribe" ? "tribe" : "mine"}-${today}.csv`;
