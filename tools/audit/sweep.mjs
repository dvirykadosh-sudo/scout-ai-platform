// שלב 132: סריקת כל האתר. עוברת על כל הדפים ב-routes.txt בשלושה מצבים
// (שולחן עבודה בהיר, שולחן עבודה כהה, נייד) ומוודאת: אפס הפרות נגישות (axe),
// אפס שגיאות קונסולה/רשת, אין גלישה אופקית, ויש כותרת h1 אחת בדיוק.
//
// הרצה (מול בנייה מלאה שרצה, למשל node backend/src/all.js):
//   BASE_URL=http://localhost:5055 node tools/audit/sweep.mjs
// משתנים: CHROMIUM_PATH, ROUTES (קובץ אחר), ONLY (תת-מחרוזת לסינון נתיבים),
//          MODES (לדוגמה "light,dark" – ברירת מחדל: light,dark,mobile).
// קוד יציאה 0 = הכול נקי, 1 = יש ממצאים.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "..", "..", "e2e", "package.json"));
const { chromium } = require("playwright-core");
const AxeBuilder = require("@axe-core/playwright").default || require("@axe-core/playwright");

const B = (process.env.BASE_URL || "http://localhost:5055").replace(/\/$/, "");
const routesFile = process.env.ROUTES || path.join(here, "routes.txt");
const only = process.env.ONLY || "";
const modes = (process.env.MODES || "light,dark,mobile").split(",").map((s) => s.trim()).filter(Boolean);
// שורה: "/נתיב" או "/נתיב expect404" (דוגמה עם קוד/טוקן שלא קיים: ה-API מחזיר 404 בכוונה והדף מציג "לא נמצא")
const routes = readFileSync(routesFile, "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#")).map((s) => { const [path, flag] = s.split(/\s+/); return { path, expect404: flag === "expect404" }; }).filter((r) => r.path.includes(only));

// בקשות ידועות שמותר שיחזרו 4xx (משתמש לא מחובר וכד')
const IGNORE_FAILED = /\/api\/(meta|me|auth)|favicon|\/_next\/image/;

const MODE = {
  light: { viewport: { width: 1280, height: 800 }, colorScheme: "light", theme: "light", axe: true },
  dark: { viewport: { width: 1280, height: 800 }, colorScheme: "dark", theme: "dark", axe: true },
  mobile: { viewport: { width: 390, height: 844 }, colorScheme: "light", theme: "light", axe: false, isMobile: true, hasTouch: true },
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
const problems = [];
let checked = 0;

for (const name of modes) {
  const m = MODE[name];
  if (!m) { console.log("מצב לא מוכר:", name); process.exit(2); }
  const ctx = await browser.newContext({ viewport: m.viewport, colorScheme: m.colorScheme, isMobile: !!m.isMobile, hasTouch: !!m.hasTouch, locale: "he-IL" });
  await ctx.addInitScript((theme) => { try { localStorage.setItem("scout.theme", theme); localStorage.setItem("scout.hero.seen", "1"); } catch {} }, m.theme);
  for (const { path: route, expect404 } of routes) {
    const page = await ctx.newPage();
    const found = [];
    const note = (kind, text) => found.push(kind + ": " + text);
    page.on("console", (c) => { if (c.type() === "error" && !(expect404 && /status of 404/.test(c.text()))) note("console", c.text().slice(0, 160)); });
    page.on("pageerror", (e) => note("pageerror", e.message.slice(0, 160)));
    page.on("response", (r) => { const s = r.status(); if (s >= 400 && !IGNORE_FAILED.test(r.url()) && !(expect404 && s === 404)) note("http", s + " " + r.url().replace(B, "").slice(0, 100)); });
    try {
      await page.goto(B + route, { waitUntil: "domcontentloaded", timeout: 25000 });
      // מחכים לכותרת (עד 8 שניות) במקום להמתין זמן קבוע: דף שטוען נתונים מוצג ראשית כשלד בלי h1
      await page.waitForSelector("h1", { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
      const info = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth, iw: innerWidth,
        h1: document.querySelectorAll("h1").length,
        noAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
      }));
      if (info.sw > info.iw + 1) note("overflow", info.sw + ">" + info.iw);
      // דף 404 מכוון (למשל מזהה לדוגמה שלא קיים) עדיין חייב כותרת
      if (info.h1 !== 1) note("h1", "נמצאו " + info.h1);
      if (info.noAlt) note("alt", info.noAlt + " תמונות בלי alt");
      if (m.axe) {
        const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
        for (const v of res.violations) note("axe", v.id + " (" + v.nodes.length + ") " + v.nodes[0].target.join(" ").slice(0, 80));
      }
    } catch (e) { note("nav", e.message.split("\n")[0].slice(0, 120)); }
    await page.close();
    checked++;
    if (found.length) { problems.push({ mode: name, route, found }); console.log("FAIL", name, route, "\n   " + found.join("\n   ")); }
    else console.log("OK  ", name, route);
  }
  await ctx.close();
}
await browser.close();
console.log(`\nנבדקו ${checked} (דף×מצב), ממצאים ב-${problems.length}.`);
process.exit(problems.length ? 1 : 0);
