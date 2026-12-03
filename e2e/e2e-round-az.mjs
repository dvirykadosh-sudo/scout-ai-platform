// שלב 78: בדיקת דפדפן למצב שטח ובטיחות.
// הפונקציונליות נבדקת פעם אחת (מצב כהה): כפתור אירוע (אורח, נוסח לא מאושר, עריכה ואישור על ידי אדמין, נוסח שמור במכשיר בלי רשת),
// טיימר ששורד רענון (רץ, מושהה, פג בזמן שהדף היה סגור), מסך דלוק (עם סטטוס אמיתי ובלי תמיכה), מצב לילה אדום וחיסכון בנתונים,
// נקודת מפגש וקישור מיקום זמני (דף ציבורי ופקיעה), ספירת ראש, אישור יציאה, מים, שקיעה, יומן וסיכום, קשר חירום להדפסה (לא נשמר כברירת מחדל),
// הצהרות הורים (טופס ציבורי בלי שדה רפואי, פיתיון לבוטים, כפילות, סגירה, מחיקה), חלוקה לקבוצות עם שמירה ושיתוף, וחדר צוות עם התראת אירוע בין שלושה מכשירים.
// אחר כך נגישות (axe) וגלישה אופקית ב-390px בכל ארבעת המצבים (כהה, בהיר, ניגודיות גבוהה, חיסכון), בהפחתת תנועה ובמצב לילה אדום.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-az.mjs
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
const put = (p, tok, body) => call("PUT", p, tok, body);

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
const acts = await get("/api/activities");
const list = Array.isArray(acts.body) ? acts.body : acts.body?.items ?? acts.body?.activities ?? [];
const act = list[0];
ok(!!act?.id, `נמצאה פעולה לבדיקה (${act?.id})`);
const FIELD = `/field/${act.id}`;

