// שלב 95: עמודי נחיתה לפי נושא. הרשימה נבנית מפעולות שפורסמו, ולכן אין בהם תוכן שלא קיים.
// עמוד עם פחות מ-MIN_ITEMS פעולות לא מאונדקס ולא נכנס למפת האתר (תוכן דליל פוגע יותר משהוא עוזר).
import { GRADES } from "./constants";
import { internalGet } from "./seo";
import type { Activity } from "./types";

export const MIN_ITEMS = 3;
export type Topic = { slug: string; title: string; h1: string; description: string; intro: string; match: (a: Activity) => boolean };

const text = (a: Activity) => [a.title, a.equipment, ...(a.stages || []).map((s) => `${s.name} ${s.content}`)].join(" ");
const noEquip = (e: string) => !e.trim() || /^(אין|ללא|בלי|לא צריך|לא נדרש)/.test(e.trim());
const gradeKey = (g: string) => `grade-${GRADES.indexOf(g as (typeof GRADES)[number]) + 3}`;

export const THEMES: Topic[] = [
  { slug: "rainy", title: "פעולות לגשם ולמקום מקורה", h1: "פעולות לגשם ולמקום מקורה", description: "פעולות לצופים שמתאימות לחדר, למקלט או ליום גשום: בלי ריצה בחוץ, עם הוראות שלב אחרי שלב.", intro: "יום גשום, חדר קטן, או סתם בלי חצר? אלה הפעולות במאגר שמתנהלות בפנים.", match: (a) => /בחדר|בפנים|מקורה|בבניין|במקלט|בישיבה/.test(text(a)) && !a.energeticMode },
  { slug: "no-equipment", title: "פעולות בלי ציוד", h1: "פעולות בלי ציוד", description: "פעולות לצופים שלא דורשות שום הכנה או ציוד: מתאימות לרגע האחרון, לטיול ולמפגש ספונטני.", intro: "מגיעים בלי תיק ובלי הכנה. הפעולות כאן לא מבקשות כלום חוץ מהקבוצה.", match: (a) => noEquip(a.equipment) },
  { slug: "short", title: "פעולות קצרות (עד 20 דקות)", h1: "פעולות קצרות, עד 20 דקות", description: "פעולות קצרות לצופים: רבע שעה עד 20 דקות, לפתיחת מפגש, לסיום או לחור בלוח הזמנים.", intro: "יש רבע שעה פנויה? אלה הפעולות הקצרות במאגר.", match: (a) => a.durationMin <= 20 },
  { slug: "journeys", title: "מסעות חווייתיים ארוכים", h1: "מסעות חווייתיים: פעולות של שעה וחצי ויותר", description: "מסעות לצופים של 90 דקות ויותר עם עלילה: צוותים שאוספים מפתחות, מביאים אור למגדלור, חוקרים, חוצים גבולות ובונים חברה.", intro: "ערב שלם, שבת פעילה או פעולת שיא ארוכה? בכל מסע יש עלילה שמחברת בין התחנות, והוא בנוי מחמישה שלבים עם זמן וציוד לכל חלק.", match: (a) => a.durationMin >= 90 },
  { slug: "energetic", title: "פעולות אנרגטיות ופעילות גופנית", h1: "פעולות אנרגטיות", description: "פעולות לצופים עם תנועה ואנרגיה: משחקי ריצה, תחרויות ופעילות גופנית עם כללי בטיחות.", intro: "לקבוצה שצריכה לפרוק אנרגיה. כל פעולה כאן מסומנת כאנרגטית ויש בה הנחיות בטיחות.", match: (a) => a.energeticMode },
  ...GRADES.slice(1).map((g, i) => ({ slug: `grade-${i + 4}`, title: `פעולות לכיתה ${g}`, h1: `פעולות לכיתה ${g}`, description: `פעולות לצופים בכיתה ${g}: מאגר פעולות מוכנות עם שלבים, ציוד וערך מוביל, מתאימות לגיל.`, intro: `פעולות שנכתבו או נבחרו לבני ובנות כיתה ${g}.`, match: (a: Activity) => a.ageGroup.startsWith(`כיתה ${g} `) })),
];
void gradeKey;
export const topicBySlug = (s: string) => THEMES.find((t) => t.slug === s);

let cache: { at: number; items: Activity[] } | null = null;
/** כל הפעולות שפורסמו (עד 300), עם מטמון של 10 דקות */
export async function loadPublished(): Promise<Activity[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return cache.items;
  const items: Activity[] = [];
  for (let page = 1; page <= 6; page++) {
    const r = await internalGet<{ items: Activity[]; total: number }>(`/api/activities?pageSize=50&page=${page}&sort=new`);
    if (!r.data?.items.length) break;
    items.push(...r.data.items);
    if (page * 50 >= r.data.total) break;
  }
  if (items.length) cache = { at: Date.now(), items };
  return items;
}
export async function topicItems(t: Topic): Promise<Activity[]> {
  return (await loadPublished()).filter((a) => a.status === "PUBLISHED" && t.match(a));
}
