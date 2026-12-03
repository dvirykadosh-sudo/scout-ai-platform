// שלב 83: בדיקת דפדפן לקהילת המדריכים. פונקציונליות פעם אחת (כהה, מסך רחב):
// כינוי בפרופיל, שיתוף פעולה מעמוד הפעולה (בדיקת פרטיות ותגיות), פיד, דירוג הוגן, תגובה ודיווח בשורה (בלי חלון קופץ),
// עמוד פרופיל ומעקב, אוסף משותף, ניהול קהילה (הסתרת תגובה, תור אישור עם דחייה בשורה). ניווט לשוניות במקלדת.
// אחר כך axe וגלישה אופקית ב-390px בכל הלשוניות, בעמוד הפעולה ובפרופיל, בארבעת המצבים ובהפחתת תנועה.
// שימוש, מתיקיית e2e: sh run-fresh.sh e2e-round-be.mjs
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

/* ───── משתמשים ופעולות (API) ───── */
const SFX = Date.now().toString(36).slice(-4);
const PW = "Str0ng!Passw0rd-83";
const mkUser = async (name) => {
  const csv = `שם,שם משתמש,תפקיד,שכבות\n${name},${name.replace(/\s/g, "")}${SFX},מדריך,`;
  const p = await post("/api/admin/users/import", admin.token, { csv, mode: "preview" });
  const r = await post("/api/admin/users/import", admin.token, { csv, mode: "apply", confirm: p.body.phrase });
  const u = r.body.created[0];
  let l = await post("/api/auth/login", null, { username: u.username, password: u.tempPassword });
  await post("/api/auth/change-password", l.body.token, { currentPassword: u.tempPassword, newPassword: PW });
  l = await post("/api/auth/login", null, { username: u.username, password: PW });
  return { ...l.body, id: u.id, username: u.username };
};
const ga = await mkUser("מדריכה קהילה");
const gb = await mkUser("מדריך קהילה");
ok(ga?.token && gb?.token, "נוצרו שני מדריכים");
await call("PUT", "/api/admin/settings", admin.token, { requireApproval: false });
await call("PUT", "/api/admin/c83/settings", admin.token, { requireApproval: false, weekPick: null });
const mkAct = async (who, topic) => {
  const a = await post("/api/activities/emergency", who.token, { ageGroup: "כיתה ז' - מעורב", instructor: "מדריך", topic });
  ok(a.status === 201 && a.body?.status === "PUBLISHED", `פעולה במאגר (${topic}): ${a.status} ${a.body?.status}`);
  return a.body;
};
const actA = await mkAct(ga, "אמון בקבוצה");
const actB = await mkAct(gb, "שיתוף פעולה");
const NA = "dana" + SFX, NB = "yoni" + SFX;
ok((await call("PUT", "/api/c83/me/profile", gb.token, { nick: NB, bio: "מדריך בשבט" })).status === 200, "כינוי למדריך ב (API)");
ok((await post(`/api/c83/activities/${actB.id}/publish`, gb.token, {})).status === 201, "פעולה של ב משותפת (API)");
// פעולה שלישית של ב לתור אישור
await call("PUT", "/api/admin/c83/settings", admin.token, { requireApproval: true });
const actQ = await mkAct(gb, "התמדה");
ok((await post(`/api/c83/activities/${actQ.id}/publish`, gb.token, {})).body?.status === "pending", "פרסום ממתין לאישור");
await call("PUT", "/api/admin/c83/settings", admin.token, { requireApproval: false });
const coll = await post("/api/me/collections", ga.token, { name: "פתיחת שנה" + SFX });
await post(`/api/collections/${coll.body.id}/items`, ga.token, { activityId: actA.id });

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
  await step("מדריכה א: כינוי בפרופיל הקהילה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, ga);
    await p.goto(B + "/community");
    await p.getByText("כדי לשתף ולהגיב בוחרים קודם כינוי").waitFor();
    ok(true, "הודעה לבחור כינוי");
    // ניווט לשוניות במקלדת
    await p.getByRole("tab", { name: "פיד" }).focus();
    await p.keyboard.press("ArrowLeft");
    await p.waitForURL(/tab=mine/);
    ok(await p.getByRole("tab", { name: "הפרופיל והפעולות שלי" }).evaluate((e) => e === document.activeElement), "חץ מעביר לשונית ומיקוד");
    await p.getByLabel("כינוי", { exact: true }).fill("a b");
    await p.getByRole("button", { name: "שמירה", exact: true }).click();
    await p.locator("#c83-nick-e").waitFor();
    ok(true, "כינוי לא תקין: הודעת שגיאה ליד השדה");
    await p.getByLabel("כינוי", { exact: true }).fill(NA);
    await p.getByRole("button", { name: "שמירה", exact: true }).click();
    await p.getByText("הפרופיל נשמר").waitFor();
    await p.getByRole("link", { name: "לעמוד הפרופיל שלי" }).waitFor();
    ok(true, "הכינוי נשמר");
    await c.close();
  });

  await step("מדריכה א: שיתוף מעמוד הפעולה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, ga);
    await p.goto(B + `/library/${actA.id}`);
    const sec = p.locator("#community");
    await sec.scrollIntoViewIfNeeded();
    await sec.getByText("בדיקת פרטיות: לא נמצאו פרטים אישיים").waitFor();
    ok(true, "בדיקת פרטיות עברה");
    ok((await sec.getByRole("checkbox").count()) >= 5, "תגיות תוכן רגיש מוצגות");
    await sec.getByRole("button", { name: "שיתוף לקהילה" }).click();
    await p.getByText("הפעולה שותפה בקהילה").waitFor();
    await sec.locator(".c83-chip.published").waitFor();
    ok(true, "הפעולה שותפה, והמצב התעדכן");
    await c.close();
  });

  await step("מדריך ב: פיד, דירוג, תגובה ומעקב", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, gb);
    await p.goto(B + "/community");
    await p.getByRole("link", { name: actA.title }).first().waitFor();
    ok(await p.getByRole("link", { name: NA }).first().isVisible(), "בפיד: הפעולה עם הכינוי");
    await p.getByText("הוצע לך").click();
    await p.locator(".c83-empty, .c83-list").first().waitFor();
    ok(true, "לשונית הוצע לך נטענת");
    await p.goto(B + `/library/${actA.id}`);
    const sec = p.locator("#community");
    await sec.scrollIntoViewIfNeeded();
    await sec.locator(".c83-stars label").nth(4).click();
    await p.getByText("הדירוג נשמר").waitFor();
    await sec.getByText("5 מתוך 5 · 1 מדריכים דירגו").waitFor();
    ok(true, "דירוג הוגן נשמר");
    await sec.getByLabel("תגובה", { exact: true }).fill("עבד מעולה עם ז', הוספנו סבב נוסף");
    await sec.getByRole("button", { name: "שליחה" }).click();
    await sec.locator(".c83-comment").getByText("עבד מעולה עם ז'").waitFor();
    await p.waitForFunction(() => document.querySelector("#comments textarea")?.value === "");
    ok(true, "התגובה נוספה");
    await sec.getByLabel("תגובה", { exact: true }).fill("התקשרו אליי 050-1234567");
    const resp = p.waitForResponse((r) => r.url().includes("/comments") && r.request().method() === "POST");
    await sec.getByRole("button", { name: "שליחה" }).click();
    ok((await resp).status() === 422, "השרת דחה תגובה עם טלפון");
    await sec.locator(".error-box").waitFor();
    ok(true, "תגובה עם טלפון נחסמה עם הודעה");
    await p.goto(B + `/guides/${NA}`);
    await p.getByRole("heading", { name: NA }).waitFor();
    ok(!(await p.content()).includes("מדריכה קהילה"), "בפרופיל אין שם אמיתי");
    await p.getByRole("button", { name: "מעקב" }).click();
    await p.getByRole("button", { name: "עוקבים ✓" }).waitFor();
    ok(true, "מעקב אחרי מדריכה");
    await c.close();
  });

  await step("מדריכה א: דיווח על תגובה בשורה, ואוסף משותף", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, ga);
    await p.goto(B + `/library/${actA.id}#comments`);
    const sec = p.locator("#comments");
    await sec.scrollIntoViewIfNeeded();
    await sec.getByRole("button", { name: "דיווח" }).click();
    await sec.getByLabel("סיבת הדיווח").selectOption("rude");
    await sec.getByRole("button", { name: "שליחת דיווח" }).click();
    await p.getByText("תודה, הדיווח נשלח").waitFor();
    ok(true, "דיווח בשורה (בלי חלון קופץ)");
    await p.goto(B + "/community?tab=collections");
    await p.getByRole("button", { name: "פתיחה ושיתוף" }).click();
    await p.getByLabel("שם משתמש של מדריך").fill(gb.username);
    await p.getByText("יכול/ה להוסיף ולהסיר פעולות").click();
    await p.getByRole("button", { name: "שיתוף האוסף" }).click();
    await p.getByText("האוסף שותף").waitFor();
    await p.locator(".c83-detail").getByText("עריכה").waitFor();
    ok(true, "אוסף שותף עם הרשאת עריכה");
    await c.close();
    const g = await mk({ width: 1280, height: 900 }, gb);
    await g.p.goto(B + "/community?tab=collections");
    await g.p.getByText(/פתיחת שנה.*עריכה/).waitFor();
    ok(true, "המדריך השני רואה את האוסף ששותף איתו");
    await g.c.close();
  });

  await step("בקשות נושא: לקחתי על עצמי ושחרור", async () => {
    const r = await post("/api/requests", gb.token, { text: "פעולה על התנדבות " + SFX });
    ok(r.status === 201, "בקשת נושא נוצרה (API)");
    const { c, p } = await mk({ width: 1280, height: 900 }, ga);
    await p.goto(B + "/requests");
    const row = p.locator("li").filter({ hasText: "פעולה על התנדבות " + SFX });
    await row.getByRole("button", { name: /לקחתי על עצמי/ }).click();
    await p.getByText("הבקשה אצלך").waitFor();
    await row.getByText("אצלך בטיפול").waitFor();
    ok(true, "הבקשה סומנה בטיפול");
    await row.getByRole("button", { name: /יצרתי פעולה/ }).click();
    await row.getByLabel("מספר הפעולה שיצרת").fill(String(actA.id));
    await row.getByRole("button", { name: "סימון כנוצר" }).click();
    await p.getByText("תודה! המבקש קיבל הודעה").waitFor();
    await row.getByText("טופל", { exact: true }).waitFor();
    ok(true, "הבקשה סומנה כנוצרה");
    await c.close();
  });

  await step("אדמין: ניהול קהילה", async () => {
    const { c, p } = await mk({ width: 1280, height: 900 }, admin);
    await p.goto(B + "/community?tab=moderate");
    await p.getByRole("heading", { name: /תגובות שדווחו/ }).waitFor();
    const row = p.locator(".c83-comment-mod").filter({ hasText: "עבד מעולה" });
    await row.getByRole("button", { name: "הסתרה" }).click();
    await p.getByText("התגובה הוסתרה").waitFor();
    ok(true, "תגובה הוסתרה");
    const q = p.locator(".c83-row").filter({ hasText: actQ.title });
    await q.getByRole("button", { name: "דחייה" }).click();
    await q.getByLabel("הערה לכותב").fill("חסר סיכום");
    await q.getByRole("button", { name: "שליחת הדחייה" }).click();
    await p.getByText("נדחה, הכותב קיבל הודעה").waitFor();
    ok(true, "דחייה בשורה עם הערה");
    await p.getByLabel("פעולת השבוע (מספר פעולה משותפת)").fill(String(actA.id));
    await p.getByRole("button", { name: "בחירה לשבוע" }).click();
    await p.getByText("פעולת השבוע נבחרה").waitFor();
    await p.getByRole("tab", { name: "פיד" }).click();
    await p.getByRole("heading", { name: "פעולת השבוע" }).waitFor();
    ok(true, "פעולת השבוע מוצגת בפיד");
    await c.close();
    const n = await call("GET", "/api/me/notifications", gb.token);
    ok(JSON.stringify(n.body ?? "").includes("חסר סיכום"), "הכותב קיבל את הערת הדחייה");
  });
};

