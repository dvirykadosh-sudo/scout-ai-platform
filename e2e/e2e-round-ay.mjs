// שלב 77: בדיקת דפדפן לארון הציוד והלוגיסטיקה.
// הפונקציונליות נבדקת פעם אחת (מצב כהה): מעטפת וטאבים, אורח בלי התחברות, מלאי (סינון וחיפוש "איפה זה?"), פריט חדש עם תמונה דחוסה,
// כרטיס פריט (כמות, מצב, השאלה, החזרה, QR, היסטוריה), השאלות, קניות ותקציב מהיומן, אריזה ורשימה שמורה, ערכות ובדיקת שלמות,
// תוויות A4 (QR, דילוג, CSS הדפסה), בדיקת שטח בלי קליטה עם סנכרון וקונפליקט, ייצוא וייבוא CSV, תפקידים, סריקה (קוד ידני), וקישור ישיר.
// אחר כך נגישות (axe) וגלישה אופקית ב-390px בכל ארבעת המצבים (כהה, בהיר, ניגודיות גבוהה, חיסכון) ובהפחתת תנועה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-ay.mjs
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
const reg = await post("/api/auth/register", null, { username: "hadas" + Date.now().toString().slice(-5), password: "Str0ng-e2e-pw-76x", displayName: "הדס", acceptTerms: true, signupCode: "maoz2026" });
ok(!!reg.body?.token, "מדריכה שנייה נרשמה");
const hadas = reg.body;

const il = (d = 0) => new Date(Date.now() + d * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Jerusalem" });

/* ───── נתוני פתיחה דרך ה-API ───── */
const mkItem = async (o) => (await post("/api/cupboard/items", admin.token, { scope: "tribe", ...o })).body;
const rope = await mkItem({ name: "חבל טיפוס", qty: 10, min: 3, location: "מדף עליון", groupId: "rope" });
const pens = await mkItem({ name: "עטים", qty: 2, min: 5, location: "ארגז 2" });
const tape = await mkItem({ name: "סרט הדבקה", qty: 4, min: 1, location: "מגירה", unit: "גליל", price: 6 });
ok(rope?.id && pens?.id && tape?.id, `שלושה פריטי פתיחה נוצרו (${rope?.id},${pens?.id},${tape?.id})`);
ok(pens?.stock === "low" && pens?.alert === true, "עטים: מלאי נמוך עם התראה");
const mine = (await post("/api/cupboard/items", admin.token, { scope: "mine", name: "פנס אישי של דביר", qty: 1, min: 0 })).body;
ok(mine?.scope === "mine", "פריט אישי נוצר");
const loanH = await post("/api/cupboard/loans", hadas.token, { itemId: rope.id, qty: 2, dueAt: il(3) });
ok(loanH.status === 201 || loanH.status === 200, `הדס שאלה 2 חבלים (${loanH.status})`);
const lowKit = await post("/api/cupboard/kits", admin.token, { scope: "tribe", name: "ערכה חסרה", lines: [{ itemId: pens.id, qty: 9 }] });
ok(lowKit.status === 201, "ערכה חסרה נוצרה");

// אירוע ביומן עם רשימת ציוד, כדי שיהיה מה לחשב בקניות ובאריזה
const acts = await get("/api/activities");
const list = Array.isArray(acts.body) ? acts.body : acts.body?.items ?? acts.body?.activities ?? [];
const act = list.find((a) => a.equipment === "דפי עמדות, דף סיכום") || list.find((a) => a.equipment && a.equipment.split(",").length >= 2);
ok(!!act, `נמצאה פעולה עם רשימת ציוד (${act?.id})`);
const ev = await post("/api/me/schedule", admin.token, { activityId: act?.id, date: il(1), time: "17:00" });
ok(ev.status === 201 || ev.status === 200, `אירוע עם ציוד שובץ (${ev.status})`);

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
  await p.locator(".cb77-tabs").getByRole("button", { name, exact: true }).click();
  await p.waitForTimeout(500);
};
const dlg = (p) => p.locator("dialog[open]").last();
const closeDlg = async (p) => { await p.keyboard.press("Escape"); await p.waitForTimeout(250); };
const open = async (p, vp, who = admin, path = "/cupboard") => { await p.goto(`${B}${path}`); await p.waitForSelector(".cb77-tabs"); };

