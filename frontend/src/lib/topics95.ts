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
  ...GRADES.map((g, i) => ({ slug: `grade-${i + 3}`, title: `פעולות לכיתה ${g}`, h1: `פעולות לכיתה ${g}`, description: `פעולות לצופים בכיתה ${g}: מאגר פעולות מוכנות עם שלבים, ציוד וערך מוביל, מתאימות לגיל.`, intro: `פעולות שנכתבו או נבחרו לבני ובנות כיתה ${g}.`, match: (a: Activity) => a.ageGroup.startsWith(`כיתה ${g} `) })),
];
void gradeKey;
export const topicBySlug = (s: string) => THEMES.find((t) => t.slug === s);

let cache: { at: number; items: Activity[] } | null = null;
let inflight: Promise<Activity[]> | null = null;
const PAGE_SIZE = 50;
/** עד 1,000 פעולות. עד שלב 145 המגבלה הייתה 300, ובמאגר גדול הפעולות הישנות ביותר נשרו מעמודי הנושא בלי שום סימן. */
const MAX_PAGES = 20;

async function fetchPublished(): Promise<{ items: Activity[]; complete: boolean }> {
  const url = (page: number) => `/api/activities?pageSize=${PAGE_SIZE}&page=${page}&sort=new`;
  const first = await internalGet<{ items: Activity[]; total: number }>(url(1));
  if (!first.data?.items.length) return { items: [], complete: false };
  const pages = Math.min(MAX_PAGES, Math.ceil(first.data.total / PAGE_SIZE));
  // שאר העמודים במקביל: הסכום ידוע כבר אחרי הראשון
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => internalGet<{ items: Activity[] }>(url(i + 2))));
  const seen = new Set<number>();
  const items: Activity[] = [];
  for (const a of [...first.data.items, ...rest.flatMap((r) => r.data?.items ?? [])]) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    items.push(a);
  }
  // עמוד שנכשל (למשל פסק זמן בזמן שהשרת עמוס) משאיר רשימה חלקית: מציגים אותה הפעם, אבל לא שומרים אותה במטמון
  return { items, complete: rest.every((r) => r.data) };
}

/**
 * כל הפעולות שפורסמו (עד 1,000), עם מטמון של 10 דקות.
 * שלב 146: קריאות שמגיעות יחד חולקות טעינה אחת. עמוד "נושאים" ביקש את הרשימה לכל אחד מ-13 הנושאים בבת אחת, והמטמון עוד היה ריק,
 * ולכן כל נושא טען לבד את כל הפעולות: כ-90 קריאות ועוד 4 שניות עבודה בשרת (נמדד על 530 פעולות), בכל פעם שהמטמון פג.
 */
export function loadPublished(): Promise<Activity[]> {
  if (cache && Date.now() - cache.at < 10 * 60_000) return Promise.resolve(cache.items);
  inflight ??= fetchPublished()
    .then(({ items, complete }) => {
      // רשימה ריקה (השרת עוד עולה) או חלקית לא נשמרת, כדי לא "לנעול" עמודים חסרים ל-10 דקות
      if (items.length && complete) cache = { at: Date.now(), items };
      return items;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
export async function topicItems(t: Topic): Promise<Activity[]> {
  return (await loadPublished()).filter((a) => a.status === "PUBLISHED" && t.match(a));
}