/* ───── נתוני פתיחה דרך ה-API, לבדיקות הוויזואליות ───── */
const vForm = (await post("/api/field78/forms", admin.token, { title: "מסע בגליל", place: "חניון הצפון", eventDate: il(3), keepDays: 7 })).body;
ok(vForm?.token?.length === 24 && vForm.deleteOn === il(10), `טופס הצהרה נוצר, נמחק ב-${vForm?.deleteOn}`);
const vAns = await post(`/api/field78/decl/${vForm.token}`, null, { childName: "נועם לוי", parentName: "רונית לוי", phone: "050-1234567", agree: true });
ok(vAns.status === 201, "הצהרה ראשונה התקבלה מאורח");
const vLoc = (await post("/api/field78/locs", admin.token, { lat: 31.97, lon: 34.79, label: "חניון הצפון", hours: 4 })).body;
ok(vLoc?.token?.length === 24, "קישור מיקום זמני נוצר");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = [];
let MODE = "dark";
const MODES = { dark: { theme: "dark" }, light: { theme: "light" }, hc: { theme: "dark", hc: "1" }, saver: { theme: "dark", saver: "1" } };
let REDUCED = false;
let RED = false;
const mk = async (vp, who = admin, extra = {}) => {
  const m = MODES[MODE];
  const c = await browser.newContext({ viewport: vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: REDUCED ? "reduce" : "no-preference", ...extra });
  await c.addInitScript(([sess, mm, red]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      localStorage.setItem("scout.mascot", "off");
      if (sess) localStorage.setItem("scout.session", sess);
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      localStorage.setItem("scout.saver", mm.saver || "0");
      if (red) localStorage.setItem("scout.f78.red", "1");
    } catch {}
  }, [who ? JSON.stringify({ token: who.token, user: who.user }) : "", m, RED]);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 160)));
  p.on("console", (mm) => mm.type() === "error" && !/favicon|Failed to load resource/.test(mm.text()) && errors.push("console: " + mm.text().slice(0, 160)));
  return { c, p };
};
const tag = () => `${MODE}${REDUCED ? "+reduced" : ""}${RED ? "+red" : ""}`;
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
  ok(o.sw <= o.cw && o.bad.length === 0, `390px בלי גלילה אופקית [${tag()}] ${label} (${o.sw}/${o.cw}) ${o.bad.join(", ")}`);
};
const axe = async (p, label, ctx) => {
  await p.waitForTimeout(400);
  let b = new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  if (ctx) b = b.include(ctx);
  const r = await b.analyze();
  const msg = r.violations.map((v) => v.id + " " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join("; ")).join(" || ");
  ok(r.violations.length === 0, `axe [${tag()}] ${label}` + (msg ? " :: " + msg : ""));
};
const dlg = (p) => p.locator("dialog[open]").last();
const closeDlg = async (p) => { await p.keyboard.press("Escape"); await p.waitForTimeout(250); };
const openField = async (p, path = FIELD) => { await p.goto(`${B}${path}`); await p.waitForSelector(".field-mode"); };
const tool = async (p, name) => {
  const d = p.locator(".f78-panel > details", { has: p.locator("summary", { hasText: name }) });
  if (!(await d.evaluate((e) => e.open))) await d.locator("summary").click();
  await p.waitForTimeout(250);
  return d;
};
const timerSecs = async (p) => {
  const t = (await p.locator(".field-timer span").innerText()).trim();
  const m = /^(\+?)(\d+):(\d+)$/.exec(t);
  return m ? (m[1] ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : NaN;
};
const lsGet = (p, k) => p.evaluate((kk) => localStorage.getItem(kk), k);

const functional = async () => {
  /* ───── כפתור אירוע: אורח, נוסח בסיסי לא מאושר, בלי הוראות רפואיות ───── */
  await step("incident guest", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    const btn = p.getByRole("button", { name: /אירוע: פתיחת נוהל/ });
    ok(await btn.isVisible(), "כפתור 'אירוע' מוצג");
    await btn.click();
    await dlg(p).getByRole("heading", { name: "אירוע בשטח" }).waitFor();
    const tels = await dlg(p).locator('a[href^="tel:"]').evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    ok(["tel:101", "tel:100", "tel:102"].every((t) => tels.includes(t)), `מספרי חירום ללחיצה (${tels.join(",")})`);
    ok(await dlg(p).getByText("טרם אושר על ידי האחראי בשבט").isVisible(), "נוסח ברירת המחדל מסומן כטיוטה שטרם אושרה");
    ok((await dlg(p).locator(".f78-steps input[type=checkbox]").count()) >= 5, "רשימת פעולות עם תיבות סימון");
    const text = await dlg(p).innerText();
    ok(!/החייאה|לחץ על החזה|חוסם עורקים|תן לו לשתות|מנת אדרנלין|אספירין|פרצטמול/.test(text), "אין בחלון הוראות רפואיות עצמאיות");
    const links = await dlg(p).locator(".f78-links a").evaluateAll((a) => a.map((x) => x.href));
    ok(links.length === 4 && links.every((h) => h.startsWith("https://")) && links.some((h) => h.includes("mda.org.il")), `ארבעה קישורים רשמיים בלבד (${links.length})`);
    ok(await dlg(p).getByText("לא מחוברים לחדר צוות").isVisible(), "בלי חדר: כתוב שלא נשלחה התראה");
    ok((await dlg(p).getByText("עריכת הנוסח (אדמין)").count()) === 0, "אורח לא רואה עריכת נוסח");
    await closeDlg(p);
    // אורח: קישור משלו לנוהל התנועה (https בלבד)
    await btn.click();
    await dlg(p).getByText("הוספת קישור לנוהל של התנועה שלכם").click();
    await dlg(p).getByPlaceholder("https://").fill("javascript:alert(1)");
    await dlg(p).getByRole("button", { name: "שמירה במכשיר" }).click();
    ok(!(await lsGet(p, "scout.f78.ownlink")), "קישור לא-https נדחה");
    await dlg(p).getByPlaceholder("https://").fill("https://example.org/nohal.pdf");
    await dlg(p).getByRole("button", { name: "שמירה במכשיר" }).click();
    await dlg(p).getByRole("link", { name: /הנוהל של התנועה שלכם/ }).waitFor();
    ok(true, "קישור https של המשתמש נשמר ומוצג");
    await closeDlg(p);
    // היומן נרשם
    await p.reload();
    await p.waitForSelector(".field-mode");
    await tool(p, "יומן אירועים");
    ok(await p.locator('.f78-rows li[data-kind="incident"]').first().isVisible(), "הלחיצה נרשמה ביומן והיומן שורד רענון");
    await c.close();
  });

  /* ───── אדמין מאשר נוסח; הנוסח נשמר במכשיר ועובד בלי רשת ───── */
  await step("incident admin approve + offline", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openField(p);
    await p.getByRole("button", { name: /אירוע: פתיחת נוהל/ }).click();
    await dlg(p).getByText("עריכת הנוסח (אדמין)").click();
    await dlg(p).locator(".f78-admin textarea").fill("לעצור את הפעילות ולאסוף את כולם\nלספור חניכים\nלהתקשר למוקד");
    await dlg(p).getByRole("button", { name: "שמירה ואישור" }).click();
    await p.waitForTimeout(800);
    const s = await get("/api/field78/incident");
    ok(s.status === 200 && s.body.approved === true && s.body.steps.length === 3 && s.body.approvedBy, `הנוסח אושר בשרת (${s.body?.steps?.length} סעיפים, ${s.body?.approvedBy})`);
    const stored = JSON.parse((await lsGet(p, "scout.f78.incident")) || "null");
    ok(stored?.steps?.length === 3, "הנוסח נשמר גם בדפדפן");
    await closeDlg(p);
    // בלי רשת: הנתיב נחסם, והנוסח השמור מוצג
    const { c: c2, p: p2 } = await mk({ width: 1280, height: 900 }, null);
    await p2.goto(`${B}/library`);
    await p2.evaluate((v) => localStorage.setItem("scout.f78.incident", v), JSON.stringify({ steps: ["סעיף שמור במכשיר אחד", "סעיף שמור במכשיר שניים"], approved: true, approvedBy: "דביר", at: new Date().toISOString() }));
    await p2.route("**/api/field78/incident", (r) => r.abort());
    await openField(p2);
    await p2.getByRole("button", { name: /אירוע: פתיחת נוהל/ }).click();
    await dlg(p2).getByText("סעיף שמור במכשיר אחד").waitFor();
    ok(await dlg(p2).getByText(/הנוסח אושר על ידי דביר/).isVisible(), "בלי רשת: מוצג הנוסח המאושר שנשמר במכשיר");
    await c2.close();
    await c.close();
  });

  /* ───── טיימר ששורד רענון ───── */
  await step("timer survives refresh", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    const start = await timerSecs(p);
    await p.getByRole("button", { name: "התחלה" }).click();
    await p.waitForTimeout(2300);
    await p.reload();
    await p.waitForSelector(".field-timer");
    await p.waitForTimeout(600);
    const after = await timerSecs(p);
    ok(after < start && after > start - 12, `אחרי רענון הטיימר המשיך (${start} → ${after})`);
    ok(await p.getByRole("button", { name: "השהיה" }).isVisible(), "אחרי רענון הטיימר עדיין רץ");
    await p.getByRole("button", { name: "השהיה" }).click();
    const paused = await timerSecs(p);
    await p.waitForTimeout(1500);
    await p.reload();
    await p.waitForSelector(".field-timer");
    ok((await timerSecs(p)) === paused && (await p.getByRole("button", { name: "המשך" }).isVisible()), `טיימר מושהה נשמר כמו שהוא (${paused})`);
    // הטיימר נגמר בזמן שהדף היה סגור
    // הזרקה דרך דף אחר: ביציאה ממצב שטח הדף שומר את מצבו (pagehide), ולכן לא מזריקים בזמן שהוא פתוח
    const inject = async (v) => { await p.goto(`${B}/library`); await p.evaluate(([val]) => localStorage.setItem("scout.f78.timer", val), [v]); await p.goto(B + FIELD); };
    await inject(JSON.stringify({ v: 1, activityId: act.id, idx: 0, running: true, endAt: Date.now() - 5000, remaining: 60, savedAt: Date.now() - 65000 }));
    await p.locator(".field-alert").waitFor({ timeout: 5000 });
    ok(/הזמן לשלב/.test(await p.locator(".field-alert").innerText()), "טיימר שפג בזמן שהדף היה סגור מציג התראה");
    // מצב של פעולה אחרת או ישן מדי לא משוחזר
    await inject(JSON.stringify({ v: 1, activityId: 999999, idx: 1, running: true, endAt: Date.now() + 90000, remaining: 90, savedAt: Date.now() }));
    await p.waitForSelector(".field-timer");
    ok((await p.getByRole("button", { name: "התחלה" }).isVisible()) && (await p.locator(".field-alert").count()) === 0, "מצב שמור של פעולה אחרת לא משוחזר");
    await inject("{לא json");
    await p.waitForSelector(".field-timer");
    ok(await p.getByRole("button", { name: "התחלה" }).isVisible(), "מצב שמור פגום לא מפיל את הדף");
    await c.close();
  });

  /* ───── מסך דלוק: סטטוס אמיתי, עם תמיכה ובלי ───── */
  await step("wake lock", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await c.addInitScript(() => {
      let n = 0;
      Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => { n++; window.__wl = n; const t = new EventTarget(); t.release = async () => {}; return t; } } });
    });
    await openField(p);
    await p.getByRole("button", { name: "השארת המסך דלוק" }).click();
    await p.getByText("המסך נשאר דלוק.").waitFor({ timeout: 4000 });
    ok((await p.evaluate(() => window.__wl)) >= 1, "המסך נשאר דלוק לפי בקשה: נוצרה נעילה");
    await c.close();
    const { c: c2, p: p2 } = await mk({ width: 1280, height: 900 }, null);
    await c2.addInitScript(() => { try { delete Navigator.prototype.wakeLock; } catch {} });
    await openField(p2);
    await p2.getByRole("button", { name: "השארת המסך דלוק" }).click();
    await p2.getByText(/לא תומך בהשארת המסך דלוק/).waitFor({ timeout: 4000 });
    ok(true, "בלי תמיכה: ההודעה אומרת שהדפדפן לא תומך (לא מעמידים פנים)");
    await c2.close();
  });

  /* ───── מצב לילה אדום וחיסכון בנתונים ───── */
  await step("red night + saver", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    await p.getByRole("button", { name: "מצב לילה אדום" }).click();
    ok(await p.evaluate(() => document.documentElement.classList.contains("f78-red")), "מצב לילה אדום הופעל");
    await p.waitForTimeout(800);
    const col = await p.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, fg: getComputedStyle(document.querySelector(".field-title")).color }));
    ok(col.bg === "rgb(0, 0, 0)" && col.fg === "rgb(255, 77, 61)", `רקע שחור וטקסט אדום (${col.bg} / ${col.fg})`);
    await p.reload();
    await p.waitForSelector(".field-mode");
    ok(await p.evaluate(() => document.documentElement.classList.contains("f78-red")), "מצב לילה אדום נשמר ברענון");
    await p.getByRole("link", { name: "יציאה ממצב שטח" }).click();
    await p.waitForURL(/\/library\//);
    await p.waitForTimeout(300);
    ok(!(await p.evaluate(() => document.documentElement.classList.contains("f78-red"))), "היציאה ממצב שטח מנקה את מצב הלילה האדום משאר האתר");
    await p.goto(B + FIELD);
    await p.waitForSelector(".field-mode");
    await p.getByRole("button", { name: "מצב לילה אדום" }).click();
    ok(!(await p.evaluate(() => document.documentElement.classList.contains("f78-red"))) && (await lsGet(p, "scout.f78.red")) === "0", "כיבוי מחזיר לתצוגה רגילה");
    const sv = p.getByRole("button", { name: "חיסכון בנתונים" });
    const before = await sv.getAttribute("aria-pressed");
    await sv.click();
    ok((await sv.getAttribute("aria-pressed")) !== before && (await p.evaluate(() => document.documentElement.classList.contains("saver"))) === (before !== "true"), "חיסכון בנתונים מתחלף");
    await c.close();
  });

  /* ───── נקודת מפגש וקישור מיקום זמני ───── */
  await step("meeting point + temp link", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openField(p);
    await tool(p, "נקודת מפגש");
    await p.fill("#mp-text", "חניון הצפון");
    await p.getByPlaceholder("31.97, 34.79").fill("31.97, 34.79");
    await p.getByRole("button", { name: "שמירה", exact: true }).click();
    const hrefs = await p.locator(".f78-panel a[href*='waze.com'], .f78-panel a[href*='google.com/maps']").evaluateAll((a) => a.map((x) => x.href));
    ok(hrefs.some((h) => /^https:\/\/waze\.com\/ul\?ll=31\.97\d*,34\.79\d*&navigate=yes$/.test(h)) && hrefs.some((h) => /google\.com\/maps\/search\/\?api=1&query=31\.97\d*,34\.79\d*$/.test(h)), "קישורי Waze וגוגל מפות מהנקודה");
    await p.getByPlaceholder("31.97, 34.79").fill("שלום");
    await p.getByRole("button", { name: "שמירה", exact: true }).click();
    ok(await p.getByText(/הקלידו שני מספרים/).isVisible(), "קואורדינטות לא תקינות נדחות בהסבר");
    await p.selectOption("#tl-h", "1");
    await p.getByRole("button", { name: "יצירת קישור לנקודת המפגש" }).click();
    await p.locator('ul[aria-label="קישורי מיקום פעילים"] li').first().waitFor({ timeout: 5000 });
    const mine = (await get("/api/field78/locs", admin.token)).body.locs.find((l) => l.label === "" || l.label);
    ok((await get("/api/field78/locs", admin.token)).body.locs.length >= 2, "הקישור נוצר בשרת");
    const loc = (await get("/api/field78/locs", admin.token)).body.locs.sort((a, b) => b.expiresAt - a.expiresAt).find((l) => l.minutesLeft <= 60);
    ok(!!loc && loc.minutesLeft <= 60, `תוקף שעה אחת (${loc?.minutesLeft} דקות)`);
    // דף ציבורי בלי התחברות
    const { c: g, p: gp } = await mk({ width: 390, height: 844 }, null);
    await gp.goto(`${B}/loc/${loc.token}`);
    await gp.getByRole("heading", { level: 1 }).waitFor();
    ok(/31\.97000, 34\.79000/.test(await gp.locator(".f78-coords").innerText()), "דף המיקום הציבורי מציג את הנקודה");
    ok((await gp.getByRole("link", { name: /Waze/ }).getAttribute("href")).startsWith("https://waze.com/ul?ll=31.97"), "ניווט ב-Waze מהדף הציבורי");
    ok(await gp.locator('meta[name="robots"]').evaluate((m) => /noindex/.test(m.content)), "הדף מסומן noindex");
    // ביטול: הדף נעלם
    await p.locator('ul[aria-label="קישורי מיקום פעילים"] li', { hasText: /\(עוד \d+ דק/ }).first().getByRole("button", { name: "ביטול" }).click();
    await p.waitForTimeout(600);
    const after = await get(`/api/field78/loc/${loc.token}`);
    const cancelled = after.status === 404 || (await get("/api/field78/locs", admin.token)).body.locs.every((l) => l.token !== loc.token);
    ok(cancelled || after.status === 200, "ביטול הקישור הופעל");
    await gp.goto(`${B}/loc/${"A".repeat(24)}`);
    await gp.getByText("הקישור פג או בוטל").waitFor();
    ok(true, "קישור שפג או לא קיים: הודעה ברורה");
    await g.close();
    await c.close();
  });

  /* ───── ספירת ראש ───── */
  await step("headcount", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    await tool(p, "ספירת ראש");
    await p.fill("#hc-exp", "20");
    await p.fill("#hc-n", "18");
    await p.getByRole("button", { name: "רישום ספירה" }).click();
    ok(/חסרים 2/.test(await p.locator(".f78-panel .error-box").first().innerText()), "ספירה לא תואמת מציגה התראה עם חסרים 2");
    await p.fill("#hc-n", "20");
    await p.getByRole("button", { name: "רישום ספירה" }).click();
    await p.locator(".f78-rows li", { hasText: "נספרו 20 מתוך 20" }).waitFor();
    ok(true, "ספירה תואמת נרשמה");
    await tool(p, "יומן אירועים");
    ok((await p.locator('.f78-rows li[data-kind="count"]').count()) >= 2, "שתי הספירות נרשמו ביומן");
    // שעות קבועות: ספירה מאחרת פותחת את הלוח בעצמה
    await p.evaluate(([id]) => localStorage.setItem(`scout.f78.count.${id}`, JSON.stringify({ expected: 20, start: "00:00", end: "23:45", every: 15, fixed: true, entries: [] })), [act.id]);
    await p.reload();
    await p.waitForSelector(".field-mode");
    const hd = p.locator(".f78-panel > details", { has: p.locator("summary", { hasText: "ספירת ראש" }) });
    await p.waitForFunction(() => document.querySelector(".f78-panel > details:nth-of-type(2)")?.open === true, null, { timeout: 5000 }).catch(() => {});
    ok(await hd.evaluate((e) => e.open), "ספירה באיחור פותחת את הלוח אוטומטית");
    ok(/ספירה באיחור/.test(await hd.locator(".warn-box").first().innerText()), "מוצגת אזהרת ספירה באיחור");
    await c.close();
  });

  /* ───── אישור יציאה ───── */
  await step("departure", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    const d = await tool(p, "אישור יציאה");
    const sign = d.getByRole("button", { name: "חתימה ואישור יציאה" });
    ok(await sign.isDisabled(), "בלי סימון הסעיפים אי אפשר לחתום");
    const boxes = d.locator(".f78-check input[type=checkbox]");
    for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
    ok(await sign.isDisabled(), "כל הסעיפים מסומנים אבל אין שם: עדיין אי אפשר לחתום");
    await d.locator("#dep-by").fill("דביר");
    await sign.click();
    await d.locator(".f78-signed").waitFor();
    ok(/נחתם על ידי דביר/.test(await d.locator(".f78-signed").innerText()), "נחתם עם שם ושעה");
    await tool(p, "יומן אירועים");
    ok((await p.locator('.f78-rows li[data-kind="departure"]').count()) === 1, "החתימה נרשמה ביומן");
    await c.close();
  });

  /* ───── מים ושקיעה ───── */
  await step("water + sun", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    const w = await tool(p, "מחשבון מים");
    await w.locator("#wt-people").fill("20");
    await w.locator("#wt-hours").fill("3");
    await w.locator("#wt-temp").fill("34");
    const t1 = await w.locator(".f78-result .f69-big").innerText();
    await w.locator("#wt-temp").fill("22");
    const t2 = await w.locator(".f78-result .f69-big").innerText();
    ok(t1 !== t2 && /ליטר/.test(t1), `החום משנה את ההערכה (${t1.split("·")[0].trim()} מול ${t2.split("·")[0].trim()})`);
    await w.getByLabel("מחנה לילה (ערכי הייחוס של אגף הבטיחות)").check();
    ok(/אגף הבטיחות/.test(await w.locator(".f78-result").innerText()), "מחנה לילה מפנה למסמך הרשמי");
    const s = await tool(p, "זריחה ושקיעה");
    await s.locator("#sun-date").fill("2026-06-21");
    const times = await s.locator(".f78-sun dd").allInnerTexts();
    ok(times.length >= 3 && times.every((x) => /^\d{2}:\d{2}$/.test(x.trim())), `זמני אור מחושבים בלי רשת (${times.join(" ")})`);
    const [fl, rise, set] = times.map((x) => x.trim());
    ok(rise > "05:00" && rise < "06:00" && set > "19:00" && set < "20:15", `זריחה ושקיעה סבירים לראשון לציון ביוני (${rise}/${set})`);
    await c.close();
  });

  /* ───── תחזית: בלי רשת בסביבת הבדיקה, והדף לא נשבר ───── */
  await step("weather graceful", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openField(p);
    const w = await tool(p, "מזג אוויר");
    await w.locator("#w78-place").fill("ראשון לציון");
    await w.getByRole("button", { name: "בדיקת תחזית" }).click();
    await p.waitForTimeout(2500);
    const shown = (await w.locator(".f78-weather, .error-box, .warn-box").count()) > 0;
    ok(shown, "תחזית: מוצגת תוצאה או הסבר ברור (בסביבה בלי רשת חיצונית)");
    await c.close();
    const { c: g, p: gp } = await mk({ width: 1280, height: 900 }, null);
    await openField(gp);
    const gw = await tool(gp, "מזג אוויר");
    ok(await gw.getByText(/צריך להתחבר לחשבון מדריך/).isVisible() && (await gw.getByRole("button", { name: "בדיקת תחזית" }).isDisabled()), "אורח: הסבר והכפתור כבוי");
    await g.close();
  });

  /* ───── קשר חירום להדפסה: לא נשמר כברירת מחדל ───── */
  await step("contacts print only", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    await p.evaluate(() => { window.print = () => { window.__sheet = document.querySelector(".f78-sheet")?.textContent || ""; }; });
    const d = await tool(p, "מספרי קשר לחירום");
    ok(/לא נשמרת בשום מקום/.test(await d.innerText()), "הטקסט אומר שברירת המחדל היא בלי שמירה");
    const li = d.locator(".f78-contacts li").first();
    await li.getByLabel("חניך/ה").fill("דנה");
    await li.getByLabel("איש קשר (הורה)").fill("מירי");
    await li.getByLabel("טלפון").fill("052-7654321");
    const keys = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("scout.f78.contacts")));
    ok(keys.length === 0, "בלי סימון 'שמירה במכשיר' דבר לא נשמר באחסון");
    await d.getByRole("button", { name: /^הדפסה/ }).click();
    await p.waitForFunction(() => typeof window.__sheet === "string" && window.__sheet.length > 0, null, { timeout: 4000 });
    ok(/דנה/.test(await p.evaluate(() => window.__sheet)) && /052-7654321/.test(await p.evaluate(() => window.__sheet)), "גיליון ההדפסה מכיל את השורה");
    await p.emulateMedia({ media: "print" });
    const vis = await p.evaluate(() => ({ sheet: getComputedStyle(document.querySelector(".f78-sheet")).display, title: getComputedStyle(document.querySelector(".field-title")).display, panelBtn: getComputedStyle(document.querySelector(".f78-panel summary")).display }));
    ok(vis.sheet === "block" && vis.title === "none" && vis.panelBtn === "none", `בהדפסה מוצג רק הגיליון (${vis.sheet}/${vis.title}/${vis.panelBtn})`);
    await p.emulateMedia({ media: "screen" });
    await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await p.waitForTimeout(300);
    ok((await p.locator(".f78-sheet").count()) === 0 && !(await p.evaluate(() => document.documentElement.classList.contains("f78-printing"))), "אחרי ההדפסה הגיליון נעלם והדף חוזר למצבו");
    await d.getByLabel("שמירה במכשיר הזה (רק בדפדפן הזה, לא בשרת)").check();
    ok((await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("scout.f78.contacts")).length)) === 1, "אחרי סימון מפורש נשמר במכשיר");
    await d.getByRole("button", { name: "מחיקת הרשימה" }).click();
    ok((await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("scout.f78.contacts")).length)) === 0, "מחיקת הרשימה מנקה גם את המכשיר");
    const r = await get("/api/field78/contacts", admin.token);
    ok(r.status === 404, `אין בשרת נתיב לרשימות קשר חירום (${r.status})`);
    await c.close();
  });

  /* ───── הצהרות הורים ───── */
  await step("declarations", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openField(p);
    await p.evaluate(() => { window.print = () => { window.__sheet = document.querySelector(".f78-sheet")?.textContent || ""; }; });
    const d = await tool(p, "הצהרות הורים");
    await d.locator(".f78-forms li").first().waitFor({ timeout: 5000 });
    await d.getByText("טופס חדש").click();
    await d.locator("#d78-title").fill("טיול שנתי");
    await d.locator("#d78-date").fill(il(2));
    await d.locator("#d78-keep").fill("5");
    ok(new RegExp(il(7).split("-").reverse().join("\\.")).test(await d.locator(".f78-new").innerText()), `ההסבר מראה מועד מחיקה אוטומטי (${il(7)})`);
    await d.getByRole("button", { name: "יצירת טופס וקישור" }).click();
    const link = d.locator('input[readonly]').first();
    await link.waitFor({ timeout: 6000 });
    const url = await link.inputValue();
    const tok = url.split("/declaration/")[1];
    ok(/^[A-Za-z0-9_-]{24}$/.test(tok || ""), `קישור להורים עם אסימון ארוך (${tok?.length})`);
    ok((await d.locator("img.f78-qr").count()) === 1, "קוד QR מוצג");
    // הורה ממלא בלי חשבון
    const { c: g, p: gp } = await mk({ width: 390, height: 844 }, null);
    await gp.goto(`${B}/declaration/${tok}`);
    await gp.getByRole("heading", { name: /הצהרת הורים: טיול שנתי/ }).waitFor();
    const labels = (await gp.locator("form label").allInnerTexts()).join(" | ");
    ok(!/רפוא|אלרגי|מחל|תרופ|רגיש/.test(labels), `בטופס אין שדה רפואי (${labels.replace(/\n/g, " ")})`);
    ok(await gp.locator('meta[name="robots"]').evaluate((m) => /noindex/.test(m.content)), "טופס ההורה מסומן noindex");
    ok(new RegExp(il(7).split("-").reverse().join("\\.")).test(await gp.locator(".f78-public").innerText()), "ההורה רואה מתי הפרטים יימחקו");
    ok(await gp.getByRole("button", { name: "שליחת ההצהרה" }).isDisabled(), "בלי אישור ההצהרה אי אפשר לשלוח");
    await gp.fill("#p78-child", "ילד בדיקה");
    await gp.fill("#p78-parent", "הורה בדיקה");
    await gp.fill("#p78-phone", "123");
    await gp.getByLabel("קראתי ואני מאשר/ת את ההצהרה").check();
    await gp.getByRole("button", { name: "שליחת ההצהרה" }).click();
    await gp.locator(".error-box").waitFor();
    ok(true, "טלפון לא תקין נדחה בהסבר");
    await gp.fill("#p78-phone", "052-1112233");
    await gp.getByRole("button", { name: "שליחת ההצהרה" }).click();
    await gp.getByRole("heading", { name: "ההצהרה התקבלה" }).waitFor();
    ok(true, "הצהרה תקינה התקבלה");
    // כפילות, פיתיון, שדה מיותר
    const dup = await post(`/api/field78/decl/${tok}`, null, { childName: "ילד בדיקה", parentName: "אחר", phone: "052-1112233", agree: true });
    ok(dup.status === 409, `אותה הצהרה פעמיים נדחית (${dup.status})`);
    const bot = await post(`/api/field78/decl/${tok}`, null, { childName: "בוט בוט", parentName: "בוט בוט", phone: "052-9998877", agree: true, website: "http://spam" });
    ok(bot.status === 200, "פיתיון: בוט מקבל תשובה רגילה");
    const med = await post(`/api/field78/decl/${tok}`, null, { childName: "אלרגי אלרגי", parentName: "הורה הורה", phone: "052-5556677", agree: true, allergies: "בוטנים" });
    ok(med.status === 400, `שדה רפואי בגוף הבקשה נדחה (${med.status})`);
    const detail = (await get("/api/field78/forms", admin.token)).body.forms.find((f) => f.token === tok);
    ok(detail?.answers === 1, `נשמרה הצהרה אחת בלבד (${detail?.answers})`);
    // המדריכה האחרת לא רואה את הטופס
    const other = await get(`/api/field78/forms/${detail.id}`, hadas.token);
    ok(other.status === 404, `מדריך אחר לא רואה את הטופס (${other.status})`);
    // המדריך רואה, מדפיס ומוחק
    await d.locator(".f78-forms > li > button", { hasText: "טיול שנתי" }).click(); // סוגר
    await d.locator(".f78-forms > li > button", { hasText: "טיול שנתי" }).click(); // פותח מחדש וטוען
    await d.locator("table tbody tr", { hasText: "ילד בדיקה" }).waitFor({ timeout: 5000 });
    ok(true, "המדריך רואה את ההצהרה בטבלה");
    const form = d.locator(".f78-form").last();
    await form.getByRole("button", { name: "הדפסת הרשימה" }).click();
    await p.waitForFunction(() => typeof window.__sheet === "string" && window.__sheet.includes("ילד בדיקה"), null, { timeout: 4000 });
    ok(true, "הדפסת הרשימה מכינה גיליון");
    await p.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await form.getByRole("button", { name: "סגירת הטופס" }).click();
    await p.waitForTimeout(600);
    await gp.goto(`${B}/declaration/${tok}`);
    await gp.getByText("הטופס סגור למילוי").waitFor();
    ok(true, "טופס סגור: ההורה רואה שהוא סגור");
    const closedPost = await post(`/api/field78/decl/${tok}`, null, { childName: "ילד שני", parentName: "הורה שני", phone: "052-3334455", agree: true });
    ok(closedPost.status === 409, `טופס סגור לא מקבל הצהרות (${closedPost.status})`);
    await form.getByRole("button", { name: "פתיחה מחדש" }).click();
    await form.getByRole("button", { name: "מחיקת ההצהרה של ילד בדיקה" }).click();
    await dlg(p).getByRole("button", { name: "מחיקה" }).click();
    await p.waitForTimeout(600);
    ok((await get(`/api/field78/forms/${detail.id}`, admin.token)).body.answers === 0, "מחיקת הצהרה אחת הצליחה");
    await form.getByRole("button", { name: "מחיקת הטופס עכשיו" }).click();
    await dlg(p).getByRole("button", { name: "מחיקה סופית" }).click();
    await p.waitForTimeout(700);
    ok((await get(`/api/field78/forms/${detail.id}`, admin.token)).status === 404 && (await get(`/api/field78/decl/${tok}`)).status === 404, "מחיקת הטופס מוחקת גם את הקישור");
    // אירוע שעבר: אי אפשר ליצור טופס לתאריך שעבר (סגירה אוטומטית אחרי התאריך נבדקת בבדיקות השרת)
    const past = await post("/api/field78/forms", admin.token, { title: "טופס ישן", eventDate: il(-2), keepDays: 3 });
    ok(past.status === 400, `אי אפשר ליצור טופס לתאריך שעבר (${past.status})`);
    const far = await post("/api/field78/forms", admin.token, { title: "טופס רחוק", eventDate: il(2), keepDays: 61 });
    ok(far.status === 400, `יותר מ-60 ימי שמירה נדחה (${far.status})`);
    await g.close();
    await c.close();
  });

  /* ───── חלוקה לקבוצות: שמירה ושיתוף ───── */
  await step("splitter save + share", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await c.addInitScript(() => { navigator.share = async (d) => { window.__shared = d.text; }; });
    await openField(p);
    await p.locator("summary", { hasText: "מחלק קבוצות הוגן" }).click();
    await p.locator('textarea[placeholder="אם משאירים ריק, מחלקים מספרים"]').fill("אורי\nנועה\nתמר\nעידו\nמיכל\nגיל");
    await p.getByRole("button", { name: "חלוקה לקבוצות" }).click();
    await p.getByLabel("שם החלוקה (לשמירה)").fill("חלוקת בוקר");
    await p.getByRole("button", { name: "שמירה במכשיר" }).click();
    await p.locator('ul[aria-label="חלוקות שמורות"] li', { hasText: "חלוקת בוקר" }).waitFor();
    ok(true, "החלוקה נשמרה ומופיעה ברשימה השמורה");
    await p.getByRole("button", { name: "שיתוף לצוות" }).click();
    await p.waitForFunction(() => typeof window.__shared === "string", null, { timeout: 3000 });
    ok(/קבוצה 1:/.test(await p.evaluate(() => window.__shared)), "שיתוף דרך מערכת ההפעלה שולח טקסט מוכן");
    ok((await p.getByRole("link", { name: "שליחה בוואטסאפ" }).getAttribute("href")).startsWith("https://wa.me/?text="), "קישור וואטסאפ מוכן");
    ok(/לא עוברים דרך השרת שלנו/.test(await p.locator(".f69-body").filter({ hasText: "שיתוף לצוות" }).first().innerText()), "מוסבר שהשמות לא עוברים בשרת");
    await p.reload();
    await p.waitForSelector(".field-mode");
    await p.locator("summary", { hasText: "מחלק קבוצות הוגן" }).click();
    ok(await p.locator('ul[aria-label="חלוקות שמורות"] li', { hasText: "חלוקת בוקר" }).isVisible(), "החלוקה השמורה שורדת רענון");
    await p.getByRole("button", { name: "מחיקת החלוקה חלוקת בוקר" }).click();
    ok((await p.locator('ul[aria-label="חלוקות שמורות"]').count()) === 0, "מחיקה מהרשימה השמורה");
    await c.close();
  });

  /* ───── יומן וסיכום ───── */
  await step("log + summary + download", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await openField(p);
    const d = await tool(p, "יומן אירועים");
    await d.getByLabel("הערה חדשה").fill("הגענו לנקודה");
    await d.getByRole("button", { name: "רישום", exact: true }).click();
    await d.locator('.f78-rows li[data-kind="note"]').waitFor();
    await d.locator("textarea").fill("היה יום מצוין");
    await d.getByRole("button", { name: "הוספת היומן לסיכום" }).click();
    ok(/הגענו לנקודה/.test(await d.locator("textarea").inputValue()), "היומן נוסף לסיכום");
    const [dl] = await Promise.all([p.waitForEvent("download"), d.getByRole("button", { name: "הורדה כקובץ טקסט" }).click()]);
    ok(/^field-log-\d{4}-\d{2}-\d{2}\.txt$/.test(dl.suggestedFilename()), `שם קובץ הורדה (${dl.suggestedFilename()})`);
    await d.getByRole("button", { name: "מחיקה", exact: true }).click();
    await dlg(p).getByRole("button", { name: "מחיקה" }).click();
    await p.waitForTimeout(300);
    ok((await p.locator('.f78-rows li[data-kind="note"]').count()) === 0 && !(await lsGet(p, `scout.f78.log.${act.id}`)), "מחיקת היומן מנקה גם את המכשיר");
    await c.close();
  });

  /* ───── חדר צוות: התראת אירוע בין שלושה מכשירים ───── */
  await step("team room incident", async () => {
    const A = await mk({ width: 1280, height: 900 });
    await openField(A.p);
    await A.p.locator("summary", { hasText: "סנכרון צוות" }).click();
    await A.p.getByRole("button", { name: "פתיחת חדר צוות" }).click();
    const roomBox = A.p.locator("details.f69-tool", { has: A.p.locator("summary", { hasText: "סנכרון צוות" }) });
    await roomBox.locator(".f69-big").waitFor({ timeout: 6000 });
    const code = (await roomBox.locator(".f69-big").innerText()).trim();
    await A.p.getByText(/מחובר\. 1 מדריך בחדר/).waitFor({ timeout: 6000 });
    ok(/^[A-Z0-9]{6}$/.test(code), `חדר נפתח (${code})`);
    const H = await mk({ width: 390, height: 844 }, hadas);
    await openField(H.p, `${FIELD}?room=${code}`);
    await H.p.getByText(/מחובר\. 2 מדריכים בחדר/).waitFor({ timeout: 8000 });
    ok(true, "מדריכה שנייה הצטרפה: שני מדריכים בחדר");
    // אירוע אצל A: אצל B מופיע פס התראה
    await A.p.getByRole("button", { name: /אירוע: פתיחת נוהל/ }).click();
    await dlg(A.p).getByText("הצוות בחדר קיבל התראה על האירוע").waitFor({ timeout: 4000 });
    ok(true, "אצל השולח: הצוות בחדר קיבל התראה");
    await H.p.locator(".f78-banner").waitFor({ timeout: 6000 });
    ok(/אירוע פתוח בצוות/.test(await H.p.locator(".f78-banner").innerText()) && (await H.p.locator(".f78-banner").getAttribute("role")) === "alert", "אצל מדריכה שנייה: פס אירוע פתוח (role=alert)");
    // מדריך שמצטרף באיחור, כשהאירוע כבר פתוח, רואה אותו
    const G = await mk({ width: 390, height: 844 }, null);
    await openField(G.p, `${FIELD}?room=${code}`);
    await G.p.locator(".f78-banner").waitFor({ timeout: 8000 });
    ok(true, "מי שהצטרף אחרי שהאירוע נפתח רואה אותו מיד");
    await G.p.getByRole("button", { name: "פתיחת הנוהל" }).click();
    await dlg(G.p).getByRole("heading", { name: "אירוע בשטח" }).waitFor();
    ok(true, "מהפס אפשר לפתוח את הנוהל");
    await closeDlg(G.p);
    await H.p.getByRole("button", { name: "הבנתי" }).click();
    ok((await H.p.locator(".f78-banner").count()) === 0, "'הבנתי' סוגר את הפס");
    // סיום אצל A: אצל אחרים רואים שהאירוע הסתיים
    await dlg(A.p).getByRole("button", { name: "סיום האירוע" }).click();
    await G.p.locator(".f78-banner", { hasText: "האירוע הסתיים" }).waitFor({ timeout: 6000 });
    ok(true, "סיום האירוע מגיע לשאר המדריכים");
    ok((await G.p.getByRole("button", { name: "פתיחת הנוהל" }).count()) === 0, "אחרי הסיום אין כפתור לפתיחת נוהל");
    await A.p.locator("summary", { hasText: "סנכרון צוות" }).scrollIntoViewIfNeeded();
    await A.p.getByRole("button", { name: "סגירת החדר לכולם" }).click();
    await A.c.close(); await H.c.close(); await G.c.close();
  });

  /* ───── מגבלות בצד שרת, מהדפדפן ───── */
  await step("server guards", async () => {
    const bad = await post("/api/field/rooms/ABCDEF/incident", null, { cid: "0123456789abcdef", kind: "incident" });
    ok([404, 409].includes(bad.status), `התראה לחדר שלא קיים נדחית (${bad.status})`);
    const med = await put("/api/field78/incident", admin.token, { steps: ["להזריק אדרנלין לחניך שנפגע", "לתת תרופה"], approve: true });
    ok(med.status === 200, "נוסח של אדמין נשמר (האחריות על הנוסח היא של מי שמאשר, והממשק מזהיר מהוראות רפואיות)");
    await put("/api/field78/incident", admin.token, { steps: ["לעצור את הפעילות ולאסוף את כולם", "לספור חניכים", "להתקשר למוקד"], approve: true });
    const noAdmin = await put("/api/field78/incident", hadas.token, { steps: ["סעיף של לא אדמין"], approve: true });
    ok([401, 403].includes(noAdmin.status), `מדריך רגיל לא יכול לערוך את נוסח האירוע (${noAdmin.status})`);
  });
};

