// שלב 99: משקל JS וזמני טעינה לכל עמוד מרכזי, בנייד ובמחשב. node tools/load/weight.mjs [--json=out.json]
// דורש שרת פרודקשן רץ (BASE_URL, ברירת מחדל http://localhost:5055) אחרי node run.mjs build-prod. מריצים מתיקיית e2e (שם playwright-core). לא Lighthouse: מדידה ישירה בדפדפן.
// שלב 146: גם קריאות API לכל עמוד (כמה, כמה KB, וכמה מהן חוזרות על עצמן), ומצב מחובר: WEIGHT_LOGIN=שם:סיסמה (ובוחרים עמודים עם WEIGHT_PAGES=/admin,/library/3).
// תקציבים: JS (gzip, KB) ו-API (מספר קריאות שמגיעות לרשת). חריגה = כישלון. WEIGHT_BUDGET ו-API_BUDGET הם JSON של נתיב ← מספר.
import { chromium } from "playwright-core";
import zlib from "node:zlib";
import fs from "node:fs";

const B = process.env.BASE_URL || "http://localhost:5055";
const PAGES = process.env.WEIGHT_PAGES ? process.env.WEIGHT_PAGES.split(",") : ["/", "/library", "/new", "/quick", "/calendar", "/plan", "/help", "/teams", "/login"];
// תקציב: גודל JS מכווץ (gzip) לעמוד, ב-KB. חריגה = כישלון
const BUDGET_KB = { default: 300 };
const budgets = JSON.parse(process.env.WEIGHT_BUDGET || "{}");
// שלב 146: כמה קריאות API מותר לעמוד אחד לשלוח (בלי חזרות על אותה קריאה). בלי מחובר: 20. עמוד האדמין טוען לוח שלם, ולכן יש לו תקרה משלו.
const API_BUDGET = { default: 30, "/admin": 60, ...JSON.parse(process.env.API_BUDGET || "{}") };
const session = await (async () => {
  const [u, ...rest] = (process.env.WEIGHT_LOGIN || "").split(":");
  if (!u) return null;
  const r = await fetch(B + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: u, password: rest.join(":") }) });
  const j = await r.json();
  if (!j.token) throw new Error("התחברות נכשלה: " + JSON.stringify(j).slice(0, 120));
  return JSON.stringify({ token: j.token, user: j.user });
})();
const json = process.argv.find((a) => a.startsWith("--json="))?.slice(7);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const out = [];
let over = 0;
for (const [name, vp] of [["desktop", { width: 1280, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  for (const route of PAGES) {
    const ctx = await browser.newContext({ viewport: vp, locale: "he-IL", deviceScaleFactor: 1 });
    await ctx.addInitScript((sess) => { for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1"); localStorage.setItem("scout.mascot", "off"); if (sess) sessionStorage.setItem("scout.session", sess); }, session);
    const p = await ctx.newPage();
    let jsGz = 0, jsRaw = 0, reqs = 0, cssGz = 0, apiBytes = 0;
    const api = new Map();
    p.on("response", async (r) => {
      reqs++;
      const url = r.url();
      try {
        const u = new URL(url);
        if (u.pathname.startsWith("/api/")) {
          // סופרים כל קריאה שהקוד שלח (גם אם הדפדפן ענה לה מהמטמון), ומפרידים בין קריאות שונות לבין חזרות על אותה קריאה
          const k = r.request().method() + " " + u.pathname + u.search;
          api.set(k, (api.get(k) ?? 0) + 1);
          apiBytes += (await r.body()).length;
          return;
        }
        if (/\.js(\?|$)/.test(url)) { const b = await r.body(); jsRaw += b.length; jsGz += Number(r.headers()["content-length"]) || zlib.gzipSync(b).length; }
        else if (/\.css(\?|$)/.test(url)) { const b = await r.body(); cssGz += Number(r.headers()["content-length"]) || zlib.gzipSync(b).length; }
      } catch {}
    });
    await p.addInitScript(() => { window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true }); });
    const t0 = Date.now();
    await p.goto(B + route, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    const m = await p.evaluate(() => ({ lcp: Math.round(window.__lcp), dcl: Math.round(performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd ?? 0), load: Math.round(performance.getEntriesByType("navigation")[0]?.loadEventEnd ?? 0) }));
    const apiDistinct = api.size;
    const apiRepeats = [...api.values()].reduce((a, n) => a + (n - 1), 0);
    const row = { route, device: name, jsKB: Math.round(jsGz / 1024), jsRawKB: Math.round(jsRaw / 1024), cssKB: Math.round(cssGz / 1024), requests: reqs, api: apiDistinct, apiRepeats, apiKB: Math.round(apiBytes / 1024), ...m, wallMs: Date.now() - t0 };
    const lim = budgets[route] ?? BUDGET_KB.default;
    const apiLim = API_BUDGET[route] ?? API_BUDGET.default;
    if (row.jsKB > lim) { over++; row.over = true; }
    if (row.api > apiLim) { over++; row.apiOver = true; }
    out.push(row);
    console.log(`${name.padEnd(7)} ${route.padEnd(10)} JS ${String(row.jsKB).padStart(4)}KB (גולמי ${row.jsRawKB}KB) CSS ${row.cssKB}KB, ${row.requests} בקשות, API ${row.api} (${row.apiKB}KB${apiRepeats ? ", חוזרות " + apiRepeats : ""}), LCP ${row.lcp}ms, DCL ${row.dcl}ms${row.over ? "  חורג מהתקציב " + lim + "KB" : ""}${row.apiOver ? "  יותר מדי קריאות API (תקרה " + apiLim + ")" : ""}`);
    await ctx.close();
  }
}
await browser.close();
if (json) fs.writeFileSync(json, JSON.stringify(out, null, 1));
process.exit(over ? 1 : 0);
