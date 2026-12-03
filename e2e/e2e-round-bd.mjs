// שלב 82: בדיקת דפדפן לניהול השבט. פונקציונליות פעם אחת (כהה, מסך רחב):
// מדריך רואה רק "מה אני יכול" ו"טבלת הרשאות" ושולח בקשת הרשאה; רכז שכבה רואה רק את השכבה שלו, דוחה עם סיבה בשורה (בלי חלון קופץ) ומאשר;
// אדמין: סינון משתמשים, ניהול משתמש (תפקיד, השעיה), פעולה קבוצתית עם משפט אישור, ייבוא CSV עם תצוגה מקדימה, סקירת הרשאות,
// הגדרות שבט, מכסות ותחזוקה מתוזמנת (כולל ההודעה המוקדמת בכותרת האתר). ניווט לשוניות במקלדת.
// אחר כך axe וגלישה אופקית ב-390px בכל הלשוניות, בארבעת המצבים ובהפחתת תנועה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-bd.mjs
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

/* ───── משתמשים: מדריך ורכזת שכבה ז', דרך ייבוא (API) ───── */
const SFX = Date.now().toString(36).slice(-4);
const PW = "Str0ng!Passw0rd-82";
const mkUser = async (name, role, grades) => {
  const csv = `שם,שם משתמש,תפקיד,שכבות\n${name},${name.replace(/\s/g, "")}${SFX},${role},${grades}`;
  const p = await post("/api/admin/users/import", admin.token, { csv, mode: "preview" });
  const r = await post("/api/admin/users/import", admin.token, { csv, mode: "apply", confirm: p.body.phrase });
  const u = r.body.created[0];
  let l = await post("/api/auth/login", null, { username: u.username, password: u.tempPassword });
  await post("/api/auth/change-password", l.body.token, { currentPassword: u.tempPassword, newPassword: PW });
  l = await post("/api/auth/login", null, { username: u.username, password: PW });
  return { ...l.body, id: u.id, username: u.username };
};
const guide = await mkUser("מדריך בדיקה", "מדריך", "");
const lead = await mkUser("רכזת בדיקה", "רכזת שכבה", "ז'");
ok(guide?.token && lead?.token, "נוצרו מדריך ורכזת שכבה");
// שני חשבונות זמניים לפעולה הקבוצתית (איפוס סיסמה מנתק אותם, ולכן לא משתמשים במדריך ובמרכזת)
await mkUser("זמני א", "מדריך", "");
await mkUser("זמני ב", "מדריך", "");
await call("PUT", "/api/admin/settings", admin.token, { requireApproval: true });
const mkPending = async (title, age) => {
  const a = await post("/api/activities/emergency", guide.token, { ageGroup: age, instructor: "מדריך בדיקה", topic: "פעולה " + title });
  ok(a.status === 201 && a.body?.status === "PENDING", `פעולה ממתינה לאישור (${title}): ${a.status} ${a.body?.status}`);
  return a;
};
await mkPending("ז", "כיתה ז' - מעורב");
await mkPending("ט", "כיתה ט' - בנים");
await call("PUT", "/api/admin/settings", admin.token, { requireApproval: false });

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

