#!/usr/bin/env node
// שלב 95: סורק את האתר הרץ ובודק את כל העמודים שבמפת האתר: head, כותרות, JSON-LD, כפילויות, קישורים שבורים ודוח אינדוקס.
// שימוש: node tools/quality/seo-check.mjs [http://localhost:5055]      --json לפלט מכונה
import { duplicates, pageProblems, parseHead } from "./seo-lib.mjs";

const BASE = (process.argv.find((a) => /^https?:/.test(a)) || process.env.BASE_URL || "http://localhost:5055").replace(/\/+$/, "");
const json = process.argv.includes("--json");
const get = async (url) => {
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000) });
  return { status: r.status, loc: r.headers.get("location"), text: r.status === 200 ? await r.text() : "" };
};
const local = (u) => { try { const x = new URL(u, BASE); return x.origin === new URL(BASE).origin || /^https?:\/\/localhost/.test(x.origin) ? BASE + x.pathname + x.search : null; } catch { return null; } };

const sm = await get(BASE + "/sitemap.xml");
const urls = [...sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => local(m[1])).filter(Boolean);
const rb = await get(BASE + "/robots.txt");
const disallow = [...rb.text.matchAll(/^Disallow:\s*(\S+)/gim)].map((m) => m[1]);
const blocked = (u) => { const p = new URL(u).pathname; return disallow.some((d) => d === "/" || p.startsWith(d)); };

const pages = new Map();
const problems = [];
const linkSeen = new Map();
for (const u of urls) {
  const r = await get(u);
  if (r.status !== 200) { problems.push([u, `סטטוס ${r.status} (במפת האתר)`]); continue; }
  const p = parseHead(r.text);
  pages.set(u, p);
  if (blocked(u)) problems.push([u, "במפת האתר אבל חסום ב-robots.txt"]);
  for (const x of pageProblems(p, { isPublic: true })) problems.push([u, x]);
  for (const h of p.hrefs) {
    const t = local(h);
    if (t && !t.includes("#") && !/\.(pdf|png|jpg|webp|svg|ico|xml|webmanifest)$/.test(t) && !t.includes("/api/")) linkSeen.set(t.split("#")[0], u);
  }
}
for (const field of ["title", "description"]) for (const d of duplicates(pages, field)) problems.push([d.urls.join(" , "), `${field} כפול: "${d.value.slice(0, 60)}"`]);
let broken = 0;
for (const [t, from] of linkSeen) {
  if (pages.has(t)) continue;
  const r = await get(t).catch(() => ({ status: 0 }));
  if (r.status >= 400 || r.status === 0) { problems.push([from, `קישור שבור: ${t} (${r.status})`]); broken++; }
}
const report = { base: BASE, inSitemap: urls.length, ok200: pages.size, blockedByRobots: urls.filter(blocked).length, linksChecked: linkSeen.size, broken, problems };
if (json) console.log(JSON.stringify(report));
else {
  console.log(`דוח אינדוקס: ${report.inSitemap} עמודים במפת האתר, ${report.ok200} תקינים (200), ${report.blockedByRobots} חסומים ב-robots, ${report.linksChecked} קישורים פנימיים נבדקו, ${broken} שבורים`);
  for (const [u, m] of problems) console.log("בעיה:", u.replace(BASE, ""), "-", m);
  console.log(problems.length ? `FAILED ${problems.length}` : "ALL OK");
}
process.exit(problems.length ? 1 : 0);
