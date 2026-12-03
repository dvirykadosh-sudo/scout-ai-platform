// שלב 89: בדיקת דפדפן לביצועים בלקוח. תקציב JavaScript לכל עמוד, בלי קפיצות פריסה, כותרות מטמון ארוכות לקבצים עם hash,
// וטעינה עצלה שלא שוברת: פלטת הפקודות (Ctrl+K מיד אחרי הטעינה), הנשר (בקשה מוקדמת נשמרת), חלון ההגדרות, QR בשיתוף.
// אחר כך axe וגלישה אופקית ב-390px בחמשת המצבים.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bj.mjs
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const B = process.env.BASE_URL || "http://localhost:5055";
const J = { "Content-Type": "application/json" };
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };
const step = async (n, fn) => { try { await fn(); } catch (e) { fails++; console.log("FAIL", n, "-", e.message.split("\n").slice(0, 3).join(" | ")); } };
const call = (method, p, tok, body) => fetch(B + p, { method, headers: { ...J, ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (p, tok, body) => call("POST", p, tok, body);

const ADMIN_PW = "Strong#Pass99", NEW_PW = "Zq9!Fresh-boss-pw-76";
let L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
if (L.status !== 200) L = await post("/api/auth/login", null, { username: "admin", password: ADMIN_PW });
if (L.body?.user?.mustChangePw) {
  await post("/api/auth/change-password", L.body.token, { currentPassword: ADMIN_PW, newPassword: NEW_PW });
  L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
}
const admin = L.body;
ok(!!admin?.token, "admin נכנס");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
let REDUCED = false;
let EXTRA = null; // { comfort, contrast }
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
const mk = async (vp, who, { comfort = null, clockShift = 0, extra = {} } = {}) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, reducedMotion: REDUCED ? "reduce" : "no-preference" });
  await c.addInitScript(([sess, mm, cf, shift, ex]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      if (sess) localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
      for (const [k, v] of Object.entries(ex || {})) localStorage.setItem(k, v);
      if (cf) {
        localStorage.setItem("scout.comfort", JSON.stringify(cf));
        localStorage.setItem("scout.comfort.at", "9999"); // ההעדפות במכשיר חדשות מאלה שבחשבון
      }
    } catch {}
    if (shift) {
      const real = Date.now.bind(Date);
      Date.now = () => real() + shift;
    }
  }, [who ? JSON.stringify({ token: who.token, user: who.user }) : null, m, comfort ?? EXTRA?.comfort ?? null, clockShift, extra]);
  const p = await c.newPage();
  if (EXTRA?.contrast) await p.emulateMedia({ contrast: "more" });
  p.on("dialog", (d) => { errors.push("dialog: " + d.message().slice(0, 80)); d.dismiss(); });
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 160)));
  p.on("console", (mm) => mm.type() === "error" && !/favicon|Failed to load resource/.test(mm.text()) && errors.push("console: " + mm.text().slice(0, 160)));
  return { c, p };
};
const tag = () => `${EXTRA?.name ?? MODE}${REDUCED ? "+reduced" : ""}`;
const noScroll = async (p, label, W = 390) => {
  const o = await p.evaluate((W) => {
    const bad = [];
    const clipped = (el) => { for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a); if (/(hidden|clip|auto|scroll)/.test(o.overflowX) || o.position === "fixed") return true; } return false; };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > W + 1 || r.left < -1) && getComputedStyle(el).position !== "fixed" && !clipped(el)) bad.push((el.getAttribute?.("class") || el.tagName).slice(0, 40) + ":" + Math.round(r.right));
    }
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bad: bad.slice(0, 4) };
  }, W);
  ok(o.sw <= o.cw && o.bad.length === 0, `${W}px בלי גלילה אופקית [${tag()}] ${label} (${o.sw}/${o.cw}) ${o.bad.join(", ")}`);
};
const axe = async (p, label) => {
  await p.waitForTimeout(350);
  await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]));
  const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const msg = r.violations.map((v) => v.id + " " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join("; ")).join(" || ");
  ok(r.violations.length === 0, `axe [${tag()}] ${label}` + (msg ? " :: " + msg : ""));
};



