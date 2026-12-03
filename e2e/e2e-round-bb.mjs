// שלב 80: בדיקת דפדפן לזירת המשחק, החידונים והמקרן.
// הפונקציונליות נבדקת פעם אחת (מצב כהה, מסך רחב): בנק שאלות (עורך, ייבוא CSV, בחירה), פתיחת משחק מהממשק, מדריך + מקרן ציבורי + שלושה טלפונים של חניכים
// שמשחקים ארבע שאלות (רב-ברירה, נכון/לא נכון עם תמונה, סידור, מספר): לחיצה, מקלדת, חשיפה אוטומטית כשכולם ענו וחשיפה ידנית, זמן שלא נענה,
// הגנה מדליפת תשובה במקרן, סיכום עם סיכום להורים בלי כינויים, מדד כיף אנונימי (מוסתר מתחת ל-3), הוצאת שחקן, חידון בלי אינטרנט (כולל ניתוק רשת באמצע),
// עמוד המשחקים (מחולל פעולה, ספרייה לפי אנרגיה, גלגל עם משקלים), הדפסה, ניווט לשוניות במקלדת, ובדיקת עומס של כיתה מאותה כתובת (45 כניסות ו-300 סקירות בלי 429).
// אחר כך נגישות (axe) וגלישה אופקית ב-390px בכל ארבעת המצבים (כהה, בהיר, ניגודיות גבוהה, חיסכון), בהפחתת תנועה ובמצב לילה אדום.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bb.mjs
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const B = process.env.BASE_URL || "http://localhost:5055";
const J = { "Content-Type": "application/json" };
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };
const step = async (n, fn) => { try { await fn(); } catch (e) { fails++; console.log("FAIL", n, "-", e.message.split("\n").slice(0, 3).join(" | ")); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const call = (method, p, tok, body, extra = {}) => fetch(B + p, { method, headers: { ...J, ...(tok ? { Authorization: "Bearer " + tok } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (p, tok, body, extra) => call("POST", p, tok, body, extra);
const get = (p, tok, extra) => call("GET", p, tok, undefined, extra);

const ADMIN_PW = "Strong#Pass99", NEW_PW = "Zq9!Fresh-boss-pw-76";
let L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
if (L.status !== 200) L = await post("/api/auth/login", null, { username: "admin", password: ADMIN_PW });
if (L.body?.user?.mustChangePw) {
  await post("/api/auth/change-password", L.body.token, { currentPassword: ADMIN_PW, newPassword: NEW_PW });
  L = await post("/api/auth/login", null, { username: "admin", password: NEW_PW });
}
const admin = L.body;
ok(!!admin?.token, "admin נכנס");

/* ───── נתוני פתיחה דרך ה-API ───── */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const img = await fetch(B + "/api/qz80/images", { method: "PUT", headers: { Authorization: "Bearer " + admin.token, "Content-Type": "image/png" }, body: PNG }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
ok(img.status === 201 && img.body?.id, "העלאת תמונה לשאלה (PNG קטן)");
const mkQ = async (body) => (await post("/api/qz80/questions", admin.token, body)).body;
const qMcq = await mkQ({ kind: "mcq", topic: "טבע", ageBand: "all", prompt: "מה גדול יותר?", options: ["פיל", "נמלה", "עכבר"], answer: 0, secs: 12, explain: "הפיל הוא היונק היבשתי הגדול ביותר" });
const qTf = await mkQ({ kind: "tf", topic: "טבע", ageBand: "10-12", prompt: "השמש היא כוכב", answer: 0, secs: 12, imageId: img.body.id });
const qOrd = await mkQ({ kind: "order", topic: "טבע", ageBand: "7-9", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל"], secs: 20 });
const qNum = await mkQ({ kind: "number", topic: "מספרים", ageBand: "all", prompt: "כמה ימים יש בשבוע?", answer: { value: 7, range: 3, tol: 0 }, secs: 15 });
ok([qMcq, qTf, qOrd, qNum].every((q) => q?.id), "נוצרו ארבע שאלות בארבעת הסוגים");
const QIDS = [qMcq.id, qTf.id, qOrd.id, qNum.id];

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
  await p.waitForTimeout(350);
  // מחכים שאנימציות הכניסה של הדף יסתיימו: ניגודיות שנמדדת באמצע דעיכה היא לא מה שהמשתמש רואה
  await p.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 3000))]));
  let b = new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  if (ctx) b = b.include(ctx);
  const r = await b.analyze();
  const msg = r.violations.map((v) => v.id + " " + v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join("; ")).join(" || ");
  ok(r.violations.length === 0, `axe [${tag()}] ${label}` + (msg ? " :: " + msg : ""));
};

const CREATED = [];
const cleanup = async () => { for (const id of CREATED.splice(0)) await call("DELETE", `/api/qz80/games/${id}`, admin.token); };
const mkGameApi = async (qids, extra = {}) => {
  await cleanup(); // מגבלת 5 חדרים פתוחים: מסיימים את מה שנפתח קודם
  const r = await post("/api/qz80/games", admin.token, { title: "משחק בדיקה", questionIds: qids, shuffle: false, mode: "solo", maxPlayers: 20, ...extra });
  if (r.status !== 201) throw new Error("יצירת משחק נכשלה: " + r.status + " " + JSON.stringify(r.body).slice(0, 120));
  CREATED.push(r.body.id);
  return r.body;
};
const joinApi = async (code, nick, extra = {}) => {
  const r = await post(`/api/qz80/play/${code}/join`, null, { nick, ...extra });
  if (r.status >= 300) throw new Error(`הצטרפות נכשלה (${nick}): ${r.status} ${JSON.stringify(r.body).slice(0, 100)}`);
  return r.body.token;
};
const answerApi = (code, tok, qi, answer) => post(`/api/qz80/play/${code}/answer`, null, { qi, answer }, { "X-Play-Token": tok });
const gameStep = (id, what) => post(`/api/qz80/games/${id}/${what}`, admin.token, {});

/* ───────────── פונקציונליות (מצב כהה, מסך רחב) ───────────── */
const functional = async () => {
  const DESK = { width: 1280, height: 800 };
  const PHONE = { width: 390, height: 844 };

  await step("בנק שאלות: רשימה, עורך ושאלה חדשה בממשק", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/quiz`);
    await p.getByRole("tab", { name: "בנק שאלות" }).waitFor();
    await p.locator("ul.q80-qlist li").first().waitFor();
    ok((await p.locator("ul.q80-qlist li").count()) >= 4, "בנק השאלות מציג את ארבע השאלות");
    await p.getByRole("button", { name: "שאלה חדשה" }).click();
    await p.getByLabel("השאלה", { exact: true }).fill("מה צבע השמיים ביום בהיר?");
    await p.getByRole("textbox", { name: "תשובה א", exact: true }).fill("כחול");
    await p.getByRole("textbox", { name: "תשובה ב", exact: true }).fill("ירוק");
    await p.getByRole("dialog").getByLabel("נושא", { exact: true }).fill("טבע");
    await p.getByRole("button", { name: "שמירה" }).click();
    await p.getByText("מה צבע השמיים ביום בהיר?").waitFor();
    ok(true, "שאלה חדשה נשמרה דרך העורך ומופיעה ברשימה");
    await c.close();
  });

  await step("ייבוא CSV: בדיקה לפני ייבוא ואז ייבוא", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/quiz`);
    await p.getByRole("button", { name: "ייבוא מ-CSV" }).click();
    const csv = ["סוג,נושא,גיל,שאלה,תשובה נכונה,שגויה 1,שגויה 2,שגויה 3,שניות,הסבר,תמונה", "רב-ברירה,גאוגרפיה,10-12,בירת ישראל,ירושלים,תל אביב,חיפה,,20,,", "סוג לא מוכר,גאוגרפיה,10-12,שורה שבורה,א,ב,,,20,,"].join("\n");
    await p.getByLabel("או הדביקו כאן את התוכן").fill(csv);
    await p.getByRole("button", { name: "בדיקה לפני ייבוא" }).click();
    await p.getByText(/1 מתוך 2 שורות תקינות/).waitFor();
    ok(true, "בדיקת CSV מדווחת שורה תקינה אחת ושורה עם בעיה");
    await p.getByRole("button", { name: /^ייבוא 1 שאלות$/ }).click();
    await p.locator("button.btn", { hasText: "סגירה" }).click();
    await p.getByText("בירת ישראל").waitFor();
    ok(true, "השאלה מה-CSV נכנסה לבנק");
    await c.close();
  });

  await step("ניווט לשוניות במקלדת", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/quiz?tab=bank`);
    const tab = p.getByRole("tab", { name: "בנק שאלות" });
    await tab.focus();
    await p.keyboard.press("ArrowLeft");
    await p.getByRole("tab", { name: "פתיחת משחק", selected: true }).waitFor();
    ok(true, "חץ שמאלה עובר ללשונית הבאה (RTL)");
    await p.keyboard.press("End");
    await p.getByRole("tab", { name: "כרטיסים להדפסה", selected: true }).waitFor();
    await p.keyboard.press("Home");
    await p.getByRole("tab", { name: "בנק שאלות", selected: true }).waitFor();
    ok(true, "Home ו-End קופצים לקצוות");
    await c.close();
  });

  // ─── משחק חי מלא: מדריך, מקרן, שלושה טלפונים ───
  let gameId = 0;
  let code = "";
  const nicks = ["נמר1", "זאב2", "נשר3"];
  const host = await mk(DESK);
  const screen = await mk({ width: 1280, height: 720 }, null);
  const phones = [];
  await step("פתיחת משחק מהממשק (בחירת ארבע שאלות)", async () => {
    const { p } = host;
    await p.goto(`${B}/quiz`);
    await p.locator("ul.q80-qlist li").first().waitFor();
    for (const q of [qMcq, qTf, qOrd, qNum]) await p.getByLabel(`בחירת השאלה: ${q.prompt}`).check();
    await p.getByRole("tab", { name: "פתיחת משחק" }).click();
    await p.getByLabel("שם המשחק").fill("חידון הכיתה");
    // פגם ויזואלי שנתפס רק בצילום מסך: כפתורי הרדיו נמתחו לרוחב מלא (כלל ה-CSS הכללי של האתר), והכיתוב נדחק לצד
    const radios = await p.locator('input[type="radio"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    ok(radios.length >= 4 && radios.every((w) => w <= 30), `כפתורי הרדיו בטופס פתיחת המשחק בגודל רגיל (${radios.join(",")})`);
    await p.getByLabel("לערבב את סדר השאלות").uncheck();
    await p.getByRole("button", { name: "פתיחת חדר עם 4 שאלות" }).click();
    await p.waitForURL(/\/quiz\/host\/\d+/);
    gameId = Number(p.url().match(/host\/(\d+)/)[1]);
    await p.locator(".q80-code-small strong").waitFor();
    code = (await p.locator(".q80-code-small strong").innerText()).replace(/\s/g, "");
    ok(/^[A-Z0-9]{6}$/.test(code), `המדריך רואה קוד חדר בן 6 תווים (${code})`);
    ok((await p.locator("img.q80-qr").count()) === 1, "קוד QR להצטרפות מוצג בחדר ההמתנה");
    await p.getByText("עוד אין שחקנים").waitFor();
    ok(await p.getByRole("button", { name: "התחלת המשחק" }).isDisabled(), "אי אפשר להתחיל משחק בלי שחקנים");
  });

  await step("מקרן ציבורי (בלי התחברות): חדר המתנה", async () => {
    const { p } = screen;
    await p.goto(`${B}/play/${code}/screen`);
    await p.locator(".q80-code").waitFor();
    ok((await p.locator(".q80-code").innerText()).replace(/\s|קוד החדר:/g, "") === code, "המקרן מציג את אותו קוד");
    ok((await p.locator("img.q80-qr").count()) === 1, "המקרן מציג קוד QR");
    const r = await get(`/api/qz80/play/${code}/screen`);
    ok(r.status === 200 && !("teamPass" in (r.body ?? {})) && !/"answer"\s*:/.test(JSON.stringify(r.body)), "תשובת המקרן הציבורי לא כוללת תשובות או סיסמאות");
    await axe(p, "מקרן: חדר המתנה (1280)");
  });

  await step("שלושה טלפונים מצטרפים עם כינוי", async () => {
    for (const nick of nicks) {
      const ph = await mk(PHONE, null);
      await ph.p.goto(`${B}/play`);
      await ph.p.getByLabel("קוד החדר").fill(code);
      await ph.p.getByRole("button", { name: "המשך" }).click();
      await ph.p.waitForURL(new RegExp(`/play/${code}$`));
      await ph.p.getByLabel("הכינוי שלכם").fill(nick);
      await ph.p.getByRole("button", { name: "כניסה למשחק" }).click();
      await ph.p.getByRole("heading", { name: new RegExp(`אתם בפנים, ${nick}`) }).waitFor();
      phones.push(ph);
    }
    ok(phones.length === 3, "שלושה חניכים נכנסו עם כינוי בלבד");
    // כינוי כפול נדחה עם הצעה
    const dup = await post(`/api/qz80/play/${code}/join`, null, { nick: nicks[0].toUpperCase() });
    ok(dup.status === 409, "כינוי תפוס נדחה (409)");
    const bad = await post(`/api/qz80/play/${code}/join`, null, { nick: "050-1234567" });
    ok(bad.status === 400, "כינוי שנראה כמו מספר טלפון נדחה");
    await host.p.getByText(/שחקנים \(3 מתוך \d+\)/).waitFor();
    for (const n of nicks) await host.p.getByText(n, { exact: true }).first().waitFor();
    ok(true, "המדריך רואה את שלושת השחקנים");
    await screen.p.getByText(/3 מתוך \d+ שחקנים בחדר/).waitFor();
    ok(true, "המקרן מציג את מספר השחקנים והכינויים");
    await axe(phones[0].p, "טלפון: חדר המתנה");
  });

  const waitOpen = async (p) => p.locator(".q80-opt:not([disabled]), #q80-num:not([disabled]), .q80-order button:not([disabled])").first().waitFor({ timeout: 9000 });
  const verdict = (p) => p.locator(".q80-verdict");

  await step("שאלה 1 (רב-ברירה): לחיצה, מקלדת, חשיפה אוטומטית ושמירת סוד על המקרן", async () => {
    await host.p.getByRole("button", { name: "התחלת המשחק" }).click();
    for (const ph of phones) await waitOpen(ph.p);
    const leak = await screen.p.evaluate(() => document.querySelectorAll('[data-right="1"]').length);
    ok(leak === 0, "בזמן שהשאלה פתוחה המקרן לא מסמן תשובה נכונה");
    const st = await get(`/api/qz80/games/${gameId}`, admin.token);
    ok(st.body.state === "question" && !st.body.reveal && !JSON.stringify(st.body.question).includes('"answer"'), "תצוגת המדריך בזמן שאלה לא כוללת את התשובה");
    await axe(phones[0].p, "טלפון: שאלת רב-ברירה");
    await axe(screen.p, "מקרן: שאלה פתוחה (1280)");
    await sleep(800);
    await phones[0].p.locator(".q80-opt", { hasText: "פיל" }).click();
    await phones[1].p.locator(".q80-opt", { hasText: "נמלה" }).click();
    await phones[0].p.getByText("התשובה נקלטה").waitFor();
    ok(true, "אחרי לחיצה הכפתורים ננעלים והחניך רואה שהתשובה נקלטה");
    await host.p.getByText(/ענו 2 מתוך 3/).waitFor();
    ok(true, "המדריך רואה כמה ענו (בלי לראות מה)");
    await phones[2].p.keyboard.press("1");
    await verdict(phones[0].p).waitFor({ timeout: 8000 });
    ok((await verdict(phones[0].p).innerText()).includes("צדקתם"), "הטלפון של מי שענה נכון מציג 'צדקתם'");
    await verdict(phones[1].p).waitFor();
    ok((await verdict(phones[1].p).innerText()).includes("לא הפעם"), "הטלפון של מי שטעה מציג 'לא הפעם'");
    await screen.p.locator('li[data-right="1"]').waitFor();
    ok((await screen.p.locator('li[data-right="1"]').innerText()).includes("פיל"), "המקרן מסמן את התשובה הנכונה (✓ וטקסט) אחרי החשיפה");
    ok((await screen.p.locator(".q80-explain").count()) === 1, "ההסבר מוצג אחרי החשיפה");
    await axe(phones[0].p, "טלפון: חשיפה");
    await axe(screen.p, "מקרן: חשיפה (1280)");
  });

  await step("מדריך מתקדם עם מקש רווח", async () => {
    await host.p.locator("body").click({ position: { x: 2, y: 2 } });
    await host.p.keyboard.press("Space");
    for (const ph of phones) await waitOpen(ph.p);
    ok((await screen.p.locator("img.q80-img").count()) === 1, "שאלה 2 מציגה את התמונה במקרן");
    ok((await phones[0].p.locator("img.q80-img").evaluate((i) => i.naturalWidth)) > 0, "התמונה נטענת בטלפון");
  });

  await step("שאלה 2 (נכון/לא נכון): חשיפה ידנית וזמן שלא נענה", async () => {
    await sleep(800);
    await phones[0].p.locator(".q80-opt", { hasText: "נכון" }).first().click();
    await phones[1].p.locator(".q80-opt", { hasText: "לא נכון" }).click();
    await host.p.getByRole("button", { name: "חשיפת התשובה" }).click();
    await verdict(phones[2].p).waitFor({ timeout: 8000 });
    ok((await verdict(phones[2].p).innerText()).includes("לא הספקתם"), "מי שלא ענה רואה 'לא הספקתם לענות'");
    ok((await verdict(phones[0].p).innerText()).includes("צדקתם"), "תשובה נכונה בנכון/לא נכון");
    await host.p.getByRole("button", { name: "השאלה הבאה" }).click();
  });

  await step("שאלה 3 (סידור): מסדרים בחצים", async () => {
    for (const ph of phones) await waitOpen(ph.p);
    const reorder = async (p, target) => {
      for (let i = 0; i < target.length; i++) {
        for (let guard = 0; guard < 6; guard++) {
          const texts = await p.locator(".q80-order .q80-order-text").allTextContents();
          if (texts.indexOf(target[i]) <= i) break;
          await p.getByRole("button", { name: `הזזת ${target[i]} למעלה` }).click();
        }
      }
    };
    await sleep(800);
    await reorder(phones[0].p, ["נמלה", "חתול", "פיל"]);
    await phones[0].p.getByRole("button", { name: "שליחת הסדר" }).click();
    await phones[1].p.getByRole("button", { name: "שליחת הסדר" }).click();
    await axe(phones[0].p, "טלפון: שאלת סידור");
    await host.p.getByRole("button", { name: "חשיפת התשובה" }).click();
    await verdict(phones[0].p).waitFor({ timeout: 8000 });
    ok((await verdict(phones[0].p).innerText()).includes("צדקתם"), "סידור נכון מקבל 'צדקתם'");
    ok((await phones[0].p.locator(".q80-order-right li").allTextContents()).join(",") === "נמלה,חתול,פיל", "הטלפון מציג את הסדר הנכון אחרי החשיפה");
    ok((await screen.p.locator('ol.q80-options li[data-right="1"]').count()) === 3, "המקרן מציג את הסדר הנכון רק אחרי החשיפה");
    await host.p.getByRole("button", { name: "השאלה הבאה" }).click();
  });

  await step("שאלה 4 (מספר) וסיום", async () => {
    for (const ph of phones) await waitOpen(ph.p);
    await sleep(800);
    await phones[0].p.locator("#q80-num").fill("7");
    await phones[0].p.getByRole("button", { name: "שליחה", exact: true }).click();
    await phones[1].p.locator("#q80-num").fill("5");
    await phones[1].p.getByRole("button", { name: "שליחה", exact: true }).click();
    await axe(phones[2].p, "טלפון: שאלת מספר");
    await host.p.getByRole("button", { name: "חשיפת התשובה" }).click();
    await verdict(phones[0].p).waitFor({ timeout: 8000 });
    ok((await verdict(phones[0].p).innerText()).includes("צדקתם"), "המספר הנכון מקבל 'צדקתם'");
    await host.p.getByRole("button", { name: "סיום ותוצאות" }).click();
    await host.p.getByRole("heading", { name: "סיכום המשחק" }).waitFor();
    await screen.p.getByRole("heading", { name: /המשחק נגמר/ }).waitFor();
    for (const ph of phones) await ph.p.getByRole("heading", { name: "המשחק נגמר!" }).waitFor({ timeout: 8000 });
    ok(true, "כל המסכים עברו לסיכום");
    await axe(host.p, "מסוף: סיכום (1280)");
    await axe(phones[0].p, "טלפון: סיום");
    await axe(screen.p, "מקרן: סיום (1280)");
  });

  await step("סיכום להורים בלי כינויים, ומדד כיף אנונימי", async () => {
    const txt = await host.p.locator("#q80-parents").inputValue();
    ok(txt.length > 20 && nicks.every((n) => !txt.includes(n)), "הסיכום להורים לא כולל כינויים");
    ok(!/\d+\s*נקודות\s*ל/.test(txt) || !nicks.some((n) => txt.includes(n)), "ואין בו ניקוד אישי של ילד");
    ok((await host.p.getByRole("table", { name: "סטטיסטיקה לפי שאלה" }).count()) === 0 && (await host.p.getByRole("region", { name: "סטטיסטיקה לפי שאלה" }).count()) === 1, "טבלת השאלות בתוך אזור שניתן לגלילה במקלדת");
    const rate = async (i, n) => phones[i].p.getByRole("button", { name: new RegExp(`^${n} מתוך 5`) }).click();
    await rate(0, 5);
    await rate(1, 4);
    await phones[0].p.getByText("הדירוג נשמר").waitFor();
    await host.p.reload();
    await host.p.getByText(/עד כה 2 הצבעות/).waitFor();
    ok(true, "מתחת ל-3 הצבעות המדריך לא רואה ממוצע");
    await rate(2, 3);
    await host.p.reload();
    await host.p.getByText(/ממוצע 4 מתוך 5/).waitFor();
    ok(true, "מ-3 הצבעות מוצג ממוצע אנונימי");
    const sm = await get(`/api/qz80/games/${gameId}/summary`, admin.token);
    ok(!JSON.stringify(sm.body.fun).includes("נמר"), "סיכום הכיף לא מכיל כינויים");
  });

  await step("חדר ישן: אחרי סיום אי אפשר להצטרף", async () => {
    const r = await post(`/api/qz80/play/${code}/join`, null, { nick: "מאחר" });
    ok(r.status === 409, "הצטרפות אחרי סיום המשחק נדחית");
  });
  for (const x of [host, screen, ...phones]) await x.c.close();

  await step("הוצאת שחקן מהחדר", async () => {
    const g = await mkGameApi([qMcq.id]);
    const ph = await mk(PHONE, null);
    await ph.p.goto(`${B}/play/${g.code}`);
    await ph.p.getByLabel("הכינוי שלכם").fill("מורחק9");
    await ph.p.getByRole("button", { name: "כניסה למשחק" }).click();
    await ph.p.getByRole("heading", { name: /אתם בפנים/ }).waitFor();
    const h = await mk(DESK);
    await h.p.goto(`${B}/quiz/host/${g.id}`);
    await h.p.getByRole("button", { name: "הוצאת מורחק9 מהחדר" }).click();
    await h.p.getByRole("button", { name: "הוצאה מהחדר" }).click();
    await ph.p.getByRole("heading", { name: "הצטרפות למשחק" }).waitFor({ timeout: 9000 });
    ok(true, "השחקן שהוצא חוזר לטופס ההצטרפות");
    await h.c.close();
    await ph.c.close();
  });

  await step("קבוצות עם סיסמאות: הצטרפות רק עם הסיסמה של הקבוצה", async () => {
    const g = await mkGameApi([qMcq.id], { mode: "teams", teams: ["נמרים", "זאבים"], teamPasswords: true });
    const hv = (await get(`/api/qz80/games/${g.id}`, admin.token)).body;
    ok(Array.isArray(hv.teamPass) && hv.teamPass.length === 2, "המדריך מקבל סיסמה לכל קבוצה");
    const pub = await get(`/api/qz80/play/${g.code}/screen`);
    ok(!JSON.stringify(pub.body).includes(hv.teamPass[0]), "המקרן הציבורי לא חושף את הסיסמאות");
    const noPass = await post(`/api/qz80/play/${g.code}/join`, null, { nick: "בלי1", team: 0 });
    const wrong = await post(`/api/qz80/play/${g.code}/join`, null, { nick: "בלי2", team: 0, pass: "ZZZZ" });
    const right = await post(`/api/qz80/play/${g.code}/join`, null, { nick: "עם3", team: 1, pass: hv.teamPass[1] });
    ok(noPass.status === 403 && wrong.status === 403 && right.status < 300, "בלי סיסמה או עם סיסמה שגויה נדחים, עם הנכונה נכנסים");
    const ph = await mk(PHONE, null);
    await ph.p.goto(`${B}/play/${g.code}`);
    await ph.p.getByLabel("הכינוי שלכם").fill("דני4");
    await ph.p.getByLabel("זאבים", { exact: false }).check();
    await ph.p.getByLabel("סיסמת הקבוצה", { exact: false }).fill(hv.teamPass[1]);
    await ph.p.getByRole("button", { name: "כניסה למשחק" }).click();
    await ph.p.getByRole("heading", { name: /אתם בפנים/ }).waitFor();
    await ph.p.getByText(/הקבוצה שלכם/).waitFor();
    ok(true, "הצטרפות לקבוצה דרך הטלפון עם הסיסמה");
    await axe(ph.p, "טלפון: חדר המתנה של קבוצה");
    await ph.c.close();
  });

  await step("חידון בלי אינטרנט: שמירה במכשיר, משחק, ניתוק רשת באמצע וחזרה אחרי רענון", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/quiz?tab=offline`);
    await p.getByRole("button", { name: /שמירת שאלות מהבנק במכשיר/ }).click();
    await p.getByText(/שמורות במכשיר \d+ שאלות/).waitFor();
    ok(true, "השאלות נשמרו במכשיר");
    await p.getByRole("button", { name: /^התחלת חידון עם/ }).click();
    await p.getByRole("heading", { name: "חידון" }).waitFor();
    await c.setOffline(true);
    await p.getByRole("button", { name: "חשיפת התשובה" }).click();
    await p.getByRole("button", { name: /^קבוצה א/ }).first().click();
    await p.getByRole("button", { name: /^✓ קבוצה א/ }).waitFor();
    await p.getByRole("button", { name: /השאלה הבאה|סיום ותוצאות/ }).click();
    const board1 = await p.locator(".q80-offline-board").innerText();
    ok(/קבוצה א: 100/.test(board1.replace(/\s+/g, " ")), "אחרי ניתוק הרשת החידון ממשיך לעבוד והניקוד נספר (100)");
    await c.setOffline(false);
    await p.reload();
    await p.getByRole("heading", { name: "חידון" }).waitFor();
    const board2 = await p.locator(".q80-offline-board").innerText();
    ok(/קבוצה א: 100/.test(board2.replace(/\s+/g, " ")), "אחרי רענון הניקוד חוזר מהמכשיר");
    await axe(p, "חידון בלי אינטרנט (1280)");
    await c.close();
  });

  await step("עמוד המשחקים: מחולל, ספרייה, גלגל עם משקלים והדפסה", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/games`);
    await p.getByRole("button", { name: "הרכבת פעולה" }).click();
    await p.getByRole("heading", { name: /דקות\)$/ }).first().waitFor();
    const text = await p.locator(".q80-stages").innerText();
    const mins = [...text.matchAll(/\((\d+) דק׳\)/g)].map((m) => Number(m[1]));
    ok(mins.reduce((a, b) => a + b, 0) === 45, `זמני השלבים מסתכמים בדיוק ל-45 דקות (${mins.join("+")})`);
    await p.getByLabel("דקות (20 עד 120)").fill("10");
    await p.getByRole("button", { name: "הרכבת פעולה" }).click();
    await p.getByRole("alert").filter({ hasText: /20 ל-120/ }).waitFor();
    ok(true, "זמן קצר מדי מוחזר עם הודעה ברורה");
    await p.getByLabel("דקות (20 עד 120)").fill("60");
    await p.getByRole("button", { name: "הרכבת פעולה" }).click();
    await p.locator(".q80-sheet").waitFor({ state: "attached" });
    await p.emulateMedia({ media: "print" });
    ok(true, "דף חוקים להדפסה נוצר");
    await p.emulateMedia({ media: "screen" });
    await p.getByLabel("רמת אנרגיה", { exact: true }).last().selectOption("low").catch(() => {});
    await p.locator('p[role="status"]', { hasText: /^\d+ רעיונות$/ }).waitFor();
    // גלגל: משקלים
    await p.getByLabel(/אפשרויות \(שורה לכל אחת/).fill("א *9\nב");
    await p.getByText(/90%/).waitFor();
    ok(true, "משקל *9 מציג 90% ברשימה שמתחת לגלגל");
    await p.getByRole("button", { name: "סיבוב" }).click();
    await p.getByText(/נבחר:/).waitFor({ timeout: 8000 });
    ok(true, "הגלגל עוצר ומודיע מי נבחר");
    await p.getByLabel("להסיר את הנבחר אחרי כל סיבוב").check();
    await p.getByRole("button", { name: "סיבוב" }).click();
    await p.getByText(/נבחר:/).waitFor({ timeout: 8000 });
    await p.waitForTimeout(300);
    ok((await p.getByLabel(/אפשרויות \(שורה לכל אחת/).inputValue()).split("\n").filter(Boolean).length === 1, "אחרי הבחירה האפשרות הוסרה מהרשימה");
    await axe(p, "משחקים (1280)");
    await c.close();
  });

  await step("כרטיסי הדפסה: בהדפסה מוצגים הכרטיסים ודף התשובות", async () => {
    const { c, p } = await mk(DESK);
    await p.goto(`${B}/quiz?tab=print`);
    await p.locator(".q80-gcard").first().waitFor();
    await p.emulateMedia({ media: "print" });
    const vis = await p.evaluate(() => ({ cards: getComputedStyle(document.querySelector(".q80-cards")).display, btn: getComputedStyle(document.querySelector(".q80-key")).breakBefore, noprint: [...document.querySelectorAll(".no-print")].every((e) => getComputedStyle(e).display === "none") }));
    ok(vis.cards === "grid" && vis.noprint, "בהדפסה: כרטיסים בגריד, ואזור הבקרה מוסתר");
    await p.emulateMedia({ media: "screen" });
    await c.close();
  });

  await step("עומס של כיתה מאותה כתובת: 45 כניסות ו-300 סקירות בלי 429", async () => {
    const g = await mkGameApi([qMcq.id, qNum.id], { maxPlayers: 60 });
    const toks = [];
    const st = [];
    for (let b = 0; b < 3; b++) {
      const rs = await Promise.all(Array.from({ length: 15 }, (_, i) => post(`/api/qz80/play/${g.code}/join`, null, { nick: `חניך${b * 15 + i + 1}` })));
      for (const r of rs) { st.push(r.status); if (r.body?.token) toks.push(r.body.token); }
    }
    ok(toks.length === 45 && st.every((s) => s < 300), `45 חניכים הצטרפו מאותה כתובת (${st.filter((s) => s >= 300).length} כשלונות)`);
    await gameStep(g.id, "start");
    const codes = [];
    for (let round = 0; round < 6; round++) {
      const rs = await Promise.all(toks.map((t) => fetch(`${B}/api/qz80/play/${g.code}/state`, { headers: { "X-Play-Token": t } }).then((r) => r.status)));
      codes.push(...rs);
    }
    const sc = await Promise.all(Array.from({ length: 60 }, () => fetch(`${B}/api/qz80/play/${g.code}/screen`).then((r) => r.status)));
    const inf = await Promise.all(Array.from({ length: 40 }, () => fetch(`${B}/api/qz80/play/${g.code}`).then((r) => r.status)));
    const all = [...codes, ...sc, ...inf];
    ok(all.length === 45 * 6 + 100 && all.every((s) => s === 200), `${all.length} סקירות מאותה כתובת: כולן 200 (ללא 429; לא-200: ${all.filter((s) => s !== 200).join(",") || "אין"})`);
    // תקרת חדר
    const small = await mkGameApi([qMcq.id], { maxPlayers: 2 });
    await joinApi(small.code, "א1א");
    await joinApi(small.code, "ב2ב");
    const third = await post(`/api/qz80/play/${small.code}/join`, null, { nick: "ג3ג" });
    ok(third.status === 409 && third.body?.error?.code === "FULL", "מעבר לתקרת השחקנים נדחה (409 FULL)");
    // הגנה על מנהל: ניחוש קוד לא מוצא
    const nope = await get(`/api/qz80/play/ZZZZZZ`);
    ok(nope.status === 404, "קוד לא קיים מחזיר 404");
    // שחקן לא יכול לבצע פעולות מדריך
    const hostTry = await post(`/api/qz80/games/${g.id}/reveal`, null, {}, { "X-Play-Token": toks[0] });
    ok(hostTry.status === 401 || hostTry.status === 403, "טוקן של שחקן לא מאפשר פעולות מדריך");
  });
};

/* ───────────── חזותי: נגישות וגלישה ב-390px, לפי מצב ───────────── */
const visual = async () => {
  const PHONE = { width: 390, height: 844 };
  await step(`עמודי הכלים [${tag()}]`, async () => {
    const { c, p } = await mk(PHONE);
    for (const [tab, wait, label] of [
      ["bank", "ul.q80-qlist li", "בנק שאלות"],
      ["launch", "#ln-title", "פתיחת משחק"],
      ["games", ".q80-qlist, .card", "המשחקים שלי"],
      ["leagues", "#lg-name", "ליגות"],
      ["offline", ".q80-offline", "בלי אינטרנט"],
      ["print", ".q80-gcard", "כרטיסים להדפסה"],
    ]) {
      await p.goto(`${B}/quiz?tab=${tab}`);
      await p.locator(wait).first().waitFor();
      await p.waitForTimeout(250);
      await noScroll(p, `חידונים: ${label}`);
      await axe(p, `חידונים: ${label} (390)`);
    }
    await p.goto(`${B}/games`);
    await p.getByRole("button", { name: "הרכבת פעולה" }).click();
    await p.locator(".q80-stages").waitFor();
    await noScroll(p, "משחקים: תוכנית");
    await axe(p, "משחקים: תוכנית ושאר העמוד (390)");
    await c.close();
  });

  await step(`משחק חי בשלושה מסכים [${tag()}]`, async () => {
    const g = await mkGameApi([qMcq.id, qNum.id]);
    const t1 = await joinApi(g.code, `בודק${Math.floor(Math.random() * 900 + 100)}`);
    const t2 = await joinApi(g.code, `בודקת${Math.floor(Math.random() * 900 + 100)}`);
    const pl = await mk(PHONE, null);
    await pl.c.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [`maoz.q80.tok.${g.code}`, t1]);
    await pl.p.goto(`${B}/play/${g.code}`);
    await pl.p.getByRole("heading", { name: /אתם בפנים/ }).waitFor();
    const sc = await mk(PHONE, null);
    await sc.p.goto(`${B}/play/${g.code}/screen`);
    await sc.p.locator(".q80-code").waitFor();
    const ho = await mk(PHONE);
    await ho.p.goto(`${B}/quiz/host/${g.id}`);
    await ho.p.getByText(/שחקנים \(2 מתוך/).waitFor();
    await noScroll(pl.p, "טלפון: חדר המתנה"); await axe(pl.p, "טלפון: חדר המתנה (390)");
    await noScroll(sc.p, "מקרן: חדר המתנה"); await axe(sc.p, "מקרן: חדר המתנה (390)");
    await noScroll(ho.p, "מסוף: חדר המתנה"); await axe(ho.p, "מסוף: חדר המתנה (390)");

    await gameStep(g.id, "start");
    await pl.p.locator(".q80-opt:not([disabled])").first().waitFor({ timeout: 9000 });
    await sc.p.locator(".q80-options").waitFor();
    await ho.p.locator(".q80-live").waitFor();
    await noScroll(pl.p, "טלפון: שאלה"); await axe(pl.p, "טלפון: שאלה (390)");
    await noScroll(sc.p, "מקרן: שאלה"); await axe(sc.p, "מקרן: שאלה (390)");
    await noScroll(ho.p, "מסוף: שאלה"); await axe(ho.p, "מסוף: שאלה (390)");

    await sleep(800);
    await answerApi(g.code, t1, 0, 0);
    await answerApi(g.code, t2, 0, 1);
    await pl.p.locator(".q80-verdict").waitFor({ timeout: 9000 });
    await sc.p.locator('li[data-right="1"]').waitFor();
    await ho.p.getByText(/ענו נכון/).waitFor();
    await noScroll(pl.p, "טלפון: חשיפה"); await axe(pl.p, "טלפון: חשיפה (390)");
    await noScroll(sc.p, "מקרן: חשיפה"); await axe(sc.p, "מקרן: חשיפה (390)");
    await noScroll(ho.p, "מסוף: חשיפה"); await axe(ho.p, "מסוף: חשיפה (390)");

    await gameStep(g.id, "next");
    await pl.p.locator("#q80-num:not([disabled])").waitFor({ timeout: 9000 });
    await noScroll(pl.p, "טלפון: שאלת מספר"); await axe(pl.p, "טלפון: שאלת מספר (390)");
    await gameStep(g.id, "end");
    await pl.p.locator(".q80-rate").waitFor({ timeout: 9000 });
    await sc.p.locator(".q80-end").waitFor();
    await ho.p.getByRole("heading", { name: "סיכום המשחק" }).waitFor();
    await noScroll(pl.p, "טלפון: סיום"); await axe(pl.p, "טלפון: סיום (390)");
    await noScroll(sc.p, "מקרן: סיום"); await axe(sc.p, "מקרן: סיום (390)");
    await noScroll(ho.p, "מסוף: סיכום"); await axe(ho.p, "מסוף: סיכום (390)");
    for (const x of [pl, sc, ho]) await x.c.close();
  });

  await step(`טופס הצטרפות ומשחק קבוצות [${tag()}]`, async () => {
    const g = await mkGameApi([qMcq.id], { mode: "teams", teams: ["נמרים", "זאבים", "נשרים"], teamPasswords: true });
    const j = await mk(PHONE, null);
    await j.p.goto(`${B}/play`);
    await j.p.getByLabel("קוד החדר").waitFor();
    await noScroll(j.p, "הקלדת קוד"); await axe(j.p, "הקלדת קוד (390)");
    await j.p.goto(`${B}/play/${g.code}`);
    await j.p.getByLabel("הכינוי שלכם").waitFor();
    await noScroll(j.p, "טופס הצטרפות לקבוצה"); await axe(j.p, "טופס הצטרפות לקבוצה (390)");
    await j.c.close();
    const sc = await mk(PHONE, null);
    await sc.p.goto(`${B}/play/${g.code}/screen`);
    await sc.p.locator(".q80-team-chips").waitFor();
    await noScroll(sc.p, "מקרן קבוצות: חדר המתנה"); await axe(sc.p, "מקרן קבוצות: חדר המתנה (390)");
    const ho = await mk(PHONE);
    await ho.p.goto(`${B}/quiz/host/${g.id}`);
    await ho.p.getByRole("region", { name: "סיסמאות הקבוצות" }).waitFor();
    await noScroll(ho.p, "מסוף קבוצות: סיסמאות"); await axe(ho.p, "מסוף קבוצות: סיסמאות (390)");
    await sc.c.close();
    await ho.c.close();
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
