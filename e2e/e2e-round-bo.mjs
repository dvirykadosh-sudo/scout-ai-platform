// שלב 96: סיור ראשון, עזרה בהקשר (?), משוב "האם זה עזר?", חיפוש בעזרה בלי תשובה, מדריך מונפש ומדריך אדמין. axe וגלישה אופקית ב-390px בחמשת המצבים.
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

const U = "tr" + Math.random().toString(36).slice(2, 8), PW = "Zq9!Tour-pw-96x";
const reg = await post("/api/auth/register", null, { username: U, password: PW, displayName: "מדריך סיור", acceptTerms: true, signupCode: "maoz2026" });
ok(reg.status === 201, "נרשם משתמש חדש (" + reg.status + ")");
const me = { token: reg.body.token, user: reg.body.user };

// כמו דפדפן אמיתי: navigator.webdriver כבוי, כדי שהצעת הסיור האוטומטית תפעל
const realish = (c) => c.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));

const functional = async () => {
  await step("סיור: מוצע לחשבון חדש, נשמר כשהושלם ולא חוזר", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, me);
    await realish(c);
    await p.goto(B + "/");
    const dlg = p.getByRole("dialog");
    await dlg.waitFor({ timeout: 15000 });
    ok(/סיור/.test(await dlg.innerText()), "הסיור מוצע אוטומטית");
    for (let i = 0; i < 4; i++) await dlg.getByRole("button", { name: "הבא" }).click();
    ok(/עזרה בכל עמוד/.test(await dlg.innerText()), "הגענו לצעד האחרון");
    await dlg.getByRole("button", { name: "סיימתי" }).click();
    await p.waitForTimeout(600);
    ok((await p.getByRole("dialog").count()) === 0, "הסיור נסגר");
    const st = await call("GET", "/api/learn96/state", me.token);
    ok(st.body?.tour === "done", "ההשלמה נשמרה בשרת");
    await p.reload();
    await p.waitForTimeout(4500);
    ok((await p.getByRole("dialog").count()) === 0, "הסיור לא חוזר אחרי שהושלם");
    await c.close();
  });
  await step("עזרה בהקשר: ?, הקראה, משוב והפעלה מחדש של הסיור", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, me);
    await p.goto(B + "/library");
    await p.getByRole("button", { name: "עזרה בעמוד הזה" }).first().click();
    const dlg = p.getByRole("dialog");
    await dlg.waitFor();
    ok(/מאגר הפעולות/.test(await dlg.innerText()), "העזרה מתאימה לעמוד המאגר");
    await dlg.getByRole("button", { name: "כן, עזר" }).click();
    await dlg.getByText("תודה! שמחים שזה עזר.").waitFor();
    ok(true, "משוב חיובי נשלח");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    ok((await p.getByRole("dialog").count()) === 0, "Escape סוגר את העזרה");
    await p.getByRole("button", { name: "עזרה בעמוד הזה" }).first().click();
    await p.getByRole("dialog").getByRole("button", { name: "סיור של דקה" }).click();
    await p.getByRole("dialog").getByText(/צעד 1 מתוך \d+/).waitFor();
    ok(true, "הסיור מופעל מחדש מתוך העזרה");
    await c.close();
  });
  await step("חיפוש בעזרה בלי תשובה נרשם, ואדמין רואה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await p.goto(B + "/help");
    await p.locator("#help-q").fill("זזזזזנושא-שלא-קיים");
    await p.waitForTimeout(2500);
    await c.close();
    const a = (await call("GET", "/api/admin/learn96", admin.token)).body;
    ok(a.unanswered.some((u) => u.q.includes("זזזזזנושא")), "החיפוש בלי תוצאה נרשם");
    ok(a.helpful.some((h) => h.key === "library"), "המשוב מופיע לאדמין");
    const { c: c2, p: p2 } = await mk({ width: 1280, height: 900 }, admin);
    await p2.goto(B + "/admin");
    await p2.getByRole("heading", { name: "עזרה: מה עוזר ומה חסר" }).waitFor({ timeout: 20000 });
    ok(true, "כרטיס העזרה מופיע בלוח הבקרה");
    await c2.close();
  });
  await step("מדריך מונפש ומדריך אדמין", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await p.goto(B + "/new");
    await p.getByRole("heading", { name: "איך בנויה פעולה: חמישה שלבים" }).waitFor({ timeout: 15000 });
    ok((await p.locator(".ag96-step").count()) === 5, "חמישה שלבים במדריך המונפש");
    await p.goto(B + "/help/admin");
    await p.getByRole("heading", { level: 1, name: "מדריך לאדמין" }).waitFor();
    ok(/noindex/.test(await fetch(B + "/help/admin").then((r) => r.text())), "מדריך האדמין לא מאונדקס");
    await c.close();
  });
};

const PAGES = ["/new", "/help", "/help/admin", "/library", "/"];
const visual = async () => {
  await step("נגישות ופריסה " + tag(), async () => {
    for (const [vp, W] of [[{ width: 1280, height: 900 }, 1280], [{ width: 390, height: 844 }, 390]]) {
      const { c, p } = await mk(vp, me);
      for (const r of PAGES) {
        await p.goto(B + r);
        await p.locator("main, #main").first().waitFor({ timeout: 15000 });
        await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((x) => setTimeout(x, 3000))]));
        await noScroll(p, r, W);
        await axe(p, r + " (" + W + ")");
      }
      // חלון העזרה פתוח
      await p.goto(B + "/library");
      await p.getByRole("button", { name: "עזרה בעמוד הזה" }).first().click();
      await p.getByRole("dialog").waitFor();
      await noScroll(p, "חלון עזרה", W);
      await axe(p, "חלון עזרה (" + W + ")");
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