const functional = async () => {
  /* ───── אורח: המסך הוותיק פתוח, השאר דורש התחברות ───── */
  await step("guest", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, null);
    await open(p);
    const names = await p.locator(".cb77-tabs button").allInnerTexts();
    ok(names.join(",") === "מה אפשר להפעיל,מלאי,השאלות,קניות ותקציב,אריזה,ערכות,תוויות,בדיקת שטח,דוחות", `תשעה טאבים (${names.join(",")})`);
    ok((await p.locator('.cb77-tabs [aria-pressed="true"]').innerText()) === "מה אפשר להפעיל", "טאב 'מה אפשר להפעיל' פעיל כברירת מחדל");
    ok((await p.locator(".cb77-hub input[type=checkbox]").count()) >= 3, "המסך הוותיק (סימון ציוד) מוצג לאורח");
    await tab(p, "מלאי");
    ok(await p.getByRole("link", { name: "התחברות" }).isVisible(), "אורח במלאי רואה הפניה להתחברות");
    ok((await p.locator(".cb77-card").count()) === 0, "אורח לא רואה פריטים");
    const r = await get("/api/cupboard/items");
    ok(r.status === 401, `API בלי התחברות נדחה (${r.status})`);
    await c.close();
  });

  /* ───── מלאי: סינון וחיפוש ───── */
  await step("inventory filter + search", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "מלאי");
    await p.waitForSelector(".cb77-card");
    ok((await p.locator(".cb77-card").count()) >= 4, "הפריטים מוצגים (שבט ואישי)");
    ok(await p.locator(".cb77-card", { hasText: "פנס אישי של דביר" }).isVisible(), "הפריט האישי מופיע אצל הבעלים");
    await p.getByRole("button", { name: /^דורש תשומת לב/ }).click();
    await p.waitForTimeout(300);
    const t = await p.locator(".cb77-card").allInnerTexts();
    ok(t.length >= 1 && t.some((x) => x.includes("עטים")) && !t.some((x) => x.includes("חבל טיפוס")), "מסנן 'דורש תשומת לב' מציג עטים בלבד (בלי חבל)");
    ok(t.some((x) => x.includes("מלאי נמוך")), "הכתובית 'מלאי נמוך' מופיעה (לא רק צבע)");
    await p.getByRole("button", { name: /^הכול/ }).click();
    await p.fill("#cb-q", "מדף עליון");
    await p.waitForTimeout(700);
    const s = await p.locator(".cb77-card").allInnerTexts();
    ok(s.length === 1 && s[0].includes("חבל טיפוס"), `"איפה זה?" לפי מקום מוצא את החבל (${s.length})`);
    ok(s[0].includes("מושאלות"), "החבל מציג שיש 2 מושאלות");
    await p.fill("#cb-q", "זזזזז");
    await p.waitForTimeout(700);
    ok((await p.locator(".cb77-card").count()) === 0 && (await p.getByText("לא נמצא פריט שמתאים").isVisible()), "חיפוש בלי תוצאה מציג הסבר");
    await c.close();
  });

  /* ───── פריט חדש עם תמונה, וכרטיס פריט ───── */
  let newId = 0;
  await step("new item + photo + detail", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "מלאי");
    await p.getByRole("button", { name: "פריט חדש" }).click();
    await p.waitForSelector("#cbi-name");
    ok((await p.locator("#cbi-scope").inputValue()) === "tribe", "עורך מתחיל בארון השבט");
    await p.fill("#cbi-name", "דבק נייר");
    await p.fill("#cbi-qty", "6");
    await p.fill("#cbi-min", "2");
    await p.fill("#cbi-loc", "ארגז 3");
    // תמונה גדולה נוצרת בדפדפן, ונדחסת לפני ההעלאה
    const png = await p.evaluate(async () => {
      const cv = document.createElement("canvas");
      cv.width = 1600; cv.height = 1200;
      const x = cv.getContext("2d");
      const g = x.createLinearGradient(0, 0, 1600, 1200);
      g.addColorStop(0, "#c2410c"); g.addColorStop(1, "#1d4ed8");
      x.fillStyle = g; x.fillRect(0, 0, 1600, 1200);
      for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 7 % 360} 80% 55%)`; x.fillRect((i * 97) % 1500, (i * 53) % 1100, 70, 70); }
      const b = await new Promise((r) => cv.toBlob(r, "image/png"));
      return Array.from(new Uint8Array(await b.arrayBuffer()));
    });
    ok(png.length > 30_000, `התמונה המקורית גדולה (${Math.round(png.length / 1024)}KB)`);
    await p.setInputFiles("#cbi-photo", { name: "glue.png", mimeType: "image/png", buffer: Buffer.from(png) });
    await p.waitForSelector('.cb77-photo[alt="התמונה שנבחרה"]', { timeout: 8000 });
    await dlg(p).getByRole("button", { name: "שמירה" }).click();
    await dlg(p).getByRole("heading", { name: "דבק נייר" }).waitFor({ timeout: 8000 });
    const all = (await get("/api/cupboard/items?scope=tribe", admin.token)).body.items;
    const it = all.find((i) => i.name === "דבק נייר");
    newId = it?.id;
    ok(it && it.qty === 6 && it.min === 2 && it.location === "ארגז 3" && it.scope === "tribe", "הפריט נשמר עם הפרטים");
    ok(!!it?.photoV, "נשמרה תמונה בשרת");
    const ph = await fetch(`${B}/api/cupboard/items/${newId}/photo`, { headers: { Authorization: "Bearer " + admin.token } });
    const size = Number(ph.headers.get("content-length") || (await ph.arrayBuffer()).byteLength);
    ok(ph.status === 200 && /^image\//.test(ph.headers.get("content-type") || "") && size <= 80 * 1024, `התמונה נדחסה (${Math.round(size / 1024)}KB, ${ph.headers.get("content-type")})`);
    const anon = await fetch(`${B}/api/cupboard/items/${newId}/photo`);
    ok(anon.status === 401, "תמונה בלי התחברות נדחית");
    ok(await dlg(p).locator('img[alt^="קוד QR"]').isVisible(), "כרטיס הפריט מציג קוד QR");
    ok((await dlg(p).locator(".cb77-nums dd").allInnerTexts()).slice(0, 3).join(",") === "6,6,0", "כמויות: סך הכול 6, פנויות 6, מושאלות 0");

    // התאמת כמות
    await dlg(p).locator("#cbd-ak").selectOption("buy");
    await dlg(p).locator("#cbd-an").fill("2");
    await dlg(p).getByRole("button", { name: "עדכון כמות" }).click();
    await dlg(p).getByText("נקנו 2 יחידות").waitFor({ timeout: 6000 });
    ok(true, "היסטוריה: 'נקנו 2 יחידות'");
    // מצב: פגום
    await dlg(p).locator("#cbd-ck").selectOption("damaged");
    await dlg(p).locator("#cbd-cn").fill("1");
    await dlg(p).getByRole("button", { name: "רישום", exact: true }).click();
    await dlg(p).getByText("סומנו כפגומות: יחידה אחת").waitFor({ timeout: 6000 });
    ok(await dlg(p).getByText("חלקו פגום").first().isVisible(), "מצב הפריט: 'חלקו פגום' (בכתובית)");
    // השאלה
    ok((await dlg(p).locator("#cbd-ln").getAttribute("max")) === "7", "ההשאלה מוגבלת לפנוי (8 פחות פגומה = 7)");
    await dlg(p).locator("#cbd-ln").fill("2");
    await dlg(p).getByRole("button", { name: "רישום השאלה" }).click();
    await dlg(p).getByText("אצל מי זה עכשיו").waitFor({ timeout: 6000 });
    let d = (await get(`/api/cupboard/items/${newId}`, admin.token)).body;
    ok(d.item.onLoan === 2 && d.item.available === 5, `אחרי השאלה: מושאלות 2, פנויות 5 (${d.item.onLoan}/${d.item.available})`);
    // החזרה: אחת תקינה ואחת פגומה
    await dlg(p).getByRole("button", { name: "רישום החזרה" }).click();
    const loanId = d.loans.find((l) => !l.returnedAt).id;
    await dlg(p).locator(`#cbd-r-ok-${loanId}`).fill("1");
    await dlg(p).locator(`#cbd-r-d-${loanId}`).fill("1");
    await dlg(p).getByRole("button", { name: "אישור החזרה" }).click();
    await p.waitForTimeout(900);
    d = (await get(`/api/cupboard/items/${newId}`, admin.token)).body;
    ok(d.item.onLoan === 0 && d.item.damaged === 2 && d.item.available === 6, `אחרי החזרה: פגומות 2, פנויות 6 (${d.item.damaged}/${d.item.available})`);
    ok(d.history.some((h) => h.type === "damaged") && d.history.some((h) => h.type === "return"), "ההיסטוריה כוללת החזרה ופגום");
    // כמות נמוכה מהפגומות נדחית (שגיאה ברורה, בלי קריסה)
    await dlg(p).locator("#cbd-ak").selectOption("fix");
    await dlg(p).locator("#cbd-an").fill("-7");
    await dlg(p).getByRole("button", { name: "עדכון כמות" }).click();
    await dlg(p).locator(".error-box").waitFor({ timeout: 5000 });
    ok((await dlg(p).locator(".error-box").innerText()).length > 5, "הורדת כמות מתחת לפגומות מציגה שגיאה בעברית");
    await closeDlg(p);
    await c.close();
  });

  /* ───── השאלות ───── */
  await step("loans tab", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "השאלות");
    await p.waitForSelector(".cb77-loan");
    const row = p.locator("li", { hasText: "חבל טיפוס" }).first();
    ok((await row.innerText()).includes("הדס") || (await row.innerText()).includes("2"), "ההשאלה של הדס מוצגת");
    await row.getByRole("button", { name: "רישום החזרה" }).click();
    const id = loanH.body.id;
    await p.waitForSelector(`#lr-ok-${id}`);
    ok((await p.locator(`#lr-ok-${id}`).inputValue()) === "2", "ברירת המחדל: כל היחידות חוזרות תקינות");
    await p.getByRole("button", { name: "אישור", exact: true }).click();
    await p.waitForTimeout(900);
    const r = (await get(`/api/cupboard/items/${rope.id}`, admin.token)).body;
    ok(r.item.onLoan === 0 && r.item.available === 10, "החבל חזר: 10 פנויות");
    await c.close();
  });

  /* ───── קניות ותקציב ───── */
  await step("shopping + budget", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "קניות ותקציב");
    await p.waitForSelector("#sh-h", { timeout: 8000 });
    const status = await p.locator("#sh-h").locator("xpath=following-sibling::p[1]").innerText();
    ok(/יש רשימת ציוד/.test(status), `הסטטוס מזכיר פעולות עם רשימת ציוד (${status.slice(0, 60)})`);
    const rows = await p.locator("[aria-label='פריטים לקנות'] tbody tr").count();
    ok(rows >= 1, `רשימת קניות עם שורות (${rows})`);
    ok(await p.getByText(/סה״כ מוערך/).isVisible(), "סיכום מחיר מוערך");
    await p.getByRole("button", { name: "מה אפשר במקום?" }).first().click();
    await p.locator("#sub-h").waitFor({ timeout: 5000 });
    ok(await p.locator("#sub-h").isVisible(), "תחליפים מוצגים לפריט שחסר");
    await p.locator("#bud-h").waitFor();
    ok(await p.locator("#bud-h").locator("xpath=..").getByText("פעולות").first().isVisible(), "תקציב לפי חודש מוצג");
    await c.close();
  });

  /* ───── אריזה ───── */
  await step("packing", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "אריזה");
    await p.getByRole("button", { name: "בניית הרשימה" }).click();
    await p.waitForSelector("#pk-h", { timeout: 8000 });
    const n = await p.locator(".cb77-pack li").count();
    ok(n >= 1, `רשימת אריזה נבנתה מהיומן (${n} שורות)`);
    await p.locator(".cb77-pack li input[type=checkbox]").first().check();
    await p.fill("#pk-name", "אריזה לבדיקה");
    await p.getByRole("button", { name: "שמירה כרשימה" }).click();
    await p.getByRole("button", { name: "אריזה לבדיקה" }).waitFor({ timeout: 6000 });
    ok(true, "הרשימה נשמרה ומופיעה בשמורות");
    await p.getByRole("button", { name: "אריזה לבדיקה" }).click();
    let saved = (await get("/api/cupboard/checklists", admin.token)).body.checklists.find((x) => x.name === "אריזה לבדיקה");
    ok(saved && saved.total === n && saved.done === 1, `הרשימה השמורה כוללת ${saved?.total} פריטים וסימון אחד (${saved?.done})`);
    await p.locator("li", { hasText: "אריזה לבדיקה" }).first().locator("input[type=checkbox]").first().uncheck();
    await p.waitForTimeout(800);
    saved = (await get("/api/cupboard/checklists", admin.token)).body.checklists.find((x) => x.name === "אריזה לבדיקה");
    ok(saved?.done === 0, "סימון ברשימה השמורה נשמר בשרת");
    await c.close();
  });

  /* ───── ערכות ───── */
  await step("kits", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "ערכות");
    await p.waitForSelector("text=ערכה חסרה");
    ok(await p.getByText(/חסר ציוד: 1 שורות/).first().isVisible(), "ערכה חסרה מציגה 'חסר ציוד' בטקסט");
    await p.getByRole("button", { name: "ערכה חדשה" }).click();
    await p.fill("#kit-name", "ערכת בדיקה");
    await p.selectOption("#kl-i-0", { label: "חבל טיפוס" });
    await p.fill("#kl-q-0", "3");
    await dlg(p).getByRole("button", { name: "הוספת שורה" }).click();
    await p.selectOption("#kl-i-1", { label: "סרט הדבקה" });
    await dlg(p).getByRole("button", { name: "שמירה" }).click();
    await p.getByRole("heading", { name: "ערכת בדיקה" }).waitFor({ timeout: 6000 });
    const sec = p.locator("section", { has: p.getByRole("heading", { name: "ערכת בדיקה" }) });
    await sec.getByRole("button", { name: "בדיקת שלמות" }).click();
    await sec.getByText("הערכה שלמה לפי המלאי עכשיו").waitFor({ timeout: 6000 });
    await sec.getByText(/נבדקה לאחרונה/).waitFor({ timeout: 6000 });
    ok(true, "בדיקת שלמות בלחיצה אחת: שלמה, ונרשם מתי נבדקה");
    const k = (await get("/api/cupboard/kits", admin.token)).body.kits.find((x) => x.name === "ערכת בדיקה");
    ok(k?.lastOk === true && k.lines.length === 2, "השרת שמר מי בדק ותוצאה");
    // ערכה של השבט לא יכולה להכיל פריט אישי
    const bad = await post("/api/cupboard/kits", admin.token, { scope: "tribe", name: "ערכה פסולה", lines: [{ itemId: mine.id, qty: 1 }] });
    ok(bad.status === 400, `פריט אישי בערכת שבט נדחה (${bad.status})`);
    await c.close();
  });

  /* ───── תוויות A4 ───── */
  await step("labels", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "תוויות");
    await p.getByRole("button", { name: "בחירת כל המוצגים" }).click();
    const total = await p.locator(".cb77-pick li").count();
    await p.waitForSelector(".cb77-sheet");
    ok((await p.locator(".cb77-sheet").count()) === Math.ceil(total / 24), `דפי תוויות לפי מספר הפריטים (${total} פריטים)`);
    await p.waitForFunction(() => [...document.querySelectorAll("img.cb77-label-qr")].length > 0 && [...document.querySelectorAll("img.cb77-label-qr")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
    ok(true, "כל תווית קיבלה קוד QR שנוצר בדפדפן");
    ok((await p.getByRole("button", { name: /^הדפסה \(/ }).innerText()).includes(`${total} תוויות`), "כפתור ההדפסה מציג כמה תוויות");
    await p.fill("#lb-skip", "5");
    await p.waitForTimeout(300);
    ok((await p.locator(".cb77-label-empty").count()) === 5, "דילוג על 5 תוויות שכבר נוצלו");
    // CSS הדפסה: רק הדף עצמו, ברוחב 210 מ"מ
    await p.emulateMedia({ media: "print" });
    await p.evaluate(() => document.body.classList.add("printing-labels"));
    await p.waitForTimeout(200);
    const pr = await p.evaluate(() => ({ tabs: getComputedStyle(document.querySelector(".cb77-tabs")).display, h1: getComputedStyle(document.querySelector("main h1")).display, w: document.querySelector(".cb77-sheet").getBoundingClientRect().width, picker: getComputedStyle(document.querySelector("#lb-h").closest("section")).display }));
    ok(pr.tabs === "none" && pr.h1 === "none" && pr.picker === "none", "בהדפסה מוסתרים: טאבים, כותרת ובורר הפריטים");
    ok(Math.abs(pr.w - 793.7) < 4, `דף התוויות ברוחב A4 בהדפסה (${Math.round(pr.w)}px)`);
    await p.evaluate(() => document.body.classList.remove("printing-labels"));
    await p.emulateMedia({ media: "screen" });
    await c.close();
  });

  /* ───── בדיקת שטח בלי קליטה ───── */
  await step("field check offline", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "בדיקת שטח");
    await p.getByRole("button", { name: "הורדת הרשימה לטלפון" }).click();
    await p.getByText(/הרשימה נשמרה בטלפון ב-/).waitFor({ timeout: 6000 });
    const stored = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("scout.cb77.snap.")).length);
    ok(stored === 1, "הרשימה נשמרה באחסון המקומי של הטלפון");
    await c.setOffline(true);
    await p.evaluate(() => window.dispatchEvent(new Event("offline")));
    await p.getByText(/אין קליטה. אפשר להמשיך לספור/).waitFor({ timeout: 4000 });
    ok(true, "מצב 'אין קליטה' מוצג");
    ok(await p.getByRole("button", { name: /^שליחה עכשיו/ }).isDisabled(), "שליחה מנוטרלת בלי קליטה");
    await p.fill(`#fc-${pens.id}`, "1");
    await p.getByRole("button", { name: `${rope.name}: הכול תואם` }).click();
    await p.getByText(/2 ספירות מחכות לשליחה/).waitFor({ timeout: 3000 });
    ok(await p.locator(".cb77-counted", { hasText: "עטים" }).getByText("חסרות 1").isVisible(), "פער מסומן בטקסט: 'חסרות 1'");
    const keep = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("scout.cb77.queue."))[0]);
    ok(!!keep && JSON.parse(await p.evaluate((k) => localStorage.getItem(k), keep)).queue[String(pens.id)].counted === 1, "הספירות נשמרות בטלפון");
    ok((await get(`/api/cupboard/items/${pens.id}`, admin.token)).body.item.qty === 2, "השרת עדיין לא שונה בזמן שאין קליטה");
    await c.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event("online")));
    await p.getByText(/השליחה האחרונה: 1 פריטים עודכנו/).waitFor({ timeout: 8000 });
    ok(true, "כשחזרה הקליטה הספירות נשלחו לבד");
    ok((await get(`/api/cupboard/items/${pens.id}`, admin.token)).body.item.qty === 1, "הכמות בארון עודכנה ל-1");
    const rep = (await get(`/api/cupboard/items/${pens.id}`, admin.token)).body.history.find((h) => h.type === "field");
    ok(!!rep && rep.delta === -1, "נרשם אירוע 'בדיקת שטח' בהיסטוריה");
    ok((await p.getByText(/ספירות מחכות לשליחה/).count()) === 0, "התור התרוקן אחרי השליחה");

    // קונפליקט: מישהו שינה את הפריט אחרי הורדת הרשימה
    await p.fill(`#fc-${tape.id}`, "1");
    await post(`/api/cupboard/items/${tape.id}/adjust`, admin.token, { delta: 2, reason: "bought" });
    await p.getByRole("button", { name: /^שליחה עכשיו/ }).click();
    await p.getByRole("heading", { name: "דורש החלטה" }).waitFor({ timeout: 8000 });
    ok((await get(`/api/cupboard/items/${tape.id}`, admin.token)).body.item.qty === 6, "קונפליקט לא דרס את הכמות");
    await p.getByRole("button", { name: /הספירה שלי נכונה/ }).click();
    await p.waitForTimeout(1500);
    ok((await get(`/api/cupboard/items/${tape.id}`, admin.token)).body.item.qty === 1, "אחרי אישור מפורש הספירה הוחלה");
    await c.close();
  });

  /* ───── CSV: ייצוא, ייבוא עם תצוגה מקדימה, ותפקידים ───── */
  await step("csv + usage + roles", async () => {
    const { c, p } = await mk({ width: 1280, height: 1000 });
    await open(p);
    await tab(p, "דוחות");
    await p.locator("#rp-use").waitFor();
    ok(await p.locator("#rp-days").isVisible(), "דוח שימוש עם בחירת טווח");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name: "ייצוא הארון לקובץ" }).click()]);
    ok(dl.suggestedFilename().startsWith("cupboard-tribe-") && dl.suggestedFilename().endsWith(".csv"), `קובץ הייצוא (${dl.suggestedFilename()})`);
    await p.selectOption("#rp-scope", "tribe");
    const csv = "שם,כמות,מיקום\nמספריים,4,ארגז 1\nחבל טיפוס,5,מקום אחר\n";
    await p.setInputFiles("#rp-file", { name: "items.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await p.getByRole("button", { name: "בדיקה לפני ייבוא" }).click();
    await p.getByText(/תצוגה מקדימה: 1 חדשים, 0 לעדכון, 1 לדילוג/).waitFor({ timeout: 6000 });
    ok(true, "תצוגה מקדימה: 1 חדש ו-1 לדילוג");
    ok(!(await get("/api/cupboard/items?scope=tribe&q=" + encodeURIComponent("מספריים"), admin.token)).body.items.length, "התצוגה המקדימה לא שינתה דבר");
    await p.getByRole("button", { name: "ייבוא עכשיו" }).click();
    await p.getByText(/הייבוא בוצע: 1 חדשים/).waitFor({ timeout: 6000 });
    const sc = (await get("/api/cupboard/items?scope=tribe&q=" + encodeURIComponent("מספריים"), admin.token)).body.items[0];
    ok(sc?.qty === 4 && sc.location === "ארגז 1", "הפריט המיובא נוצר עם כמות ומיקום");
    // תפקידים
    await p.locator(`#role-${hadas.user.id}`).selectOption("viewer");
    await p.waitForTimeout(800);
    const denied = await post("/api/cupboard/loans", hadas.token, { itemId: tape.id, qty: 1 });
    ok(denied.status === 403, `הדס כצופה לא יכולה להשאיל (${denied.status})`);
    const seen = await get("/api/cupboard/items?scope=tribe", hadas.token);
    ok(seen.status === 200 && seen.body.items.length > 3, "צופה עדיין רואה את ארון השבט");
    await p.locator(`#role-${hadas.user.id}`).selectOption("member");
    await p.waitForTimeout(800);
    const allowed = await post("/api/cupboard/loans", hadas.token, { itemId: tape.id, qty: 1 });
    ok(allowed.status === 201 || allowed.status === 200, `חזרה לחברה: ההשאלה מותרת (${allowed.status})`);
    await post(`/api/cupboard/loans/${allowed.body?.id}/return`, hadas.token, {});
    await c.close();
  });

  /* ───── הדס (חברה): הרשאות, ארון אישי וקישור ישיר ───── */
  await step("member + deep link", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, hadas);
    await p.goto(`${B}/cupboard?item=${rope.id}`);
    await dlg(p).getByRole("heading", { name: "חבל טיפוס" }).waitFor({ timeout: 8000 });
    ok(true, "קישור QR פותח את הפריט ישירות");
    ok(await dlg(p).locator('form[aria-label="השאלה"]').isVisible(), "חברה רואה טופס השאלה");
    ok((await dlg(p).getByRole("button", { name: "עריכת פרטים" }).count()) === 0 && (await dlg(p).locator('form[aria-label="התאמת כמות"]').count()) === 0, "חברה לא רואה עריכה והתאמת כמות של פריט שבט");
    await closeDlg(p);
    await tab(p, "מלאי");
    await p.getByRole("button", { name: "פריט חדש" }).click();
    await p.waitForSelector("#cbi-name");
    ok((await p.locator("#cbi-scope option").count()) === 1 && (await p.locator("#cbi-scope").inputValue()) === "mine", "חברה יכולה להוסיף רק לארון האישי");
    await p.fill("#cbi-name", "פנס של הדס");
    await dlg(p).getByRole("button", { name: "שמירה" }).click();
    await dlg(p).getByRole("heading", { name: "פנס של הדס" }).waitFor({ timeout: 6000 });
    const adminView = (await get("/api/cupboard/items?scope=all", admin.token)).body.items;
    ok(!adminView.some((i) => i.name === "פנס של הדס"), "הארון האישי של הדס לא נראה למנהל");
    const peek = await get(`/api/cupboard/items/${(await get("/api/cupboard/items?scope=mine", hadas.token)).body.items[0].id}`, admin.token);
    ok(peek.status === 404, `פריט אישי של אחר נראה כמו פריט שלא קיים (${peek.status})`);
    await c.close();
  });

  /* ───── סריקה: הקלדת קוד ידנית ───── */
  await step("scan manual", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "מלאי");
    await p.getByRole("button", { name: "סריקת תווית" }).click();
    await p.waitForSelector("#cb-scan-manual");
    await p.fill("#cb-scan-manual", "https://evil.example/cupboard?item=1");
    await dlg(p).getByRole("button", { name: "פתיחת הפריט" }).click();
    await dlg(p).getByText("הקוד הזה לא שייך לארון של האתר").waitFor({ timeout: 3000 });
    ok(true, "קוד של אתר אחר נדחה");
    await p.fill("#cb-scan-manual", `${B}/cupboard?item=${tape.id}`);
    await dlg(p).getByRole("button", { name: "פתיחת הפריט" }).click();
    await dlg(p).getByRole("heading", { name: "סרט הדבקה" }).waitFor({ timeout: 6000 });
    ok(true, "קוד תקין פותח את הפריט");
    await c.close();
  });
};

