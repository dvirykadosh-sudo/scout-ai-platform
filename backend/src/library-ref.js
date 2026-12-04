// שלב 131: כשנושא הפעולה זהה (או כמעט) לשם של פעולה מוכנה במאגר, המודל מקבל את החלקים שלה כבסיס, כדי שדוגמאות טובות
// (למשל "טיסה ליפן": דרכונים, שלושת הקופים, כיסאות מוזיקליים, ציור יפני) לא ילכו לאיבוד כשה-AI כותב מאפס.
import { rowToActivity } from "./activities.js";

const norm = (s) => String(s || "").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

/** מחזיר { title, parts } של פעולת זרע שהשם שלה תואם לנושא, או null. */
export function findLibraryReference(db, topic) {
  const t = norm(topic);
  if (t.length < 4) return null;
  const rows = db.prepare("SELECT * FROM activities WHERE is_seed = 1 AND status = 'PUBLISHED'").all();
  let best = null;
  for (const r of rows) {
    const name = norm(r.title);
    if (!name) continue;
    const exact = name === t;
    const contains = name.length >= 4 && (t.includes(name) || name.includes(t)) && Math.min(name.length, t.length) / Math.max(name.length, t.length) >= 0.5;
    if (!exact && !contains) continue;
    const score = exact ? 2 : 1;
    if (!best || score > best.score) best = { score, row: r };
  }
  if (!best) return null;
  const a = rowToActivity(best.row);
  const parts = a.stages
    .map((s) => `${s.name} (${s.minutes} דק'): ${String(s.content).replace(/\s+/g, " ").slice(0, 700)}`)
    .join("\n")
    .slice(0, 3500);
  return { title: a.title, parts };
}
