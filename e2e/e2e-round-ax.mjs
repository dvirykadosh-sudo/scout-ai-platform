// שלב 76: בדיקת דפדפן ליומן, לתכנון השנתי ולשיבוץ.
// הפונקציונליות נבדקת פעם אחת (מצב כהה): גרירה מהספרייה, חלופה מהמקלדת, העברת אירוע, חסימה ועקיפה מפורשת, הערה ליום,
// אישור הגעה של מדריך משובץ, שנה, שבוע והדפסה, סדרה חוזרת, ייבוא CSV, קישור מנוי ללוח שנה, ועמוד המחליף הציבורי.
// אחר כך נגישות (axe) וגלישה אופקית ב-390px בכל ארבעת המצבים (כהה, בהיר, ניגודיות גבוהה, חיסכון) ובהפחתת תנועה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-ax.mjs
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
const reg = await post("/api/auth/register", null, { username: "hadas" + Date.now().toString().slice(-5), password: "Str0ng-e2e-pw-76x", displayName: "הדס", acceptTerms: true, signupCode: "maoz2026" });
ok(!!reg.body?.token, "מדריכה שנייה נרשמה");
const hadas = reg.body;

const il = (d = 0) => new Date(Date.now() + d * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Jerusalem" });
const TODAY = il();
const YM = TODAY.slice(0, 7);
const D = (n) => `${YM}-${String(n).padStart(2, "0")}`;

/* ───── נתוני פתיחה דרך ה-API ───── */
const e1 = await post("/api/me/schedule", admin.token, { title: "פעולה לבדיקה", date: TODAY, time: "18:30", durationMin: 45, room: "חדר א", gear: ["ball"], remindDays: 1 });
ok(e1.status === 201 || e1.status === 200, "אירוע פתיחה נוצר");
const e2 = await post("/api/me/schedule", admin.token, { title: "מפגש עם מדריכה", date: TODAY, time: "16:00", durationMin: 60 });
const asg = await post(`/api/me/schedule/${e2.body?.id}/guides`, admin.token, { userId: hadas.user.id });
ok(asg.status === 200 || asg.status === 201, `מדריכה שובצה לאירוע (${asg.status})`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
let REDUCED = false;
const mk = async (vp, who = admin) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: REDUCED ? "reduce" : "no-preference" });
  await c.addInitScript(([sess, mm]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      if (sess) localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
    } catch {}
  }, [who ? JSON.stringify({ token: who.token, user: who.user }) : "", m]);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 160)));
  p.on("console", (mm) => mm.type() === "error" && !/favicon|Failed to load resource/.test(mm.text()) && errors.push("console: " + mm.text().slice(0, 160)));
  return { c, p };
};
const overflow = (p, w) => p.evaluate((W) => {
  const bad = [];
  const clipped = (el) => { for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a); if (/(hidden|clip|auto|scroll)/.test(o.overflowX) || o.position === "fixed") return true; } return false; };
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.right > W + 1 || r.left < -1) && getComputedStyle(el).position !== "fixed" && !clipped(el)) bad.push((el.getAttribute?.("class") || el.tagName).slice(0, 40) + ":" + Math.round(r.right));
  }
  return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bad: bad.slice(0, 4) };
}, w);
const noScroll = async (p, label) => {
  const o = await overflow(p, 390);
  ok(o.sw <= o.cw && o.bad.length === 0, `390px בלי גלילה אופקית [${MODE}${REDUCED ? "+reduced" : ""}] ${label} (${o.sw}/${o.cw}) ${o.bad.join(", ")}`);
};
const axe = async (p, label, ctx) => {
  await p.waitForTimeout(400);
  let b = new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  if (ctx) b = b.include(ctx);
  const r = await b.analyze();
  const msg = r.violations.map((v) => v.id + " " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join("; ")).join(" || ");
  ok(r.violations.length === 0, `axe [${MODE}${REDUCED ? "+reduced" : ""}] ${label}` + (msg ? " :: " + msg : ""));
};
const tab = async (p, name) => {
  await p.getByRole("button", { name, exact: true }).click();
  await p.waitForTimeout(500);
};
const cell = (p, d) => p.locator(`td[data-date="${d}"]`);
const modal = (p) => p.locator("dialog[open], [role=dialog]").first();

