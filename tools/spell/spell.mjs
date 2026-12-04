// שלב 139: בדיקת איות בעברית לכל הטקסטים של הפעולות המוכנות (כותרת, שלבים, בטיחות, ציוד, תגיות).
//
// המילון הוא he_IL של Hspell (החבילה dictionary-he), והוא נקרא ישירות מקובצי hunspell: ברשימה כל הטיה היא מילה
// נפרדת, ובקובץ הכללים יש רק תחיליות (ב, ה, ו, כש, ...). לכן הבדיקה כאן פשוטה ומהירה (פחות מחצי שנייה לכל המאגר),
// בלי הספרייה nspell שטוענת את המילון הזה בדקות ובגיגה זיכרון.
//
// הרצה (אחרי npm run spell:setup):  node tools/spell/spell.mjs [--json]
// נבדקים: כל הפעולות (גם פעולות הדוגמה הראשונות) והטקסטים הקבועים של המערכת (מידות, שיטות, סוגי פעולה).
// קוד יציאה 0 = כל המילים מוכרות (במילון או ברשימת המותרות allow.txt), 1 = יש מילים לא מוכרות.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DICT_DIR = path.join(here, "node_modules", "dictionary-he");
export const ALLOW_FILE = path.join(here, "allow.txt");
export const dictionaryInstalled = () => fs.existsSync(path.join(DICT_DIR, "index.dic")) && fs.existsSync(path.join(DICT_DIR, "index.aff"));

/** אותיות שיכולות להיות תחילית בעברית. משמשות גם לזיהוי מרכאה פותחת אחרי תחילית (ל'מצרים'). */
const PREFIX_LETTERS = "בהוכלמש";

/**
 * מפרק מחרוזת למילים בעברית. מילה היא אותיות עבריות, ובתוכה מותרים גרש וגרשיים (מנכ"ל, ג'אגלינג).
 * - אות בודדת, וגם קיצור קצר עם גרש בסופו (ג', יא', דק') הם תוויות ולא מילים: מדלגים.
 * - גרש בסוף מילה ארוכה הוא מרכאה סוגרת ('מסכים'): מסירים אותו.
 * - אות תחילית ואחריה גרש (ל'מצרים) היא מרכאה פותחת אחרי תחילית: בודקים את מה שאחריה.
 */
