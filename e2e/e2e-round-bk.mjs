// שלב 90: בדיקת דפדפן לאינטגרציות וייצוא. אזור אישי: גיבוי (הורדה ובדיקת שחזור), אסימון API שמוצג פעם אחת ונבדק מול /api/v1,
// Webhook (כתובת פנימית נדחית); ייבוא מהדבקה של Google Docs שנפתח בעורך; חלון השיתוף: Markdown, טקסט, SVG, עמוד הדפסה, קישור קצר;
// "הוספה ליומן" ביום ביומן; הטמעה ב-iframe מאתר אחר.
// אחר כך axe וגלישה אופקית ב-390px בחמשת המצבים.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bk.mjs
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



const functional = async () => {
  await step("גיבוי, אסימון ו-Webhook באזור האישי", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/account");
    const sec = p.locator("#integrations");
    await sec.waitFor();
    const [dl] = await Promise.all([p.waitForEvent("download"), sec.getByRole("button", { name: "הורדת גיבוי" }).click()]);
    const file = await dl.path();
    const data = JSON.parse((await import("node:fs")).readFileSync(file, "utf8"));
    ok(data.format === "shevet-maoz-backup", "קובץ הגיבוי ירד");
    await sec.locator("input[type=file]").nth(1).setInputFiles(file);
    await sec.getByText(/בדיקה בלבד:/).waitFor();
    ok(true, "בדיקת שחזור בלי לשמור מציגה מה יקרה");
    await sec.getByLabel("שם לאסימון").fill("בדיקה 90");
    await sec.getByRole("button", { name: "יצירת אסימון" }).click();
    const code = sec.locator("code").filter({ hasText: /^smz_/ }).first();
    await code.waitFor();
    const tok = (await code.textContent()).trim();
    const r = await fetch(B + "/api/v1/activities?limit=1", { headers: { Authorization: `Token ${tok}` } });
    ok(r.status === 200, "האסימון עובד מול ה-API הציבורי");
    await sec.getByRole("button", { name: "שמרתי, אפשר להסתיר" }).click();
    ok((await sec.getByText(tok).count()) === 0, "האסימון המלא לא מוצג שוב");
    await sec.getByLabel("כתובת (https)").fill("https://10.0.0.1/hook");
    await sec.getByRole("button", { name: "הוספת Webhook" }).click();
    await p.getByText(/כתובת לא מותרת/).waitFor();
    ok(true, "Webhook לכתובת פנימית נדחה עם הסבר");
    await axe(p, "אזור אישי עם אינטגרציות (1280)");
    await c.close();
  });

  await step("ייבוא מהדבקה של Google Docs", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library/import");
    const box = p.getByRole("textbox", { name: "תיבת הדבקה" });
    await box.waitFor();
    await box.focus();
    await p.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/html", "<h1>פעולה מהדבקה</h1><p>הקדמה</p><h2>פתיחה (5 דקות)</h2><ul><li>היכרות</li></ul><h2>משחק</h2><p>מרוץ</p>");
      dt.setData("text/plain", "פעולה מהדבקה");
      document.querySelector(".x90-paste").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await p.getByText("פעולה מהדבקה · 2 שלבים").waitFor();
    ok(true, "תצוגה מקדימה: שם ושני שלבים");
    await p.getByRole("button", { name: "פתיחה בעורך הכתיבה" }).click();
    await p.waitForURL(/\/write\/\d+/);
    ok(true, "נפתח מסמך בעורך");
    await axe(p, "עורך אחרי ייבוא");
    await c.close();
  });

  await step("חלון השיתוף: עוד דרכי ייצוא", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library/1");
    await p.getByRole("button", { name: /שיתוף/ }).first().click();
    const more = p.getByText("עוד דרכים לשתף ולייצא");
    await more.click();
    for (const [name, type] of [["Markdown", /text\/markdown/], ["טקסט פשוט", /text\/plain/], ["QR כקובץ SVG", /image\/svg/]]) {
      const href = await p.getByRole("link", { name }).getAttribute("href");
      const r = await fetch(href.startsWith("http") ? href : B + href);
      ok(r.status === 200 && type.test(r.headers.get("content-type")), `ייצוא ${name}`);
    }
    await p.getByRole("button", { name: "קישור קצר" }).click();
    const short = await p.locator(".x90-more .hint").textContent();
    const r = await fetch(short.trim().replace(/^https?:\/\/[^/]+/, B), { redirect: "manual" });
    ok(r.status === 302 && r.headers.get("location") === "/library/1", "הקישור הקצר מפנה לפעולה");
    await axe(p, "חלון שיתוף פתוח");
    await c.close();
  });

  await step("הוספה ליומן מהיום ביומן", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const s = await post("/api/me/schedule", admin.token, { activityId: 1, date: today, time: "17:00", durationMin: 60 });
    ok(s.status < 300, "נוסף אירוע " + s.status);
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/calendar");
    const cell = p.locator(".cal-day").filter({ hasText: String(Number(today.slice(8))) }).first();
    await cell.waitFor();
    await cell.click();
    await p.getByRole("button", { name: /הוספה ליומן/ }).first().click();
    const g = p.getByRole("link", { name: /Google/ }).first();
    await g.waitFor();
    const href = await g.getAttribute("href");
    ok(href.startsWith("https://calendar.google.com/calendar/render?") && href.includes("ctz=Asia%2FJerusalem"), "קישור Google עם אזור זמן");
    await c.close();
  });

  await step("הטמעה באתר אחר", async () => {
    const c = await browser.newContext();
    const p = await c.newPage();
    // אתר חיצוני אמיתי בכתובת אחרת (פורט אחר), שמטמיע את הפעולה. (הדפדפן חוסם הטמעה של localhost מדומיין ציבורי, לכן שרת מקומי)
    const host = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(`<html><body><iframe id="f" src="${B}/embed/activity/1" width="600" height="500"></iframe></body></html>`); });
    await new Promise((r) => host.listen(5999, "127.0.0.1", r));
    try {
    await p.goto("http://127.0.0.1:5999/");
    const f = p.frameLocator("#f");
    await f.locator("h1").waitFor({ timeout: 8000 });
    ok((await f.locator("script").count()) === 0, "ההטמעה נטענת ב-iframe, בלי סקריפטים");
    } finally { host.close(); }
    await c.close();
  });
};

const PAGES = ["/account", "/library/import", "/library/1", "/calendar"];
const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const r of PAGES) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(1200);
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