const functional = async () => {
  /* ───── לשוניות ולוח חודשי ───── */
  await step("tabs + month", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/calendar`);
    await p.waitForSelector(".cal76-tabs");
    const names = await p.locator(".cal76-tabs button").allInnerTexts();
    ok(names.join(",") === "חודש,שנה,שבוע,תכנון,כלים,הגדרות", `שש לשוניות (${names.join(",")})`);
    ok((await p.locator('.cal76-tabs [aria-pressed="true"]').innerText()) === "חודש", "לשונית חודש פעילה כברירת מחדל");
    await p.waitForSelector(".cal-event");
    ok((await p.locator(".cal-event").first().innerText()).includes("16:00") || (await p.locator(".cal-event").allInnerTexts()).some((t) => t.includes("18:30")), "האירועים מוצגים עם שעה");
    ok((await p.locator(".cal71-alert").count()) === 0, "אין התראת התנגשות בלי התנגשות");
    ok(await p.getByRole("button", { name: "אירוע חדש" }).isVisible(), "כפתור אירוע חדש");
    ok(await p.getByRole("button", { name: /הורדת היומן לטלפון/ }).isVisible(), "כפתור הורדת ICS");
    await c.close();
  });

  /* ───── גרירה מהספרייה, העברת אירוע, חלופה מהמקלדת, חסימה ועקיפה ───── */
  await step("drag + keyboard + block", async () => {
    // מסך גבוה: המגירה והתא היעד בתוך אותו חלון, כמו במסך שולחני אמיתי (HTML5 drag לא מגלל באמצע גרירה בבדיקה)
    const { c, p } = await mk({ width: 1280, height: 1500 });
    await p.goto(`${B}/calendar`);
    await p.waitForSelector(".cal76-dock-list li");
    await p.waitForSelector(".cal-event");
    await p.waitForTimeout(500);
    await p.dragAndDrop(".cal76-dock-list li >> nth=0", `td[data-date="${D(14)}"]`);
    await cell(p, D(14)).locator(".cal-event").first().waitFor({ timeout: 6000 });
    ok((await cell(p, D(14)).locator(".cal-event").count()) === 1, "גרירה מהספרייה ליום 14 שיבצה פעולה");

    await p.dragAndDrop(`td[data-date="${D(14)}"] .cal-event`, `td[data-date="${D(16)}"]`);
    await cell(p, D(16)).locator(".cal-event").first().waitFor({ timeout: 6000 });
    await p.waitForTimeout(500);
    ok((await cell(p, D(14)).locator(".cal-event").count()) === 0 && (await cell(p, D(16)).locator(".cal-event").count()) === 1, "גרירת אירוע העבירה אותו מיום 14 ל-16");

    // חלופה בלי גרירה: מקלדת וקורא מסך
    await p.getByRole("button", { name: /^שיבוץ…/ }).first().click();
    await p.fill("#dock-date", D(18));
    await p.fill("#dock-time", "10:15");
    await p.getByRole("button", { name: "שיבוץ ביומן" }).click();
    await cell(p, D(18)).locator(".cal-event").first().waitFor({ timeout: 6000 });
    ok((await cell(p, D(18)).innerText()).includes("10:15"), "שיבוץ מהטופס הנגיש (בלי גרירה) עם שעה");

    // תאריך חסום
    const blk = await post("/api/me/blocks", admin.token, { dateFrom: D(20), dateTo: D(20), label: "חופשה לבדיקה", kind: "vacation", scope: "mine" });
    ok(blk.status === 201 || blk.status === 200, "חסימת תאריך נוצרה");
    await p.reload();
    await p.waitForSelector(".cal76-dock-list li");
    await p.waitForSelector(".cal-event");
    await p.waitForTimeout(500);
    await cell(p, D(20)).locator(".cal76-blk").waitFor();
    await p.dragAndDrop(".cal76-dock-list li >> nth=0", `td[data-date="${D(20)}"]`);
    await p.getByText("התאריך חסום", { exact: true }).first().waitFor({ timeout: 6000 });
    ok((await cell(p, D(20)).locator(".cal-event").count()) === 0, "שיבוץ ביום חסום נעצר ומבקש אישור (עוד לא נוצר)");
    await p.getByRole("button", { name: "לשבץ בכל זאת" }).click();
    await cell(p, D(20)).locator(".cal-event").first().waitFor({ timeout: 6000 });
    ok(true, "אחרי אישור מפורש האירוע שובץ ביום החסום");
    await c.close();
  });

  /* ───── חלון יום: הערה, וחסימה מהיום ───── */
  await step("day modal", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/calendar`);
    await p.waitForSelector(".cal-event");
    await cell(p, TODAY).locator(".cal-day").click();
    await p.waitForSelector("#day-note");
    await p.fill("#day-note", "הערת בדיקה ליום");
    await p.getByRole("button", { name: "הוספת הערה" }).click();
    await p.getByText("הערת בדיקה ליום").first().waitFor({ timeout: 5000 });
    ok(true, "הערה ליום נוספה");
    await axe(p, "חלון יום", "dialog");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    // עריכת אירוע אישי: נפתח חלון השיבוץ הקיים עם כל השדות, והתאריך הוא תווית ייחודית
    await p.locator(".cal-event", { hasText: "18:30" }).first().click();
    await p.waitForSelector("#sc-title");
    ok((await p.getByLabel("תאריך", { exact: true }).count()) === 1, "התווית 'תאריך' ייחודית בחלון השיבוץ");
    ok(await p.getByRole("button", { name: "החלפת פעולה" }).isVisible(), "כפתור החלפת פעולה בעריכה");
    await c.close();
  });

  /* ───── מדריכה משובצת: רואה, ומאשרת הגעה ───── */
  await step("guide rsvp", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, hadas);
    await p.goto(`${B}/calendar`);
    await p.waitForSelector(".cal76-assigned");
    ok((await p.locator(".cal76-assigned").first().innerText()).includes("מפגש עם מדריכה"), "המדריכה רואה את האירוע שמשובצת אליו");
    await cell(p, TODAY).locator(".cal-day").click();
    await p.getByRole("button", { name: "✓ מגיע/ה", exact: true }).click();
    await p.waitForTimeout(700);
    ok((await p.getByRole("button", { name: "✓ מגיע/ה", exact: true }).getAttribute("aria-pressed")) === "true", "אישור הגעה נשמר (aria-pressed)");
    await c.close();
    const mine = await call("GET", `/api/me/calendar?from=${TODAY}&to=${TODAY}`, admin.token);
    const ev = mine.body?.events?.find((e) => e.id === e2.body.id);
    ok(ev?.guides?.[0]?.status === "yes", "המארגן רואה שהמדריכה אישרה");
  });

  /* ───── שנה ושבוע ───── */
  await step("year + week", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/calendar`);
    await tab(p, "שנה");
    await p.waitForSelector(".cal76-mini");
    ok((await p.locator(".cal76-mini").count()) === 12, "בתצוגת שנה 12 חודשים");
    ok((await p.locator("button.cal76-ydot").count()) >= 3, "ימים עם תוכן הם כפתורים");
    ok((await p.locator(".cal76-holidays summary").count()) === 1, "רשימת חגים מתקפלת");
    await p.locator("button.cal76-ydot").first().click();
    await p.waitForSelector("dialog[open] h3, [role=dialog] h3");
    ok(true, "לחיצה על יום בשנה פותחת את חלון היום");
    await p.keyboard.press("Escape");

    await tab(p, "שבוע");
    await p.waitForSelector(".cal76-agenda");
    ok((await p.locator(".cal76-agenda-day").count()) === 7, "תצוגת שבוע: 7 ימים");
    ok(await p.getByRole("button", { name: "הדפסת השבוע" }).isVisible(), "כפתור הדפסה");
    await p.emulateMedia({ media: "print" });
    ok(!(await p.locator(".cal76-tabs").isVisible()) && (await p.locator(".cal76-agenda").isVisible()), "בהדפסה: הלשוניות מוסתרות והשבוע מוצג");
    await p.emulateMedia({ media: "screen" });
    await c.close();
  });

  /* ───── תכנון: סדרה חוזרת, תכנון לאחור וכיסוי ───── */
  await step("plan", async () => {
    const { c, p } = await mk({ width: 1280, height: 1000 });
    await p.goto(`${B}/calendar`);
    await tab(p, "תכנון");
    await p.getByRole("button", { name: "+ סדרה חדשה" }).click();
    await p.fill("#sr-title", "מפגש שבועי בדיקה");
    await p.fill("#sr-start", D(4));
    await p.fill("#sr-until", D(24));
    await p.fill("#sr-time", "19:00");
    await p.getByRole("button", { name: "בדיקה מראש" }).click();
    await p.getByText(/ייווצרו \d+ פעולות/).waitFor({ timeout: 6000 });
    await p.getByRole("button", { name: "יצירת הסדרה" }).click();
    await p.getByText("מפגש שבועי בדיקה").first().waitFor({ timeout: 6000 });
    ok(true, "סדרה שבועית נוצרה ומופיעה ברשימה");
    // מחיקה מתבצעת במסך אישור משלנו, לא בחלון של הדפדפן
    await p.getByRole("button", { name: /^מחיקה/ }).first().click();
    await p.getByRole("button", { name: "מחיקת הסדרה" }).waitFor();
    ok(true, "מחיקת סדרה מבקשת אישור מפורש");
    await p.getByRole("button", { name: "ביטול" }).last().click();
    ok((await p.locator(".cal76-cov").count()) === 1 || (await p.getByText("כיסוי ערכים ושיטות").count()) >= 1, "לוח כיסוי ערכים ושיטות מוצג");
    await p.fill("#pl-date", D(28) > TODAY ? D(28) : il(30));
    await p.getByRole("button", { name: "חישוב שלבי ההכנה" }).click();
    await p.waitForSelector(".cal76-plan", { timeout: 6000 });
    ok((await p.locator(".cal76-plan li").count()) >= 2, "תכנון לאחור מציג שלבי הכנה");
    await c.close();
  });

  /* ───── כלים: ייבוא CSV ושכפול ───── */
  await step("tools", async () => {
    const { c, p } = await mk({ width: 1280, height: 1000 });
    await p.goto(`${B}/calendar`);
    await tab(p, "כלים");
    await p.fill("#im-text", `תאריך,שעה,שם,משך,קבוצה,חדר,הערה\n${D(9)},17:00,ייבוא ראשון,45,שכבה ז,,\n${D(10)},17:00,ייבוא שני,60,,,\nלא-תאריך,17:00,שורה שבורה,,,,`);
    await p.getByRole("button", { name: "בדיקה מראש" }).first().click();
    await p.getByText("שורות לא תקינות").waitFor({ timeout: 6000 });
    ok(true, "בדיקה מראש מציגה שורה לא תקינה, ועוד לא נוצר כלום");
    await p.locator("#im-text").locator("xpath=ancestor::section").getByRole("button", { name: "ייבוא", exact: true }).click();
    await p.getByText(/שורות לא תקינות/).first().waitFor();
    const before = (await call("GET", `/api/me/calendar?from=${D(9)}&to=${D(10)}`, admin.token)).body.events.length;
    ok(before === 0, "ייבוא שלם נעצר על שורה שבורה (כלום לא נוצר)");
    await p.getByLabel("ייבוא חלקי: לדלג על שורות לא תקינות ולייבא את השאר").check();
    await p.locator("#im-text").locator("xpath=ancestor::section").getByRole("button", { name: "ייבוא", exact: true }).click();
    await p.waitForTimeout(1200);
    const after = (await call("GET", `/api/me/calendar?from=${D(9)}&to=${D(10)}`, admin.token)).body.events.map((e) => e.title).sort();
    ok(after.join("|") === "ייבוא ראשון|ייבוא שני", `ייבוא חלקי יצר את השורות התקינות בלבד (${after.join("|")})`);
    await c.close();
  });

  /* ───── הגדרות: קישור מנוי ללוח שנה, קישור למחליף, ועמוד ציבורי ───── */
  await step("settings + links + substitute", async () => {
    const { c, p } = await mk({ width: 1280, height: 1000 });
    await p.goto(`${B}/calendar`);
    await tab(p, "הגדרות");
    await p.waitForSelector("#lk-ics");
    await p.getByRole("button", { name: "יצירת קישור מנוי" }).click();
    const icsUrl = await p.locator('input[aria-label="הקישור"]').first().inputValue();
    ok(/\/api\/cal\/[A-Za-z0-9_-]{32}\.ics$/.test(icsUrl), "קישור מנוי נוצר ומוצג פעם אחת");
    const ics = await fetch(icsUrl.replace(/^https?:\/\/[^/]+/, B));
    const txt = await ics.text();
    ok(ics.status === 200 && /text\/calendar/.test(ics.headers.get("content-type") || "") && txt.startsWith("BEGIN:VCALENDAR") && txt.includes("TZID=Asia/Jerusalem") && txt.includes("BEGIN:VTIMEZONE"), "קובץ המנוי תקין: VCALENDAR + TZID + VTIMEZONE");
    ok(/no-store/.test(ics.headers.get("cache-control") || "") && /noindex/.test(ics.headers.get("x-robots-tag") || ""), "המנוי לא נשמר במטמון ולא נסרק");

    await p.fill("#lk-week", "למחליף בדיקה");
    await p.getByRole("button", { name: "יצירת קישור צפייה בלבד" }).click();
    await p.waitForTimeout(600);
    const weekUrl = await p.locator('input[aria-label="הקישור"]').last().inputValue();
    ok(/\/sub\/[A-Za-z0-9_-]{32}$/.test(weekUrl), "קישור למחליף נוצר");

    // עמוד המחליף: בלי התחברות, מציג את השבוע, בלי הערות אישיות
    const anon = await mk({ width: 390, height: 844 }, null);
    await anon.p.goto(weekUrl.replace(/^https?:\/\/[^/]+/, B));
    await anon.p.waitForSelector(".cal76-agenda");
    const body = await anon.p.locator("body").innerText();
    ok(body.includes("פעולה לבדיקה") && body.includes("18:30"), "עמוד המחליף מציג את שיבוץ השבוע");
    ok(!body.includes("הערת בדיקה ליום"), "עמוד המחליף לא חושף הערות אישיות");
    ok(/noindex/.test((await anon.p.locator('meta[name="robots"]').getAttribute("content")) || "") && (await anon.p.locator('meta[name="referrer"]').getAttribute("content")) === "no-referrer", "העמוד noindex ו-no-referrer");
    await noScroll(anon.p, "עמוד מחליף");
    await anon.p.getByRole("button", { name: "השבוע הבא" }).click();
    await anon.p.waitForTimeout(600);
    ok((await anon.p.locator(".cal76-agenda-day").count()) === 7, "ניווט לשבוע הבא בעמוד המחליף");
    await anon.c.close();

    // ביטול: הקישור מפסיק לעבוד
    await p.getByRole("button", { name: /^ביטול הקישור למחליף בדיקה/ }).click();
    await p.waitForTimeout(700);
    const dead = await fetch(weekUrl.replace(/^https?:\/\/[^/]+/, B).replace("/sub/", "/api/share/week/"));
    ok(dead.status === 404, "אחרי ביטול הקישור למחליף מחזיר 404");
    await c.close();
  });

  /* ───── חלון השיבוץ: פעולה חוזרת כל שבוע ───── */
  await step("schedule modal repeat", async () => {
    const { c, p } = await mk({ width: 1280, height: 1000 });
    await p.goto(`${B}/calendar`);
    await p.getByRole("button", { name: "אירוע חדש" }).click();
    await p.waitForSelector("#sc-title");
    await p.fill("#sc-title", "חוזרת מהחלון");
    await p.fill("#sc-time", "20:00");
    await p.getByLabel("פעולה חוזרת כל שבוע (באותו יום ובאותה שעה)").check();
    await p.waitForSelector("#sc-until");
    await p.fill("#sc-until", D(28) > TODAY ? D(28) : il(21));
    await p.getByRole("button", { name: "שמירה" }).click();
    await p.waitForTimeout(1500);
    const all = await call("GET", `/api/me/series`, admin.token);
    ok(all.body?.some((s) => s.title === "חוזרת מהחלון"), "סדרה נוצרה מחלון השיבוץ");
    await c.close();
  });
};

const visual = async () => {
  /* ───── 390px ובדיקת נגישות בכל לשונית ───── */
  for (const t of ["חודש", "שנה", "שבוע", "תכנון", "כלים", "הגדרות"]) {
    await step(`visual ${t}`, async () => {
      const { c, p } = await mk({ width: 390, height: 844 });
      await p.goto(`${B}/calendar`);
      await p.waitForSelector(".cal76-tabs");
      if (t !== "חודש") await tab(p, t);
      else await p.waitForSelector(".cal-event");
      await p.waitForTimeout(500);
      await noScroll(p, t);
      await axe(p, `לשונית ${t} (390)`);
      await c.close();
    });
  }
  await step("visual desktop month + day + modal", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/calendar`);
    await p.waitForSelector(".cal-event");
    await axe(p, "לוח חודשי (1280)");
    await cell(p, TODAY).locator(".cal-day").click();
    await p.waitForSelector("#day-note");
    await axe(p, "חלון יום", "dialog");
    await p.keyboard.press("Escape");
    await p.getByRole("button", { name: "אירוע חדש" }).click();
    await p.waitForSelector("#sc-title");
    await p.getByLabel("פעולה חוזרת כל שבוע (באותו יום ובאותה שעה)").check();
    await axe(p, "חלון שיבוץ עם פעולה חוזרת", "dialog");
    await c.close();
  });
  await step("visual year 1280", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/calendar`);
    await tab(p, "שנה");
    await p.waitForSelector(".cal76-mini");
    await axe(p, "שנה (1280)");
    await c.close();
  });
  await step("visual substitute", async () => {
    const lk = await post("/api/me/cal-links", admin.token, { kind: "week" });
    const { c, p } = await mk({ width: 390, height: 844 }, null);
    await p.goto(B + lk.body.path);
    await p.waitForSelector(".cal76-agenda");
    await noScroll(p, "עמוד מחליף");
    await axe(p, "עמוד מחליף");
    await c.close();
  });
};

MODE = "dark";
await functional();
for (const [mode, reduced] of [["dark", false], ["light", false], ["hc", false], ["saver", false], ["dark", true]]) {
  MODE = mode;
  REDUCED = reduced;
  await visual();
}

console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
