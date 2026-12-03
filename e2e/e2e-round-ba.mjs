// שלב 79: בדיקת דפדפן ללשונית ההורים במרכז הוואטסאפ, ללוח Anti-Ban ולכרטיס "תודה וסיכום".
// הפונקציונליות נבדקת פעם אחת (מצב כהה): ספריית ההודעות בארבע שפות, בועת וואטסאפ עם *מודגש* ו_נטוי_, מונה אורך (מתאים, ארוך, ארוך מדי),
// שפות מימין לשמאל ולהפך, שדות חובה, בדיקה לפני שליחה עם הרצה יבשה, כניסה לתור, הגנה מכפילות בשליחה חוזרת, התקנת תבניות,
// חלקי הלשונית (מה עושים השבוע, מכתב במייל, מספרים וקישורים), לוח Anti-Ban, כרטיס התודה (ציור, שדות, הורדת PNG בגודל 1080×1920)
// והתראת ניתוק גשר ב-API. אחר כך נגישות (axe) וגלישה אופקית ב-390px בכל ארבעת המצבים (כהה, בהיר, ניגודיות גבוהה, חיסכון),
// בהפחתת תנועה ובמצב לילה אדום.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-ba.mjs
import { readFileSync } from "node:fs";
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

const il = (d = 0) => new Date(Date.now() + d * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Jerusalem" });
const acts = await get("/api/activities");
const list = Array.isArray(acts.body) ? acts.body : acts.body?.items ?? acts.body?.activities ?? [];
const act = list[0];
ok(!!act?.id, `נמצאה פעולה לבדיקה (${act?.id})`);

/* ───── נתוני פתיחה דרך ה-API: שני הורים (מספרים בדויים) ───── */
const mkContact = async (name, phone) => (await post("/api/admin/wa/contacts", admin.token, { kind: "person", name, phone, audience: "parents" })).body;
const c1 = await mkContact("הורה בדיקה א", "050-1234567");
const c2 = await mkContact("הורה בדיקה ב", "052-7654321");
ok(!!c1?.id && !!c2?.id, "נוצרו שני אנשי קשר מסוג הורים");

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

const WA = "/whatsapp";
const openWa = async (p, tabId, tabLabel) => {
  await p.goto(`${B}${WA}#${tabId}`);
  const t = p.getByRole("tab", { name: tabLabel });
  await t.waitFor();
  if ((await t.getAttribute("aria-selected")) !== "true") await t.click(); // מעבר בין לשוניות באותו דף לא טוען אותו מחדש
  await p.waitForSelector(`#wa-panel-${tabId}`);
};
const openParents = async (p) => {
  await openWa(p, "parents", /^הורים/);
  await p.getByRole("heading", { name: /הודעות להורים בארבע שפות/ }).waitFor();
  await p.waitForSelector('ul[aria-label="שפת ההודעה"] button');
};
const pickKind = async (p, he) => {
  const li = p.locator('ul[aria-label^="סוגי הודעות"] li', { has: p.getByRole("heading", { name: he }) });
  await li.getByRole("button", { name: /^(בחירה|נבחרה)$/ }).click();
  await p.waitForSelector(".wa79-msg");
  await p.waitForTimeout(150);
};
const pickLang = async (p, label) => {
  await p.locator('ul[aria-label="שפת ההודעה"] button', { hasText: label }).click();
  await p.waitForTimeout(250);
};
const textArea = (p) => p.getByLabel("הטקסט (אפשר לערוך)");
const fillFields = async (p) => {
  // ממלא כל שדה פרטים בכרטיס הכתיבה לפי הסוג שלו
  const sec = p.locator('section[aria-label="כתיבת הודעה להורים"] .wa-row').first().locator("input");
  const n = await sec.count();
  for (let i = 0; i < n; i++) {
    const t = await sec.nth(i).getAttribute("type");
    await sec.nth(i).fill(t === "date" ? il(2) : t === "time" ? "17:30" : "בדיקה");
  }
};
const lsGet = (p, k) => p.evaluate((kk) => localStorage.getItem(kk), k);

const functional = async () => {
  /* ───── ספריית הודעות: ארבע שפות ובועת וואטסאפ ───── */
  await step("parents library + bubble", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    const chips = await p.locator('ul[aria-label="שפת ההודעה"] button').count();
    ok(chips === 4, `ארבע שפות בספרייה (${chips})`);
    const kinds = await p.locator('ul[aria-label^="סוגי הודעות"] li').count();
    ok(kinds === 7, `שבעה סוגי הודעות בכל שפה (${kinds})`);
    await pickKind(p, "ביטול");
    const bubble = p.locator(".wa79-msg");
    ok((await bubble.innerText()).trim().length > 20, "הבועה מציגה טקסט של התבנית");
    ok((await bubble.getAttribute("dir")) === "rtl", "עברית: הבועה מימין לשמאל");
    // עיצוב וואטסאפ: *מודגש* ו_נטוי_ הופכים לתגיות, והכוכביות לא מוצגות
    await textArea(p).fill("*שבת שלום* לכולם\n\n_רק תזכורת קטנה_ מהשבט https://example.org/a");
    await p.waitForTimeout(150);
    ok((await bubble.locator("b").first().innerText()) === "שבת שלום", "מודגש מוצג בתגית מודגשת");
    ok((await bubble.locator("i").first().innerText()) === "רק תזכורת קטנה", "נטוי מוצג בתגית נטויה");
    ok(!(await bubble.innerText()).includes("*"), "הכוכביות לא מוצגות בבועה");
    ok((await bubble.locator(".wa79-url").count()) === 1 && (await bubble.locator("a").count()) === 0, "הקישור מוצג כקישור אבל לא לחיץ");
    // מונה אורך: מתאים, ארוך, ארוך מדי
    const meter = p.locator(".wa79-meter");
    ok((await meter.getAttribute("data-status")) === "ok", "הודעה קצרה: המונה אומר שמתאים");
    await textArea(p).fill("מילה ".repeat(100));
    ok((await meter.getAttribute("data-status")) === "long", "כ-500 תווים: ארוך קצת");
    await textArea(p).fill("מילה ".repeat(200));
    ok((await meter.getAttribute("data-status")) === "toolong", "כ-1000 תווים: ארוך מדי");
    ok(/ארוך מדי להורים/.test(await meter.locator(".wa79-meter-text").innerText()), "המונה מסביר במילים ולא רק בצבע");
    // שפות
    await pickKind(p, "ביטול");
    await pickLang(p, "ערבית");
    const ar = await bubble.innerText();
    ok(/[؀-ۿ]{3,}/.test(ar), "ערבית: הטקסט בערבית");
    ok((await bubble.getAttribute("dir")) === "rtl", "ערבית: מימין לשמאל");
    await pickLang(p, "אנגלית");
    ok((await bubble.getAttribute("dir")) === "ltr" && (await bubble.getAttribute("lang")) === "en", "אנגלית: משמאל לימין עם lang=en");
    ok(/[A-Za-z]{4,}/.test(await bubble.innerText()), "אנגלית: הטקסט באנגלית");
    await pickLang(p, "רוסית");
    ok(/[Ѐ-ӿ]{3,}/.test(await bubble.innerText()), "רוסית: הטקסט ברוסית");
    await c.close();
  });

  /* ───── שדות חובה, בדיקה לפני שליחה, הרצה יבשה, תור והגנה מכפילות ───── */
  await step("send flow + double-send", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    await pickKind(p, "שינוי שעה");
    const next = p.getByRole("button", { name: "בדיקה לפני שליחה" });
    ok(await next.isDisabled(), "בלי נמענים ובלי פרטים אי אפשר להמשיך");
    ok(/בחרו לפחות הורה אחד/.test(await p.locator('section[aria-label="כתיבת הודעה להורים"] [role=status]').last().innerText()), "הסבר ברור למה אי אפשר להמשיך");
    await fillFields(p);
    await p.getByLabel("הורה בדיקה א", { exact: false }).first().check();
    await p.getByLabel("הורה בדיקה ב", { exact: false }).first().check();
    ok(await next.isEnabled(), "אחרי פרטים ונמענים אפשר להמשיך");
    await next.click();
    const conf = p.locator('.wa-confirm[aria-label="אישור שליחה"]');
    await conf.waitFor();
    ok(/תישלח הודעה ל-2 נמענים/.test(await conf.innerText()), "אישור שליחה מציג את מספר הנמענים");
    await conf.getByRole("region", { name: "תוצאת הרצה יבשה" }).waitFor();
    ok(true, "ההרצה היבשה מוצגת לפני השליחה");
    await conf.getByRole("button", { name: "חזרה לעריכה" }).click();
    ok((await conf.count()) === 0, "חזרה לעריכה סוגרת את האישור");
    await next.click();
    await conf.getByRole("button", { name: "אישור ושליחה לתור" }).click();
    await p.getByText(/נכנסו לתור 2 הודעות/).waitFor();
    ok(true, "ההודעה נכנסה לתור לשני נמענים");
    const jobsFor = async () => ((await get("/api/admin/wa/jobs?limit=200", admin.token)).body ?? []).filter((j) => [c1.id, c2.id].includes(j.contactId));
    const first = await jobsFor();
    ok(first.length === 2, `בתור יש בדיוק שתי הודעות לשני ההורים (${first.length})`);
    // לחיצה כפולה מהירה על "אישור ושליחה": אותו מפתח פעולה, ולכן לא נוספות הודעות
    await p.getByLabel("הורה בדיקה א", { exact: false }).first().check();
    await p.getByLabel("הורה בדיקה ב", { exact: false }).first().check();
    await textArea(p).fill((await textArea(p).inputValue()) + "\nנוסח אחר לגמרי");
    await next.click();
    await conf.getByRole("button", { name: "אישור ושליחה לתור" }).waitFor();
    await conf.getByRole("button", { name: "אישור ושליחה לתור" }).evaluate((b) => { b.click(); b.click(); b.click(); });
    await p.waitForTimeout(1200);
    const second = await jobsFor();
    ok(second.length === 4, `שלוש לחיצות מהירות הוסיפו הודעה אחת לכל הורה, לא שלוש (${second.length} בתור)`);
    await c.close();
  });

  /* ───── בקשת אישור: הסבר על תשובות 1 ו-2 ───── */
  await step("approval kind", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    await pickKind(p, "אישור יציאה");
    ok(/התשובות 1 \(מאשר\/ת\) ו-2/.test(await p.locator("main").innerText()), "בקשת אישור מסבירה מה התשובות");
    await c.close();
  });

  /* ───── התקנת תבניות ───── */
  await step("install library", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    await p.getByRole("button", { name: "התקנת כל הספרייה" }).click();
    await p.getByText("כל הספרייה נוספה לתבניות.").first().waitFor().catch(() => {});
    await p.waitForTimeout(500);
    const lib = await get("/api/admin/wa/library79", admin.token);
    const items = lib.body?.items ?? [];
    ok(items.length === 28 && items.every((i) => i.installed), `28 תבניות מותקנות (${items.filter((i) => i.installed).length}/${items.length})`);
    ok(await p.getByRole("button", { name: "התקנת כל הספרייה" }).isDisabled(), "אחרי ההתקנה הכפתור כבוי");
    await c.close();
  });

  /* ───── חלקי הלשונית ───── */
  await step("hub parts", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    for (const [chip, heading] of [["מה עושים השבוע", /מה עושים השבוע/], ["מכתב במייל", /מכתב|מייל/], ["מספרים וקישורים", /מספרים|קישורים/]]) {
      await p.locator('ul[aria-label="חלקי לשונית ההורים"] button', { hasText: chip }).click();
      await p.waitForTimeout(500);
      ok((await p.locator('ul[aria-label="חלקי לשונית ההורים"] button[aria-pressed=true]').innerText()).includes(chip), `חלק "${chip}" נבחר`);
      ok((await p.getByRole("heading", { name: heading }).count()) > 0, `חלק "${chip}" מציג כותרת`);
    }
    await c.close();
  });

  /* ───── לוח Anti-Ban ───── */
  await step("antiban", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openWa(p, "antiban", /Anti-Ban/);
    await p.getByRole("heading", { name: "לוח Anti-Ban" }).waitFor();
    await p.locator('[aria-label="לוח Anti-Ban"] progress').first().waitFor();
    ok((await p.locator('[aria-label="לוח Anti-Ban"] progress').count()) >= 2, "מכסות יומיות מוצגות כמדי התקדמות עם שם");
    ok((await p.locator('[aria-label="לוח Anti-Ban"] [role=status]').first().innerText()).length > 5, "יש משפט שאומר אם אפשר לשלוח עכשיו");
    await p.getByRole("button", { name: "הרצה יבשה" }).click();
    await p.getByRole("region", { name: "תוצאת הרצה יבשה" }).waitFor();
    ok(true, "הרצה יבשה מציגה תוצאה");
    ok(/אין הודעות תקועות|באיחור/.test(await p.locator('section[aria-label="הודעות תקועות"]').innerText()), "אזור הודעות תקועות מוצג");
    ok(/כמה הורים עונים/.test(await p.locator('section[aria-label="סטטיסטיקת מענה"]').innerText()), "אזור סטטיסטיקת מענה מוצג");
    await c.close();
  });

  /* ───── כרטיס תודה וסיכום ───── */
  await step("thanks story", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await p.goto(`${B}/library/${act.id}/studio`);
    await p.getByRole("tab", { name: /סטורי תודה/ }).click();
    await p.waitForSelector("canvas.story71-canvas");
    await p.waitForSelector("#panel-thanks");
    await p.fill("#th-title", "תודה על פעולה מושלמת");
    await p.fill("#th-thanks", "תודה להורים שהביאו את הילדים");
    await p.fill("#th-b1", "שיחקנו משחק קבוצתי");
    await p.waitForTimeout(900);
    const px = await p.evaluate(() => { const c = document.querySelector("canvas.story71-canvas"); const x = c.getContext("2d"); return { w: c.width, h: c.height, mid: [...x.getImageData(540, 960, 1, 1).data], top: [...x.getImageData(540, 250, 1, 1).data] }; });
    ok(px.w === 1080 && px.h === 1920, "הקנבס 1080×1920 (9:16)");
    ok(px.mid[3] === 255 && px.top[3] === 255, "הכרטיס צויר (פיקסלים מלאים)");
    const label = await p.locator("canvas.story71-canvas").getAttribute("aria-label");
    ok(/תודה על פעולה מושלמת/.test(label ?? ""), "תיאור הקנבס לקורא מסך מתעדכן עם הכותרת");
    const dl = p.waitForEvent("download");
    await p.getByRole("button", { name: /הורדת תמונה/ }).click();
    const d = await dl;
    const buf = readFileSync(await d.path());
    ok(buf.slice(1, 4).toString() === "PNG" && buf.length > 20000, `ירד PNG אמיתי (${buf.length} בייט)`);
    ok(buf.readUInt32BE(16) === 1080 && buf.readUInt32BE(20) === 1920, `גודל התמונה שירדה ${buf.readUInt32BE(16)}×${buf.readUInt32BE(20)}`);
    // הטקסט הארוך מקטין את הכרטיס ומזהיר
    await p.fill("#th-b2", "ש".repeat(90));
    await p.fill("#th-b3", "ש".repeat(90));
    await p.fill("#th-thanks", "ש".repeat(100));
    await p.waitForTimeout(600);
    // לשונית סטורי ההזמנה עדיין עובדת לצד התודה
    await p.getByRole("tab", { name: /סטורי הזמנה/ }).click();
    await p.waitForSelector("#panel-story");
    ok(true, "שתי לשוניות הסטורי זמינות זו לצד זו");
    await c.close();
  });

  /* ───── התראת ניתוק גשר ב-API ───── */
  await step("bridge alert api", async () => {
    const st = await get("/api/admin/wa/status", admin.token);
    ok(st.status === 200 && st.body?.alert && typeof st.body.alert.down === "boolean", "סטטוס הגשר כולל שדה התראת ניתוק");
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openWa(p, "overview", /^סקירה/);
    ok((await p.locator(".wa79-down").count()) === (st.body.alert.down ? 1 : 0), `באנר הניתוק תואם לסטטוס (down=${st.body.alert.down})`);
    await c.close();
  });
};

