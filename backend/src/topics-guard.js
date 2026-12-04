// שלב 101: עמוד נושא שלא קיים מחזיר 404 אמיתי (כמו עמוד פעולה, שלב 55).
// הרשימה חייבת להתאים ל-THEMES ב-frontend/src/lib/topics95.ts; בדיקה ב-stage101.test.js נכשלת אם הן נפרדות.
export const TOPIC_SLUGS = new Set(["rainy", "no-equipment", "short", "journeys", "energetic", ...Array.from({ length: 10 }, (_, i) => `grade-${i + 3}`)]);
const RE = /^\/topics\/([^/?#]+)\/?(?:[?#].*)?$/;

/** true רק לכתובת /topics/<slug> עם slug שאינו קיים (לא נוגע ב-/topics עצמו) */
export function isUnknownTopicUrl(url) {
  const m = RE.exec(String(url || ""));
  if (!m) return false;
  let slug = m[1];
  try { slug = decodeURIComponent(slug); } catch { return true; }
  return !TOPIC_SLUGS.has(slug);
}

/** קידוד אחוזים פגום בכתובת (למשל %E0%A4%A): Next היה מחזיר 500 ונרשם כתקלת שרת */
export function hasBadEncoding(url) {
  try { decodeURIComponent(String(url || "").split("?")[0]); return false; } catch { return true; }
}
