// שלב 79 – כלי תצוגה ועזר לוואטסאפ והורים. פונקציות טהורות בלבד, בלי ייבוא מקבצים אחרים:
// הבדיקות בצד השרת מייבאות את הקובץ הזה ישירות (Node מסיר את סוגי הטיפוסים), ולכן צריך להישאר TypeScript מחיק.

export type Lang = "he" | "ar" | "ru" | "en";
export type Audience = "guides" | "parents" | "trainees" | "other";

// ───────────── עיצוב וואטסאפ: *מודגש*, _נטוי_, ~קו חוצה~, ```קוד``` ─────────────
export interface Span { t: string; b?: boolean; i?: boolean; s?: boolean; m?: boolean }
type Style = Omit<Span, "t">;

const WORD = /[\p{L}\p{N}]/u;
const MARKS: Record<string, keyof Style> = { "*": "b", _: "i", "~": "s" };

/** מפרק טקסט לשורות של קטעים מעוצבים. כללי וואטסאפ: הסימן נפתח ליד טקסט (לא ליד רווח) ולא באמצע מילה. */
export function parseWaFormat(text: string): Span[][] {
  const src = String(text ?? "").replace(/\r\n?/g, "\n");
  const lines: Span[][] = [[]];
  const push = (t: string, st: Style) => {
    if (!t) return;
    const line = lines[lines.length - 1];
    const last = line[line.length - 1];
    if (last && !!last.b === !!st.b && !!last.i === !!st.i && !!last.s === !!st.s && !!last.m === !!st.m) last.t += t;
    else line.push({ t, ...st });
  };
  const newline = () => { lines.push([]); };

  const inline = (s: string, st: Style) => {
    let i = 0;
    let buf = "";
    const flush = () => { if (buf) { push(buf, st); buf = ""; } };
    while (i < s.length) {
      const ch = s[i];
      if (ch === "\n") { flush(); newline(); i++; continue; }
      if (ch === "`" && s[i + 1] !== "`") {
        const j = s.indexOf("`", i + 1);
        if (j > i + 1 && !s.slice(i + 1, j).includes("\n")) { flush(); push(s.slice(i + 1, j), { ...st, m: true }); i = j + 1; continue; }
      }
      const key = MARKS[ch];
      if (key && !st[key]) {
        const prev = i === 0 ? "" : s[i - 1];
        const next = s[i + 1] ?? "";
        const opens = !WORD.test(prev) && next !== "" && !/\s/.test(next) && next !== ch;
        if (opens) {
          let j = i + 1;
          let found = -1;
          while ((j = s.indexOf(ch, j)) !== -1) {
            const before = s[j - 1];
            const after = s[j + 1] ?? "";
            if (before && !/\s/.test(before) && before !== "\n" && !WORD.test(after) && !s.slice(i + 1, j).includes("\n")) { found = j; break; }
            j++;
          }
          if (found > i + 1) { flush(); inline(s.slice(i + 1, found), { ...st, [key]: true }); i = found + 1; continue; }
        }
      }
      buf += ch;
      i++;
    }
    flush();
  };

  // בלוקים של שלוש גרשיים הפוכים (קוד, אפשר כמה שורות) נחתכים קודם
  const parts = src.split("```");
  parts.forEach((part, idx) => {
    if (idx % 2 === 1 && idx < parts.length - 1 && part.trim()) {
      const body = part.replace(/^\n/, "").replace(/\n$/, "");
      body.split("\n").forEach((ln, k) => { if (k > 0) newline(); push(ln, { m: true }); });
    } else inline(idx % 2 === 1 ? "```" + part + (idx < parts.length - 1 ? "```" : "") : part, {});
  });
  return lines;
}

/** הטקסט בלי סימוני העיצוב (לספירת תווים של מה שהנמען רואה). */
export const stripWaFormat = (text: string): string => parseWaFormat(text).map((l) => l.map((s) => s.t).join("")).join("\n");

// ───────────── אורך הודעה ויעד לפי סוג קהל ─────────────
export interface LengthTarget { ideal: number; max: number }
/** יעדי אורך מומלצים (בתווים). הורים קוראים בטלפון בין דברים אחרים, ולכן קצר עדיף. אלה המלצות ולא איסורים. */
export const LENGTH_TARGETS: Record<Audience, LengthTarget> = {
  parents: { ideal: 450, max: 800 },
  guides: { ideal: 700, max: 1400 },
  trainees: { ideal: 250, max: 500 },
  other: { ideal: 600, max: 1200 },
};
export const AUDIENCE_HE: Record<Audience, string> = { parents: "הורים", guides: "מדריכים", trainees: "חניכים", other: "אחר" };
/** המגבלה הקשיחה של האתר להודעה אחת (וואטסאפ עצמו מאפשר יותר, אבל הודעה ארוכה לא נקראת). */
export const HARD_LIMIT = 4000;

export interface LengthInfo {
  chars: number; words: number; lines: number; readSec: number;
  target: LengthTarget; status: "empty" | "ok" | "long" | "toolong" | "over"; text: string;
}

