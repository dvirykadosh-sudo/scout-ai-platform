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

// שלב 133: חיבור בין "נושאים לפי חגים" לפעולות המוכנות שבמאגר. לכל חג קרוב מוצגות פעולות זרע שמתאימות לו.
// התאמה לפי תגית או לפי תחילת השם. חגים שהשם שלהם כולל "יום" מקבלים קידומת מפורשת, כדי שיום הזיכרון לא יתערבב עם יום השואה.
const TITLE_PREFIX = {
  "יום השואה": ["יום הזיכרון לשואה"],
  "יום הזיכרון": ["יום הזיכרון:"],
  "יום העצמאות": ["יום העצמאות"],
  "יום ירושלים": ["יום ירושלים"],
};

const safeTags = (json) => {
  try {
    const t = JSON.parse(json || "[]");
    return Array.isArray(t) ? t : [];
  } catch {
    return [];
  }
};

/** מוסיף לכל אירוע ב-topics.events שדה ready: עד `limit` פעולות מוכנות של המאגר. */
export function withReadyActivities(db, topics, limit = 5) {
  const rows = db
    .prepare("SELECT id, title, age_group AS ageGroup, duration_min AS durationMin, kind, tags_json AS tagsJson FROM activities WHERE is_seed = 1 AND status = 'PUBLISHED' ORDER BY id")
    .all()
    .map((r) => ({ ...r, tags: safeTags(r.tagsJson) }));
  const events = topics.events.map((e) => {
    const prefixes = TITLE_PREFIX[e.name] || [e.name];
    const byTitle = (r) => prefixes.some((p) => r.title.startsWith(p));
    const byTag = (r) => !TITLE_PREFIX[e.name] && r.tags.includes(e.name);
    const ready = rows
      .filter((r) => byTitle(r) || byTag(r))
      .slice(0, limit)
      .map(({ id, title, ageGroup, durationMin, kind }) => ({ id, title, ageGroup, durationMin, kind }));
    return { ...e, ready };
  });
  return { ...topics, events };
}

