// שלב 84: בדיקת דפדפן ל"מעוז חכם". פונקציונליות פעם אחת (כהה, מסך רחב):
// סלנג ו"הבנתי", מקורות, אגודל (ונכנס לרשימת הפערים), תשובות קצרות ומצב בלי AI (נשמרים במכשיר), "צריך פעולה" → מחולל,
// הקשר מהעמוד (שאלה על הפעולה הפתוחה), תיקון ניסוח, ואדמין: הרצת מדד הדיוק, סגירת פער בתשובת שבט, הגדרת מצב בלי AI.
// אחר כך axe וגלישה אופקית ב-390px בחלון השיחה, בתיקון הניסוח ובמסך האדמין, בחמשת המצבים.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bf.mjs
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

const lst = (await call("GET", "/api/activities", admin.token)).body;
const actId = (Array.isArray(lst) ? lst : lst?.items ?? lst?.activities ?? lst?.results ?? [])[0]?.id;
ok(!!actId, "יש פעולה במאגר להקשר מהעמוד");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
let REDUCED = false;
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
const mk = async (vp, who) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: REDUCED ? "reduce" : "no-preference" });
  await c.addInitScript(([sess, mm]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "on");
      localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
    } catch {}
  }, [JSON.stringify({ token: who.token, user: who.user }), m]);
  const p = await c.newPage();
  p.on("dialog", (d) => { errors.push("dialog: " + d.message().slice(0, 80)); d.dismiss(); });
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
const tabs = async (p) => (await p.getByRole("tab").allInnerTexts()).map((t) => t.trim());

const openChat = async (p) => {
  await p.locator(".lux-mascot-btn").click();
  await p.getByRole("button", { name: "שאלו אותי" }).click();
  await p.locator(".eg-input").waitFor();
};
const say = async (p, q) => {
  const n = await p.locator(".eg-msg.is-eagle:not(.eg-typing)").count();
  await p.locator(".eg-input").fill(q);
  await p.keyboard.press("Enter");
  await p.waitForFunction((n) => document.querySelectorAll(".eg-msg.is-eagle:not(.eg-typing)").length > n, n, { timeout: 15000 });
  return p.locator(".eg-msg.is-eagle:not(.eg-typing)").last();
};