export function lengthInfo(raw: string, audience: Audience = "parents"): LengthInfo {
  const plain = stripWaFormat(raw ?? "");
  const chars = [...plain].length;
  const words = (plain.match(/[\p{L}\p{N}]+/gu) ?? []).length;
  const lines = plain ? plain.split("\n").length : 0;
  const target = LENGTH_TARGETS[audience] ?? LENGTH_TARGETS.other;
  const status = chars === 0 ? "empty" : chars > HARD_LIMIT ? "over" : chars > target.max ? "toolong" : chars > target.ideal ? "long" : "ok";
  const text = {
    empty: "אין עדיין טקסט",
    ok: `מתאים ל${AUDIENCE_HE[audience]}: ${chars} מתוך ${target.ideal} תווים מומלצים`,
    long: `ארוך קצת ל${AUDIENCE_HE[audience]}: ${chars} תווים, מומלץ עד ${target.ideal}`,
    toolong: `ארוך מדי ל${AUDIENCE_HE[audience]}: ${chars} תווים, עדיף לקצר מתחת ל-${target.max}`,
    over: `חורג ממגבלת האתר (${HARD_LIMIT} תווים)`,
  }[status];
  return { chars, words, lines, readSec: Math.max(1, Math.round(words / 3.3)), target, status, text };
}

// ───────────── תאריך בשפת ההודעה ─────────────
const HE_DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
/** "2026-11-05" -> נוסח תאריך שמתאים לתבניות ההורים בכל שפה (אותו ערך נכנס לכל מקום ש-{{תאריך}} מופיע). */
export function formatDateFor(lang: Lang, iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ""));
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  if (Number.isNaN(d.getTime()) || d.getUTCMonth() !== +m[2] - 1) return "";
  const day = d.getUTCDate();
  const part = (loc: string, opt: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc, { timeZone: "UTC", ...opt }).format(d);
  if (lang === "he") return `יום ${HE_DAYS[d.getUTCDay()]}, ${day}.${d.getUTCMonth() + 1}`;
  if (lang === "ar") return `${part("ar-u-nu-latn", { weekday: "long" })} ${day} ${part("ar-u-nu-latn", { month: "long" })}`;
  if (lang === "ru") return `${day} ${part("ru", { day: "numeric", month: "long" }).replace(/^\d+\s*/, "")} (${part("ru", { weekday: "long" })})`;
  return `${part("en-GB", { weekday: "long" })}, ${day} ${part("en-GB", { month: "long" })}`;
}

// ───────────── מספרי טלפון מקומיים (ספר הטלפונים של הגשר) ─────────────
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
/** כינוי אקראי לאיש קשר מקומי. bytes מוזרק לבדיקות; בדפדפן מגיע מ-crypto.getRandomValues. */
export function makeAlias(bytes: ArrayLike<number>): string {
  let s = "";
  for (let i = 0; i < 10; i++) s += ALPHABET[(bytes[i] ?? 0) % ALPHABET.length];
  return `local:${s}`;
}
export const isLocalId = (v: unknown): boolean => /^local:[a-z0-9]{8,24}$/.test(String(v ?? ""));

/** מספר ישראלי (או בינלאומי) בכתיבה חופשית -> 972521234567@c.us, או null. אותם כללים כמו בשרת. */
export function waIdFromPhone(input: string): string | null {
  let d = String(input ?? "").trim().replace(/@c\.us$/, "").replace(/[\s\-().]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = `972${d.slice(1)}`;
  if (!/^\d{8,15}$/.test(d)) return null;
  if (d.startsWith("972") && !/^972(5\d{8}|[2-489]\d{7,8}|7\d{8})$/.test(d)) return null;
  return `${d}@c.us`;
}

/** קובץ ספר הטלפונים שמניחים בתיקיית הגשר (phonebook.json). נבנה בדפדפן, והמספרים לא עוברים דרך השרת. */
export function buildPhonebook(entries: Record<string, string>): string {
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(entries)) if (isLocalId(k) && /^\d{8,15}@c\.us$/.test(v)) clean[k] = v;
  return JSON.stringify({ version: 1, entries: clean }, null, 2);
}

/** מפתח ייחודי לפעולת שליחה אחת (מונע שליחה כפולה בלחיצה כפולה). bytes מוזרק לבדיקות. */
export function newIdemKey(bytes: ArrayLike<number>): string {
  let s = "";
  for (let i = 0; i < 12; i++) s += ALPHABET[(bytes[i] ?? 0) % ALPHABET.length];
  return s;
}

// ───────────── תוויות תשובה ─────────────
export type RsvpKind = "rsvp" | "approval";
export const ANSWER_LABEL: Record<RsvpKind, { yes: string; no: string; maybe: string; none: string }> = {
  rsvp: { yes: "מגיעים", no: "לא מגיעים", maybe: "אולי", none: "לא ענו" },
  approval: { yes: "אישרו", no: "לא אישרו", maybe: "עוד לא החליטו", none: "לא ענו" },
};
export const VIA_LABEL: Record<string, string> = { chat: "בצ'אט", link: "מקישור", manual: "סימון ידני" };