const functional = async () => {
  await step("מדריך", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, guide);
    await p.goto(B + "/tribe");
    await p.getByRole("heading", { name: "ניהול שבט", level: 1 }).waitFor();
    await p.locator(".t82-caps li").first().waitFor();
    ok(JSON.stringify(await tabs(p)) === JSON.stringify(["מה אני יכול לעשות", "טבלת הרשאות"]), `מדריך רואה רק שתי לשוניות (${await tabs(p)})`);
    ok((await p.locator(".t82-caps .t82-yes").count()) === 3, "שלוש יכולות מסומנות כמותרות");
    await p.getByLabel("מה מבקשים").selectOption("role");
    await p.getByRole("group", { name: "שכבות" }).getByLabel("ח'").check();
    await p.getByLabel("למה צריך").fill("אני מרכז את שכבת ח' השנה");
    await p.getByRole("button", { name: "שליחת הבקשה" }).click();
    await p.getByText(/ממתינה/).waitFor();
    ok(true, "בקשת הרשאה נשלחה ומוצגת כממתינה");
    await p.getByRole("tab", { name: "מה אני יכול לעשות" }).focus();
    await p.keyboard.press("ArrowLeft");
    await p.waitForURL(/tab=perm/);
    await p.getByRole("region", { name: "טבלת הרשאות" }).waitFor();
    ok((await p.locator(".i81-table tbody tr").count()) === 10, "טבלת הרשאות עם 10 יכולות, וניווט במקלדת");
    await c.close();
  });
  await step("רכזת שכבה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, lead);
    await p.goto(B + "/tribe?tab=approve");
    await p.getByText("השכבות שלך: ז'").waitFor();
    const items = p.locator(".t82-list > li");
    await items.first().waitFor();
    const txt = await items.allInnerTexts();
    ok(txt.length >= 1 && txt.every((t) => t.includes("כיתה ז'")), "רכזת ז' רואה רק פעולות של ז'");
    await items.first().getByRole("button", { name: "דחייה" }).click();
    await items.first().getByLabel(/סיבה/).fill("חסר שלב סיכום");
    await items.first().getByRole("button", { name: "שליחת הדחייה" }).click();
    await p.getByText(/הפעולה נדחתה/).waitFor();
    ok(true, "דחייה עם סיבה בשורה עצמה, בלי חלון קופץ");
    await p.goto(B + "/tribe?tab=requests");
    await p.getByText(/מאשר רכז השבט או אדמין/).waitFor();
    ok(!(await p.getByRole("button", { name: "אישור", exact: true }).count()), "רכזת שכבה לא מאשרת בקשות");
    await c.close();
  });
  await step("אדמין: משתמשים", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/tribe?tab=users");
    await p.getByRole("heading", { name: "משתמשים", level: 2, exact: true }).waitFor();
    await p.getByLabel("תפקיד בשבט").selectOption("grade_lead");
    await p.getByLabel("שכבה", { exact: true }).selectOption("ז'");
    await p.waitForTimeout(500);
    ok((await p.locator(".t82-user").allInnerTexts()).some((t) => t.includes("רכזת בדיקה")), "סינון לפי תפקיד ושכבה");
    await p.getByLabel("תפקיד בשבט").selectOption("");
    await p.getByLabel("שכבה", { exact: true }).selectOption("");
    await p.getByLabel("חיפוש").fill(`${SFX}`);
    await p.waitForTimeout(600);
    const row = p.locator(".t82-user", { hasText: "מדריך בדיקה" });
    await row.getByRole("button", { name: /ניהול/ }).click();
    const dlg = p.getByRole("dialog");
    await dlg.getByLabel("תפקיד", { exact: true }).selectOption("grade_lead");
    await dlg.getByLabel("ח'").check();
    await dlg.getByRole("button", { name: "שמירת תפקיד" }).click();
    await p.getByText(/התפקיד עודכן/).waitFor();
    await p.waitForTimeout(400);
    ok((await row.innerText()).includes("רכז שכבה"), "שינוי תפקיד מהממשק");
    await p.locator(".t82-user", { hasText: "זמני א" }).getByRole("checkbox").check();
    await p.locator(".t82-user", { hasText: "זמני ב" }).getByRole("checkbox").check();
    await p.getByRole("button", { name: "איפוס סיסמה" }).click();
    const conf = p.getByRole("dialog");
    const btn = conf.getByRole("button", { name: "אישור", exact: true });
    ok(await btn.isDisabled(), "כפתור האישור כבוי לפני הקלדת המשפט");
    await conf.getByLabel("משפט האישור").fill("איפוס 2");
    await btn.click();
    await p.getByText(/סיסמאות זמניות/).waitFor();
    ok((await p.locator(".t82-secret li").count()) === 2, "שתי סיסמאות זמניות מוצגות פעם אחת");
    await p.getByLabel("תוכן הקובץ").fill(`שם,מייל,תפקיד\nאורח ${SFX},bad-mail,מדריך\nטל ${SFX},,מדריך`);
    await p.getByRole("button", { name: "בדיקה ותצוגה מקדימה" }).click();
    await p.getByText("1 שורות תקינות, 1 עם שגיאות.").waitFor();
    ok((await p.locator("tr.t82-bad").count()) === 1, "תצוגה מקדימה מסמנת שורה שגויה");
    await p.getByRole("heading", { name: "סקירת הרשאות" }).waitFor();
    ok((await p.getByRole("button", { name: "סימון שנבדק" }).count()) >= 1, "סקירת הרשאות מציגה ממתינים");
    ok((await p.getByRole("heading", { name: "יומן פעולות" }).count()) === 1, "יומן פעולות קריא");
    await c.close();
  });
  await step("אדמין: הגדרות ותחזוקה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/tribe?tab=settings");
    await p.getByLabel("שם השבט").waitFor();
    await p.getByLabel("טלפון").fill("050-1234567");
    await p.getByRole("button", { name: "שמירה", exact: true }).click();
    await p.getByText("פרטי השבט נשמרו").waitFor();
    ok(true, "הגדרות שבט נשמרו");
    const start = new Date(Date.now() + 5 * 3600_000);
    const end = new Date(Date.now() + 6 * 3600_000);
    const loc = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    await p.getByLabel("התחלה").fill(loc(start));
    await p.getByLabel("סיום").fill(loc(end));
    await p.getByLabel("הודעה למשתמשים").fill("שדרוג גרסה");
    await p.getByRole("button", { name: "תזמון", exact: true }).click();
    await p.getByText(/הודעה מוצגת למשתמשים/).waitFor();
    await p.goto(B + "/library");
    await p.getByText(/תחזוקה מתוזמנת:/).waitFor({ timeout: 8000 });
    ok(true, "הודעה מוקדמת על תחזוקה בכותרת האתר");
    await call("PUT", "/api/admin/t82/maintenance", admin.token, { startsAt: null, endsAt: null });
    await c.close();
  });
};

const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const t of ["me", "perm", "approve", "requests", "report", "users", "settings"]) {
      await p.goto(B + `/tribe?tab=${t}`);
      await p.locator("#t82-panel").waitFor();
      await p.waitForTimeout(700);
      await noScroll(p, `ניהול שבט: ${t}`);
      await axe(p, `ניהול שבט: ${t} (390)`);
    }
    await c.close();
    const g = await mk({ width: 390, height: 844 }, guide);
    await g.p.goto(B + "/tribe");
    await g.p.locator(".t82-caps li").first().waitFor();
    await noScroll(g.p, "מדריך: מה אני יכול");
    await axe(g.p, "מדריך: מה אני יכול (390)");
    await g.c.close();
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
