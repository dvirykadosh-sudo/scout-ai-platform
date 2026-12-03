// שלב 83 (ליבה): קהילה ושיתוף בין מדריכים. כללים טהורים בלי מסד.
// עקרון: הקהילה היא של מדריכים, לא של ילדים. אין דירוג, ניקוד או השוואה שנוגעים בחניכים, ופרסום עובר סריקת פרטיות.

/** כינוי ציבורי: 3–24 תווים, אותיות עבריות או לטיניות, ספרות, קו תחתון ונקודה. לא טלפון ולא מייל. */
export const NICK_RE = /^[A-Za-z0-9_.א-ת]{3,24}$/;
const RESERVED = ["admin", "אדמין", "מנהל", "מעוז", "maoz", "system", "מערכת", "support", "תמיכה"];
export function checkNick(raw) {
  const nick = String(raw ?? "").trim();
  if (!NICK_RE.test(nick)) return { error: "כינוי של 3 עד 24 תווים: אותיות, ספרות, נקודה או קו תחתון, בלי רווחים" };
  if (/^\d{7,}$/.test(nick.replace(/[._]/g, ""))) return { error: "כינוי לא יכול להיות מספר טלפון" };
  if (RESERVED.some((r) => nick.toLowerCase() === r || nick.toLowerCase().startsWith(`${r}.`))) return { error: "הכינוי שמור למערכת" };
  return { nick };
}

/** תגובה: 2–600 תווים, בלי קישורים ובלי פרטי קשר (אלה נבדקים גם בסריקת הפרטיות) */
export function cleanComment(raw) {
  const t = String(raw ?? "").replace(/[\u0000-\u0008\u000b-\u001f‪-‮⁦-⁩]/g, " ").replace(/[ \t]+/g, " ").trim();
  if (t.length < 2) return { error: "התגובה קצרה מדי" };
  if (t.length > 600) return { error: "עד 600 תווים" };
  if (/(https?:\/\/|www\.|chat\.whatsapp)/i.test(t)) return { error: "בלי קישורים בתגובות" };
  return { text: t };
}
export const AUTO_HIDE_REPORTS = 3;
export const REPORT_REASONS = { spam: "ספאם או פרסומת", rude: "פוגעני", privacy: "פרטים אישיים של ילדים", wrong: "מידע שגוי או מסוכן", other: "אחר" };

/** תוכן רגיש: נושאים שמחייבים תגית לפני פרסום, כדי שמדריך אחר יידע להתכונן. */
export const SENSITIVE = {
  loss: { label: "אובדן ושכול", re: /(מוות|נפטר|נפטרה|שכול|אבל|הלוויה|אזכרה|יום הזיכרון|נופלים|נרצח)/ },
  bullying: { label: "בריונות והחרמה", re: /(בריונות|חרם|החרמה|הצקה|לעג|השפלה)/ },
  body: { label: "גוף ודימוי עצמי", re: /(משקל|דיאטה|דימוי גוף|מראה חיצוני|שומן)/ },
  conflict: { label: "מלחמה וביטחון", re: /(מלחמה|פיגוע|טיל|אזעקה|חטוף|חטופים|מקלט|טרור)/ },
  family: { label: "משפחה ופרידה", re: /(גירושין|גירושים|פרידה של ההורים|אומנה|יתום|יתומה)/ },
};
export function detectSensitive(a) {
  const text = [a.title, a.leadingValue, a.conclusionNote, a.safetyNotes, ...(a.stages ?? []).map((s) => `${s.name} ${s.content}`), ...(a.tags ?? [])].join(" ");
  return Object.entries(SENSITIVE)
    .filter(([, v]) => v.re.test(text))
    .map(([k]) => k);
}

/** ניקוד תרומה עדין: רק למדריך עצמו, ברמות ולא בטבלה. אין ניקוד שקשור לחניכים. */
export const LEVELS = [
  [0, "מתחילים לשתף"],
  [10, "משתפים"],
  [30, "תורמים לקהילה"],
  [80, "עמוד תווך"],
];
export function contribution({ posts = 0, comments = 0, forks = 0, saves = 0, requestsDone = 0 }) {
  const points = posts * 5 + Math.min(comments, 50) + forks * 3 + saves * 2 + requestsDone * 8;
  let level = LEVELS[0][1];
  let next = null;
  for (let i = 0; i < LEVELS.length; i++) {
    if (points >= LEVELS[i][0]) level = LEVELS[i][1];
    else {
      next = { at: LEVELS[i][0], label: LEVELS[i][1] };
      break;
    }
  }
  return { points, level, next };
}

/**
 * פעולת השבוע: ציון לפי פעילות קהילה בשבוע האחרון (שמירות, תגובות, העתקות, תגובות רגשיות, דירוג מאומת).
 * נבחרת רק פעולה עם ציון 3 לפחות, כדי שבקהילה שקטה לא תיבחר פעולה "אקראית".
 */
export function weekScore(s) {
  return (s.saves ?? 0) * 3 + (s.forks ?? 0) * 4 + (s.comments ?? 0) * 2 + (s.reactions ?? 0) + (s.ratingN >= 2 ? Math.max(0, (s.ratingAvg ?? 0) - 3) * 2 : 0);
}
export function pickOfWeek(candidates) {
  const scored = candidates.map((c) => ({ ...c, score: weekScore(c) })).filter((c) => c.score >= 3);
  scored.sort((a, b) => b.score - a.score || b.id - a.id);
  return scored[0] ?? null;
}

