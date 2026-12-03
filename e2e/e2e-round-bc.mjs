// שלב 81: בדיקת דפדפן לעמוד התובנות. פונקציונליות פעם אחת (כהה, מסך רחב): בחירת תקופה (כולל טווח חופשי), מונים עם "איך זה חושב",
// מתג טבלה חלופית בגרף, מפת חום, השבוע (תובנות ו-DNA), מה עובד, השוואת תקופות, יעד חדש עם התקדמות ידנית ומחיקה, הורדת CSV,
// דוח חודשי (טיוטה, חסימת שם חניך, אישור), סיכום שנה להדפסה, ולשונית "מפת השנה" הישנה. ניווט בין לשוניות במקלדת.
// אחר כך axe וגלישה אופקית ב-390px בכל ארבעת המצבים ובהפחתת תנועה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bc.mjs
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const B = process.env.BASE_URL || "http://localhost:5055";
const J = { "Content-Type": "application/json" };
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };
const step = async (n, fn) => { try { await fn(); } catch (e) { fails++; console.log("FAIL", n, "-", e.message.split("\n").slice(0, 3).join(" | ")); } };
const call = (method, p, tok, body) => fetch(B + p, { method, headers: { ...J, ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (p, tok, body) => call("POST", p, tok, body);
const get = (p, tok) => call("GET", p, tok);

const ADMIN_PW = "Strong#Pass99", NEW_PW = "Zq9!Fresh-boss-pw-76";
let L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
if (L.status !== 200) L = await post("/api/auth/login", null, { username: "admin", password: ADMIN_PW });
if (L.body?.user?.mustChangePw) {
  await post("/api/auth/change-password", L.body.token, { currentPassword: ADMIN_PW, newPassword: NEW_PW });
  L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
}
const admin = L.body;
ok(!!admin?.token, "admin נכנס");

/* ───── נתונים: הרצות ביומן ההפעלות ושיבוץ עתידי ───── */
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
const ago = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const acts = (await get("/api/activities?limit=6", admin.token)).body;
const list = Array.isArray(acts) ? acts : acts?.items ?? acts?.activities ?? [];
ok(list.length >= 3, `נמצאו פעולות במאגר (${list.length})`);
let runsOk = 0;
for (let i = 0; i < 8; i++) {
  const a = list[i % 3];
  const r = await post(`/api/activities/${a.id}/runs`, admin.token, { ranOn: ago(2 + i * 4), groupLabel: i % 2 ? "ז' בנים" : "ז' בנות", engagement: (i % 3) + 1, worked: "משחק פתיחה עבד" });
  if (r.status === 201 || r.status === 200) runsOk++;
}
ok(runsOk === 8, `נרשמו 8 הפעלות (${runsOk})`);
await post("/api/me/schedule", admin.token, { activityId: list[0].id, date: ago(-4), time: "17:00", force: true });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
let REDUCED = false;
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
const mk = async (vp) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: REDUCED ? "reduce" : "no-preference" });
  await c.addInitScript(([sess, mm]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
    } catch {}
  }, [JSON.stringify({ token: admin.token, user: admin.user }), m]);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 160)));
  p.on("console", (mm) => mm.type() === "error" && !/favicon|Failed to load resource/.test(mm.text()) && errors.push("console: " + mm.text().slice(0, 160)));
  return { c, p };
};
const tag = () => `${MODE}${REDUCED ? "+reduced" : ""}`;
const noScroll = async (p, label) => {
  const o = await p.evaluate(() => {
    const W = 390;
    const bad = [];
    const clipped = (el) => { for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a); if (/(hidden|clip|auto|scroll)/.test(o.overflowX) || o.position === "fixed") return true; } return false; };
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > W + 1 || r.left < -1) && getComputedStyle(el).position !== "fixed" && !clipped(el)) bad.push((el.getAttribute?.("class") || el.tagName).slice(0, 40) + ":" + Math.round(r.right));
    }
    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bad: bad.slice(0, 4) };
  });
  ok(o.sw <= o.cw && o.bad.length === 0, `390px בלי גלילה אופקית [${tag()}] ${label} (${o.sw}/${o.cw}) ${o.bad.join(", ")}`);
};
const axe = async (p, label) => {
  await p.waitForTimeout(350);
  await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]));
  const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const msg = r.violations.map((v) => v.id + " " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join("; ")).join(" || ");
  ok(r.violations.length === 0, `axe [${tag()}] ${label}` + (msg ? " :: " + msg : ""));
};
const tab = (p, name) => p.getByRole("tab", { name, exact: true });