export function tokenize(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(/[א-ת]+(?:["'״׳][א-ת]+)*['׳]?/g)) {
    let w = m[0].replace(/׳/g, "'").replace(/״/g, '"');
    if (w.endsWith("'")) {
      w = w.slice(0, -1);
      if (w.replace(/["']/g, "").length <= 2) continue;
    }
    const cut = w.indexOf("'");
    if (cut === 1 && PREFIX_LETTERS.includes(w[0])) w = w.slice(2);
    if (w.length <= 1) continue;
    out.push(w);
  }
  return out;
}

/** קורא את קובצי hunspell לשתי מפות: מילים (מילה אל דגלים) ותחיליות (דגל אל תחילית אל כללים). */
export function parseDictionary(affText, dicText) {
  const prefixes = new Map();
  for (const line of affText.split("\n")) {
    if (!line.startsWith("PFX ")) continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 5) continue; // שורת כותרת של קבוצה: PFX a N 962
    const [, flag, , add, cond] = p;
    if (!prefixes.has(flag)) prefixes.set(flag, new Map());
    const byAdd = prefixes.get(flag);
    if (!byAdd.has(add)) byAdd.set(add, []);
    byAdd.get(add).push(new RegExp("^" + cond));
  }
  const words = new Map();
  const lines = dicText.split("\n");
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const slash = line.indexOf("/");
    const w = slash < 0 ? line : line.slice(0, slash);
    const flags = slash < 0 ? "" : line.slice(slash + 1);
    words.set(w, (words.get(w) || "") + flags);
  }
  return { words, prefixes };
}

/** קורא את רשימת המותרות: מילה בכל שורה, # פותח הערה. */
export function parseAllow(text) {
  return String(text ?? "").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean).map((l) => l.replace(/׳/g, "'").replace(/״/g, '"'));
}

/**
 * בודק מילה. מילה תקינה אם היא במילון (גם עם תחילית שהמילון מתיר לה), או אם היא ברשימת המותרות,
 * ובה גם עם עד שלוש אותיות תחילית (לפיוניריה, בל"ג, והמוזיאון), כדי שברשימה יספיק לרשום את הצורה הבסיסית.
 */
export function makeChecker({ words, prefixes }, allowList = []) {
  const allow = new Set(allowList);
  const inDictionary = (w) => {
    if (words.has(w)) return true;
    for (let k = 1; k <= 7 && k < w.length; k++) {
      const flags = words.get(w.slice(k));
      if (!flags) continue;
      const rest = w.slice(k);
      const pre = w.slice(0, k);
      for (const f of flags) if (prefixes.get(f)?.get(pre)?.some((re) => re.test(rest))) return true;
    }
    return false;
  };
  const inAllow = (w) => {
    for (let k = 0; k <= 3 && k < w.length; k++) {
      if (k > 0 && !PREFIX_LETTERS.includes(w[k - 1])) return false;
      if (allow.has(w.slice(k))) return true;
    }
    return false;
  };
  return { correct: (w) => inDictionary(w) || inAllow(w), inDictionary, inAllow };
}

export function loadChecker({ dictDir = DICT_DIR, allowFile = ALLOW_FILE } = {}) {
  const dict = parseDictionary(fs.readFileSync(path.join(dictDir, "index.aff"), "utf8"), fs.readFileSync(path.join(dictDir, "index.dic"), "utf8"));
  const allow = fs.existsSync(allowFile) ? parseAllow(fs.readFileSync(allowFile, "utf8")) : [];
  return makeChecker(dict, allow);
}

/** כל הטקסטים של פעולה אחת, עם שם המקום (לדיווח): כותרת, שלבים, בטיחות, ציוד, ערך מוביל, תגיות ושמות שיטות. */
export function activityTexts(a) {
  const out = [{ where: "כותרת", text: a.title }];
  (a.stages || []).forEach((s, i) => out.push({ where: `שלב ${i + 1}`, text: s.content }));
  out.push({ where: "בטיחות", text: a.safetyNotes }, { where: "ציוד", text: a.equipment }, { where: "ערך מוביל", text: a.leadingValue });
  for (const t of a.tags || []) out.push({ where: "תגית", text: t });
  for (const m of a.methods || []) out.push({ where: "שיטה", text: m.name });
  return out;
}

/** כל המחרוזות העבריות בתוך אובייקט או מערך (למשל קבועים של המערכת), עם הנתיב שלהן לדיווח. */
export function walkStrings(value, owner, where = "") {
  if (typeof value === "string") return /[א-ת]/.test(value) ? [{ owner, where, text: value }] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => walkStrings(v, owner, `${where}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => walkStrings(v, owner, where ? `${where}.${k}` : k));
  return [];
}

/** טקסטים שמוצגים למשתמשים ואינם חלק מפעולה: מידות, שיטות, סוגי פעולה, נושאים ורעיונות לשיא. */
export async function staticTexts() {
  const constants = await import("../../backend/src/shared/constants.js");
  const kinds = await import("../../backend/src/kinds.js");
  const kits = await import("../../backend/src/library/kits.js");
  const month = await import("../../backend/src/month-plan.js");
  return [
    ...walkStrings({ STAGE_NAMES: constants.STAGE_NAMES, STAGE_LAYERS: constants.STAGE_LAYERS, ROLES: constants.ROLES, MIDOT: constants.MIDOT, METHODS: constants.METHODS }, "קבועים"),
    ...walkStrings({ KINDS: kinds.KINDS, TOPIC_BANK: kinds.TOPIC_BANK, PEAK_IDEAS: kinds.PEAK_IDEAS }, "סוגי פעולה"),
    ...walkStrings({ KITS: kits.KITS.map((k) => ({ title: k.title, summary: k.summary, items: k.items.map((i) => i.why) })) }, "ערכות מוכנות"),
    ...walkStrings({ KIND_WHY: month.KIND_WHY }, "תכנון חודש"),
  ];
}

/**
 * בודק רשימת פעולות (ועוד טקסטים נוספים בצורת { owner, where, text }).
 * מחזיר את המילים הלא מוכרות, מהנפוצה לנדירה, עם עד שלושה מקומות לכל מילה.
 */
export function checkActivities(list, checker, extra = []) {
  const seen = new Map();
  let tokens = 0;
  const entries = [...list.flatMap((a) => activityTexts(a).map((t) => ({ owner: a.title, ...t }))), ...extra];
  for (const { owner, where, text } of entries) {
    for (const w of tokenize(text)) {
      tokens += 1;
      let e = seen.get(w);
      if (!e) seen.set(w, (e = { word: w, count: 0, where: [], ok: checker.correct(w) }));
      e.count += 1;
      if (!e.ok && e.where.length < 3) e.where.push(`${owner} › ${where}`);
    }
  }
  const unknown = [...seen.values()].filter((e) => !e.ok).sort((x, y) => y.count - x.count || x.word.localeCompare(y.word, "he"));
  return { tokens, distinct: seen.size, unknown: unknown.map(({ word, count, where }) => ({ word, count, where })) };
}

async function main() {
  if (!dictionaryInstalled()) {
    console.error("המילון לא מותקן. מריצים פעם אחת: npm run spell:setup");
    process.exit(2);
  }
  const { LIBRARY, EXTRA } = await import("../../backend/src/library/index.js");
  const { SEED_ACTIVITIES } = await import("../../backend/src/seed.js");
  const res = checkActivities([...SEED_ACTIVITIES, ...LIBRARY, ...EXTRA], loadChecker(), await staticTexts());
  if (process.argv.includes("--json")) console.log(JSON.stringify(res, null, 1));
  else {
    console.log(`נבדקו ${res.tokens} מילים (${res.distinct} שונות), לא מוכרות: ${res.unknown.length}`);
    for (const u of res.unknown) console.log(`  ${u.word} (${u.count})  ${u.where.join("  |  ")}`);
    if (res.unknown.length) console.log("\nשגיאת כתיב מתקנים בפעולה. מילה תקינה שהמילון לא מכיר מוסיפים ל-tools/spell/allow.txt.");
  }
  process.exit(res.unknown.length ? 1 : 0);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
