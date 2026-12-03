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

/** מסיר סוגריים ארוכים (כתיב יפני, תעתיקים) מתחילת התקציר כדי שיהיה קריא לחניכים. */
export function cleanLead(text) {
  return String(text || "").replace(/\s*\([^()]{25,}\)/g, "").replace(/\s*\([^()]*[\u3040-\u30ff\u4e00-\u9fff][^()]*\)/g, "");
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

/** כותרות מועמדות לערך: הביטוי המלא, ואז כל מילה (מהסוף להתחלה, כי בעברית הנושא העיקרי הוא לרוב בסוף) עם ובלי אות יחס בתחילתה. */
export function titleCandidates(topic) {
  const words = String(topic || "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).reverse();
  const out = [clip(topic, 80)];
  for (const w of words) {
    out.push(w);
    if (w.length > 3 && /^[הוכלבמש]/.test(w)) out.push(w.slice(1));
  }
  return [...new Set(out)].slice(0, 10);
}

// שלב 115: מחפשים ערכים לפי כותרת מדויקת בלבד. חיפוש חופשי החזיר ערכים לא מתאימים (לדוגמה "טיסה ליפן" הביא ערך על התרסקות מטוס).
async function wikipedia(fetchImpl, topic) {
  const cands = titleCandidates(topic);
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    titles: cands.join("|"),
    redirects: "1",
    prop: "extracts|info|pageprops",
    exintro: "1",
    explaintext: "1",
    exchars: "1200",
    exlimit: "max",
    inprop: "url",
    ppprop: "disambiguation",
  });
  const j = await getJson(fetchImpl, `https://he.wikipedia.org/w/api.php?${q}`);
  const redirect = new Map((j?.query?.redirects || []).map((r) => [r.from, r.to]));
  const normalized = new Map((j?.query?.normalized || []).map((r) => [r.from, r.to]));
  const byTitle = new Map(Object.values(j?.query?.pages || {}).map((p) => [p.title, p]));
  for (const c of cands) {
    const t1 = normalized.get(c) ?? c;
    const page = byTitle.get(redirect.get(t1) ?? t1);
    if (!page || "missing" in page || page.pageprops?.disambiguation !== undefined) continue;
    const extract = clip(cleanLead(page.extract), 1200);
    const url = String(page.fullurl || "");
    if (extract.length < 60 || !/^https:\/\/he\.wikipedia\.org\//.test(url)) continue;
    if (!related(topic, `${page.title} ${extract}`)) continue;
    return { title: clip(page.title, 120), extract, url, source: "ויקיפדיה" };
  }
  return null;
}

async function youtube(fetchImpl, topic, key) {
  const q = new URLSearchParams({ part: "snippet", type: "video", maxResults: "3", safeSearch: "strict", relevanceLanguage: "he", regionCode: "IL", videoEmbeddable: "true", q: `${topic} לילדים הדרכה`, key });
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