const visual = async () => {
  await step(`visual desktop ${MODE}`, async () => {
    const { c, p } = await mk({ width: 1280, height: 900 });
    await open(p);
    await tab(p, "מלאי");
    await p.waitForSelector(".cb77-card");
    await axe(p, "מלאי (1280)");
    await p.locator(".cb77-card").first().click();
    await dlg(p).locator(".cb77-detail").waitFor();
    await axe(p, "כרטיס פריט", "dialog[open]");
    await closeDlg(p);
    await c.close();
  });
  await step(`visual mobile ${MODE}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 });
    await open(p);
    const names = ["מה אפשר להפעיל", "מלאי", "השאלות", "קניות ותקציב", "אריזה", "ערכות", "תוויות", "בדיקת שטח", "דוחות"];
    for (const n of names) {
      await tab(p, n);
      if (n === "מלאי") await p.waitForSelector(".cb77-card");
      if (n === "אריזה") { await p.getByRole("button", { name: "בניית הרשימה" }).click(); await p.waitForSelector("#pk-h"); }
      if (n === "תוויות") { await p.getByRole("button", { name: "בחירת כל המוצגים" }).click(); await p.waitForSelector(".cb77-sheet"); await p.waitForTimeout(600); }
      if (n === "בדיקת שטח") { await p.getByRole("button", { name: "הורדת הרשימה לטלפון" }).click(); await p.waitForSelector(".cb77-count-list"); await p.getByRole("button", { name: /הכול תואם/ }).first().click(); }
      if (n === "קניות ותקציב") await p.waitForSelector("#sh-h");
      if (n === "דוחות") await p.waitForSelector("#rp-use");
      await noScroll(p, n);
      await axe(p, n);
    }
    // חלונות במסך צר
    await tab(p, "מלאי");
    await p.locator(".cb77-card").first().click();
    await dlg(p).locator(".cb77-detail").waitFor();
    await noScroll(p, "כרטיס פריט");
    await axe(p, "כרטיס פריט (390)", "dialog[open]");
    await closeDlg(p);
    await p.getByRole("button", { name: "פריט חדש" }).click();
    await p.waitForSelector("#cbi-name");
    await noScroll(p, "טופס פריט");
    await axe(p, "טופס פריט (390)", "dialog[open]");
    await closeDlg(p);
    await p.getByRole("button", { name: "סריקת תווית" }).click();
    await p.waitForSelector("#cb-scan-manual");
    await axe(p, "סריקה (390)", "dialog[open]");
    await closeDlg(p);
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
