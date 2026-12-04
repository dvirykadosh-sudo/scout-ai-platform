// שלב 140: דוגמאות מוצלחות מהמאגר ל-AI (few-shot).
// כשה-AI כותב פעולה על נושא חדש, הוא מקבל עד שתי פעולות מוכנות ומוצלחות מאותו סוג, קרובות לשכבת הגיל ולמשך,
// כדי ללמוד מהן את רמת הפירוט (מה אומרים ומה עושים, בדקות), את אורך החלקים ואת הערות הבטיחות המדויקות.
// הדוגמאות נשלחות רק למודל (או לפרומפט החיצוני) ולא נשמרות בפעולה. פעולה שהנושא שלה זהה לשם פעולה במאגר
// מקבלת במקומן בסיס מלא (library-ref.js, שלב 131).
import { rowToActivity } from "./activities.js";
import { KINDS } from "./kinds.js";
import { GRADES } from "./shared/constants.js";

/** תקרת התווים של כל הדוגמאות יחד (בערך 2,500 אסימונים בעברית), כדי לא להכביד על המודלים החינמיים. */
export const EXEMPLAR_CHARS = 4800;
export const MAX_EXEMPLARS = 2;
/** ציון מינימלי להתאמה: התאמת סוג לבדה (12) לא מספיקה, צריך גם קרבה בגיל או במשך. */
export const MIN_SCORE = 14;

const CONCLUSION_MARK = ' הסיכום מחבר בין "';

const gradeIndex = (ageGroup) => GRADES.indexOf((/כיתה\s+(\S+)\s+-/.exec(String(ageGroup || "")) || [])[1]);
const words = (s) => String(s || "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
const norm = (s) => String(s || "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

/** קירוב לגזע בעברית: מילה שווה לאחרת או נבדלת ממנה בתחילית/סיומת של עד שתי אותיות. */
const sameWord = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && ((a.endsWith(b) && a.length - b.length <= 2) || (b.endsWith(a) && b.length - a.length <= 2)));

function hash(s) {
  let h = 5381;
  for (const ch of String(s)) h = ((h << 5) + h + ch.codePointAt(0)) >>> 0;
  return h;
}

/** חותך בסוף משפט או מילה (לא באמצע מילה) ומוסיף שלוש נקודות. */
export function trimTo(text, n) {
  const t = String(text || "").replace(/[ \t]+/g, " ").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  const at = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"), cut.lastIndexOf(": "));
  const stop = at > n * 0.6 ? at + 1 : cut.lastIndexOf(" ");
  return `${cut.slice(0, stop > 0 ? stop : n).trimEnd()}…`;
}

/** ציון התאמה של פעולה מוכנה לבקשה: סוג, קרבה בשכבת גיל, קרבה במשך, מילים משותפות עם הנושא, ובונוס קטן לפעולה שנבדקה בשטח. */
export function scoreExemplar(row, req) {
  const kind = req.kind && row.kind === req.kind ? 12 : 0;
  const g = gradeIndex(req.ageGroup);
  const rg = gradeIndex(row.age_group);
  const grade = g >= 0 && rg >= 0 ? Math.max(0, 8 - 3 * Math.abs(g - rg)) : 0;
  const total = Number(req.total) || 0;
  const duration = total > 0 ? Math.max(0, 6 - Math.round(Math.abs(row.duration_min - total) / 8)) : 0;
  const rowWords = words(`${row.title} ${row.leading_value} ${safeTags(row.tags_json).join(" ")}`);
  const overlap = words(req.topic).filter((t) => rowWords.some((w) => sameWord(t, w))).length;
  return kind + grade + duration + Math.min(9, 3 * overlap) + (row.verified_at ? 2 : 0);
}

function safeTags(json) {
  try {
    const t = JSON.parse(json || "[]");
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
}

const totalMinutes = (input) => (input.methods || []).reduce((s, m) => s + (Number(m.minutes) || 0), 0);

/**
 * בוחר עד n פעולות מוכנות (פעולות זרע מפורסמות) כדוגמאות. הבחירה קבועה לכל נושא, ומשתנה בין נושאים:
 * הראשונה אחת משלוש המובילות (לפי גיבוב הנושא), והשנייה הבאה אחריה בציון.
 */
export function pickExemplars(db, input, { n = MAX_EXEMPLARS, exclude = [] } = {}) {
  const req = { kind: input.kind, ageGroup: input.ageGroup, topic: input.topic, total: totalMinutes(input) };
  const skip = new Set([norm(input.topic), ...exclude.map(norm)]);
  const rows = db.prepare("SELECT id, title, kind, age_group, duration_min, leading_value, tags_json, verified_at FROM activities WHERE is_seed = 1 AND status = 'PUBLISHED'").all();
  const pool = rows
    .filter((r) => !skip.has(norm(r.title)))
    .map((r) => ({ id: r.id, score: scoreExemplar(r, req) }))
    .filter((s) => s.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, 6);
  if (!pool.length) return [];
  const first = hash(norm(input.topic)) % Math.min(3, pool.length);
  const chosen = [pool[first], ...pool.filter((_, i) => i !== first)].slice(0, n);
  const per = Math.floor(EXEMPLAR_CHARS / chosen.length);
  return chosen.map(({ id }) => render(rowToActivity(db.prepare("SELECT * FROM activities WHERE id = ?").get(id)), per));
}

/** צורה קומפקטית של פעולה לשליחה למודל, בתקציב תווים נתון. */
function render(a, budget) {
  const fixed = trimTo(a.equipment, 160).length + trimTo(a.safetyNotes, 240).length + a.title.length + 80;
  const perStage = Math.max(120, Math.floor((budget - fixed) / a.stages.length));
  return {
    title: a.title,
    kind: a.kind || null,
    kindLabel: KINDS[a.kind]?.label || null,
    ageGroup: a.ageGroup,
    durationMin: a.durationMin,
    equipment: trimTo(a.equipment, 160),
    safetyNotes: trimTo(a.safetyNotes, 240),
    stages: a.stages.map((s) => ({ name: s.name, minutes: s.minutes, content: trimTo(stripConclusion(s.content), perStage) })),
  };
}

/** משפט הסיכום שנוסף אוטומטית לשלב האחרון של פעולות זרע כבר מופיע בהוראות המודל, ולכן לא שולחים אותו שוב. */
const stripConclusion = (content) => {
  const i = String(content).indexOf(CONCLUSION_MARK);
  return i >= 0 ? String(content).slice(0, i) : String(content);
};

/**
 * מחזיר את הקלט עם שדה exemplars (אם יש דוגמאות מתאימות). כשיש בסיס מלא מהמאגר (reference) לא מוסיפים דוגמאות.
 * כל כשל נבלע: היצירה ממשיכה בלי דוגמאות.
 */
export function withExemplars(db, input, { reference = null, exclude = [] } = {}) {
  if (reference) return input;
  try {
    const exemplars = pickExemplars(db, input, { exclude });
    return exemplars.length ? { ...input, exemplars } : input;
  } catch (e) {
    console.warn(`[מאגר] בחירת דוגמאות נכשלה: ${e.message}`);
    return input;
  }
}
