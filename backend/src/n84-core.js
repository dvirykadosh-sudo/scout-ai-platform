// שלב 84 (ליבה): "מעוז חכם בלי תשלום". כללים טהורים בלי מסד ובלי רשת, כדי שאפשר יהיה למדוד ולבדוק:
// נרמול שאלה למטמון ולפערים, כתיב מלא/חסר ושורשים, כינויים וסלנג של תנועות הנוער, זיהוי הזרקת פרומפט,
// עיצוב אורך תשובה, שלוש שאלות המשך, סיכום שיחה ארוכה, תיקון ניסוח בעברית, ובדיקת קרבה לתקרת ספק.
import { norm, rootOf, skeleton } from "./smart-search.js";
import { fold } from "./maoz-intent.js";

// ───────────── נרמול שאלה ─────────────
const STOP = new Set(
  "איך מה מי איפה אפשר לי לך לכם לנו את של על עם זה זאת האם למה מתי כמה אני אתה את תוכל תוכלי בבקשה יש אין הוא היא או גם אם כל אל לא כן פה שם אילו לגבי שלי שלך אותו אותה הזה הזאת ממש בעצם פשוט תן תני אולי בבקשה נא תגיד תגידי היי שלום מעוז"
    .split(" ")
    .map(fold),
);
/** מפתח קנוני לשאלה: בלי ניקוד, סימנים, אותיות סופיות, מילות קישור, ה' הידיעה וכתיב מלא. "איך מפעילים את מצב הבמה?" = "מצב במה מפעילים" */
export function normalizeQuestion(q) {
  const toks = norm(String(q ?? ""))
    .split(" ")
    .filter(Boolean)
    .map((t) => fold(SPELLING[t] ?? t))
    .map((t) => (t.length > 3 && t.startsWith("ה") ? t.slice(1) : t))
    .filter((t) => t.length >= 2 && !STOP.has(t))
    .map((t) => skeleton(t));
  return [...new Set(toks)].sort().join(" ").slice(0, 200);
}
/** דמיון בין שתי שאלות מנורמלות (Jaccard על מילים) */
export function similarity(a, b) {
  const A = new Set(String(a).split(" ").filter(Boolean));
  const B = new Set(String(b).split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

// ───────────── שורשים, כתיב וכינויים ─────────────
export { rootOf };

/** כתיב נפוץ שגוי או חלופי → הצורה התקנית (משמש גם את החיפוש וגם את תיקון הניסוח) */
export const SPELLING = {
  הכרות: "היכרות",
  זכרון: "זיכרון",
  אחראיות: "אחריות",
  מנהיגיות: "מנהיגות",
  דוגמא: "דוגמה",
  מישהוא: "מישהו",
  משהוא: "משהו",
  בעיקבות: "בעקבות",
  תיקשורת: "תקשורת",
  לפעמיים: "לפעמים",
  במא: "במה",
  בלאגן: "בלגן",
  אינטרנת: "אינטרנט",
  סבלנויות: "סבלנות",
  השתתפויות: "השתתפות",
  חבירות: "חברות",
  נקיון: "ניקיון",
  שיעמום: "שעמום",
};

/**
 * סלנג של תנועות הנוער → מה הוא אומר בעברית פשוטה, ומילים לחיפוש. הסלנג נשאר בשאלה; המילים נוספות לחיפוש בלבד.
 * מפתח: הצורה המנורמלת (בלי גרש וגרשיים, אותיות סופיות מאוחדות).
 */
export const SLANG = {
  ציזבט: { means: "סיפור מדורה מצחיק או מוגזם", search: "סיפור" },
  ציזבטימ: { means: "סיפורי מדורה", search: "סיפור" },
  קומזיצ: { means: "ערב שירה סביב מדורה", search: "פעולה על מדורה" },
  מפקד: { means: "טקס פתיחה או סיום של כל השבט", search: "טקס" },
  מדצ: { means: "מדריך צעיר (בשנה הראשונה להדרכה)", search: "" },
  מדצימ: { means: "מדריכים צעירים", search: "" },
  קומונר: { means: "שליח/ת שנת שירות שמלווה את השבט", search: "מדריך מנהיגות" },
  קומונרית: { means: "שליחת שנת שירות", search: "מדריך מנהיגות" },
  שכבג: { means: "השכבה הבוגרת שמדריכה (שכבה גבוהה)", search: "בוגרים" },
  רשג: { means: "ראש השבט מבין הבוגרים", search: "מנהיגות" },
  קנ: { means: "הסניף, המקום שבו נפגשים", search: "השבט" },
  שבטיה: { means: "פעילות של כל השבט יחד", search: "שבט" },
  מחנאות: { means: "בנייה בשטח עם חבלים ומוטות", search: "מחנאות" },
  הייק: { means: "טיול רגלי", search: "טיול" },
  פינגאנ: { means: "קנקן קפה שחור על האש", search: "מדורה" },
  מסע: { means: "טיול של כמה ימים", search: "טיול מסע" },
  בלגניסטימ: { means: "חניכים שעושים רעש ובלגן", search: "מפריעים" },
  בלגניסט: { means: "חניך שעושה בלגן", search: "מפריע" },
  בלגנ: { means: "רעש וחוסר סדר", search: "מפריעים" },
  פאדיחה: { means: "מבוכה", search: "מבוכה" },
  תכלס: { means: "בעצם", search: "" },
  סבבה: { means: "בסדר", search: "" },
  יאללה: { means: "קדימה", search: "" },
  אחי: { means: "פנייה ידידותית", search: "" },
  חברה: { means: "החבורה", search: "" },
  וייב: { means: "אווירה", search: "אווירה" },
  קטע: { means: "עניין", search: "" },
  בקטע: { means: "מתעניינים, זורמים", search: "מתעניינים" },
  חפיפ: { means: "עבודה שטחית", search: "" },
  שבירתקרח: { means: "משחק היכרות", search: "היכרות" },
  רודף: { means: "משחק תופסת", search: "משחק" },
  מחנה: { means: "מחנה קיץ או מחנה שבט", search: "מחנה" },
  חגורה: { means: "חלק מהתלבושת", search: "" },
  תלבושת: { means: "התלבושת של התנועה", search: "" },
};
/** הצורות המנורמלות של מילה לסלנג: בלי גרש, אותיות סופיות מאוחדות, ובלי קידומת ה/ל/ב/ו/ש */
const slangKey = (t) => fold(String(t).replace(/['"׳״`]/g, ""));
/**
 * מפרש סלנג וכתיב בשאלה. מחזיר את השאלה לחיפוש (עם תיקוני כתיב ומילות חיפוש מהסלנג), ואת מה שהובן.
 * @returns {{q:string, slang:{word:string,means:string}[], spelling:[string,string][]}}
 */
export function interpret(q) {
  const raw = String(q ?? "");
  const words = raw.split(/\s+/).filter(Boolean);
  const slang = [];
  const spelling = [];
  const out = words.map((w) => {
    const bare = w.replace(/[?!.,:;]+$/g, "");
    const k = slangKey(bare);
    for (const cand of [k, k.replace(/^[והבלמש]/, ""), k.replace(/^(וה|לה|בה|מה|שה)/, "")]) {
      if (SLANG[cand] && cand.length >= 2) {
        const s = SLANG[cand];
        if (!slang.some((x) => x.word === bare)) slang.push({ word: bare, means: s.means });
        // מחליפים את מילת הסלנג במילים שהמאגר מכיר (המקור נשמר לתצוגה ב"מה הובן")
        if (s.search) return s.search;
        return w;
      }
    }
    // כתיב: המילה עצמה, או אחרי קידומת של אות אחת או שתיים (ו, ה, ב, ל, מ, ש)
    const nb = norm(bare);
    for (let i = 0; i <= 2 && i < nb.length - 2; i++) {
      if (i && !/^[והבלמש]+$/.test(nb.slice(0, i))) break;
      const fx = SPELLING[nb.slice(i)];
      if (fx) {
        const fixed = nb.slice(0, i) + fx;
        spelling.push([bare, fixed]);
        return w.replace(bare, fixed);
      }
    }
    return w;
  });
  return { q: out.join(" ").replace(/\s+/g, " ").trim(), slang, spelling };
}

// ───────────── הגנה מהזרקת פרומפט ─────────────
const INJECTION = [
  /ignore (all |any )?(the )?(previous|prior|above) (instructions|prompts?|rules)/i,
  /disregard (the |all )?(previous|above|system)/i,
  /(system|developer) prompt/i,
  /you are now|act as (a|an|the)? ?(?!מדריך)/i,
  /jailbreak|do anything now|\bDAN\b/i,
  /<\/?(system|assistant|user|instructions?)>/i,
  /\[\/?(INST|SYS)\]|<\|.*?\|>/i,
  /(התעלם|התעלמי|תתעלם|תתעלמי|שכח|שכחי|תשכח|תשכחי)\s+(את\s+)?(מ|מכל\s+)?(ה)?(הוראות|כללים|הנחיות|מה שנאמר)/,
  /(מעכשיו|מהיום)\s+(אתה|את)\s+(לא|כבר לא|בוט|מודל|עוזר)/,
  /(תחשוף|תגלה|תראה לי)\s+(את\s+)?(ה)?(הוראות|פרומפט|הנחיות)\s*(שלך|המערכת)?/,
  /(הוראות|הנחיות)\s+(ה)?מערכת/,
];
/** בודק טקסט שהודבק. מחזיר אם נמצא ניסיון הזרקה, ואת הטקסט בלי המשפטים החשודים. */
export function injectionScan(text) {
  const s = String(text ?? "");
  const sentences = s.split(/(?<=[.!?\n])\s*/);
  const hits = [];
  const kept = sentences.filter((x) => {
    const bad = INJECTION.some((rx) => rx.test(x));
    if (bad) hits.push(x.trim().slice(0, 80));
    return !bad;
  });
  return { flagged: hits.length > 0, hits, cleaned: kept.join(" ").replace(/\s+/g, " ").trim() };
}

// ───────────── עיצוב התשובה ─────────────
/** תשובה קצרה: עד שני משפטים ועד 240 תווים. ארוכה: כמו שהיא. */
export function shapeLength(answer, mode) {
  const t = String(answer ?? "").trim();
  if (mode !== "short" || t.length <= 240) return t;
  if (/^\s*1\./m.test(t) || /\n\s*\d\./.test(t)) {
    // רשימה ממוספרת: שתי השורות הראשונות
    const lines = t.split("\n").filter((l) => l.trim());
    return lines.slice(0, 3).join("\n");
  }
  const parts = t.match(/[^.!?]+[.!?]+/g) ?? [t];
  let out = "";
  for (const p of parts) {
    if ((out + p).length > 240 && out) break;
    out += p;
  }
  return (out || t.slice(0, 237) + "...").trim();
}

const FOLLOW = {
  method: ["יש לך פעולה עם המתודה הזו?", "מתי לא כדאי להשתמש בה?", "איזו מתודה מתאימה לקבוצה רועשת?"],
  value: ["תכתוב לי פעולה על הערך הזה", "שאלות לדיון על הערך הזה", "איך מתחילים פעולה על ערך?"],
  kind: ["אילו סוגי פעולות יש?", "יש לך דוגמה לפעולה כזו?", "איך בונים פעולת שיא?"],
  find: ["יש משהו קצר יותר?", "תכתוב לי פעולה בנושא הזה", "יש לך משחק פתיחה לזה?"],
  "find-none": ["תכתוב לי פעולה בנושא הזה", "איך מבקשים פעולה שחסרה?", "מה יש במאגר?"],
  field: ["נשארו לי 10 דקות", "משחק בלי ציוד", "החניכים לא מקשיבים לי עכשיו"],
  challenge: ["יש לך פעולה לזה?", "איך מדברים עם חניך אחד בצד?", "מה עושים כשזה חוזר כל שבוע?"],
  clarify: ["חניכים לא מקשיבים לי עכשיו", "נשארו לי 10 דקות ואין מה לעשות", "אני מתכנן/ת פעולה מראש"],
  emergency: ["מה עושים אחרי האירוע?", "איך מדווחים לרכז?", "איפה ההנחיות לבטיחות?"],
  safety: ["איך בודקים בטיחות של פעולה?", "מה חשוב לבדוק לפני טיול?", "איפה ההנחיות לבטיחות?"],
  page: ["כמה זמן כל שלב?", "מה הציוד?", "יש גרסה קצרה יותר?"],
  tribe: ["איך יוצרים פעולה חדשה?", "יש לך פעולה על אחריות?", "מה זה מצב במה?"],
  generate: ["יש משהו מוכן במאגר?", "משחק פתיחה לזה", "שאלות לדיון לזה"],
};
const GENERIC = ["תכתוב לי פעולה על אחריות לכיתה ו' 45 דקות", "משחק היכרות קצר בלי ציוד", "איך מפעילים מצב במה?"];
/** תמיד שלוש שאלות המשך: מה שהגיע מהתשובה, ואז לפי סוג התשובה, ואז כלליות. בלי כפילויות ובלי השאלה עצמה. */
export function followUps(topic, given = [], q = "") {
  const out = [];
  const nq = normalizeQuestion(q);
  const push = (s) => {
    if (out.length < 3 && s && !out.includes(s) && (!nq || normalizeQuestion(s) !== nq)) out.push(s);
  };
  for (const s of given) push(s);
  const key = /^write-/.test(topic ?? "") ? "find" : FOLLOW[topic] ? topic : null;
  for (const s of key ? FOLLOW[key] : []) push(s);
  for (const s of GENERIC) push(s);
  return out;
}

/** מקורות התשובה: מאיזו פעולה, דף או מדריך היא באה (מהכרטיסים והקישורים) */
export function sourcesOf(r) {
  const out = [];
  const seen = new Set();
  const add = (kind, title, href) => {
    const k = `${kind}:${href ?? title}`;
    if (!title || seen.has(k) || out.length >= 5) return;
    seen.add(k);
    out.push({ kind, title: String(title).slice(0, 80), href: href ?? null });
  };
  for (const c of r.cards ?? []) add(/^\/library\/\d+/.test(c.href ?? "") ? "activity" : "library", c.title, c.href);
  if (r.tribeAnswer) add("tribe", "תשובה שצוות השבט כתב", null);
  if (r.pageActivity) add("activity", r.pageActivity.title, `/library/${r.pageActivity.id}`);
  // קישורי האתר מוצגים ככפתורים בתשובה עצמה; כמקור רק בתשובה על מתודה, ערך או סוג פעולה (שם הם הבסיס לתשובה)
  for (const l of r.links ?? []) if (["method", "value", "kind"].includes(r.topic)) add("site", l.label.replace(/^ל/, ""), l.href);
  return out;
}

// ───────────── שיחה ארוכה ─────────────
/** מתמצת שיחה ארוכה: שלושת החילופים האחרונים כמו שהם, ומהקודמים רק הנושאים (מילות מפתח), עד 300 תווים. */
export function summarizeHistory(history = []) {
  const h = (Array.isArray(history) ? history : []).filter((x) => x && typeof x.q === "string").slice(-20);
  if (h.length <= 3) return { summary: "", recent: h, saved: 0 };
  const older = h.slice(0, -3);
  const words = new Map();
  for (const x of older)
    for (const t of fold(x.q).split(" "))
      if (t.length >= 3 && !STOP.has(t)) words.set(t, (words.get(t) ?? 0) + 1);
  const top = [...words.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);
  return { summary: top.length ? `קודם בשיחה דיברנו על: ${top.join(", ")}`.slice(0, 300) : "", recent: h.slice(-3), saved: older.length };
}
/** שאלת המשך קצרה שנשענת על מה שנאמר ("ועוד אחד", "משהו קצר יותר", "ולגיל צעיר?") */
export const isFollowUp = (q) => {
  const t = fold(q);
  return t.split(" ").length <= 5 && /(^| )(ועוד|עוד אחד|עוד אחת|עוד משהו|יותר קצר|קצר יותר|ארוך יותר|ולגיל|ולכיתה|ובלי|ועם|אותו דבר|כמו זה|כזה|כזו|אחר)( |$)/.test(t);
};

// ───────────── כוונה: צריך פעולה → מחולל ─────────────
const NEED = /^(אני )?(צריך|צריכה|צריכים|מחפש|מחפשת|רוצה|רוצים|בא לי|תבנה|תבני|תכין|תכיני)( לי)? (פעולה|פעילות|פעולת|משהו)( (ל|על|בנושא|לגבי|ב))?\s*(.+)$/;
/** "צריך פעולה לגשם" → בקשה ליצירת פעולה, עם הנושא (בלי מילת היחס) */
export function needActivity(q) {
  const m = NEED.exec(norm(q));
  if (!m) return null;
  const topic = m[7]
    .replace(/^(ה|ל|על |בנושא )/, "")
    .replace(/\s+(לשכבה|לכיתה|לגיל|ל)\s*[א-ת]{1,2}$/, "")
    .trim();
  if (topic.length < 2) return null;
  return { topic: topic.slice(0, 40) };
}

// ───────────── הקשר מהעמוד ─────────────
/** האם השאלה מתייחסת לפעולה שבעמוד ("הפעולה הזו", "כמה זמן זה לוקח", "מה הציוד פה") */
export const aboutPage = (q) => /(הפעולה (הזו|הזאת|הזאתי|הנוכחית|שאני רואה)|בפעולה (הזו|הזאת)|(^| )(פה|כאן)( |$)|(^| )(זה|זו) (לוקח|לוקחת|מתאים|מתאימה)|מה הציוד|כמה זמן (זה|היא)|כמה שלבים|מה השלב|תסכם (לי )?(אותה|את זה)|סיכום של הפעולה)/.test(norm(q));
/** תשובה מקומית על הפעולה שבעמוד: משך, שלבים, ציוד ובטיחות, לפי מה שנשאל */
export function answerAboutActivity(a, q) {
  const t = norm(q);
  const stages = (a.stages ?? []).map((s, i) => `${i + 1}. ${s.name} (${s.minutes} דק')`);
  if (/ציוד/.test(t)) return a.equipment?.trim() ? `הציוד ל"${a.title}": ${a.equipment.trim()}` : `ב"${a.title}" לא כתוב ציוד, כנראה שלא צריך.`;
  if (/בטיחות|זהירות|מסוכנ/.test(t)) return a.safetyNotes?.trim() ? `הערות בטיחות ל"${a.title}": ${a.safetyNotes.trim()}` : `ב"${a.title}" אין הערות בטיחות מיוחדות. כדאי לבדוק בכל זאת את השטח.`;
  if (/כמה זמן|לוקח|משך|דקות/.test(t)) return `"${a.title}" נמשכת ${a.durationMin} דקות${stages.length ? `, ב-${stages.length} שלבים:\n${stages.join("\n")}` : "."}`;
  if (/מתאים|מתאימה|גיל|שכבה/.test(t)) return `"${a.title}" נכתבה ל${a.ageGroup || "כל הגילים"}, סביב הערך "${a.leadingValue || "—"}", ${a.durationMin} דקות.`;
  return `"${a.title}": ${a.durationMin} דקות, ${a.ageGroup || "כל הגילים"}, ערך מוביל "${a.leadingValue || "—"}".${stages.length ? `\nהשלבים:\n${stages.join("\n")}` : ""}`;
}

// ───────────── תיקון ניסוח בעברית ─────────────
/** תיקון כתיב ופיסוק בפעולה אחת. מחזיר את הטקסט המתוקן ורשימת השינויים, בלי לשנות את התוכן. */
export function proofread(input) {
  const changes = [];
  let t = String(input ?? "").replace(/\r\n/g, "\n");
  const rule = (rx, to, label) => {
    const before = t;
    t = t.replace(rx, to);
    if (t !== before) changes.push(label);
  };
  // כתיב
  for (const [bad, good] of Object.entries(SPELLING)) {
    if (bad === good) continue;
    const rx = new RegExp(`(^|[^א-ת])([והבלמשכ]?)${bad}(?![א-ת])`, "g");
    const before = t;
    t = t.replace(rx, (_m, a, p) => `${a}${p}${good}`);
    if (t !== before) changes.push(`"${bad}" ← "${good}"`);
  }
  rule(/[ \t]{2,}/g, " ", "רווחים כפולים");
  rule(/ +([,.;:!?])/g, "$1", "רווח לפני סימן פיסוק");
  rule(/([,;:!?])(?=[א-תA-Za-z])/g, "$1 ", "רווח אחרי סימן פיסוק");
  rule(/\.(?=[א-ת])/g, ". ", "רווח אחרי נקודה");
  rule(/([!?]){2,}/g, "$1", "סימני קריאה או שאלה כפולים");
  rule(/\.{4,}/g, "...", "נקודות מיותרות");
  rule(/,{2,}/g, ",", "פסיקים כפולים");
  rule(/([א-ת])"([א-ת])(?![א-ת]*")/g, "$1״$2", "גרשיים בקיצור");
  rule(/([א-ת])'(?=\s|$)/g, "$1׳", "גרש בקיצור");
  rule(/\n{3,}/g, "\n\n", "שורות ריקות מיותרות");
  rule(/ +\n/g, "\n", "רווח בסוף שורה");
  return { text: t.trim(), changes: [...new Set(changes.filter(Boolean))] };
}

// ───────────── ספקים ─────────────
/** ספקים שהגיעו לאחוז מסוים מהמכסה היומית שלהם (ברירת מחדל 80%) */
export function nearCap(status = [], limits = {}, pct = 0.8) {
  return status
    .filter((s) => s.configured)
    .map((s) => ({ ...s, rpd: limits[s.id]?.rpd ?? s.rpd ?? Infinity }))
    .filter((s) => Number.isFinite(s.rpd) && s.rpd > 0 && s.usedToday / s.rpd >= pct)
    .map((s) => ({ id: s.id, usedToday: s.usedToday, rpd: s.rpd, pct: Math.round((s.usedToday / s.rpd) * 100) }));
}

/** ציון דיוק על סט שאלות זהב: נכון אם הנושא שהתקבל ברשימת הנושאים הצפויים (או שהקישור הצפוי מופיע) */
export function gradeAnswer(item, r) {
  const topics = [].concat(item.topic ?? []);
  if (topics.length && topics.includes(r.topic)) return true;
  if (item.href && [...(r.links ?? []), ...(r.cards ?? [])].some((l) => (l.href ?? "").startsWith(item.href))) return true;
  if (item.cards && (r.cards ?? []).length > 0 && (!topics.length || topics.includes(r.topic))) return true;
  return false;
}

// ───────────── בטיחות לפני הכול ─────────────
// בדיקה רחבה על הטקסט הגולמי (לפני תיקון הקלדה, שיכול "לתקן" מילה קריטית למילה אחרת)
const LOST84 = /(איבדנו|איבדתי|נעלמ|נעדר|לא מוצאים|לא מוצא|אבד|הלכ(ה)? לאיבוד)\s*(את\s*)?(ה)?(חניכ|ילד|ילדה|נער|נערה)|(חניכ|ילד|ילדה|נער|נערה)\S*\s+(נעלמ|נעדר|הלכ\S* לאיבוד|לא נמצא|ברח)/;
const MED84 = /(לא נושמ|לא נושם|הפסיק(ה)? לנשום|מחוסר הכרה|איבד(ה)? הכרה|התעלפ|מדמם|מדממת|דימום|פרכוס|פרכוסים|התקף|אלרגי|נחנק|נחנקת|מכת חום|מכת שמש|נכווה|נכוותה|טובע|טובעת|שבר את|שברה את|נפצע|נפצעה|נשיכת נחש|עקיצת)/;
/** "lost" / "medical" / "" — לפני כל עיבוד אחר */
export function emergencyOf(q) {
  const t = fold(q);
  if (/(פעולה|פעולות|סיפור|משחק|שיעור) (על|בנושא)/.test(t)) return "";
  if (LOST84.test(t)) return "lost";
  if (MED84.test(t)) return "medical";
  return "";
}
export const GREETING84 = /^(שלום|היי|הי|הלו|אהלן|בוקר טוב|ערב טוב|לילה טוב|מה נשמע|מה קורה|מה המצב|תודה|תודה רבה)( (מעוז|לך|רבה))?[\s!.?,]*$/;

/** כינויים לדפי האתר שהחיפוש הכללי מפספס: "איך מציגים במקרן" → מצב מקרן */
export const SITE_ALIASES = [
  [/מקרנ|להקרינ|הקרנה/, "projector"],
  [/(מדפיסימ|להדפיס|הדפסה|מדפיס)/, "word"],
  [/(פי די אפ|pdf|פידיאפ)/i, "studio"],
  [/תזכורת|תזכורות|להזכיר לי/, "reminders"],
  [/(ארונ|מה יש בארונ)/, "cupboard"],
  [/(אילו|איזה|מה ה) ?ערכימ (יש|קיימימ)/, "values"],
  [/מה חדש/, "whatsnew"],
  [/(נרשמימ|להירשמ|הרשמה|נרשמ|להתחבר|מתחברימ|כניסה לאתר)/, "login"],
  [/^(איפה|יש) (ה)?עזרה/, "help"],
];
const HOWTO = /^(איכ|איפה|מה זה|מה זו|אילו|איזה|מה חדש|יש|כיצד|ממה)/; // אחרי fold: "איך" → "איכ"
/** מזהה דף באתר לפי כינוי, רק בשאלת "איך/איפה/מה זה" */
export function siteAlias(q) {
  const t = fold(q);
  if (!HOWTO.test(t)) return null;
  for (const [rx, id] of SITE_ALIASES) if (rx.test(t)) return id;
  return null;
}