const visual = async () => {
  await step(`visual desktop ${tag()}`, async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await openParents(p);
    await pickKind(p, "תודה");
    await axe(p, "הורים: ספרייה ובועה (1280)");
    for (const [chip, label] of [["מה עושים השבוע", "השבוע"], ["מכתב במייל", "מייל"], ["מספרים וקישורים", "מספרים"]]) {
      await p.locator('ul[aria-label="חלקי לשונית ההורים"] button', { hasText: chip }).click();
      await p.waitForTimeout(500);
      await axe(p, `הורים: ${label} (1280)`);
    }
    await openWa(p, "antiban", /Anti-Ban/);
    await p.getByRole("heading", { name: "לוח Anti-Ban" }).waitFor();
    await p.waitForTimeout(500);
    await axe(p, "Anti-Ban (1280)");
    await p.goto(`${B}/library/${act.id}/studio`);
    await p.getByRole("tab", { name: /סטורי תודה/ }).click();
    await p.waitForSelector("canvas.story71-canvas");
    await p.waitForTimeout(700);
    await axe(p, "כרטיס תודה (1280)", ".story71");
    await c.close();
  });
  await step(`visual mobile ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 });
    await openParents(p);
    await pickKind(p, "ביטול");
    await noScroll(p, "הורים: ספרייה ובועה");
    await axe(p, "הורים: ספרייה ובועה (390)");
    await p.getByLabel("הורה בדיקה א", { exact: false }).first().check();
    await fillFields(p);
    await p.getByRole("button", { name: "בדיקה לפני שליחה" }).click();
    await p.locator('.wa-confirm[aria-label="אישור שליחה"]').waitFor();
    await p.waitForTimeout(500);
    await noScroll(p, "הורים: אישור שליחה והרצה יבשה");
    await axe(p, "הורים: אישור שליחה (390)");
    await pickLang(p, "ערבית");
    await noScroll(p, "הורים: ערבית");
    await pickLang(p, "אנגלית");
    await noScroll(p, "הורים: אנגלית");
    await axe(p, "הורים: אנגלית (390)");
    for (const [chip, label] of [["מה עושים השבוע", "השבוע"], ["מכתב במייל", "מייל"], ["מספרים וקישורים", "מספרים"]]) {
      await p.locator('ul[aria-label="חלקי לשונית ההורים"] button', { hasText: chip }).click();
      await p.waitForTimeout(500);
      await noScroll(p, `הורים: ${label}`);
      await axe(p, `הורים: ${label} (390)`);
    }
    await openWa(p, "antiban", /Anti-Ban/);
    await p.getByRole("heading", { name: "לוח Anti-Ban" }).waitFor();
    await p.waitForTimeout(500);
    await noScroll(p, "Anti-Ban");
    await axe(p, "Anti-Ban (390)");
    await p.getByRole("button", { name: "הרצה יבשה" }).click();
    await p.getByRole("region", { name: "תוצאת הרצה יבשה" }).waitFor();
    await noScroll(p, "Anti-Ban: הרצה יבשה");
    await axe(p, "Anti-Ban: הרצה יבשה (390)");
    await p.goto(`${B}/library/${act.id}/studio`);
    await p.getByRole("tab", { name: /סטורי תודה/ }).click();
    await p.waitForSelector("canvas.story71-canvas");
    await p.waitForTimeout(700);
    await noScroll(p, "כרטיס תודה");
    await axe(p, "כרטיס תודה (390)", ".story71");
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
if (errors.length) fails++;
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
