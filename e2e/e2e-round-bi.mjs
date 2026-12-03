// שלב 87: בדיקת דפדפן לעיצוב ולחוויית המשתמש. פונקציונליות פעם אחת:
// פלטת פקודות (Ctrl+K): חיפוש עמוד, פעולה מהמאגר ופקודה, מקלדת, Esc והחזרת מיקוד; "ביטול" במחיקת תבנית וואטסאפ ובמחיקת מסמך;
// שלד טעינה ומצב ריק בלוח הצוות; "מה עושים עכשיו" בבית; טיפ "ידעת ש..." שנסגר ונשאר סגור; מדריך סגנון חי;
// מצב כהה/בהיר לפי שעה; מיקרו-אינטראקציה שכבויה בהפחתת תנועה.
// אחר כך axe וגלישה אופקית ב-390px בעמודים המרכזיים בחמשת המצבים.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bi.mjs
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
  await step("פלטת פקודות", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library");
    await p.locator("main#main").waitFor();
    await p.waitForTimeout(1200);
    const opener = p.getByRole("button").first();
    await opener.focus();
    const before = await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 60));
    await p.keyboard.press("Control+k");
    const dlg = p.getByRole("dialog", { name: "פלטת פקודות", exact: true });
    await dlg.waitFor();
    const box = p.getByRole("combobox", { name: "חיפוש עמוד, פעולה, מסמך או פקודה" });
    ok(await box.evaluate((el) => el === document.activeElement), "המיקוד בתיבת החיפוש");
    ok((await p.locator("#cmdk-list").getByRole("option").count()) > 3, "בלי חיפוש: אחרונים, פקודות ועמודים");
    await axe(p, "פלטת פקודות");
    await box.press("Escape");
    await dlg.waitFor({ state: "hidden" });
    ok((await p.evaluate(() => document.activeElement?.outerHTML.slice(0, 60))) === before, "Esc סוגר ומחזיר את המיקוד");
    // חיפוש פעולה מהמאגר
    const act = (await call("GET", "/api/activities?pageSize=1", admin.token)).body;
    const word = String(act?.items?.[0]?.title ?? "פעולה");
    const sr = await call("GET", "/api/search/smart?q=" + encodeURIComponent(word));
    ok(sr.body?.results?.length > 0, `החיפוש החכם מוצא את "${word}" (${sr.status} ${sr.body?.results?.length})`);
    await p.keyboard.press("Control+k");
    await box.fill(word);
    const opt = p.locator("#cmdk-list").getByRole("option").filter({ hasText: "פעולה במאגר" }).first();
    await opt.waitFor({ timeout: 6000 });
    ok(true, `נמצאה פעולה במאגר ל"${word}"`);
    const target = await opt.getAttribute("id");
    await box.press("ArrowDown");
    for (let i = 0; i < 14; i++) {
      if ((await box.getAttribute("aria-activedescendant")) === target) break;
      await box.press("ArrowDown");
    }
    ok((await box.getAttribute("aria-activedescendant")) === target, "ניווט בחיצים מסמן את האפשרות (aria-activedescendant)");
    await box.press("Enter");
    await p.waitForURL(/\/library\/\d+/, { timeout: 8000 });
    ok(true, "Enter פותח את הפעולה");
    // פקודה: החלפת מצב כהה/בהיר
    const wasLight = await p.evaluate(() => document.documentElement.classList.contains("light"));
    await p.keyboard.press("Control+k");
    await box.fill("כהה");
    await p.locator("#cmdk-list").getByRole("option", { name: /החלפת מצב כהה/ }).click();
    await p.waitForTimeout(200);
    ok((await p.evaluate(() => document.documentElement.classList.contains("light"))) !== wasLight, "פקודה מהפלטה מחליפה מצב תצוגה");
    await c.close();
  });

  await step("ביטול במחיקת תבנית", async () => {
    const t = await call("POST", "/api/admin/wa/templates", admin.token, { name: "תבנית לביטול 87", category: "כללי", body: "שלום {{שם_מדריך}}" });
    ok(t.status === 200 || t.status === 201, "נוצרה תבנית " + t.status);
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/whatsapp");
    await p.getByRole("tab", { name: "תבניות" }).click();
    const del = p.getByRole("button", { name: "מחיקת התבנית תבנית לביטול 87" });
    await del.waitFor();
    let dialogs = 0;
    p.on("dialog", () => dialogs++);
    await del.click();
    await p.getByText('התבנית "תבנית לביטול 87" נמחקה').waitFor();
    ok((await del.count()) === 0 && dialogs === 0, "נעלמה מיד, בלי חלון \"בטוח?\"");
    await p.getByRole("button", { name: "ביטול", exact: true }).click();
    await del.waitFor();
    ok(true, "ביטול מחזיר אותה");
    const still = (await call("GET", "/api/admin/wa/templates", admin.token)).body;
    ok(JSON.stringify(still).includes("תבנית לביטול 87"), "בשרת היא לא נמחקה");
    await del.click();
    await p.waitForTimeout(9000);
    const after = (await call("GET", "/api/admin/wa/templates", admin.token)).body;
    ok(!JSON.stringify(after).includes("תבנית לביטול 87"), "בלי ביטול: נמחקה בשרת אחרי חלון הזמן");
    await c.close();
  });

  await step("ביטול במחיקת מסמך", async () => {
    const d = await call("POST", "/api/write/docs", admin.token, { title: "מסמך לביטול 87" });
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/write");
    const btn = p.getByRole("button", { name: /מחיקה\s*:\s*מסמך לביטול 87/ });
    await btn.waitFor();
    await btn.click();
    await p.getByText('"מסמך לביטול 87" הועבר לסל המחזור').waitFor();
    await p.getByRole("button", { name: "ביטול", exact: true }).click();
    await p.getByText("המסמך חזר").waitFor();
    const docs = (await call("GET", "/api/write/docs", admin.token)).body;
    ok(docs.some((x) => x.title === "מסמך לביטול 87"), "המסמך חזר מסל המחזור");
    ok(d.status < 300, "נוצר מסמך");
    await c.close();
  });

  await step("שלד טעינה ומצב ריק", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.route("**/api/team/events**", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await p.goto(B + "/team");
    await p.locator(".s87-skel").first().waitFor({ timeout: 4000 });
    ok((await p.locator(".s87-skel[aria-busy=true]").count()) > 0, "שלד טעינה עם aria-busy");
    await p.getByText("אין עדיין פעולות בלוח").waitFor({ timeout: 8000 });
    await p.getByRole("button", { name: "להוסיף פעולה ראשונה" }).click();
    ok(await p.evaluate(() => document.activeElement?.id === "tm-title"), "הפעולה המוצעת במצב הריק מובילה לטופס");
    await c.close();
  });

  await step("בית: מה עושים עכשיו, וטיפים", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/");
    const now = p.locator(".s87-now");
    await now.waitFor();
    ok((await now.locator("h2").textContent())?.length > 2 && (await now.getByRole("link").count()) === 1, "כרטיס \"עכשיו\" עם פעולה אחת");
    await p.goto(B + "/library");
    const tip = p.getByRole("complementary", { name: "טיפ" });
    await tip.waitFor();
    const text = await tip.textContent();
    await tip.getByRole("button", { name: "הבנתי" }).click();
    await p.reload();
    await p.locator("main#main").waitFor();
    await p.waitForTimeout(800);
    ok((await tip.count()) === 0 || (await tip.textContent()) !== text, "טיפ שנסגר לא חוזר");
    if (await tip.count()) await tip.getByRole("button", { name: "בלי טיפים" }).click();
    await p.goto(B + "/");
    await p.waitForTimeout(800);
    ok((await p.getByRole("complementary", { name: "טיפ" }).count()) === 0, "\"בלי טיפים\" מכבה בכל האתר");
    await c.close();
  });

  await step("מדריך סגנון חי ושגיאה ידידותית", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/style-guide");
    const row = p.locator(".s87-scale li", { hasText: "--s87-space-4" });
    await row.waitFor();
    await p.waitForFunction(() => [...document.querySelectorAll(".s87-scale li")].some((li) => li.textContent.includes("--s87-space-4") && li.textContent.includes("16px")), null, { timeout: 5000 });
    ok(true, "הטוקנים נקראים מה-CSS");
    await p.locator("#sg-pal ~ ul li").nth(4).waitFor();
    ok((await p.locator(".s87-tokens tbody tr").count()) >= 6, "טבלת ניגודיות");
    ok((await p.locator("#sg-pal ~ ul li").count()) === 5 && !(await p.locator("#sg-pal ~ ul").textContent()).includes("✕"), "ערכת השבט עוברת את בדיקת הניגודיות");
    await p.getByRole("button", { name: "העתקת פרטים לאדמין" }).click();
    await p.getByRole("button", { name: "הועתק ✓" }).waitFor();
    const clip = await p.evaluate(() => navigator.clipboard.readText());
    ok(clip.includes("עמוד: /style-guide") && clip.includes("זמן:"), "פרטי השגיאה הועתקו");
    await axe(p, "מדריך סגנון (1280)");
    await c.close();
  });

  await step("מצב כהה/בהיר לפי שעה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin, { extra: { "scout.theme": "auto", "scout.theme.hours": "1" } });
    await p.goto(B + "/library");
    await p.locator("main#main").waitFor();
    const h = await p.evaluate(() => new Date().getHours());
    const light = await p.evaluate(() => document.documentElement.classList.contains("light"));
    ok(light === (h >= 7 && h < 19), `לפי השעה (${h}): ${light ? "בהיר" : "כהה"}`);
    await p.goto(B + "/comfort");
    await p.getByRole("button", { name: "הבא" }).click();
    await p.getByRole("button", { name: "הבא" }).click();
    ok(await p.locator("#cw-hours").isChecked(), "המתג מסומן באשף");
    await c.close();
  });

  await step("מיקרו-אינטראקציות כבויות בהפחתת תנועה", async () => {
    const c = await browser.newContext({ viewport: { width: 800, height: 700 }, reducedMotion: "reduce" });
    const p = await c.newPage();
    await p.goto(B + "/library");
    await p.locator("main#main").waitFor();
    const tr = await p.evaluate(() => getComputedStyle(document.querySelector("main .btn") ?? document.body).transitionProperty);
    ok(!/transform/.test(tr), `בלי תנועת לחיצה (${tr})`);
    await c.close();
  });
};

const PAGES = ["/", "/library", "/team", "/write", "/style-guide", "/whatsapp"];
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
    await p.keyboard.press("Control+k");
    await p.getByRole("dialog").waitFor();
    await noScroll(p, "פלטת פקודות");
    await axe(p, "פלטת פקודות (390)");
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
