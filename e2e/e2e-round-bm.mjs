// שלב 93: בדיקת דפדפן של לוח התפעול: בריאות, בדיקת תקינות, בדיקת מיגרציה, שגיאות מקובצות. axe וגלישה אופקית ב-390px בחמשת המצבים.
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

// כתיבה לשגיאות לקוח, כדי שיהיה מה לקבץ
for (let i = 0; i < 3; i++) await post("/api/client-errors", null, { message: "בדיקת קיבוץ", stack: "at x", page: "/library" }).catch(() => {});

const openPanel = async (p) => {
  await p.goto(B + "/admin");
  const h = p.getByRole("heading", { name: "תפעול ואמינות" });
  await h.waitFor({ timeout: 20000 });
  await h.scrollIntoViewIfNeeded();
  return h;
};

const functional = async () => {
  await step("לוח תפעול: בריאות ובדיקות", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await openPanel(p);
    const sec = p.locator("section[aria-labelledby=o93-title]");
    ok(/הכול תקין/.test(await sec.innerText()), "הלוח מדווח שהכול תקין");
    await sec.getByRole("button", { name: "בדיקת תקינות עכשיו" }).click();
    await p.waitForFunction(() => /עברה/.test(document.querySelector("section[aria-labelledby=o93-title]")?.textContent || ""), null, { timeout: 15000 });
    ok(true, "בדיקת תקינות רצה ונשמרה");
    await sec.getByRole("button", { name: "בדיקת מיגרציה על עותק" }).click();
    await sec.locator("p[role=status]").nth(1).waitFor({ timeout: 20000 });
    ok(/תקין/.test(await sec.locator("p[role=status]").nth(1).innerText()), "בדיקת מיגרציה על עותק עברה");
    const rd = await fetch(B + "/api/ready").then((r) => r.json());
    ok(rd.ready === true, "/api/ready מחזיר מוכן");
    const hl = await fetch(B + "/api/health").then((r) => r.json());
    ok(typeof hl.build === "string" && hl.build.length > 0, "/api/health כולל מזהה גרסה");
    await c.close();
  });
};

const visual = async () => {
  await step("לוח תפעול: נגישות ופריסה " + tag(), async () => {
    for (const [vp, W] of [[{ width: 1280, height: 900 }, 1280], [{ width: 390, height: 844 }, 390]]) {
      const { c, p } = await mk(vp, admin);
      await openPanel(p);
      await noScroll(p, "תפעול", W);
      await axe(p, "תפעול (" + W + ")");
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
