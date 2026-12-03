// שלב 97: עבודת צוות. מנהלת ועורך בדפדפן: פתיחת צוות, הזמנה והצטרפות, שיתוף פעולה, שליחה ואישור, הערה, משימה. זר לא רואה. axe וגלישה אופקית ב-390px בחמשת המצבים.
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

const rnd = Math.random().toString(36).slice(2, 7), PW = "Zq9!Team-pw-97x";
const mkUser = async (tag, name) => {
  if (globalThis.REGGAP) await new Promise((r) => setTimeout(r, 31000)); // השרת דורש רווח בין הרשמות מאותה כתובת
  globalThis.REGGAP = true;
  const r = await post("/api/auth/register", null, { username: tag + rnd, password: PW, displayName: name, acceptTerms: true, signupCode: "maoz2026" });
  ok(r.status === 201, "נרשם " + name + " (" + r.status + ")");
  return { token: r.body.token, user: r.body.user };
};
const mgr = await mkUser("tm", "מנהלת צוות");
const edt = await mkUser("te", "עורך צוות");
const out = await mkUser("to", "זר");
const act = (await post("/api/activities/quick", edt.token, { kind: "content", topic: "קשרים" })).body;
ok(!!act?.id, "לעורך יש פעולה לשיתוף");
let TID = 0;

const functional = async () => {
  await step("מנהלת פותחת צוות ויוצרת הזמנה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, mgr);
    await p.goto(B + "/teams");
    await p.locator("#t97-name").fill("צוות כיתה ז");
    await p.getByRole("button", { name: "פתיחת צוות" }).click();
    await p.getByRole("heading", { level: 1, name: "צוות כיתה ז" }).waitFor({ timeout: 15000 });
    TID = Number(new URL(p.url()).searchParams.get("t"));
    ok(TID > 0, "הצוות נפתח ויש מזהה בכתובת");
    await p.getByRole("tab", { name: "חברים" }).click();
    await p.locator("#t97-ir").selectOption("editor");
    await p.getByRole("button", { name: "יצירת קוד הזמנה" }).click();
    const code = await p.locator("code").first().innerText();
    ok(code.length >= 20, "קוד ההזמנה מוצג פעם אחת");
    globalThis.INVITE = code;
    await c.close();
  });
  await step("עורך מצטרף, משתף פעולה ושולח לאישור", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, edt);
    await p.goto(B + "/teams");
    await p.locator("#t97-code").fill(globalThis.INVITE);
    await p.getByRole("button", { name: "הצטרפות" }).click();
    await p.getByRole("heading", { level: 1, name: "צוות כיתה ז" }).waitFor({ timeout: 15000 });
    ok(true, "העורך הצטרף");
    await p.locator("#t97-pick").selectOption({ index: 1 });
    await p.getByRole("button", { name: "שיתוף", exact: true }).click();
    await p.getByRole("button", { name: "שליחה לאישור" }).waitFor();
    await p.getByRole("button", { name: "שליחה לאישור" }).click();
    await p.getByText("ממתינה לאישור").first().waitFor();
    ok(true, "הפעולה נשלחה לאישור");
    const again = await call("POST", "/api/team97/join", out.token, { token: globalThis.INVITE });
    ok(again.status === 400, "קוד הזמנה חד-פעמי: שימוש שני נדחה");
    await c.close();
  });
  await step("מנהלת מאשרת, מגיבה ומוסיפה משימה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, mgr);
    await p.goto(B + "/teams?t=" + TID);
    await p.getByRole("button", { name: "אישור", exact: true }).click();
    await p.getByText("אושרה").first().waitFor();
    ok(true, "הפעולה אושרה");
    await p.getByRole("button", { name: "הערות" }).first().click();
    await p.locator("input[id^=t97-cm-]").fill("כל הכבוד @" + edt.user.username);
    await p.getByRole("button", { name: "שליחה", exact: true }).click();
    await p.getByText("כל הכבוד").waitFor();
    ok(true, "הערה עם אזכור נשמרה");
    await p.getByRole("tab", { name: "משימות" }).click();
    await p.locator("#t97-tt").fill("להדפיס דפי פעולה");
    await p.getByRole("button", { name: "הוספה" }).click();
    await p.getByText("להדפיס דפי פעולה").waitFor();
    ok(true, "משימה נוספה");
    await c.close();
  });
  await step("זר לא רואה את הצוות", async () => {
    const r = await call("GET", "/api/team97/teams/" + TID, out.token);
    ok(r.status === 404, "זר מקבל 404 (" + r.status + ")");
    const { c, p } = await mk({ width: 1280, height: 900 }, out);
    await p.goto(B + "/teams?t=" + TID);
    await p.getByRole("heading", { level: 1, name: "צוותים" }).waitFor({ timeout: 15000 });
    ok(!(await p.content()).includes("צוות כיתה ז"), "שם הצוות לא מוצג לזר");
    await c.close();
  });
};

const visual = async () => {
  await step("נגישות ופריסה " + tag(), async () => {
    for (const [vp, W] of [[{ width: 1280, height: 900 }, 1280], [{ width: 390, height: 844 }, 390]]) {
      const { c, p } = await mk(vp, mgr);
      for (const [r, tab] of [["/teams", null], ["/teams?t=" + TID, "פעולות"], ["/teams?t=" + TID, "משימות"], ["/teams?t=" + TID, "יומן"], ["/teams?t=" + TID, "חברים"]]) {
        await p.goto(B + r);
        await p.locator("main, #main").first().waitFor({ timeout: 15000 });
        if (tab) await p.getByRole("tab", { name: tab }).click();
        await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((x) => setTimeout(x, 3000))]));
        await noScroll(p, r + (tab ? " " + tab : ""), W);
        await axe(p, r + (tab ? " " + tab : "") + " (" + W + ")");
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