const functional = async () => {
  await step("מדריך: סלנג, מקורות, אגודל ושאלות המשך", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library");
    await openChat(p);
    const a = await say(p, "יש לך צ'יזבט?");
    ok((await a.innerText()).includes("סיפור"), "סלנג: 'צ'יזבט' הובן כסיפור");
    const b = await say(p, "יש לך פעולה על אחריות?");
    ok((await b.locator(".eg-sources a").count()) >= 1, "מקורות עם קישור לפעולה");
    ok((await b.locator(".eg-chip").count()) === 3, "שלוש שאלות המשך");
    ok(/מהמאגר המקומי/.test(await b.locator(".eg-label").innerText()), "תווית: מהמאגר המקומי");
    await b.getByRole("button", { name: "התשובה לא עזרה" }).click();
    await b.getByText("השאלה תגיע לצוות").waitFor();
    ok((await b.getByRole("button", { name: "התשובה לא עזרה" }).getAttribute("aria-pressed")) === "true", "👎 נלחץ ומסומן");
    await c.close();
  });

  await step("העדפות: תשובות קצרות ובלי AI נשמרות במכשיר", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library");
    await openChat(p);
    await p.getByLabel("תשובות קצרות").check();
    await p.getByLabel("בלי AI (רק מהמאגר)").check();
    let body = null;
    p.on("request", (r) => { if (r.url().includes("/api/lux/eagle/ask")) body = JSON.parse(r.postData() || "{}"); });
    const a = await say(p, "החניכים משתוללים ולא נרגעים");
    ok(body?.length === "short" && body?.mode === "local", `הבקשה נשלחה קצרה ובלי AI (${JSON.stringify(body && { l: body.length, m: body.mode })})`);
    ok(/בלי AI/.test(await a.locator(".eg-label").innerText()), "תווית מצב בלי AI");
    await p.reload();
    await openChat(p);
    ok(await p.getByLabel("תשובות קצרות").isChecked(), "ההעדפה נשמרה אחרי רענון");
    await p.getByLabel("תשובות קצרות").uncheck();
    await p.getByLabel("בלי AI (רק מהמאגר)").uncheck();
    await c.close();
  });

  await step("צריך פעולה → מחולל, והקשר מהעמוד", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + `/library/${actId}`);
    await openChat(p);
    const a = await say(p, "כמה זמן זה לוקח?");
    ok(/דקות/.test(await a.innerText()), "שאלה על הפעולה שבעמוד נענתה ממנה");
    ok((await a.locator(`.eg-sources a[href="/library/${actId}"]`).count()) === 1, "המקור הוא הפעולה שבעמוד");
    const g = await say(p, "צריך פעולה על בינה מלאכותית");
    const link = g.locator('.eg-open[href^="/?topic="]');
    ok((await link.count()) === 1, "קישור למחולל עם הנושא");
    await link.click();
    await p.waitForURL(/topic=/);
    ok(true, "המחולל נפתח עם הנושא");
    await c.close();
  });

  await step("תיקון ניסוח", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/library");
    await openChat(p);
    await p.locator(".eg-head").getByRole("button", { name: "תיקון ניסוח" }).click();
    await p.getByLabel("הדביקו טקסט (עד 5,000 תווים)").fill("מישהוא אמר  ,שהכרות זה חשוב!!!");
    await p.getByRole("button", { name: "תיקון כתיב ופיסוק" }).click();
    await p.locator(".eg-proof-text").getByText("מישהו אמר, שהיכרות זה חשוב!").waitFor();
    ok(true, "הטקסט תוקן, עם רשימת שינויים");
    await p.getByRole("button", { name: "חזרה לשיחה" }).click();
    await p.locator(".eg-input").waitFor();
    await c.close();
  });

  await step("אדמין: מדד דיוק, סגירת פער, מצב בלי AI", async () => {
    await post("/api/lux/eagle/ask", null, { q: "מה הקוד לארון הציוד בזבנגלו" });
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/admin#maoz");
    const sec = p.locator("#maoz");
    await sec.scrollIntoViewIfNeeded();
    await sec.getByRole("heading", { name: "מעוז חכם" }).waitFor();
    await sec.getByRole("button", { name: "הרצת מדד הדיוק" }).click();
    await sec.locator(".n84-eval").waitFor({ timeout: 60000 });
    const acc = Number(/([\d.]+)%/.exec(await sec.locator(".n84-eval strong").first().innerText())?.[1]);
    ok(acc >= 97, `מדד הדיוק ${acc}%`);
    const row = sec.locator(".n84-row").filter({ hasText: "זבנגלו" });
    await row.getByRole("button", { name: /כתיבת תשובה/ }).click();
    await sec.getByLabel(/^התשובה/).fill("הקוד אצל רכז השבט. לא שולחים אותו בקבוצות.");
    await sec.getByRole("button", { name: "שמירת תשובה" }).click();
    await p.getByText("התשובה נשמרה").waitFor();
    ok(true, "פער נסגר בתשובת שבט");
    const r = await post("/api/lux/eagle/ask", null, { q: "בזבנגלו, מה הקוד לארון הציוד?" });
    ok(r.body?.topic === "tribe", `מעכשיו נענה מהתשובה (${r.body?.topic})`);
    await sec.getByText("מצב בלי AI לכל האתר").click();
    await p.getByText("מעוז עונה עכשיו רק מהמאגר").waitFor();
    ok((await call("GET", "/api/lux/eagle/info")).body?.noAi === true, "מצב בלי AI הופעל לכל האתר");
    await call("PUT", "/api/admin/n84/settings", admin.token, { noAi: false });
    await c.close();
  });
};

const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    await p.goto(B + `/library/${actId}`);
    await openChat(p);
    await say(p, "יש לך פעולה על אחריות?");
    await noScroll(p, "חלון השיחה");
    await axe(p, "חלון השיחה (390)");
    await p.locator(".eg-head").getByRole("button", { name: "תיקון ניסוח" }).click();
    await p.getByLabel("הדביקו טקסט (עד 5,000 תווים)").fill("מישהוא אמר  ,שזה חשוב!!!");
    await p.getByRole("button", { name: "תיקון כתיב ופיסוק" }).click();
    await p.locator(".eg-proof-text").waitFor();
    await noScroll(p, "תיקון ניסוח");
    await axe(p, "תיקון ניסוח (390)");
    await p.goto(B + "/admin#maoz");
    await p.locator("#maoz").scrollIntoViewIfNeeded();
    await p.locator("#maoz .n84-stats").waitFor();
    await noScroll(p, "אדמין: מעוז חכם");
    await axe(p, "אדמין: מעוז חכם (390)");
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
