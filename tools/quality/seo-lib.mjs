// שלב 95: פונקציות טהורות לבדיקת תגיות head, כותרות ו-JSON-LD. בלי תלויות, ולכן ניתנות לבדיקה ישירה.
const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag)?.slice(2).find((x) => x !== undefined);
const unesc = (s) => (s ?? "").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const strip = (s) => unesc(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

export function parseHead(html) {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (key, by = "name") => unesc(attr(metas.find((m) => attr(m, by)?.toLowerCase() === key.toLowerCase()) ?? "", "content"));
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const heads = [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => ({ level: Number(m[1]), text: strip(m[2]) }));
  const ld = [];
  const ldErrors = [];
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      ld.push(...(Array.isArray(j) ? j : [j]));
    } catch (e) {
      ldErrors.push(e.message);
    }
  }
  const hrefs = [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/gi)].map((m) => unesc(m[1]));
  return {
    title: strip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ""),
    description: meta("description"),
    robots: meta("robots"),
    canonical: unesc(attr(links.find((l) => attr(l, "rel")?.toLowerCase() === "canonical") ?? "", "href")),
    og: { title: meta("og:title", "property"), description: meta("og:description", "property"), image: meta("og:image", "property"), type: meta("og:type", "property") },
    twitter: { card: meta("twitter:card") },
    lang: /<html[^>]*\slang="([^"]+)"/i.exec(html)?.[1] ?? "",
    headings: heads,
    ld,
    ldErrors,
    hrefs,
  };
}

/** כותרת h1 אחת בדיוק, והיררכיה בלי דילוג (h1 ואז h3 אסור) */
export function headingProblems(headings) {
  const out = [];
  const h1 = headings.filter((h) => h.level === 1).length;
  if (h1 !== 1) out.push(`${h1} כותרות h1 (צריכה להיות אחת)`);
  let prev = 0;
  for (const h of headings) {
    if (prev && h.level > prev + 1) out.push(`דילוג מ-h${prev} ל-h${h.level} ("${h.text.slice(0, 30)}")`);
    prev = h.level;
  }
  return out;
}

const REQUIRED = {
  Organization: ["name", "url"],
  WebSite: ["name", "url"],
  LearningResource: ["name", "description", "url"],
  BreadcrumbList: ["itemListElement"],
  ItemList: ["itemListElement"],
  CollectionPage: ["name", "url"],
  FAQPage: ["mainEntity"],
};
/** בדיקת מבנה בסיסית לכל פריט JSON-LD: הקשר, סוג ושדות חובה לפי הסוג */
export function validateJsonLd(item) {
  const out = [];
  if (item?.["@context"] !== "https://schema.org") out.push("חסר @context של schema.org");
  const type = item?.["@type"];
  if (!type) return [...out, "חסר @type"];
  for (const k of REQUIRED[type] ?? []) if (item[k] == null || (Array.isArray(item[k]) && !item[k].length)) out.push(`${type}: חסר ${k}`);
  if (type === "FAQPage") for (const q of item.mainEntity ?? []) if (q["@type"] !== "Question" || !q.name || !q.acceptedAnswer?.text) out.push("FAQPage: שאלה בלי שם או תשובה");
  if (type === "BreadcrumbList") (item.itemListElement ?? []).forEach((e, i) => e.position !== i + 1 && out.push("BreadcrumbList: מיקומים לא רציפים"));
  return out;
}

/** בדיקת עמוד אחד. isPublic: האם צפוי להיות מאונדקס (נמצא במפת האתר) */
export function pageProblems(p, { isPublic = true } = {}) {
  const out = [];
  if (!p.title) out.push("אין title");
  if (p.title.length > 70) out.push(`title ארוך (${p.title.length})`);
  if (!p.description) out.push("אין meta description");
  else if (p.description.length > 300) out.push(`description ארוך (${p.description.length})`);
  if (p.lang !== "he") out.push(`lang=${p.lang || "חסר"}`);
  if (isPublic) {
    if (!p.canonical) out.push("אין canonical");
    if (/noindex/i.test(p.robots)) out.push("עמוד במפת האתר מסומן noindex");
    if (!p.og.title) out.push("אין og:title");
    if (!p.og.image) out.push("אין og:image");
    if (!p.twitter.card) out.push("אין twitter:card");
  }
  out.push(...headingProblems(p.headings));
  for (const e of p.ldErrors) out.push(`JSON-LD לא תקין: ${e}`);
  for (const item of p.ld) out.push(...validateJsonLd(item));
  return out;
}

/** כפילויות בכותרות ובתיאורים בין עמודים: מחזיר [{value, urls}] */
export function duplicates(pages, field) {
  const by = new Map();
  for (const [url, p] of pages) {
    const v = p[field];
    if (!v) continue;
    if (!by.has(v)) by.set(v, []);
    by.get(v).push(url);
  }
  return [...by].filter(([, urls]) => urls.length > 1).map(([value, urls]) => ({ value, urls }));
}
