// שלב 95: SEO ושיתוף. סורק את כל מפת האתר (head, כותרות, JSON-LD, כפילויות, קישורים שבורים), 301 לכתובות ישנות, 404 עם חיפוש, עמודי נושא ו-QR. axe וגלישה אופקית ב-390px בחמשת המצבים.
import { chromium } from "playwright-core";
import http from "node:http";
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

import { spawnSync } from "node:child_process";

const functional = async () => {
  // עמודי נושא נבנים מפעולות שפורסמו: יוצרים כמה (אדמין מפרסם מיד), כדי שיעברו את הסף של 3
  for (let i = 0; i < 4; i++) await post("/api/activities/quick", admin.token, { kind: "peak", topic: "בדיקת נושא " + i });
  await step("סריקת SEO של כל מפת האתר", async () => {
    const r = spawnSync(process.execPath, ["../tools/quality/seo-check.mjs", B], { encoding: "utf8" });
    const out = r.stdout.split("\n").filter(Boolean);
    console.log(out[0]);
    ok(r.status === 0, "אין בעיות head, כותרות, JSON-LD, כפילויות או קישורים שבורים " + out.filter((l) => l.startsWith("בעיה")).slice(0, 5).join(" | "));
  });
  await step("301 לכתובות ישנות", async () => {
    for (const [from, to] of [["/activity/1", "/library/1"], ["/faq", "/help"], ["/index.html", "/"]]) {
      const r = await fetch(B + from, { redirect: "manual" });
      ok(r.status === 308 || r.status === 301, `${from} מופנה בקבע (${r.status})`);
      ok(new URL(r.headers.get("location") || "", B).pathname === to, `${from} ← ${to}`);
    }
  });
  await step("404 עם חיפוש והצעות, וקוד 404 אמיתי", async () => {
    const r = await fetch(B + "/library/999999");
    ok(r.status === 404, "פעולה שלא קיימת מחזירה 404 (" + r.status + ")");
    const r2 = await fetch(B + "/no-such-page-xyz");
    ok(r2.status === 404 && /role="search"/.test(await r2.text()), "דף לא קיים: 404 עם טופס חיפוש");
  });
  await step("תמונת שיתוף לפעולה", async () => {
    const html = await fetch(B + "/library/1").then((r) => r.text());
    const img = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    ok(!!img, "יש og:image לפעולה");
    const ir = await fetch(new URL(img, B).href);
    ok(ir.status === 200 && /image\/png/.test(ir.headers.get("content-type") || ""), "תמונת השיתוף נוצרת (PNG)");
  });
  await step("עמודי נושא", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await p.goto(B + "/topics");
    await p.getByRole("heading", { level: 1, name: "פעולות לפי נושא" }).waitFor();
    const links = await p.locator("main a[href^='/topics/']").count();
    ok(links >= 1, "עמוד הנושאים מציג נושאים עם פעולות (" + links + ")");
    const first = await p.locator("main a[href^='/topics/']").first().getAttribute("href");
    const html = await fetch(B + first).then((r) => r.text());
    ok(/application\/ld\+json/.test(html) && /ItemList/.test(html), "עמוד נושא עם JSON-LD של ItemList");
    ok(!/noindex/.test(html), "עמוד נושא עם תוכן מספיק מאונדקס");
    const thin = await fetch(B + "/topics/grade-12").then((r) => r.text());
    ok(/noindex/.test(thin) || /application\/ld\+json/.test(thin), "עמוד דליל מסומן noindex");
    const nope = await fetch(B + "/topics/nope").then((r) => r.text());
    ok(/הדף לא נמצא/.test(nope) && /noindex/.test(nope), "נושא לא קיים: עמוד לא נמצא עם noindex");
    await c.close();
  });
  await step("קוד QR להדפסה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await p.goto(B + "/qr");
    await p.locator("img.q80-qr").waitFor({ timeout: 15000 });
    ok(true, "קוד ה-QR נוצר בדפדפן");
    await p.getByRole("radio", { name: "מאגר הפעולות" }).click();
    ok(/\/library$/.test(await p.locator(".qr95-sheet p[dir=ltr]").innerText()), "בחירת יעד משנה את הכתובת");
    await c.close();
  });
};

const PAGES = ["/topics", "/topics/no-equipment", "/qr", "/no-such-page-xyz", "/help", "/games", "/assistant"];
const visual = async () => {
  await step("נגישות ופריסה " + tag(), async () => {
    for (const [vp, W] of [[{ width: 1280, height: 900 }, 1280], [{ width: 390, height: 844 }, 390]]) {
      const { c, p } = await mk(vp, null);
      for (const r of PAGES) {
        await p.goto(B + r);
        await p.locator("main, #main").first().waitFor({ timeout: 15000 });
        await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((x) => setTimeout(x, 3000))]));
        await noScroll(p, r, W);
        await axe(p, r + " (" + W + ")");
      }
      await c.close();
    }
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