const functional = async () => {
  await step("תקציב JavaScript וקפיצות פריסה", async () => {
    const BUDGET = { "/help": 640, "/team": 650, "/accessibility": 640, "/methods": 640, "/library": 860, "/write": 1000, "/": 720 };
    for (const [route, kb] of Object.entries(BUDGET)) {
      const c = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      await c.addInitScript(() => {
        for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
        window.__cls = 0;
        new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true });
      });
      const p = await c.newPage();
      await p.goto(B + route, { waitUntil: "load" });
      // גודל לא דחוס של כל קובץ JS שהתחיל להיטען לפני סוף אירוע load (בלי prefetch של עמודים אחרים שמגיע אחר כך)
      const atLoad = await p.evaluate(() => {
        const end = performance.getEntriesByType("navigation")[0].loadEventEnd || performance.now();
        return performance.getEntriesByType("resource").filter((e) => e.initiatorType === "script" && e.startTime <= end).reduce((a, e) => a + (e.decodedBodySize || 0), 0);
      });
      await p.waitForTimeout(2500);
      const cls = await p.evaluate(() => window.__cls);
      ok(atLoad / 1024 <= kb, `JS ב-${route}: ${Math.round(atLoad / 1024)}KB (תקציב ${kb}KB)`);
      ok(cls < 0.1, `קפיצות פריסה ב-${route}: ${cls.toFixed(3)}`);
      await c.close();
    }
  });

  await step("כותרות מטמון לקבצים עם hash", async () => {
    const html = await (await fetch(B + "/help")).text();
    ok(/<main[^>]*id="main"/.test(html) && /<h1[^>]*>[^<]+/.test(html), "SSR: הכותרת והתוכן הראשי ב-HTML עצמו, לפני ה-JS");
    const js = html.match(/\/_next\/static\/chunks\/[^"']+\.js/)[0];
    const r = await fetch(B + js);
    ok(/max-age=31536000/.test(r.headers.get("cache-control") || "") && /immutable/.test(r.headers.get("cache-control") || ""), `JS: ${r.headers.get("cache-control")}`);
    const css = html.match(/\/_next\/static\/[^"']+\.css/)?.[0];
    if (css) ok(/immutable/.test((await fetch(B + css)).headers.get("cache-control") || ""), "CSS immutable");
    const font = (await (await fetch(B + css)).text()).match(/\/_next\/static\/media\/[^)"']+\.woff2/)?.[0];
    if (font) ok(/immutable/.test((await fetch(B + font)).headers.get("cache-control") || ""), "גופן immutable");
    ok(/font-display:\s*swap/.test(await (await fetch(B + css)).text()), "font-display: swap");
  });

  await step("טעינה עצלה: פלטה, נשר, הגדרות ו-QR", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library", { waitUntil: "load" });
    await p.waitForTimeout(300); // אחרי ההידרציה, אבל לפני שהפלטה נטענת מעצמה (כ-2.5 שניות)
    ok((await p.locator("dialog.cmdk").count()) === 0, "הפלטה עוד לא נטענה");
    await p.keyboard.press("Control+k");
    await p.getByRole("dialog", { name: "פלטת פקודות", exact: true }).waitFor({ timeout: 8000 });
    ok(true, "Ctrl+K לפני שהפלטה נטענה טוען ופותח אותה");
    await p.keyboard.press("Escape");
    await c.close();
    const g = await mk({ width: 1280, height: 900 }, admin);
    await g.p.goto(B + "/help", { waitUntil: "load" });
    await g.p.waitForFunction(() => !!document.querySelector("#help-q") && "__next_f" in window);
    await g.p.locator("#help-q").fill("מקרן");
    await g.p.getByRole("button", { name: "שאלו את מעוז" }).first().click(); // לפני שהנשר נטען (הוא נטען כ-1.2 שניות אחרי העמוד)
    await g.p.locator(".eg-input").waitFor({ timeout: 10000 });
    ok(true, "בקשה לנשר לפני שנטען נשמרת ונפתחת");
    await g.c.close();
    const s = await mk({ width: 1280, height: 900 }, admin);
    await s.p.goto(B + "/library", { waitUntil: "networkidle" });
    await s.p.evaluate(() => window.dispatchEvent(new Event("scout:open-appearance")));
    await s.p.getByRole("dialog").filter({ hasText: /מראה|תצוגה/ }).first().waitFor({ timeout: 8000 });
    ok(true, "חלון ההגדרות נטען בפתיחה");
    await s.p.goto(B + "/library/1");
    const share = s.p.getByRole("button", { name: /שיתוף/ }).first();
    if (await share.count()) {
      await share.click();
      await s.p.locator("img[alt^='קוד QR']").first().waitFor({ timeout: 8000 });
      ok(true, "QR נוצר אחרי טעינה עצלה של הספרייה");
    }
    await s.c.close();
  });
};

const PAGES = ["/", "/library", "/help", "/new", "/stories"];
const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const r of PAGES) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(1500);
      await noScroll(p, r);
      await axe(p, r + " (390)");
    }
    await c.close();
  });
};

await functional();
for (const [mode, reduced] of [["dark", false], ["light", false], ["hc", false], ["saver", false], ["dark", true]]) {
  MODE = mode;
  REDUCED = reduced;
  await visual();
}
console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
if (errors.length) fails++;
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
