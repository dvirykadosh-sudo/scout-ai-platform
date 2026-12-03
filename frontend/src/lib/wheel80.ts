// שלב 80: גלגל מזל עם משקלים. לוגיקה טהורה, תחביר "מחיק" בלבד וללא ייבוא מקבצים אחרים (בדיקות השרת טוענות אותו ישירות).
// כותבים שורה לכל אפשרות, ואחרי הטקסט אפשר לכתוב "*3" (או "×3", או "x3") כדי שהאפשרות תופיע פי שלושה בגלגל ותיבחר פי שלושה.
// הפלח גדול לפי המשקל, כך שמה שרואים על הגלגל הוא מה שקורה בפועל. מי שלא כותב משקל, מקבל 1.

export interface WheelItem {
  label: string;
  weight: number;
  /** השורה כפי שנכתבה, כדי לשמור את המשקל כשמסירים אפשרות */
  raw: string;
}
export interface Slice {
  start: number;
  size: number;
  mid: number;
}

export const WHEEL_MAX = 16;
export const WEIGHT_MAX = 10;
const WEIGHT_RE = /^(.*?)\s*[*×xX]\s*(\d{1,2})\s*$/u;

export function parseWheel(text: string, max: number = WHEEL_MAX): WheelItem[] {
  const out: WheelItem[] = [];
  for (const line of String(text ?? "").split(/\r?\n+/)) {
    const raw = line.trim();
    if (!raw) continue;
    const m = WEIGHT_RE.exec(raw);
    // "x3" נחשב משקל רק אם נשאר טקסט לפניו (אחרת זו מילה כמו "x3")
    const label = (m && m[1].trim() ? m[1] : raw).trim().slice(0, 60);
    const w = m && m[1].trim() ? Math.min(WEIGHT_MAX, Math.max(1, Number(m[2]))) : 1;
    if (label) out.push({ label, weight: w, raw });
    if (out.length >= max) break;
  }
  return out;
}

export const totalWeight = (items: WheelItem[]): number => items.reduce((s, i) => s + i.weight, 0);

/** זוויות הפלחים במעלות, מהמצביע שבראש הגלגל ובכיוון השעון. */
export function sliceAngles(items: WheelItem[]): Slice[] {
  const total = totalWeight(items) || 1;
  let at = 0;
  return items.map((i) => {
    const size = (i.weight / total) * 360;
    const s = { start: at, size, mid: at + size / 2 };
    at += size;
    return s;
  });
}

/** בחירה לפי משקל. rnd מחזיר מספר בטווח [0,1). */
export function pickWeighted(items: WheelItem[], rnd: () => number): number {
  const total = totalWeight(items);
  if (!items.length || total <= 0) return -1;
  let x = rnd() * total;
  for (let i = 0; i < items.length; i++) {
    x -= items[i].weight;
    if (x < 0) return i;
  }
  return items.length - 1;
}

/** זווית הסיבוב הסופית כך שהמצביע נעצר בתוך הפלח של הנבחר (jitter: סטייה קטנה בתוך הפלח, מ-0.35- עד 0.35). */
export function spinTargetW(items: WheelItem[], winner: number, turns = 5, jitter = 0): number {
  const s = sliceAngles(items)[winner];
  if (!s) return turns * 360;
  const j = Math.max(-0.35, Math.min(0.35, jitter));
  return turns * 360 - (s.mid + j * s.size);
}

/** איזה פלח נמצא מתחת למצביע בזווית נתונה. */
export function landingW(rotation: number, items: WheelItem[]): number {
  const angle = ((-rotation % 360) + 360) % 360;
  const s = sliceAngles(items);
  for (let i = 0; i < s.length; i++) if (angle >= s[i].start && angle < s[i].start + s[i].size) return i;
  return Math.max(0, s.length - 1);
}

/** הסרת אפשרות והחזרת הטקסט שנשאר (עם המשקלים שנכתבו). */
export const withoutItem = (items: WheelItem[], index: number): string =>
  items
    .filter((_, i) => i !== index)
    .map((i) => i.raw)
    .join("\n");

/** כמה אחוזים מהגלגל תופסת כל אפשרות (לתצוגה בטקסט, כך שהמשקל לא נמסר רק בגודל הפלח). */
export const percentOf = (items: WheelItem[], index: number): number => {
  const total = totalWeight(items);
  return total > 0 && items[index] ? Math.round((items[index].weight / total) * 100) : 0;
};
