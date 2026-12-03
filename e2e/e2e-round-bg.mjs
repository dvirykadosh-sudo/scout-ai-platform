// שלב 85: בדיקת דפדפן לנייד ועבודה בלי קליטה. פונקציונליות פעם אחת:
// service worker שומר מראש את "במכשיר" ו"מצב שטח"; פעולה שנפתחה נפתחת שוב בלי רשת; עמוד שלא נשמר נופל ל"במכשיר";
// מצב שטח מהמכשיר, החלקה בין שלבים ומצב שמש; הערה שנכתבה בלי קליטה נשלחת פעם אחת כשהקליטה חוזרת;
// שיתוף מוואטסאפ מנוקה ומזהה קישור לאתר; מניפסט ואייקונים; תקציב משקל לעמוד הראשי ורשת 3G איטית;
// מכשיר ישן (320px) ואזורי מגע של 44px. אחר כך axe וגלישה אופקית ב-390px בחמשת המצבים.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bg.mjs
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

const SFX = Date.now().toString(36).slice(-4);
const PW = "Str0ng!Passw0rd-85";
const csv = `שם,שם משתמש,תפקיד,שכבות\nמדריכת שטח,fieldg${SFX},מדריך,`;
const pv = await post("/api/admin/users/import", admin.token, { csv, mode: "preview" });
const cr = (await post("/api/admin/users/import", admin.token, { csv, mode: "apply", confirm: pv.body.phrase })).body.created[0];
let GL = await post("/api/auth/login", null, { username: cr.username, password: cr.tempPassword });
await post("/api/auth/change-password", GL.body.token, { currentPassword: cr.tempPassword, newPassword: PW });
GL = await post("/api/auth/login", null, { username: cr.username, password: PW });
const guide = GL.body;
ok(!!guide?.token, "מדריכה נוצרה");
const lst = (await call("GET", "/api/activities")).body;
const acts = (Array.isArray(lst) ? lst : lst?.items ?? lst?.activities ?? lst?.results ?? []).filter((a) => (a.stages?.length ?? 0) >= 2 || a.id);
const A1 = acts[0].id, A2 = acts[1].id;
ok(A1 && A2 && A1 !== A2, "שתי פעולות במאגר");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
let REDUCED = false;
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
const mk = async (vp, who, extra = {}) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: REDUCED ? "reduce" : "no-preference", ...extra });
  await c.addInitScript(([sess, mm]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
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

const swReady = async (p) => {
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // ההתקנה שומרת מראש עמודים ונכסים: מחכים שהמטמון יתמלא
  await p.waitForFunction(async () => (await caches.match("/device")) && (await caches.match("/field")), null, { timeout: 30000 });
};

const functional = async () => {
  await step("service worker: שמירה מראש, ופעולה שנפתחה נפתחת גם בלי רשת", async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, guide, { hasTouch: true, isMobile: true });
    await p.goto(B + "/library");
    await swReady(p);
    ok(true, "עמודי 'במכשיר' ו'מצב שטח' נשמרו מראש");
    await p.goto(B + `/library/${A1}`);
    await p.locator("h1").first().waitFor();
    const title = (await p.locator("article h1").first().innerText()).trim();
    await p.waitForFunction((id) => new Promise((res) => { const r = indexedDB.open("maoz85"); r.onsuccess = () => { try { const g = r.result.transaction("activities").objectStore("activities").get(id); g.onsuccess = () => res(!!g.result); g.onerror = () => res(false); } catch { res(false); } }; r.onerror = () => res(false); }), A1, { timeout: 10000 });
    ok(true, "הפעולה נשמרה במכשיר (IndexedDB)");
    await c.setOffline(true);
    await p.reload();
    await p.getByText(/אין חיבור לאינטרנט/).first().waitFor({ timeout: 8000 });
    // העמוד הדינמי לא נשמר במטמון (תוכן אישי), ולכן נפתחת הגרסה ששמורה במכשיר: בעמוד הפעולה, או בקורא של "במכשיר"
    await p.getByRole("heading", { name: title }).first().waitFor({ timeout: 20000 });
    ok(true, "בלי רשת: הפעולה נפתחת מהמכשיר");
    ok((await p.locator(".s85-stages li, .stage, article").count()) > 0, "עם השלבים");
    // עמוד שלא נשמר → "במכשיר", עם הפעולה השמורה ברשימה
    await p.goto(B + `/library/${A2}`).catch(() => {});
    await p.getByRole("heading", { name: "האתר במכשיר שלי" }).waitFor({ timeout: 8000 });
    await p.getByText(/לא נשמר במכשיר/).waitFor({ timeout: 8000 });
    ok(true, "עמוד שלא נשמר: נופל ל'במכשיר' עם הסבר");
    await p.locator(".s85-item").getByText(title).first().waitFor({ timeout: 8000 });
    ok(true, "הפעולה השמורה מופיעה ברשימה");
    // מצב שטח מהמכשיר
    await p.goto(B + `/field?id=${A1}`);
    // הנתונים מגיעים מהמטמון של ה-service worker (אם הפעולה נשמרה שם) או מ-IndexedDB; בשני המקרים מצב השטח עובד
    await p.locator("#field-stage").waitFor({ timeout: 8000 });
    ok(/שלב 1/.test(await p.locator("#field-stage").innerText()), "מצב שטח נפתח בלי רשת");
    const h1 = await p.locator("#field-stage").innerText();
    await p.evaluate(() => {
      const el = document.querySelector(".field-main");
      const mk = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 });
      el.dispatchEvent(new TouchEvent("touchstart", { touches: [mk(300)], changedTouches: [mk(300)], bubbles: true }));
      el.dispatchEvent(new TouchEvent("touchend", { touches: [], changedTouches: [mk(120)], bubbles: true }));
    });
    await p.waitForFunction((h) => document.querySelector("#field-stage")?.textContent !== h, h1, { timeout: 4000 });
    ok(/שלב 2/.test(await p.locator("#field-stage").innerText()), "החלקה שמאלה: השלב הבא");
    await p.getByRole("button", { name: "מצב שמש חזקה" }).click();
    ok(await p.evaluate(() => document.documentElement.classList.contains("s85-sun")), "מצב שמש חזקה");
    await p.waitForTimeout(300);
    const bg = await p.evaluate(() => getComputedStyle(document.querySelector(".field-root") || document.body).backgroundColor);
    ok(bg === "rgb(255, 255, 255)", `רקע לבן במצב שמש (${bg})`);
    await p.getByRole("button", { name: "מצב שמש חזקה" }).click();
    await c.setOffline(false);
    await c.close();
  });

  await step("תור שינויים: הערה בלי קליטה נשלחת פעם אחת כשהקליטה חוזרת", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, guide);
    await p.goto(B + `/library/${A1}`);
    await swReady(p);
    const sec = p.locator("section").filter({ has: p.locator("#notes-title") });
    await sec.scrollIntoViewIfNeeded();
    await c.setOffline(true);
    const box = sec.locator("textarea").first();
    await box.fill("הערה מהשטח בלי קליטה " + SFX);
    await sec.getByRole("button", { name: /הוספ|שמיר|שליח/ }).first().click();
    await p.getByText("ההערה נשמרה במכשיר").waitFor({ timeout: 6000 });
    await p.locator(".s85-net").getByText(/1 שינויים מחכים/).waitFor({ timeout: 6000 });
    ok(true, "אין קליטה: ההערה בתור, והאינדיקטור מראה שינוי שמחכה");
    await c.setOffline(false);
    await p.locator(".s85-net").getByText(/נשלחו 1 שינויים/).waitFor({ timeout: 10000 });
    const notes = await call("GET", `/api/activities/${A1}/notes`, guide.token);
    const n = JSON.stringify(notes.body).split("הערה מהשטח בלי קליטה " + SFX).length - 1;
    ok(n === 1, `ההערה נשמרה בשרת פעם אחת (${n})`);
    await c.close();
  });

  await step("שיתוף מוואטסאפ, מניפסט ועמוד 'במכשיר'", async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, guide, { hasTouch: true, isMobile: true });
    const wa = `[12/03/2026, 10:15] דנה: הנה הפעולה ששלחתי ${B}/library/${A1}\n[12/03/2026, 10:16] רון: מעולה, תתקשרו 050-1234567\n<המדיה הושמטה>`;
    await p.goto(B + "/share-target?text=" + encodeURIComponent(wa));
    await p.getByRole("link", { name: "פתיחת הפעולה באתר" }).waitFor();
    ok(true, "קישור לפעולה באתר זוהה");
    const t = await p.locator("#sh-text").inputValue();
    ok(!/050-1234567|\[12\/03|דנה:|המדיה הושמטה/.test(t), `תחיליות וואטסאפ, טלפון והודעות מערכת נוקו: "${t.slice(0, 60)}"`);
    const man = (await call("GET", "/manifest.webmanifest")).body;
    ok(man.shortcuts.some((s) => s.url === "/field") && man.shortcuts.some((s) => s.url === "/quick"), "קיצורים: פעולה מהירה ומצב שטח");
    ok(["192x192", "384x384", "512x512"].every((s) => man.icons.some((i) => i.sizes === s)) && man.display_override?.includes("standalone"), "אייקונים ומצב standalone");
    await p.goto(B + "/device");
    ok((await p.locator('link[rel="apple-touch-icon"]').count()) >= 1, "אייקון למסך הבית באייפון");
    await p.getByRole("heading", { name: "האתר במכשיר שלי" }).waitFor();
    await p.getByRole("button", { name: "מחיקת המטמון המקומי" }).click();
    await p.getByRole("button", { name: "כן, למחוק הכול מהמכשיר" }).click();
    await p.getByText("המטמון המקומי נמחק").waitFor();
    ok(true, "מחיקת המטמון המקומי בשתי לחיצות (בלי חלון קופץ)");
    await p.getByRole("checkbox", { name: "מצב קל" }).check();
    ok(await p.evaluate(() => document.documentElement.classList.contains("lite")), "מצב קל הופעל");
    await p.getByRole("checkbox", { name: "מצב קל" }).uncheck();
    await c.close();
  });

  await step("תקציב משקל ורשת 3G איטית לעמוד הראשי", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "he-IL" });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Network.enable");
    const types = new Map();
    let js = 0;
    let total = 0;
    cdp.on("Network.responseReceived", (e) => types.set(e.requestId, e.type));
    cdp.on("Network.loadingFinished", (e) => {
      total += e.encodedDataLength;
      if (types.get(e.requestId) === "Script") js += e.encodedDataLength;
    });
    await p.goto(B + "/", { waitUntil: "networkidle" });
    const BUDGET = { js: 420 * 1024, total: 800 * 1024 };
    ok(js <= BUDGET.js, `JS בעמוד הראשי: ${Math.round(js / 1024)}KB (תקציב ${BUDGET.js / 1024}KB)`);
    ok(total <= BUDGET.total, `סה"כ בעמוד הראשי: ${Math.round(total / 1024)}KB (תקציב ${BUDGET.total / 1024}KB)`);
    await ctx.close();
    const slow = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "he-IL" });
    const s = await slow.newPage();
    const c2 = await slow.newCDPSession(s);
    await c2.send("Network.enable");
    await c2.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: (500 * 1024) / 8, uploadThroughput: (500 * 1024) / 8 });
    const t0 = Date.now();
    await s.goto(B + "/", { waitUntil: "commit" });
    await s.locator("h1").first().waitFor({ timeout: 20000 });
    const ms = Date.now() - t0;
    ok(ms < 8000, `3G איטי: הכותרת הראשית מופיעה אחרי ${(ms / 1000).toFixed(1)} שניות (עד 8)`);
    await slow.close();
  });

  await step("מכשיר ישן (320px) ואזורי מגע", async () => {
    const { c, p } = await mk({ width: 320, height: 568 }, guide, { hasTouch: true, isMobile: true });
    for (const path of ["/", "/library", `/library/${A1}`, "/device", "/field", `/field?id=${A1}`]) {
      await p.goto(B + path);
      await p.locator("h1").first().waitFor();
      await p.waitForTimeout(500);
      await noScroll320(p, path);
    }
    await p.goto(B + `/field?id=${A1}`);
    await p.locator(".field-controls .btn").first().waitFor();
    const small = await p.evaluate(() =>
      [...document.querySelectorAll(".field-controls .btn, .field-steps button, .sh-dock-btn, .a11y-btn")]
        .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden")
        .map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 20), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) }))
        .filter((x) => x.h < 44 || x.w < 44),
    );
    ok(small.length === 0, `מצב שטח: כל הכפתורים לפחות 44px ${JSON.stringify(small.slice(0, 4))}`);
    await p.goto(B + "/library");
    const dock = await p.evaluate(() => [...document.querySelectorAll(".sh-dock-btn")].filter((e) => e.getClientRects().length).map((e) => Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height)));
    ok(dock.length > 0 && dock.every((x) => x >= 44), `דוק תחתון: אזורי מגע ${dock.join(",")}`);
    await c.close();
  });
};
const noScroll320 = async (p, label) => {
  const o = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  ok(o.sw <= o.cw, `320px בלי גלילה אופקית: ${label} (${o.sw}/${o.cw})`);
};

const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, guide, { hasTouch: true, isMobile: true });
    await p.goto(B + `/library/${A1}`);
    await p.locator("article h1").first().waitFor();
    for (const [path, label, wait] of [["/device", "במכשיר", "h1"], ["/field", "מצב שטח: רשימה", "h1"], [`/field?id=${A1}`, "מצב שטח מהמכשיר", "#field-stage"], ["/share-target?text=" + encodeURIComponent("פעולה על אחריות לכיתה ו׳ עם משחק פתיחה ושיחה במעגל, ואחר כך סיכום קצר"), "שיתוף לאתר", "#sh-text"]]) {
      await p.goto(B + path);
      await p.locator(wait).first().waitFor();
      await p.waitForTimeout(600);
      await noScroll(p, label);
      await axe(p, `${label} (390)`);
    }
    await p.goto(B + `/field?id=${A1}`);
    await p.getByRole("button", { name: "מצב שמש חזקה" }).click();
    await p.waitForTimeout(300);
    await axe(p, "מצב שמש חזקה (390)");
    await p.getByRole("button", { name: "מצב שמש חזקה" }).click();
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