const visual = async () => {
  await step(`חזותי ${tag()}`, async () => {
    const { c, p } = await mk({ width: 390, height: 844 }, admin);
    for (const t of ["feed", "mine", "collections", "moderate"]) {
      await p.goto(B + `/community?tab=${t}`);
      await p.locator("#c83-panel").waitFor();
      await p.waitForTimeout(800);
      await noScroll(p, `קהילה: ${t}`);
      await axe(p, `קהילה: ${t} (390)`);
    }
    await c.close();
    const g = await mk({ width: 390, height: 844 }, ga);
    await g.p.goto(B + `/library/${actA.id}`);
    await g.p.locator("#community").scrollIntoViewIfNeeded();
    await g.p.locator("#comments").waitFor();
    await g.p.waitForTimeout(500);
    await noScroll(g.p, "עמוד פעולה: קהילה");
    await axe(g.p, "עמוד פעולה: קהילה (390)");
    await g.p.goto(B + `/community?tab=collections`);
    await g.p.getByRole("button", { name: "פתיחה ושיתוף" }).click();
    await g.p.locator(".c83-detail form").waitFor();
    await noScroll(g.p, "אוסף פתוח");
    await axe(g.p, "אוסף פתוח (390)");
    await g.p.goto(B + "/requests");
    await g.p.locator(".plain-list").waitFor();
    await noScroll(g.p, "בקשות נושא");
    await axe(g.p, "בקשות נושא (390)");
    await g.p.goto(B + `/guides/${NA}`);
    await g.p.getByRole("heading", { name: NA }).waitFor();
    await noScroll(g.p, "פרופיל מדריך");
    await axe(g.p, "פרופיל מדריך (390)");
    await g.c.close();
  });
};

await functional();
for (const [mode, reduced] of [["dark", false], ["light", false], ["hc", false], ["saver", false], ["dark", true]]) {
  MODE = mode;
  REDUCED = reduced;
  await visual();
}
await call("PUT", "/api/admin/c83/settings", admin.token, { weekPick: null });
console.log(errors.length ? "שגיאות דפדפן:\n" + [...new Set(errors)].join("\n") : "אין שגיאות דפדפן");
if (errors.length) fails++;
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