const functional = async () => {
  const { c, p } = await mk({ width: 1280, height: 900 });
  await step("סקירה", async () => {
    await p.goto(B + "/insights");
    await p.getByRole("heading", { name: "תובנות ומגמות", level: 1 }).waitFor();
    await p.locator(".i81-stat").first().waitFor();
    const n = await p.locator(".i81-stat").first().locator(".i81-stat-n").innerText();
    ok(Number(n) >= 7, `מונה פעולות ב-30 יום (${n})`);
    await p.locator(".i81-stat").first().getByText("איך זה חושב?").click();
    ok(await p.locator(".i81-stat").first().getByText(/נספרת פעם אחת/).isVisible(), "הסבר מתחת למדד נפתח");
    await p.getByRole("radio", { name: "שנה", exact: true }).click();
    await p.getByText(/השנה האחרונה \(365 ימים\)/).waitFor();
    ok(true, "מעבר לתקופה של שנה");
    await p.getByRole("radio", { name: "טווח חופשי" }).click();
    await p.getByLabel("מתאריך").fill(ago(20));
    await p.getByLabel("עד תאריך").fill(ago(0));
    await p.getByRole("button", { name: "הצגה", exact: true }).click();
    await p.getByText(/\(21 ימים\)/).waitFor();
    ok(true, "טווח חופשי של 21 יום");
    const trend = p.locator("#i81-trend-h").locator("xpath=ancestor::section[1]");
    await trend.locator("svg[role=img]").waitFor();
    await trend.getByRole("button", { name: "הצגה כטבלה" }).click();
    ok(await trend.locator("table").isVisible(), "מגמה: מתג לטבלה חלופית");
    ok((await trend.getByRole("button", { name: "הצגה כגרף" }).getAttribute("aria-pressed")) === "true", "מתג הטבלה מסמן aria-pressed");
    await p.locator("#i81-heat-h").scrollIntoViewIfNeeded();
    await p.locator(".i81-heat").waitFor();
    ok(true, "מפת החום נטענת רק כשמגיעים אליה (טעינה עצלה)");
    ok((await p.locator(".i81-heat tbody tr").count()) >= 3, "מפת חום עם שורה לכל שבוע");
    ok(await p.getByText("השוואה לממוצע השבט").isVisible(), "קופסת השוואה לשבט מוצגת");
  });
  await step("ניווט לשוניות במקלדת", async () => {
    await tab(p, "סקירה").focus();
    await p.keyboard.press("ArrowLeft");
    await p.waitForURL(/tab=week/);
    ok(await tab(p, "השבוע").evaluate((e) => e === document.activeElement), "חץ שמאלה עובר ללשונית הבאה ומעביר מיקוד");
    await p.keyboard.press("End");
    await p.waitForURL(/tab=map/);
    ok(true, "End קופץ ללשונית האחרונה");
  });
  await step("השבוע: תובנות, DNA וחזרות", async () => {
    await p.goto(B + "/insights?tab=week");
    await p.locator(".i81-insights li").first().waitFor();
    const n = await p.locator(".i81-insights li").count();
    ok(n >= 1 && n <= 4, `תובנות שבועיות (${n})`);
    ok(await p.locator(".i81-insights li").first().getByText(/^למה:/).isVisible(), "לכל תובנה יש 'למה'");
    await p.getByRole("heading", { name: /DNA הקבוצה/ }).waitFor();
    await p.getByLabel("קבוצה", { exact: true }).selectOption({ index: 1 });
    await p.waitForTimeout(400);
    ok(true, "בחירת קבוצה ב-DNA");
  });
  await step("מה עובד", async () => {
    await p.goto(B + "/insights?tab=works");
    await p.getByText(/פעולות מדורגות:/).waitFor();
    ok(await p.getByRole("heading", { name: "מתודות" }).isVisible(), "מה עובד: מתודות");
  });
  await step("השוואת תקופות", async () => {
    await p.goto(B + "/insights?tab=compare");
    await p.getByRole("button", { name: "השוואה", exact: true }).click();
    await p.locator("#i81-cmp-h").waitFor();
    ok((await p.locator(".i81-table tbody tr").count()) === 6, "טבלת השוואה עם 6 מדדים");
    await p.getByRole("radio", { name: "שתי קבוצות" }).click();
    await p.getByLabel("קבוצה א").selectOption({ index: 1 });
    await p.getByLabel("קבוצה ב").selectOption({ index: 2 });
    await p.getByRole("button", { name: "השוואה", exact: true }).click();
    await p.waitForTimeout(500);
    ok((await p.locator("#i81-cmp-h").innerText()).includes("מול"), "השוואת שתי קבוצות");
  });
  await step("יעדים", async () => {
    await p.goto(B + "/insights?tab=goals");
    await p.getByLabel("יעד חדש").fill("שיחה אישית עם כל חניך");
    await p.getByLabel("כמה פעמים").fill("4");
    await p.getByRole("button", { name: "הוספת יעד" }).click();
    const g = p.locator(".i81-goal", { hasText: "שיחה אישית עם כל חניך" });
    await g.waitFor();
    await g.getByRole("button", { name: /הוספת התקדמות/ }).click();
    await g.getByText("1 מתוך 4").waitFor();
    ok((await g.getByRole("meter").getAttribute("aria-valuenow")) === "25", "התקדמות ידנית: 25%");
    await g.getByRole("button", { name: "מחיקה" }).click();
    await g.waitFor({ state: "detached" });
    ok(true, "מחיקת יעד");
  });
  await step("CSV ודוח חודשי", async () => {
    await p.goto(B + "/insights?tab=reports");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "הורדה כ-CSV" }).click()]);
    const path = await dl.path();
    const txt = (await import("node:fs")).readFileSync(path, "utf8");
    ok(txt.startsWith("﻿תאריך,") && txt.split("\r\n").length > 3, "קובץ CSV ירד עם כותרות בעברית");
    await p.getByRole("button", { name: "בניית טיוטה" }).click();
    const box = p.getByLabel("נוסח הדוח");
    await box.waitFor();
    ok((await box.inputValue()).includes("פעולות:"), "טיוטת דוח נבנתה");
    await p.getByRole("button", { name: "אישור הדוח" }).click();
    await p.getByRole("button", { name: "העתקה" }).waitFor();
    ok(true, "הדוח אושר ומוכן להעתקה");
    await p.getByRole("button", { name: "פתיחה לעריכה" }).click();
    await p.getByRole("button", { name: "אישור הדוח" }).waitFor();
    ok(true, "פתיחה מחדש לעריכה");
  });
  await step("סיכום שנה", async () => {
    await p.goto(B + "/insights/year");
    await p.getByRole("heading", { name: /סיכום שנת הצופים/ }).waitFor();
    ok(await p.getByRole("button", { name: /הדפסה/ }).isVisible(), "כפתור הדפסה");
    await p.emulateMedia({ media: "print" });
    ok(!(await p.getByRole("button", { name: /הדפסה/ }).isVisible()), "בהדפסה הכפתורים מוסתרים");
    await p.emulateMedia({ media: "screen" });
  });
  await step("מפת השנה הישנה", async () => {
    await p.goto(B + "/insights?tab=map");
    await p.getByRole("heading", { level: 1 }).first().waitFor();
    ok(await tab(p, "מפת השנה").getAttribute("aria-selected") === "true", "לשונית מפת השנה מציגה את העמוד של שלב 61");
  });
  await c.close();
};

const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 });
    for (const t of ["overview", "week", "works", "compare", "goals", "reports"]) {
      await p.goto(B + `/insights?tab=${t}`);
      await p.locator("#i81-panel").waitFor();
      await p.waitForTimeout(500);
      await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await p.waitForTimeout(400);
      await noScroll(p, `תובנות: ${t}`);
      await axe(p, `תובנות: ${t} (390)`);
    }
    await p.goto(B + "/insights/year");
    await p.getByRole("heading", { name: /סיכום שנת הצופים/ }).waitFor();
    await noScroll(p, "סיכום שנה");
    await axe(p, "סיכום שנה (390)");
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
