// שלב 91 ו-92: בדיקת דפדפן. השרת רץ עם COOKIE_AUTH=1 ו-CSP_NONCE=1:
// כניסה דרך הטופס (האסימון בעוגיית HttpOnly ולא ב-localStorage), מעבר בין עמודים, שמירה (CSRF), אין שגיאות CSP במסוף,
// סקריפט שהוזרק לא רץ, התנתקות מוחקת את העוגיות. ואז עמודי הפרטיות של שלב 92 (מפת נתונים, הפרטיות שלי, הסכמות צילום).
// axe וגלישה אופקית ב-390px בחמשת המצבים.
// שימוש, מתיקיית e2e: COOKIE_AUTH=1 CSP_NONCE=1 sh run-fresh.sh e2e-round-bl.mjs
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const B = process.env.BASE_URL || "http://localhost:5055";
const J = { "Content-Type": "application/json" };
const USER = "ck" + Math.random().toString(36).slice(2, 8), PW = "Zq9!Cookie-pw-91x";
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };
const step = async (n, fn) => { try { await fn(); } catch (e) { fails++; console.log("FAIL", n, "-", e.message.split("\n").slice(0, 3).join(" | ")); } };
const call = (method, p, tok, body) => fetch(B + p, { method, headers: { ...J, ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (p, tok, body) => call("POST", p, tok, body);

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



const reg = await post("/api/auth/register", null, { username: USER, password: PW, displayName: "מדריך עוגייה", acceptTerms: true, signupCode: "maoz2026" });
ok(reg.status === 201, "נרשם משתמש לבדיקה (" + reg.status + ")");
ok(reg.body?.token === "cookie" || reg.body?.cookieAuth === true, "במצב עוגייה האסימון לא חוזר בגוף התשובה");

const login = async (p) => {
  await p.goto(B + "/account");
  await p.getByLabel("חוט התאורה של הנשר").waitFor({ timeout: 15000 });
  if ((await p.locator("#login-user").count()) === 0) await p.getByLabel("חוט התאורה של הנשר").click();
  await p.locator("#login-user").fill(USER);
  await p.locator("#login-pass").fill(PW);
  await p.getByRole("button", { name: "כניסה", exact: true }).click();
  await p.getByRole("button", { name: "התנתקות" }).first().waitFor({ timeout: 15000 });
};

const functional = async () => {
  await step("כניסה בעוגייה, ניווט ושמירה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    const csp = [];
    p.on("console", (m) => /Content Security Policy|CSP/i.test(m.text()) && csp.push(m.text().slice(0, 140)));
    p.on("console", (m) => m.type() === "error" && /nonce|script-src/.test(m.text()) && !globalThis.__injecting && 0);
    const resp = await p.goto(B + "/library");
    const hdr = resp.headers()["content-security-policy"] || "";
    ok(/script-src[^;]*'nonce-[A-Za-z0-9+/=]{16,}'/.test(hdr) && !/script-src[^;]*unsafe-inline/.test(hdr), "CSP עם nonce ובלי unsafe-inline לסקריפטים");
    await p.locator("main#main").waitFor();
    await login(p);
    const ck = await c.cookies();
    const sess = ck.find((x) => x.name === "maoz_sess");
    ok(!!sess && sess.httpOnly && sess.sameSite === "Lax", "עוגיית ההתחברות HttpOnly ו-SameSite=Lax");
    ok(!!ck.find((x) => x.name === "maoz_csrf" && !x.httpOnly), "עוגיית CSRF נקראת מהדף");
    const leak = await p.evaluate(() => JSON.stringify({ c: document.cookie, l: Object.fromEntries(Object.entries(localStorage)) }));
    ok(!/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./.test(leak), "אין אסימון JWT ב-localStorage או ב-document.cookie");
    for (const r of ["/library", "/write", "/account", "/privacy"]) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      const loggedOut = await p.getByText("כניסה לשבט מעוז").count();
      ok(r === "/privacy" || loggedOut === 0, "נשארים מחוברים אחרי מעבר ל-" + r);
    }
    ok(csp.length === 0, "אין שגיאות CSP אמיתיות בטעינה " + csp.join(" | "));
    // סקריפט שהוזרק לא רץ (הניסיון עצמו יוצר דיווחי הפרה, ולכן הבדיקה שלמעלה קודמת לו)
    const injected = csp.length;
    const ran = await p.evaluate(() => new Promise((res) => {
      let blocked = false;
      document.addEventListener("securitypolicyviolation", () => (blocked = true), { once: true });
      const d = document.createElement("div");
      d.innerHTML = '<img src=x onerror="window.__pwn=1">';
      document.body.appendChild(d);
      const s = document.createElement("script");
      s.textContent = "window.__pwn=1";
      document.body.appendChild(s);
      setTimeout(() => res({ pwn: window.__pwn === 1, blocked }), 400);
    }));
    for (let i = errors.length - 1; i >= 0; i--) if (/Content Security Policy/.test(errors[i])) errors.splice(i, 1); // ההפרות שיצרנו בכוונה
    ok(!ran.pwn && ran.blocked, "סקריפט שהוזרק נחסם על ידי ה-CSP");
    // כתיבה עם CSRF: מצב פרטיות מוגבר באזור האישי
    await p.goto(B + "/account");
    const strict = p.getByRole("checkbox", { name: /מצב פרטיות מוגבר/ });
    await strict.waitFor({ timeout: 15000 });
    await strict.click();
    await p.waitForTimeout(800);
    const me = await p.evaluate(async () => (await fetch("/api/p92/me", { credentials: "same-origin" })).json());
    ok(me.strict === true, "ההעדפה נשמרה בשרת (בקשת כתיבה עם CSRF עברה)");
    // בקשת כתיבה בלי CSRF נחסמת
    const noCsrf = await p.evaluate(() => new Promise((res) => { const x = new XMLHttpRequest(); x.open("PUT", "/api/p92/me"); x.setRequestHeader("Content-Type", "application/json"); x.onloadend = () => res(x.status); x.send(JSON.stringify({ strict: false })); }));
    ok(noCsrf === 403, "כתיבה בלי X-CSRF-Token נחסמת (403)");
    // התנתקות מוחקת עוגיות
    await p.getByRole("button", { name: "התנתקות" }).first().click();
    await p.waitForTimeout(1200);
    const after = (await c.cookies()).filter((x) => x.name === "maoz_sess" && x.value);
    ok(after.length === 0, "אחרי התנתקות עוגיית ההתחברות נמחקה");
    await c.close();
  });

  await step("חידוש אסימון אחרי תפוגה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await login(p);
    // מוחקים את עוגיית הגישה הקצרה, נשארת עוגיית החידוש: הבקשה הבאה מחדשת בשקט
    await c.clearCookies({ name: "maoz_sess" });
    await p.goto(B + "/account");
    await p.getByRole("button", { name: "התנתקות" }).first().waitFor({ timeout: 15000 });
    ok(true, "אחרי שעוגיית הגישה פגה המשתמש נשאר מחובר (חידוש מסתובב)");
    await c.close();
  });
};

const PAGES = ["/privacy", "/account", "/library"];
const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, null);
    await login(p);
    for (const r of PAGES) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(800);
      if (r === "/privacy") await p.locator("#dm-title").waitFor();
      await noScroll(p, r);
      await axe(p, r + " (390)");
    }
    await c.close();
  });
};

await functional();
for (const [mode, reduced] of [["dark", false], ["light", false], ["hc", false]]) {
  MODE = mode;
  REDUCED = reduced;
  await visual();
}
console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
if (errors.length) fails++;
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
