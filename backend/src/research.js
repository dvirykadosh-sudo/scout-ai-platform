// שלב 115: חקירת נושא ברשת. חומר רקע מויקיפדיה בעברית וסרטוני יוטיוב, תמיד ממקור אמיתי עם קישור.
// ה-AI לא ממציא קישורים: הכתובות נבנות כאן בלבד, ממזהים שהתקבלו מהשירות עצמו.
// בלי YOUTUBE_API_KEY מוצג רק כפתור חיפוש ביוטיוב. כל כשל (רשת, מכסה, תשובה לא תקינה) מחזיר מחקר ריק ולא עוצר את יצירת הפעולה.
const TTL_MS = 24 * 60 * 60_000;
const MAX_CACHE = 200;
const cache = new Map();

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const VIDEO_ID = /^[\w-]{11}$/;

/** נושאים שלא יוצאים מהשרת: ארוכים מדי, או שנראים כמו פרטים אישיים (מייל, מספר טלפון או מזהה). */
export function researchable(topic) {
  const t = String(topic || "").trim();
  if (t.length < 2 || t.length > 80) return false;
  if (/@|https?:\/\//i.test(t)) return false;
  if ((t.match(/\d/g) || []).length >= 6) return false;
  if (t === "נושא לבחירתך" || t === "פעולת חירום") return false;
  return true;
}

export const youtubeSearchUrl = (topic) => `https://www.youtube.com/results?search_query=${encodeURIComponent(clip(topic, 80))}`;

async function getJson(fetchImpl, url, ms = 6000) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(ms), headers: { "User-Agent": "maoz-scout-activity-generator/1.0 (+https://shevet-maoz-app.onrender.com)" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** חיפוש ויקיפדיה לפעמים מחזיר ערך לא קשור (בעיקר בסלנג). דורשים מילה משמעותית משותפת, עם התעלמות מאות יחס בתחילת מילה (ל, ב, ה...). */
export function related(topic, text) {
  const hay = String(text || "");
  const words = String(topic || "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
  return words.some((w) => hay.includes(w) || (w.length > 3 && /^[הוכלבמש]/.test(w) && hay.includes(w.slice(1))));
}

async function wikipedia(fetchImpl, topic) {
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: topic,
    gsrlimit: "1",
    prop: "extracts|info",
    exintro: "1",
    explaintext: "1",
    exchars: "1200",
    inprop: "url",
    redirects: "1",
  });
  const j = await getJson(fetchImpl, `https://he.wikipedia.org/w/api.php?${q}`);
  const page = Object.values(j?.query?.pages || {})[0];
  const extract = clip(page?.extract, 1200);
  const url = String(page?.fullurl || "");
  if (!page?.title || extract.length < 60 || !/^https:\/\/he\.wikipedia\.org\//.test(url)) return null;
  if (!related(topic, `${page.title} ${extract}`)) return null;
  return { title: clip(page.title, 120), extract, url, source: "ויקיפדיה" };
}

async function youtube(fetchImpl, topic, key) {
  const q = new URLSearchParams({ part: "snippet", type: "video", maxResults: "3", safeSearch: "strict", relevanceLanguage: "he", regionCode: "IL", videoEmbeddable: "true", q: topic, key });
  const j = await getJson(fetchImpl, `https://www.googleapis.com/youtube/v3/search?${q}`);
  return (j?.items || [])
    .map((it) => ({ id: it?.id?.videoId, title: clip(it?.snippet?.title, 120), channel: clip(it?.snippet?.channelTitle, 60) }))
    .filter((v) => VIDEO_ID.test(String(v.id || "")) && v.title)
    .slice(0, 3)
    .map((v) => ({ title: v.title, channel: v.channel, url: `https://www.youtube.com/watch?v=${v.id}` }));
}

/**
 * מחזיר {summary, videos, searchUrl}. summary ו-videos יכולים להיות ריקים. אם הנושא לא ניתן לחקירה מחזיר null.
 * fetchImpl ו-env ניתנים להחלפה לבדיקות.
 */
export async function researchTopic(topic, { fetchImpl = fetch, env = process.env, now = Date.now } = {}) {
  if (env.RESEARCH === "0" || !researchable(topic)) return null;
  if (env === process.env && env.NODE_ENV === "test") return null; // בבדיקות אוטומטיות לא יוצאים לרשת, אלא אם הוזרקו env ו-fetch
  const t = clip(topic, 80);
  const hit = cache.get(t);
  if (hit && now() - hit.at < TTL_MS) return hit.value;
  const key = env.YOUTUBE_API_KEY || "";
  const [wiki, vids] = await Promise.all([
    wikipedia(fetchImpl, t).catch((e) => (console.warn(`[מחקר] ויקיפדיה נכשלה: ${e.message}`), null)),
    key ? youtube(fetchImpl, t, key).catch((e) => (console.warn(`[מחקר] יוטיוב נכשל: ${String(e.message).replace(key, "[key]")}`), [])) : Promise.resolve([]),
  ]);
  const value = { topic: t, summary: wiki, videos: vids, searchUrl: youtubeSearchUrl(t) };
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(t, { at: now(), value });
  return value;
}

export const clearResearchCache = () => cache.clear();
