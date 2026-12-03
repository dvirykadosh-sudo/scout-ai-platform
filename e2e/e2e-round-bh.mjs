// שלב 86: בדיקת דפדפן לנגישות WCAG 2.2. פונקציונליות פעם אחת:
// קישור דילוג ממקד את התוכן, שגיאת טופס בעברית ליד השדה (aria-invalid, מיקוד, נעלמת כשמתקנים),
// מתגי הנוחות החדשים (דיסלקציה, עברית פשוטה, הודעות שנשארות), הודעה שנשארת עד סגירה, אזהרת הארכת התחברות ולחיצה עליה,
// גודל מטרות מינימלי 24px, והצהרת הנגישות עם טבלת הקריטריונים והבדיקה הידנית.
// אחר כך axe וגלישה אופקית ב-390px בעמודים מרכזיים בחמשת המצבים, ובנוסף: דיסלקציה+200%, עברית פשוטה, והעדפת ניגודיות גבוהה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bh.mjs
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
const mk = async (vp, who, { comfort = null, clockShift = 0 } = {}) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, reducedMotion: REDUCED ? "reduce" : "no-preference" });
  await c.addInitScript(([sess, mm, cf, shift]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      if (sess) localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
      if (cf) {
        localStorage.setItem("scout.comfort", JSON.stringify(cf));
        localStorage.setItem("scout.comfort.at", "9999"); // ההעדפות במכשיר חדשות מאלה שבחשבון
      }
    } catch {}
    if (shift) {
      const real = Date.now.bind(Date);
      Date.now = () => real() + shift;
    }
  }, [who ? JSON.stringify({ token: who.token, user: who.user }) : null, m, comfort ?? EXTRA?.comfort ?? null, clockShift]);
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
  await step("קישור דילוג", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library");
    await p.locator("main#main").waitFor();
    await p.keyboard.press("Tab");
    const first = await p.evaluate(() => document.activeElement?.textContent?.trim());
    ok(first === "דלג לתוכן הראשי", `Tab ראשון = קישור דילוג (${first})`);
    await p.keyboard.press("Enter");
    await p.waitForTimeout(200);
    ok(await p.evaluate(() => document.activeElement?.id === "main"), "Enter ממקד את התוכן הראשי");
    // מיקוד גלוי: outline לא אפס על כפתור ממוקד
    await p.keyboard.press("Tab");
    const ow = await p.evaluate(() => parseFloat(getComputedStyle(document.activeElement).outlineWidth) || 0);
    ok(ow >= 2, `מסגרת מיקוד גלויה (${ow}px)`);
    await c.close();
  });

  await step("שגיאת טופס בעברית", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/team");
    await p.locator("#tm-title").waitFor();
    await p.getByRole("button", { name: "הוספה ללוח" }).click();
    const err = p.locator("#tm-title-a86err");
    await err.waitFor();
    ok((await err.textContent()) === "צריך למלא את השדה הזה.", "הודעה בעברית ליד השדה");
    ok((await p.locator("#tm-title").getAttribute("aria-invalid")) === "true", "aria-invalid");
    ok(((await p.locator("#tm-title").getAttribute("aria-describedby")) ?? "").includes("tm-title-a86err"), "aria-describedby מקשר להודעה");
    ok(await p.evaluate(() => document.activeElement?.id === "tm-title"), "המיקוד עבר לשדה הראשון");
    await p.waitForFunction(() => (document.getElementById("a86-live-a")?.textContent ?? "").includes("יש לתקן"), null, { timeout: 3000 });
    ok(true, "השגיאה הוכרזה לקורא מסך");
    ok((await p.locator("#tm-date-a86err").count()) === 1, "גם שדה התאריך סומן");
    await p.locator("#tm-title").fill("פעולת בדיקה");
    await p.waitForTimeout(100);
    ok((await err.count()) === 0 && (await p.locator("#tm-title").getAttribute("aria-invalid")) === null, "ההודעה נעלמת כשמתקנים");
    await c.close();
  });

  await step("מתגי נוחות והודעה שנשארת", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/comfort");
    await p.locator("#cw-dys").waitFor();
    await p.locator("#cw-dys").check();
    ok((await p.evaluate(() => document.documentElement.dataset.dys)) === "1", "מצב דיסלקציה פעיל מיד");
    const ff = await p.evaluate(() => getComputedStyle(document.body).wordSpacing);
    ok(ff !== "0px" && ff !== "normal", `ריווח מילים בדיסלקציה (${ff})`);
    await p.locator("#cw-plain").check();
    await p.locator("#cw-hold").check();
    ok((await p.evaluate(() => [document.documentElement.dataset.plain, document.documentElement.dataset.toasthold].join())) === "1,1", "עברית פשוטה והודעות שנשארות פעילים");
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("scout.comfort")));
    ok(saved.dyslexia && saved.plain && saved.toastHold, "נשמר במכשיר");
    // לשלב הסיכום ושמירה בחשבון: ההודעה לא נעלמת לבד
    for (let i = 0; i < 6 && !(await p.getByRole("button", { name: "שמירה בחשבון" }).count()); i++) {
      const next = p.getByRole("button", { name: /הבא|המשך/ }).last();
      if (!(await next.count())) break;
      await next.click();
    }
    await p.getByRole("button", { name: "שמירה בחשבון" }).click();
    const t = p.getByText("ההעדפות נשמרו בחשבון");
    await t.waitFor();
    await p.waitForTimeout(12_000);
    ok(await t.isVisible(), "ההודעה עדיין גלויה אחרי 12 שניות");
    const g = await call("GET", "/api/lux/comfort", admin.token);
    ok(g.body?.prefs?.dyslexia === true && g.body?.prefs?.toastHold === true, "נשמר גם בחשבון");
    await call("PUT", "/api/lux/comfort", admin.token, {});
    await c.close();
  });

  await step("200% בלי גלילה במסך רחב", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin, { comfort: { fs: "200", dyslexia: true } });
    for (const r of ["/", "/library", "/accessibility"]) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(500);
      ok((await p.evaluate(() => document.documentElement.dataset.fs)) === "200", "גודל 200% פעיל " + r);
      await noScroll(p, "200% " + r, 1280);
    }
    await c.close();
  });

  await step("הארכת התחברות", async () => {
    const exp = JSON.parse(Buffer.from(admin.token.split(".")[1], "base64url").toString()).exp * 1000;
    const shift = exp - Date.now() - 4 * 60_000; // השעון בדף: ארבע דקות לפני הפקיעה
    const { c, p } = await mk({ width: 1280, height: 900 }, admin, { clockShift: shift });
    await p.goto(B + "/library");
    const dlg = p.getByRole("alertdialog", { name: "ההתחברות עומדת לפוג" });
    await dlg.waitFor({ timeout: 10_000 });
    ok((await p.getByRole("alertdialog").count()) === 1, "אזהרה אחת לפני פקיעה");
    await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.activeElement?.textContent?.trim() === "הישארו מחוברים"), "המיקוד על כפתור ההארכה");
    await p.waitForFunction(() => (document.getElementById("a86-live-a")?.textContent ?? "").includes("תפוג"), null, { timeout: 3000 });
    ok(true, "האזהרה הוכרזה");
    await axe(p, "אזהרת הארכה");
    const tokOf = () => JSON.parse(sessionStorage.getItem("scout.session") || localStorage.getItem("scout.session") || "{}").token;
    const before = await p.evaluate(tokOf);
    await p.getByRole("button", { name: "הישארו מחוברים" }).click();
    await p.waitForFunction((b) => JSON.parse(sessionStorage.getItem("scout.session") || localStorage.getItem("scout.session") || "{}").token !== b, before, { timeout: 10_000 });
    ok(true, "אסימון חדש נשמר");
    await p.waitForFunction(() => (document.getElementById("a86-live-p")?.textContent ?? "").includes("הוארכה"), null, { timeout: 3000 });
    ok(await p.getByText("נשארתם מחוברים.").isVisible(), "הוכרז שההתחברות הוארכה");
    await c.close();
    const d = await mk({ width: 1280, height: 900 }, admin, { clockShift: shift });
    await d.p.goto(B + "/library");
    await d.p.getByRole("button", { name: "לא עכשיו" }).click();
    ok((await d.p.getByRole("alertdialog").count()) === 0, "\"לא עכשיו\" סוגר את האזהרה");
    await d.c.close();
  });

  await step("גודל מטרות ו-הצהרת נגישות", async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const r of ["/", "/library", "/comfort", "/team"]) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(600);
      const small = await p.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll("main button, main [role=button], main input[type=checkbox], main input[type=radio], main select")) {
          const b = el.getBoundingClientRect();
          if (b.width === 0 || b.height === 0 || getComputedStyle(el).visibility === "hidden") continue;
          if (b.width < 23.5 || b.height < 23.5) out.push((el.getAttribute("aria-label") || el.textContent || el.id || el.tagName).trim().slice(0, 24) + ` ${Math.round(b.width)}x${Math.round(b.height)}`);
        }
        return out.slice(0, 4);
      });
      ok(small.length === 0, `מטרות לפחות 24px ${r} ${small.join(", ")}`);
    }
    await p.goto(B + "/accessibility");
    await p.locator(".a86-crit").first().waitFor();
    ok((await p.locator(".a86-crit tbody tr").count()) >= 8, "טבלת קריטריונים");
    ok((await p.locator(".a86-check li").count()) >= 8, "רשימת בדיקה ידנית");
    ok(await p.getByText("נבדק אוטומטית").first().isVisible(), "ניסוח זהיר: נבדק אוטומטית");
    ok(await p.getByRole("button", { name: "הקראת העמוד בקול" }).isVisible(), "כפתור הקראה");
    await c.close();
  });

  await step("Word נגיש", async () => {
    const r = await fetch(B + "/api/activities/1/export/docx", { headers: { Authorization: "Bearer " + admin.token } });
    ok(r.status === 200, "ייצוא Word " + r.status);
  });
};

const PAGES = ["/", "/library", "/comfort", "/team", "/accessibility", "/calendar", "/new"];
const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const r of PAGES) {
      await p.goto(B + r);
      await p.locator("main#main").waitFor();
      await p.waitForTimeout(700);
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
MODE = "dark";
REDUCED = false;
for (const ex of [{ name: "dyslexia+200%", comfort: { fs: "200", dyslexia: true } }, { name: "plain+hold", comfort: { plain: true, toastHold: true } }, { name: "contrast:more", contrast: true }]) {
  EXTRA = ex;
  await visual();
}
console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
if (errors.length) fails++;
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