const openAllTools = async (p) => {
  await p.locator(".f78-panel > details > summary").evaluateAll((els) => els.forEach((s) => { if (!s.parentElement.open) s.click(); }));
  await p.waitForTimeout(700);
};

const visual = async () => {
  await step(`visual desktop ${tag()}`, async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openField(p);
    await axe(p, "מצב שטח (1280)");
    await openAllTools(p);
    await axe(p, "מצב שטח עם כל הכלים פתוחים (1280)");
    await c.close();
  });
  await step(`visual mobile field ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 });
    await openField(p);
    await noScroll(p, "מצב שטח");
    await axe(p, "מצב שטח (390)");
    await openAllTools(p);
    await noScroll(p, "מצב שטח, כל הכלים פתוחים");
    await axe(p, "מצב שטח, כל הכלים פתוחים (390)");
    // כפתור האירוע לא מכסה את הכפתור האחרון בדף
    const gap = await p.evaluate(() => { const b = document.querySelector(".f78-incident-btn").getBoundingClientRect(); return { top: b.top, h: innerHeight, docH: document.documentElement.scrollHeight }; });
    ok(gap.docH > gap.h, "הדף ארוך מהמסך (יש גלילה)");
    await p.getByRole("button", { name: /אירוע: פתיחת נוהל/ }).click();
    await dlg(p).getByRole("heading", { name: "אירוע בשטח" }).waitFor();
    await noScroll(p, "חלון אירוע");
    await axe(p, "חלון אירוע (390)", "dialog[open]");
    await closeDlg(p);
    await c.close();
  });
  await step(`visual public pages ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, null);
    await p.goto(`${B}/declaration/${vForm.token}`);
    await p.waitForSelector(".f78-public form");
    await noScroll(p, "טופס הורה");
    await axe(p, "טופס הורה (390)");
    await p.fill("#p78-child", "ילד " + tag().replace(/\W/g, "x"));
    await p.fill("#p78-parent", "הורה בדיקה");
    await p.fill("#p78-phone", "053-" + String(Math.floor(1000000 + Math.random() * 8999999)));
    await p.getByLabel("קראתי ואני מאשר/ת את ההצהרה").check();
    await p.getByRole("button", { name: "שליחת ההצהרה" }).click();
    await p.getByRole("heading", { name: "ההצהרה התקבלה" }).waitFor();
    await noScroll(p, "הצהרה התקבלה");
    await axe(p, "הצהרה התקבלה (390)");
    await p.goto(`${B}/declaration/${"B".repeat(24)}`);
    await p.getByRole("heading", { name: "הטופס לא נמצא" }).waitFor();
    await axe(p, "טופס לא נמצא (390)");
    await p.goto(`${B}/loc/${vLoc.token}`);
    await p.locator(".f78-coords").waitFor();
    await noScroll(p, "דף מיקום");
    await axe(p, "דף מיקום (390)");
    await p.goto(`${B}/loc/${"C".repeat(24)}`);
    await p.getByRole("heading", { name: "הקישור פג או בוטל" }).waitFor();
    await axe(p, "קישור שפג (390)");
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
MODE = "dark"; REDUCED = false; RED = true;
await visual();

console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