/**
 * "הוצע לך": מה שמתאים למה שהמדריך הריץ ודירג. ציון לפי ערכים ומתודות משותפים, עם משקל לדירוג שלו.
 * history: [{value, methods[], score (1–5 או null)}]; candidates: [{id, value, methods[], ageGroup}]
 */
export function recommend(history, candidates, { exclude = new Set(), n = 6 } = {}) {
  if (!history.length) return [];
  const wv = new Map();
  const wm = new Map();
  for (const h of history) {
    const w = h.score ? (h.score - 2) / 3 : 0.4; // דירוג 5 = 1, דירוג 2 = 0, בלי דירוג = 0.4
    if (w <= 0) continue;
    if (h.value) wv.set(h.value, (wv.get(h.value) ?? 0) + w);
    for (const m of h.methods ?? []) wm.set(m, (wm.get(m) ?? 0) + w);
  }
  return candidates
    .filter((c) => !exclude.has(c.id))
    .map((c) => {
      const v = wv.get(c.value) ?? 0;
      const m = (c.methods ?? []).reduce((s, x) => s + (wm.get(x) ?? 0), 0);
      const why = [];
      if (v) why.push(`הערך "${c.value}"`);
      const ms = (c.methods ?? []).filter((x) => wm.has(x)).slice(0, 2);
      if (ms.length) why.push(`מתודות שעבדו לך: ${ms.join(", ")}`);
      return { ...c, score: v * 2 + m, why: why.length ? `כי אהבת ${why.join(" ו")}` : "" };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || b.id - a.id)
    .slice(0, n);
}

/** חבילת שיתוף בין שבטים: רק שדות התוכן, בלי מזהים, בעלים או סטטיסטיקה. */
export const PACKAGE_VERSION = 1;
export function toPackage(a, credit) {
  return {
    kind: "maoz-activity",
    v: PACKAGE_VERSION,
    title: a.title,
    durationMin: a.durationMin,
    ageGroup: a.ageGroup,
    groupSize: a.groupSize,
    leadingValue: a.leadingValue,
    equipment: a.equipment,
    safetyNotes: a.safetyNotes,
    conclusionNote: a.conclusionNote ?? null,
    activeScouting: !!a.activeScouting,
    energeticMode: !!a.energeticMode,
    tags: (a.tags ?? []).slice(0, 12),
    methods: a.methods ?? [],
    stages: (a.stages ?? []).map((s) => ({ name: s.name, minutes: s.minutes, content: s.content, ...(s.method ? { method: s.method } : {}) })),
    credit: { nick: credit?.nick ?? null, tribe: credit?.tribe ?? null },
  };
}
/** בדיקת חבילה שמיובאת משבט אחר. מחזיר {activity} מוכן ל-insertActivity, או {error}. */
export function fromPackage(p) {
  if (!p || typeof p !== "object" || p.kind !== "maoz-activity" || p.v !== PACKAGE_VERSION) return { error: "זה לא קובץ פעולה של מחולל הפעולות" };
  const s = (x, n) => String(x ?? "").slice(0, n);
  if (!s(p.title, 120).trim() || !Array.isArray(p.stages) || !p.stages.length || p.stages.length > 20) return { error: "בחבילה חסרים שם או שלבים" };
  const dur = Number(p.durationMin);
  if (!Number.isInteger(dur) || dur < 5 || dur > 480) return { error: "משך לא תקין" };
  const stages = p.stages.map((x) => ({ name: s(x?.name, 80) || "שלב", minutes: Math.max(1, Math.min(240, Number(x?.minutes) || 5)), content: s(x?.content, 6000), ...(x?.method ? { method: s(x.method, 40) } : {}) }));
  const credit = p.credit?.nick ? `${s(p.credit.nick, 24)}${p.credit.tribe ? ` (${s(p.credit.tribe, 40)})` : ""}` : null;
  return {
    activity: {
      title: s(p.title, 120),
      durationMin: dur,
      ageGroup: s(p.ageGroup, 40),
      groupSize: Math.max(1, Math.min(200, Number(p.groupSize) || 20)),
      leadingValue: s(p.leadingValue, 120),
      equipment: s(p.equipment, 1000),
      safetyNotes: s(p.safetyNotes, 2000),
      conclusionNote: p.conclusionNote ? s(p.conclusionNote, 2000) : null,
      activeScouting: !!p.activeScouting,
      energeticMode: !!p.energeticMode,
      tags: (Array.isArray(p.tags) ? p.tags : []).map((t) => s(t, 30)).filter(Boolean).slice(0, 12),
      methods: (Array.isArray(p.methods) ? p.methods : []).slice(0, 12).map((m) => (typeof m === "string" ? s(m, 40) : { name: s(m?.name, 40), minutes: Number(m?.minutes) || 0 })),
      stages,
      author: credit,
    },
    credit,
  };
}

/** דירוג הוגן: ממוצע רק מדירוגים של מדריכים מחוברים (אחד לכל מדריך), בלי דירוג עצמי. */
export function fairAverage(rows) {
  if (!rows.length) return { avg: null, n: 0 };
  return { avg: Math.round((rows.reduce((s, r) => s + r.stars, 0) / rows.length) * 10) / 10, n: rows.length };
}
