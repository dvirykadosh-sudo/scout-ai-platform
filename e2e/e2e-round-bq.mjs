// שלב 148: סריקת נגישות (axe) של מצבים אינטראקטיביים: פירוטים, לשוניות, תפריטים וחלונות שנפתחים בלחיצה, ובחלונות גם מיקוד ו-Esc.
// שנפתחים בלחיצה נבדקים ב-axe בנפרד, ובחלונות נבדק גם המיקוד: נכנס פנימה, Escape סוגר, והמיקוד חוזר לכפתור שפתח.
// רץ על כל העמודים באתר, כאדמין (רואה הכי הרבה), בכהה במחשב, בבהיר בנייד, בניגודיות גבוהה ובלי להיות מחובר.
// ובנוסף תרחישים שלחיצות כלליות לא מגיעות אליהם: אשף היצירה (שגיאות, מעבר בין שלבים ותוצאה), חיפוש מהיר Ctrl+K, טופס כניסה עם שגיאות, הקוף, תפריט הלוכסן בכתיבה.
//   BASE_URL=http://localhost:5055 node e2e-round-bq.mjs
//   SWEEP_ONLY='^/(admin|library)' SWEEP_MODES=dark-desktop SWEEP_MAX=30   לצמצום
//   SWEEP_FLOWS=none (בלי התרחישים) או רשימה: sheet,wizard,palette,login,focus,mascot,slash   SWEEP_MASCOT=1 (הקוף דלוק גם בסריקת העמודים)
//   SWEEP_CREATE=1 מאפשר לכתוב למסד: יצירת פעולה בסוף האשף, מסמך לבדיקה, ושליחה ריקה של טפסים. מול שרת מקומי זה ברירת המחדל, מול כתובת אחרת צריך לבקש בפירוש.
import { chromium } from "playwright-core";
import AxeBuilder from "@axe-core/playwright";

const B = process.env.BASE_URL || "http://localhost:5055";
const ONLY = process.env.SWEEP_ONLY ? new RegExp(process.env.SWEEP_ONLY) : null;
const MAX = Number(process.env.SWEEP_MAX || 16); // מצבים (לחיצות) לכל עמוד ולכל מצב תצוגה
const CONC = Number(process.env.SWEEP_CONC || 3);
const BUDGET = Number(process.env.SWEEP_BUDGET_MS || 90_000);
// שלב 150: שעון עצר לכל עמוד. התקציב למעלה נבדק רק בין לחיצות, ולכן עמוד שנתקע באמצע פעולה (ציור איטי מאוד בלי כרטיס מסך, למשל) עצר את כל הסריקה שעות בלי שורת התקדמות.
// עכשיו עמוד שלא סיים אחרי התקציב ועוד SWEEP_HARD_EXTRA_MS (ברירת מחדל 150 שניות) נחתך ונרשם כשגיאה עם הפעולה האחרונה, וממשיכים לעמוד הבא.
const HARD = BUDGET + Number(process.env.SWEEP_HARD_EXTRA_MS || 150_000);
const lastAct = new Map(); // עמוד ← הפעולה האחרונה שהתחילה בו, לשורת התקלה כשהוא נתקע
const J = { "Content-Type": "application/json" };

const MODES = {
  "dark-desktop": { theme: "dark", vp: { width: 1280, height: 900 } },
  "light-mobile": { theme: "light", vp: { width: 390, height: 844 }, mobile: true },
  "hc-desktop": { theme: "dark", hc: "1", vp: { width: 1280, height: 900 } },
  "anon-desktop": { theme: "light", vp: { width: 1280, height: 900 }, anon: true }, // בלי להתחבר: מה שאורח רואה (חסימות, הזמנות להתחבר, טפסי כניסה)
  "light-hc-desktop": { theme: "light", hc: "1", vp: { width: 1280, height: 900 } }, // תצוגה בהירה וגם ניגודיות גבוהה יחד: כללי CSS של "בהיר" דורסים את "ניגודיות גבוהה" ויוצא צהוב על לבן
};
const WANT = (process.env.SWEEP_MODES || Object.keys(MODES).join(",")).split(",").filter((m) => MODES[m]);
const MASCOT_ON = process.env.SWEEP_MASCOT === "1";
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(B);
const CREATE = process.env.SWEEP_CREATE ? process.env.SWEEP_CREATE === "1" : LOCAL; // יצירת פעולה אמיתית כותבת למסד: רק מקומית, אלא אם ביקשו
const FLOW_NAMES = ["sheet", "wizard", "palette", "login", "focus", "mascot", "slash"];
const FLOWS_WANT = !process.env.SWEEP_FLOWS ? FLOW_NAMES : process.env.SWEEP_FLOWS === "none" ? [] : process.env.SWEEP_FLOWS.split(",").filter((f) => FLOW_NAMES.includes(f));

// לא לוחצים על דברים שהורסים, מנתקים או שולחים החוצה. כל השאר נבדק.
export const DENY = /מחק|מחיקה|הסר|התנתק|יציאה|שלח|פרסם|פרסום|אפס|ארכב|שחזר|הפעל תרגיל|החלף סיסמה|נקה הכול|צור משתמש|הוסף משתמש|ייצוא|ייצא|הורד|הדפס|logout|delete|remove/i;

let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log(c ? "OK  " : "FAIL", m); };
const call = (method, p, tok, body) => fetch(B + p, { method, headers: { ...J, ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

// כניסה כאדמין: הסיסמה מהסביבה, או שתי הסיסמאות הרגילות של הסבבים (ואז מחליפים אם צריך)
const ADMIN_PW = "Strong#Pass99", NEW_PW = "Zq9!Fresh-boss-pw-76";
let L = { status: 0 };
for (const pw of [process.env.E2E_ADMIN_PW, NEW_PW, ADMIN_PW].filter(Boolean)) {
  L = await call("POST", "/api/auth/login", null, { username: "admin", password: pw });
  if (L.status === 200) break;
}
if (L.body?.user?.mustChangePw) {
  await call("POST", "/api/auth/change-password", L.body.token, { currentPassword: ADMIN_PW, newPassword: NEW_PW });
  L = await call("POST", "/api/auth/login", null, { username: "admin", password: NEW_PW });
}
const admin = L.body;
ok(!!admin?.token, "admin נכנס");
if (!admin?.token) process.exit(1);

// מזהים אמיתיים לעמודים עם פרמטר
const acts = (await call("GET", "/api/activities", admin.token)).body;
const list = Array.isArray(acts) ? acts : acts?.items ?? acts?.activities ?? [];
const actId = list[0]?.id;
const topics = (await call("GET", "/api/topics", admin.token)).body;
const slug = (Array.isArray(topics) ? topics : topics?.topics ?? [])[0]?.slug;
const docs = (await call("GET", "/api/write/docs", admin.token)).body;
let docId = (Array.isArray(docs) ? docs : docs?.docs ?? [])[0]?.id;
// עמוד העורך נבדק רק עם מסמך אמיתי. במסד מקומי בלי מסמכים יוצרים אחד (מול שרת אחר רק אם ביקשו SWEEP_CREATE=1)
if (!docId && CREATE) docId = (await call("POST", "/api/write/docs", admin.token, { template: "blank", title: "מסמך לבדיקת נגישות" })).body?.id;

const ROUTES = [
  "/", "/accessibility", "/account", "/admin", "/assistant", "/assistant/board", "/calendar", "/challenges", "/chat", "/comfort", "/community",
  "/compare", "/coverage", "/cupboard", "/dashboard", "/device", "/field", "/games", "/hall", "/help", "/help/admin", "/icebreakers", "/ideas",
  "/insights", "/insights/year", "/install", "/kits", "/library", "/library/import", "/login", "/methods", "/new", "/pilot", "/plan", "/play",
  "/privacy", "/qr", "/quick", "/quiz", "/requests", "/status", "/stories", "/story", "/style-guide", "/team", "/teams", "/tools", "/topics",
  "/trail", "/tribe", "/types", "/values", "/vote", "/warmups", "/welcome", "/whats-new", "/whatsapp", "/wrapped", "/write",
  ...(actId ? [`/library/${actId}`, `/library/${actId}/brief`, `/library/${actId}/cards`, `/library/${actId}/pocket`, `/library/${actId}/studio`, `/field/${actId}`] : []),
  ...(slug ? [`/topics/${slug}`] : []),
  ...(docId ? [`/write/${docId}`] : []),
].filter((r) => !ONLY || ONLY.test(r));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--no-sandbox"] });
const errors = new Set();
const findings = new Map(); // "rule|target" -> { rule, impact, help, target, html, where: Set }
const focusIssues = [];
let axeRuns = 0, statesTried = 0;

// anon: בלי כניסה (גם במצבי תצוגה אחרים). mascot: להשאיר את הקוף דלוק (כולל הסיור והטיפ שהוא מציג למשתמש חדש)
async function newPage(mode, { anon, mascot } = {}) {
  const m = MODES[mode];
  const guest = anon ?? !!m.anon;
  const c = await browser.newContext({ viewport: m.vp, locale: "he-IL", timezoneId: "Asia/Jerusalem", deviceScaleFactor: 1, isMobile: !!m.mobile, hasTouch: !!m.mobile, colorScheme: m.theme });
  await c.addInitScript(([sess, mm, withMascot]) => {
    try {
      for (const k of ["scout.splash", "scout.hero.seen", "scout.intro"]) localStorage.setItem(k, "1");
      if (!withMascot) localStorage.setItem("scout.mascot", "off");
      localStorage.setItem("scout.theme", mm.theme);
      localStorage.setItem("scout.hc", mm.hc || "0");
      if (sess) {
        localStorage.setItem("scout.session", sess);
        sessionStorage.setItem("scout.session", sess);
      }
    } catch {}
  }, [guest ? "" : JSON.stringify({ token: admin.token, user: admin.user }), m, mascot ?? MASCOT_ON]);
  const p = await c.newPage();
  p.on("dialog", (d) => { errors.add("dialog: " + d.message().slice(0, 80)); d.dismiss().catch(() => {}); });
  p.on("pageerror", (e) => errors.add("pageerror: " + e.message.slice(0, 160)));
  p.on("console", (x) => x.type() === "error" && !/favicon|Failed to load resource|status of (4|5)\d\d/.test(x.text()) && errors.add("console: " + x.text().slice(0, 160)));
  return { c, p };
}

async function settle(p) {
  await p.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await p.waitForFunction(() => !document.querySelector(".skeleton, [aria-busy='true']"), null, { timeout: 4000 }).catch(() => {});
  await p.waitForTimeout(250);
}

// ממתינים לסיום אנימציות ומעברים סופיים (לא אינסופיים), כדי ש-axe לא ימדוד צבעים באמצע דהייה. בלי זה קופצות הפרות ניגודיות שלא קיימות
async function quiet(p) {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => { const t = a.effect?.getComputedTiming?.(); return t && Number.isFinite(t.endTime) && a.playState === "running"; }).map((a) => a.finished.catch(() => {})))).catch(() => {});
  await p.waitForTimeout(150);
}

async function axe(p, where) {
  axeRuns++;
  const scan = () => new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  let r;
  try {
    await quiet(p);
    r = await scan();
    if (r.violations.length) { // הפרה נחשבת רק אם היא נשארת אחרי שהמסך נרגע
      await p.waitForTimeout(900);
      await quiet(p);
      r = await scan();
    }
  } catch (e) {
    errors.add("axe: " + where + " " + e.message.slice(0, 100));
    return;
  }
  for (const v of r.violations) {
    for (const n of v.nodes) {
      const target = n.target.join(" ");
      const key = `${v.id}|${target.replace(/\d+/g, "#")}`;
      const f = findings.get(key) ?? { rule: v.id, impact: v.impact, help: v.help, target, html: n.html.slice(0, 160), msg: (n.any.concat(n.all)[0]?.message || "").slice(0, 220), where: new Set() };
      f.where.add(where);
      findings.set(key, f);
    }
  }
}

// מסמנים את מה שאפשר ללחוץ עליו, לפי עדיפות: פירוטים, לשוניות, תפריטים ומה שנפתח, ואז שאר הכפתורים
// scope: בורר CSS של אזור בלבד (בתרחישים: לא לצאת מהאזור שבודקים, למשל לא לדלג בין שלבי האשף)
async function tagCandidates(p, scope) {
  return p.evaluate(([denySrc, scopeSel]) => {
    const deny = new RegExp(denySrc, "i");
    const root = scopeSel ? document.querySelector(scopeSel) : document;
    document.querySelectorAll("[data-sw]").forEach((e) => e.removeAttribute("data-sw"));
    if (!root) return [];
    const visible = (e) => {
      if (e.disabled || e.getAttribute("aria-disabled") === "true" || e.closest("[inert], [aria-hidden='true']")) return false;
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const label = (e) => (e.getAttribute("aria-label") || e.innerText || e.title || e.id || e.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    const groups = [
      ["summary", "details:not([open]) > summary"],
      ["tab", "[role='tab']:not([aria-selected='true'])"],
      ["popup", "button[aria-haspopup], [role='button'][aria-haspopup]"],
      ["expand", "button[aria-expanded='false'], [role='button'][aria-expanded='false']"],
      ["button", "button:not([type='submit']):not([aria-haspopup]):not([aria-expanded]), [role='button']:not([aria-expanded])"],
    ];
    const seen = new Map();
    const out = [];
    let n = 0;
    for (const [kind, sel] of groups) {
      for (const e of root.querySelectorAll(sel)) {
        if (e.dataset.sw || !visible(e)) continue;
        const l = label(e);
        if (deny.test(l)) continue;
        const k = kind + "|" + l;
        const c = seen.get(k) ?? 0;
        if (c >= 2) continue; // אותה תווית בפריטי רשימה: מספיקים שניים
        seen.set(k, c + 1);
        e.setAttribute("data-sw", String(n));
        out.push({ i: n, kind, label: l });
        n++;
      }
    }
    return out;
  }, [DENY.source, scope ?? ""]);
}

const sig = (p) => p.evaluate(() => `${document.querySelectorAll("*").length}|${document.querySelectorAll("[open]").length}|${document.querySelectorAll("[aria-expanded='true']").length}|${document.body.innerText.length}`);

async function dialogProbe(p) {
  // חלון שנפתח: האם המיקוד נכנס פנימה, ואם יש לו שם נגיש
  return p.evaluate(() => {
    const d = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='alertdialog'], [aria-modal='true']")].find((e) => e.getBoundingClientRect().width > 0);
    if (!d) return null;
    const a = document.activeElement;
    const modal = d.getAttribute("aria-modal") === "true" || d.tagName === "DIALOG";
    // חלון לא מודאלי שיושב ישר אחרי הכפתור שפתח אותו (aria-expanded) לא חייב לקבל מיקוד: Tab מגיע אליו (דפוס ה-disclosure, כמו הקוף)
    const disclosure = !modal && !!a && a.getAttribute("aria-expanded") === "true" && a.parentElement === d.parentElement && !!(a.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING);
    return { name: d.getAttribute("aria-label") || d.getAttribute("aria-labelledby") || "", inside: d.contains(a) || disclosure, modal };
  });
}

// עובר על מה שאפשר ללחוץ עליו במסך הנוכחי, לפי עדיפות, ובודק כל מצב חדש: axe, ובחלונות גם מיקוד ו-Esc. משמש גם את העמודים וגם את התרחישים.
async function explore(p, where, startUrl, { max = MAX, budget = BUDGET, scope } = {}) {
  const t0 = Date.now();
  const done = new Set();
  let pool = await tagCandidates(p, scope);
  let tried = 0;
  while (tried < max && Date.now() - t0 < budget) {
    const cand = pool.find((x) => !done.has(x.kind + "|" + x.label));
    if (!cand) break;
    done.add(cand.kind + "|" + cand.label);
    const loc = p.locator(`[data-sw="${cand.i}"]`).first();
    if (!(await loc.count())) continue;
    lastAct.set(where, `לחיצה על "${cand.label}" (${cand.kind})`);
    if (process.env.SWEEP_TRACE) console.log("פעולה", where, `"${cand.label}" (${cand.kind})`, await p.evaluate(() => `${document.querySelectorAll("*").length} צמתים, ${document.getAnimations().length} אנימציות, ${Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6)}MB`).catch(() => "?"), `${Math.round((Date.now() - t0) / 1000)}s`);
    const before = await sig(p);
    try {
      await loc.scrollIntoViewIfNeeded({ timeout: 1500 });
      await loc.click({ timeout: 2500 });
    } catch { continue; }
    tried++;
    statesTried++;
    await p.waitForTimeout(350);
    if (p.url() !== startUrl) {
      await p.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
      await settle(p);
      pool = await tagCandidates(p, scope); // ניווט הוא לא מצב: חוזרים ומסמנים מחדש
      continue;
    }
    const after = await sig(p);
    if (after === before) continue; // לא השתנה כלום על המסך
    const label = `${where} אחרי "${cand.label}" (${cand.kind})`;
    lastAct.set(where, `axe אחרי "${cand.label}" (${cand.kind})`);
    await axe(p, label);
    const dlg = await dialogProbe(p);
    if (dlg) {
      if (!dlg.inside) focusIssues.push(`${label}: המיקוד לא נכנס לחלון`);
      if (!dlg.name) focusIssues.push(`${label}: לחלון אין שם נגיש`);
      await p.keyboard.press("Escape");
      let still = await dialogProbe(p);
      for (let k = 0; still && k < 10; k++) { // חלונות נסגרים עם אנימציה קצרה (למשל 320ms בסיור הנשר): נותנים לה זמן לפני שמדווחים
        await p.waitForTimeout(200);
        still = await dialogProbe(p);
      }
      if (still && still.modal) focusIssues.push(`${label}: Escape לא סגר את החלון`);
      else if (!still) {
        const back = await p.evaluate((i) => { const t = document.querySelector(`[data-sw="${i}"]`); return !t || document.activeElement === t || t.contains(document.activeElement); }, cand.i).catch(() => true);
        if (!back) focusIssues.push(`${label}: אחרי הסגירה המיקוד לא חזר לכפתור שפתח`);
      }
    } else if (cand.kind === "popup" || cand.kind === "expand") {
      await p.keyboard.press("Escape").catch(() => {});
    }
    pool = await tagCandidates(p, scope); // אחרי שינוי יש כפתורים חדשים (פריטי תפריט, לשוניות פנימיות)
  }
  return tried;
}

// שליחה ריקה של כל טופס שבמסך. שגיאה צריכה להיות מסומנת על השדה (aria-invalid), מקושרת להודעה, והמיקוד צריך לעבור לשדה הלא תקין.
// שליחה עלולה לכתוב למסד (טופס שכל שדותיו רשות), ולכן רק כשמותר לכתוב (CREATE). כפתורים הרסניים נחסמים כמו בחוקר הרגיל.
async function exploreForms(p, where, startUrl) {
  const tagForms = () => p.evaluate((denySrc) => {
    const deny = new RegExp(denySrc, "i");
    document.querySelectorAll("[data-sf]").forEach((e) => e.removeAttribute("data-sf"));
    const out = [];
    for (const f of document.querySelectorAll("form")) {
      if (f.closest("[inert], [aria-hidden='true']")) continue;
      const b = f.querySelector('button[type="submit"], button:not([type]), input[type="submit"]');
      if (!b || b.disabled || b.getAttribute("aria-disabled") === "true") continue;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(b).visibility === "hidden") continue;
      const label = (b.innerText || b.value || "").trim().replace(/\s+/g, " ").slice(0, 40);
      if (!label || deny.test(label)) continue;
      b.setAttribute("data-sf", String(out.length));
      out.push({ i: out.length, label });
    }
    return out;
  }, DENY.source);
  const view = () => p.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
    const txt = (id) => (id ? document.getElementById(id)?.textContent?.trim() ?? "" : "");
    const a = document.activeElement;
    return {
      invalid: [...document.querySelectorAll('[aria-invalid="true"]')].filter(vis).map((e) => ({ id: e.id || e.getAttribute("name") || e.tagName.toLowerCase(), described: (e.getAttribute("aria-describedby") || "").split(/\s+/).map(txt).join("").length > 0 })),
      alerts: [...document.querySelectorAll('[role="alert"], .error-text, .error-box')].filter(vis).map((e) => e.textContent.trim()).filter(Boolean),
      onInvalid: a?.getAttribute("aria-invalid") === "true",
      inAlert: !!a?.closest('[role="alert"], [role="alertdialog"], dialog[open]'),
      onLoginLink: !!a?.matches('a[href*="/account"], a[href*="/login"]'), // "צריך להתחבר": המיקוד בקישור שפותר את זה
    };
  });
  const seen = new Set();
  let submitted = 0;
  let dirty = false;
  for (let round = 0; round < 4; round++) {
    // כל טופס נבדק על עמוד נקי: שדה שסומן כלא תקין בטופס קודם לא יזוף לטופס הבא
    if (dirty) {
      await p.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
      await settle(p);
      dirty = false;
    }
    const s = (await tagForms()).find((x) => !seen.has(x.label));
    if (!s) break;
    seen.add(s.label);
    const before = new Set((await view()).alerts);
    const loc = p.locator(`[data-sf="${s.i}"]`).first();
    try {
      await loc.scrollIntoViewIfNeeded({ timeout: 1500 });
      await loc.click({ timeout: 2500 });
    } catch { continue; }
    submitted++;
    dirty = true;
    statesTried++;
    await p.waitForTimeout(700);
    const label = `${where} שליחה ריקה של "${s.label}"`;
    if (p.url() !== startUrl) {
      await p.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
      await settle(p);
      continue;
    }
    const v = await view();
    const fresh = v.alerts.filter((t) => !before.has(t));
    if (v.invalid.some((x) => !x.described)) focusIssues.push(`${label}: שדה מסומן aria-invalid בלי הודעה מקושרת (${v.invalid.filter((x) => !x.described).map((x) => x.id).join(", ")})`);
    // הודעה שמבקשת להתחבר אינה שגיאת שדה: מספיק שהמיקוד עבר לקישור ההתחברות
    const loginGate = v.onLoginLink && /להתחבר/.test(fresh[0] ?? "");
    if (fresh.length && !v.invalid.length && !loginGate) focusIssues.push(`${label}: הופיעה הודעת שגיאה ("${fresh[0].slice(0, 40)}") ושום שדה לא סומן aria-invalid`);
    if (v.invalid.length && !v.onInvalid && !v.inAlert) focusIssues.push(`${label}: המיקוד לא עבר לשדה הלא תקין`);
    if (fresh.length || v.invalid.length) await axe(p, label);
  }
  if (submitted) { // חוזרים למצב המנוחה, כדי שהחוקר הרגיל יתחיל מנקודה נקייה
    await p.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await settle(p);
  }
}

async function sweepRoute(route, mode) {
  const where = `${route} [${mode}]`;
  const t0 = Date.now();
  const { c, p } = await newPage(mode);
  let timer;
  const hung = new Promise((res) => { timer = setTimeout(() => res("hung"), HARD); });
  const work = (async () => {
    lastAct.set(where, "טעינת העמוד");
    await p.goto(B + route, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    if (p.url().includes("/login") && route !== "/login") { console.log("SKIP ", where, "→ הועבר לכניסה"); return "skip"; }
    lastAct.set(where, "axe במנוחה");
    await axe(p, where + " (במנוחה)");
    lastAct.set(where, CREATE ? "שליחה ריקה של טפסים" : "בחירת מצבים ללחיצה");
    if (CREATE) await exploreForms(p, where, p.url());
    return await explore(p, where, p.url());
  })();
  work.catch(() => {}); // אם העמוד נחתך, ההמשך שלו נכשל כשההקשר נסגר, וזה לא צריך להפיל את הסריקה
  try {
    const r = await Promise.race([work, hung]);
    if (r === "hung") {
      console.log("HUNG ", where, `→ נחתך אחרי ${Math.round((Date.now() - t0) / 1000)} שניות, הפעולה האחרונה: ${lastAct.get(where)}`);
      errors.add(`sweep ${where}: העמוד לא סיים תוך ${Math.round(HARD / 1000)} שניות ונחתך (הפעולה האחרונה: ${lastAct.get(where)})`);
    } else if (r !== "skip") {
      console.log(`עמוד ${where}: ${r} מצבים, ${Math.round((Date.now() - t0) / 1000)} שניות`);
    }
  } catch (e) {
    errors.add(`sweep ${where}: ${e.message.split("\n")[0].slice(0, 120)}`);
  } finally {
    clearTimeout(timer);
    await Promise.race([c.close().catch(() => {}), new Promise((r) => setTimeout(r, 15_000))]);
  }
}

// מירוץ ידוע (שלב 148): בפעם הראשונה הקוד של חלון "הגדרות מראה" נטען באיחור. אם המיקוד מועבר אליו מוקדם מדי הוא נשאר מאחורי הרקע,
// ו-Esc לא עובד. מאטים את טעינת הקוד בכוונה, כדי שהבדיקה תיכשל תמיד כשהתיקון חסר, ולא רק לפעמים.
async function sheetRace() {
  const { c, p } = await newPage("dark-desktop");
  try {
    let slow = false;
    await c.route("**/_next/static/chunks/**", async (route) => {
      if (slow) await new Promise((r) => setTimeout(r, 1200));
      await route.continue().catch(() => {});
    });
    await p.goto(B + "/library", { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    slow = true;
    // setTimeout(fn, 0) רץ מיד אחרי ה-effect, לפני שריאקט מצייר שוב: זה בדיוק המצב שבו קוד ישן (מיקוד בטיימר) נכשל
    await p.evaluate(() => { const o = window.setTimeout.bind(window); window.__setTimeout = o; window.setTimeout = (fn, ms = 0, ...a) => (!ms && typeof fn === "function" ? (queueMicrotask(() => fn(...a)), 0) : o(fn, ms, ...a)); });
    const opener = p.locator('button:has-text("הגדרות מראה"):visible, [aria-label="הגדרות מראה"]:visible').first();
    await opener.click();
    const dlg = p.locator('[role="dialog"][aria-labelledby="sh-sheet-title"]');
    await dlg.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(400);
    await p.evaluate(() => { window.setTimeout = window.__setTimeout; });
    const inside = () => p.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    ok(await dlg.count() === 1, "חלון הגדרות המראה נפתח גם כשהקוד שלו נטען לאט");
    ok(await inside(), "המיקוד נכנס לחלון גם כשהקוד שלו נטען לאט");
    let stayed = true;
    for (let i = 0; i < 24; i++) { await p.keyboard.press("Tab"); stayed = stayed && (await inside()); }
    ok(stayed, "Tab לא מוציא את המיקוד מהחלון");
    await p.evaluate(() => document.activeElement?.blur()); // המיקוד אבד (למשל לחיצה על אזור לא ממוקד)
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    ok(await dlg.count() === 0, "Esc סוגר את החלון גם כשהמיקוד אבד");
    await opener.click({ timeout: 5000 });
    await dlg.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(300);
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    ok(await dlg.count() === 0, "Esc סוגר את החלון כשהמיקוד בתוכו");
    ok(await p.evaluate(() => !!document.activeElement?.matches?.("button, [aria-label]") && !document.activeElement.closest('[role="dialog"]')), "אחרי הסגירה המיקוד חוזר לכפתור שפתח");
  } catch (e) {
    // חלון שנשאר פתוח מאחורי הרקע (הקוד הישן) לא מפיל את הכלי: מדווחים ומסיימים את שאר התרחישים
    await flowErr("sheet", "dark-desktop", e, p);
  } finally {
    await c.close();
  }
}

// ───────── תרחישים: מה שלחיצות כלליות לא מגיעות אליו (הקלדה, מקלדת, שגיאות, מצבים שתלויים בסדר פעולות) ─────────
// מי יושב מעל אלמנט שאי אפשר ללחוץ עליו (שכבה, הודעה צפה, חלון), כדי שהשגיאה תגיד מה חוסם ולא רק "timeout"
const blocker = (loc) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const d = (n) => (n ? `${n.tagName.toLowerCase()}${n.id ? "#" + n.id : ""}.${String(n.className).slice(0, 30)}` : "אין");
  return `מעל הכפתור: ${d(document.elementFromPoint(cx, cy))}; הכפתור ב-${Math.round(cx)},${Math.round(cy)} חלון ${innerWidth}x${innerHeight} גלילה ${Math.round(scrollY)}; dialog פתוחים ${document.querySelectorAll("dialog[open]").length}, inert ${document.querySelectorAll("[inert]").length}, disabled ${el.disabled}`;
}).catch(() => "לא זמין");
const SHOTS = process.env.SWEEP_SHOT_DIR; // תמונת מסך ברגע שתרחיש נכשל, כדי לראות מה היה על המסך
const flowErr = async (name, mode, e, p) => {
  errors.add(`תרחיש ${name} [${mode}]: ${String(e?.message ?? e).split("\n")[0].slice(0, 140)}`);
  if (SHOTS && p) await p.screenshot({ path: `${SHOTS}/flow-${name}-${mode}.png`, fullPage: false }).catch(() => {});
};

async function flowWizard(mode) {
  const where = `אשף היצירה [${mode}]`;
  const { c, p } = await newPage(mode);
  try {
    await p.goto(B + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    const head = () => p.locator("#step-title").innerText().catch(() => "");
    const next = p.locator('.wizard-nav button[type="submit"]');
    const snap = () => p.evaluate(() => {
      const a = document.activeElement;
      const text = (id) => document.getElementById(id)?.textContent?.trim() ?? "";
      return {
        focusId: a?.id || "",
        invalid: [...document.querySelectorAll('.wizard [aria-invalid="true"]')].map((e) => ({ id: e.id, msg: (e.getAttribute("aria-describedby") || "").split(/\s+/).map(text).join(" ").trim() })),
        alerts: [...document.querySelectorAll('.wizard [role="alert"]')].map((e) => e.textContent.trim()).filter(Boolean),
        current: document.querySelector('.stepper [aria-current="step"]')?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      };
    });
    ok((await head()).includes("פרטי הפעולה"), `${where}: נפתח בשלב הראשון`);
    await axe(p, where + " שלב 1");

    // "המשך" בלי למלא כלום: כל שדה חסר מסומן ומקושר להודעה, ההודעה מוכרזת, והמיקוד עובר לשדה הראשון
    await next.click();
    await p.waitForTimeout(500);
    let s = await snap();
    ok(s.invalid.length >= 1 && s.invalid.every((x) => x.msg.length > 3), `${where}: כל שדה לא תקין מסומן ומקושר להודעה (${s.invalid.map((x) => x.id).join(",") || "אין"})`);
    ok(!!s.focusId && s.focusId === s.invalid[0]?.id, `${where}: המיקוד עובר לשדה הראשון שלא תקין (${s.focusId || "אין"})`);
    ok(s.alerts.length >= 1, `${where}: ההודעה מוכרזת לקורא מסך (role=alert)`);
    await axe(p, where + " שגיאות בשלב 1");

    // תיקון: ההודעה של שדה נעלמת כשמתחילים להקליד בו
    await p.locator("#topic").fill("משחק על אחריות");
    await p.locator("#instructor").fill("דביר");
    await p.locator("#tribe").fill("מעוז");
    await p.waitForTimeout(200);
    s = await snap();
    ok(!s.invalid.some((x) => ["topic", "instructor", "tribe"].includes(x.id)), `${where}: אחרי התיקון השדות כבר לא מסומנים כלא תקינים`);
    await next.click();
    await p.waitForTimeout(500);
    s = await snap();
    ok((await head()).includes("מצבים פדגוגיים"), `${where}: עבר לשלב השני`);
    ok(s.focusId === "step-title", `${where}: המיקוד עובר לכותרת השלב החדש (${s.focusId || "אין"})`);
    ok(/מצבים פדגוגיים/.test(s.current), `${where}: בלשונית השלב הנוכחי יש aria-current="step"`);
    await axe(p, where + " שלב 2");
    await p.locator(".toggle-card input").first().check().catch(() => {});
    await axe(p, where + " שלב 2 אחרי בחירה");

    await next.click();
    await p.waitForTimeout(400);
    ok((await head()).includes("שיטות וזמנים"), `${where}: עבר לשלב השלישי`);
    await axe(p, where + " שלב 3");
    await next.click(); // בלי שיטה אחת
    await p.waitForTimeout(400);
    s = await snap();
    ok((await head()).includes("שיטות וזמנים") && s.alerts.some((a) => a.includes("שיטה")), `${where}: בלי שיטה נשארים בשלב ומקבלים הודעה מוכרזת (${s.alerts.join(" | ").slice(0, 60)})`);
    await axe(p, where + " שלב 3 עם שגיאה");
    await p.locator(".method-check input").first().check();
    await p.waitForTimeout(250);
    const minutes = p.locator('.method-time input[type="number"]').first();
    ok(await minutes.count() === 1, `${where}: אחרי בחירת שיטה מופיע שדה הדקות שלה`);
    await minutes.fill("0"); // ערך לא חוקי
    await next.click();
    await p.waitForTimeout(500);
    s = await snap();
    ok(s.invalid.some((x) => /^method-min-/.test(x.id) && x.msg.length > 3) && /^method-min-/.test(s.focusId), `${where}: זמן לא חוקי לשיטה מסומן, מקושר להודעה וממוקד (${s.focusId || "אין"})`);
    await axe(p, where + " שלב 3 זמן לא חוקי");
    await minutes.fill("15");
    await next.click();
    await p.waitForTimeout(500);

    ok((await head()).includes("סגנון כתיבה"), `${where}: עבר לשלב הרביעי`);
    await axe(p, where + " שלב 4");
    await next.click();
    await p.waitForTimeout(500);
    ok((await head()).includes("סקירה ויצירה"), `${where}: הגיע לשלב הסקירה`);
    ok((await next.innerText()).includes("צור פעולה"), `${where}: בסקירה הכפתור הוא "צור פעולה חכמה"`);
    await axe(p, where + " סקירה");
    await explore(p, where + " סקירה", p.url(), { max: 6, budget: 30_000, scope: "details.external" }); // "לכתוב עם Claude או ChatGPT בצ'אט". רק בתוכו: לא קופצים בין שלבי האשף

    if (!CREATE) { console.log("SKIP ", where, "→ בלי יצירה אמיתית (שרת לא מקומי; SWEEP_CREATE=1 כדי לאפשר)"); return; }
    await next.click({ timeout: 10_000 }).catch(async (e) => { throw new Error(`הלחיצה על "צור פעולה חכמה" נחסמה: ${await blocker(next)} | ${String(e.message).split("\n")[0].slice(0, 60)}`); });
    const result = p.locator("#result-title");
    await result.waitFor({ state: "visible", timeout: 60_000 });
    await p.waitForTimeout(600);
    ok(await p.evaluate(() => document.activeElement?.id === "result-title"), `${where}: אחרי היצירה המיקוד עובר לכותרת התוצאה`);
    await axe(p, where + " תוצאה");
    await explore(p, where + " תוצאה", p.url(), { max: 14, budget: 60_000 });
  } catch (e) {
    await flowErr("wizard", mode, e, p);
  } finally {
    await c.close();
  }
}

async function flowPalette(mode) {
  const where = `חיפוש מהיר [${mode}]`;
  const { c, p } = await newPage(mode);
  try {
    await p.goto(B + "/library", { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    // המיקוד מונח על אלמנט ידוע, כדי לוודא שהוא חוזר אליו בסגירה
    await p.evaluate(() => { const b = document.querySelector("main button, main a[href]"); if (b instanceof HTMLElement) { b.setAttribute("data-pal-return", "1"); b.focus(); } });
    await p.keyboard.press("Control+k");
    const dlg = p.locator("dialog.cmdk[open]");
    await dlg.waitFor({ state: "visible", timeout: 10_000 });
    await p.waitForTimeout(400);
    const st = () => p.evaluate(() => {
      const i = document.querySelector("dialog.cmdk[open] input[role='combobox']");
      const list = document.getElementById(i?.getAttribute("aria-controls") ?? "");
      const act = document.getElementById(i?.getAttribute("aria-activedescendant") ?? "");
      return {
        focused: !!i && document.activeElement === i,
        expanded: i?.getAttribute("aria-expanded") ?? "",
        name: i?.getAttribute("aria-label") ?? "",
        listRole: list?.getAttribute("role") ?? "",
        options: list ? list.querySelectorAll('[role="option"]').length : 0,
        selected: list ? list.querySelectorAll('[aria-selected="true"]').length : 0,
        activeOk: !!act && act.getAttribute("role") === "option" && act.getAttribute("aria-selected") === "true",
        activeText: act?.textContent?.trim().slice(0, 40) ?? "",
      };
    });
    let s = await st();
    ok(s.focused, `${where}: Ctrl+K מעביר את המיקוד לתיבת החיפוש`);
    ok(s.expanded === "true" && s.listRole === "listbox" && !!s.name, `${where}: התיבה היא combobox עם שם, ומצביעה על רשימה (listbox)`);
    ok(s.options > 3 && s.selected === 1 && s.activeOk, `${where}: יש אפשרויות, אחת נבחרת ו-aria-activedescendant מצביע עליה (${s.options} אפשרויות)`);
    await axe(p, where + " פתוח");
    const first = s.activeText;
    await p.keyboard.press("ArrowDown");
    await p.keyboard.press("ArrowDown");
    s = await st();
    ok(s.activeOk && s.activeText !== first && s.selected === 1, `${where}: חץ למטה מזיז את הבחירה וה-aria-activedescendant איתה`);
    await p.keyboard.press("ArrowUp");
    s = await st();
    ok(s.activeOk && s.selected === 1, `${where}: חץ למעלה מזיז אחורה`);
    await p.keyboard.type("משחק", { delay: 40 });
    await p.waitForTimeout(900); // השהיית החיפוש במאגר + התשובה
    s = await st();
    ok(s.options >= 1 && s.activeOk && s.selected === 1, `${where}: אחרי הקלדה הרשימה מתעדכנת ואחת נבחרת (${s.options} תוצאות)`);
    await axe(p, where + " עם חיפוש");
    await p.keyboard.type("ממש לא קיים כלל ", { delay: 20 });
    await p.waitForTimeout(700);
    ok(await dlg.locator(".hint").first().isVisible().catch(() => false), `${where}: בלי תוצאות מוצגת הודעה שאפשר לנסות מילה אחרת`);
    await axe(p, where + " בלי תוצאות");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(600);
    ok(await p.locator("dialog.cmdk[open]").count() === 0, `${where}: Escape סוגר את החלון`);
    ok(await p.evaluate(() => document.activeElement?.getAttribute("data-pal-return") === "1"), `${where}: אחרי הסגירה המיקוד חוזר למקום שבו היה`);
    await p.keyboard.press("Control+k"); // נפתח שוב, נקי מהחיפוש הקודם
    await p.locator("dialog.cmdk[open]").waitFor({ state: "visible", timeout: 5000 });
    await p.waitForTimeout(300);
    ok(((await p.locator("dialog.cmdk[open] input").inputValue()) === ""), `${where}: בפתיחה חוזרת תיבת החיפוש ריקה`);
    await p.keyboard.press("Control+k"); // אותו קיצור סוגר
    await p.waitForTimeout(500);
    ok(await p.locator("dialog.cmdk[open]").count() === 0, `${where}: אותו קיצור סוגר את החלון`);
  } catch (e) {
    await flowErr("palette", mode, e, p);
  } finally {
    await c.close();
  }
}

async function flowLogin(mode) {
  const where = `כניסה עם שגיאות, לא מחובר [${mode}]`;
  const { c, p } = await newPage(mode, { anon: true });
  try {
    await p.goto(B + "/login", { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    const form = p.locator('form[aria-labelledby="login-title"]').first();
    // מסך הכניסה מתחיל חשוך: הטופס מופיע רק אחרי שמושכים את החוט (כפתור). בודקים גם את הכפתור וגם את מה שקורה אחרי שלוחצים עליו
    const pull = p.locator('button[aria-label="חוט התאורה של הנשר"]');
    ok(await pull.count() === 1, `${where}: יש כפתור להדלקת התאורה`);
    await axe(p, where + " חשוך, לפני ההדלקה");
    await pull.click();
    await form.waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(900);
    if (!(await form.count())) { errors.add(`תרחיש login [${mode}]: אחרי הדלקת התאורה אין טופס כניסה ב-/login (${p.url()})`); return; }
    ok((await pull.getAttribute("aria-pressed")) === "true", `${where}: אחרי הלחיצה הכפתור מסומן כלחוץ (aria-pressed)`);
    ok(await p.evaluate(() => document.activeElement?.id === "login-user"), `${where}: אחרי ההדלקה המיקוד עובר לשדה הראשון בטופס`);
    await axe(p, where + " במנוחה");
    const snap = () => p.evaluate(() => {
      const a = document.activeElement;
      return { focus: a ? `${a.tagName.toLowerCase()}${a.id ? "#" + a.id : ""}` : "none", alert: document.querySelector('form[aria-labelledby="login-title"] [role="alert"]')?.textContent?.trim() ?? "", invalid: [...document.querySelectorAll('form[aria-labelledby="login-title"] [aria-invalid="true"]')].map((e) => e.id) };
    });
    // שליחה ריקה: הודעה מוכרזת, השדות החסרים מסומנים והמיקוד עובר לראשון
    await form.locator('button[type="submit"]').click();
    await p.waitForTimeout(500);
    let s = await snap();
    ok(s.alert.length > 3, `${where}: שליחה ריקה מציגה הודעה מוכרזת (${s.alert.slice(0, 40)})`);
    ok(s.invalid.includes("login-user") && s.invalid.includes("login-pass"), `${where}: השדות החסרים מסומנים aria-invalid (${s.invalid.join(",") || "אין"})`);
    ok(s.focus === "input#login-user", `${where}: המיקוד עובר לשדה הראשון החסר (${s.focus})`);
    await axe(p, where + " שליחה ריקה");
    // פרטים שגויים: הודעה מהשרת, והמיקוד לא הולך לאיבוד (הכפתור נחסם בזמן הבדיקה)
    await p.locator("#login-user").fill("nobody-" + Math.random().toString(36).slice(2, 8));
    await p.locator("#login-pass").fill("Wrong-Pass-123456!");
    await form.locator('button[type="submit"]').click();
    await p.waitForFunction(() => document.querySelector('form[aria-labelledby="login-title"] [role="alert"]') && !document.querySelector('form[aria-labelledby="login-title"] button[type="submit"]:disabled'), null, { timeout: 15_000 }).catch(() => {});
    await p.waitForTimeout(400);
    s = await snap();
    ok(s.alert.length > 3, `${where}: פרטים שגויים מציגים הודעה מוכרזת (${s.alert.slice(0, 40)})`);
    ok(s.focus !== "body" && s.focus !== "none", `${where}: אחרי כניסה שנכשלה המיקוד לא הולך לאיבוד (${s.focus})`);
    await axe(p, where + " פרטים שגויים");
    // שכחתי סיסמה, וחזרה
    const forgot = form.locator('button:has-text("שכחתי סיסמה")');
    if (await forgot.count()) {
      await forgot.click();
      await p.waitForTimeout(400);
      await p.locator("#forgot-id").fill(""); // השם שהוקלד קודם נשאר בשדה
      await axe(p, where + " איפוס סיסמה");
      await form.locator('button[type="submit"]').click(); // בלי מזהה
      await p.waitForTimeout(500);
      s = await snap();
      ok(s.alert.length > 3, `${where}: איפוס בלי מזהה מציג הודעה מוכרזת`);
      await axe(p, where + " איפוס בלי מזהה");
      await form.locator('button:has-text("חזרה לכניסה")').click();
      await p.waitForTimeout(300);
    }
    await explore(p, where, p.url(), { max: 12, budget: 45_000 }); // לשוניות כניסה/הרשמה וכל השאר בעמוד
  } catch (e) {
    await flowErr("login", mode, e, p);
  } finally {
    await c.close();
  }
}

// כפתור שנחסם (disabled) בזמן שהוא ממוקד, כמו כפתור שליחה בזמן בקשה: בלי תיקון המיקוד נופל לגוף העמוד ולא חוזר. התיקון הכללי (focus148)
// מחזיר אותו כשהכפתור פעיל שוב, אבל לא גוזל את המיקוד ממי שהזיז אותו בינתיים. הבדיקה מזריקה כפתורים לעמוד, כדי לא להיות תלויה בטופס מסוים.
async function flowFocus(mode) {
  const where = `מיקוד אחרי חסימת כפתור [${mode}]`;
  const { c, p } = await newPage(mode);
  try {
    await p.goto(B + "/library", { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    await p.waitForTimeout(800); // המעטפת מחברת את התיקון אחרי שהעמוד נטען
    await p.evaluate(() => {
      for (const id of ["rescue-a", "rescue-b"]) {
        const b = document.createElement("button");
        b.id = id;
        b.textContent = "בדיקה";
        b.style.cssText = "position:fixed;top:4px;left:4px;z-index:99999";
        document.body.appendChild(b);
      }
      const i = document.createElement("input");
      i.id = "rescue-i";
      i.setAttribute("aria-label", "בדיקה");
      i.style.cssText = "position:fixed;top:44px;left:4px;z-index:99999";
      document.body.appendChild(i);
    });
    const dis = (id, v) => p.evaluate(([i, x]) => { document.getElementById(i).disabled = x; }, [id, v]);
    const active = () => p.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || "");
    await p.focus("#rescue-a");
    await dis("rescue-a", true);
    await p.waitForTimeout(300);
    ok((await active()) === "BODY", `${where}: חסימת כפתור ממוקד מוציאה ממנו את המיקוד (הנחת היסוד של הבדיקה)`);
    await dis("rescue-a", false);
    await p.waitForTimeout(600);
    ok((await active()) === "rescue-a", `${where}: כשהכפתור פעיל שוב המיקוד חוזר אליו (${await active()})`);
    // המשתמש עבר לשדה אחר בזמן החסימה: לא גוזלים ממנו את המיקוד
    await dis("rescue-a", true);
    await p.waitForTimeout(300);
    await p.focus("#rescue-i");
    await dis("rescue-a", false);
    await p.waitForTimeout(600);
    ok((await active()) === "rescue-i", `${where}: מי שהזיז את המיקוד לשדה אחר לא מאבד אותו (${await active()})`);
    // הכפתור הוסר מהעמוד בזמן החסימה: אין שגיאה, והמיקוד נשאר בגוף העמוד
    await p.focus("#rescue-b");
    await dis("rescue-b", true);
    await p.waitForTimeout(300);
    await p.evaluate(() => document.getElementById("rescue-b").remove());
    await p.waitForTimeout(600);
    ok((await active()) === "BODY", `${where}: כפתור שהוסר בזמן החסימה לא גורם לשגיאה (${await active()})`);
  } catch (e) {
    await flowErr("focus", mode, e, p);
  } finally {
    await c.close();
  }
}

// הקוף דלוק: הכפתור הצף, הפאנל שלו (חלון לא מודאלי), השיחה והסיור, עם משתמש חדש שלא ראה אותם
async function flowMascot(mode) {
  for (const route of ["/", "/library"]) {
    const where = `הקוף דלוק ${route} [${mode}]`;
    const { c, p } = await newPage(mode, { mascot: true });
    try {
      await p.goto(B + route, { waitUntil: "domcontentloaded", timeout: 30000 });
      await settle(p);
      await p.waitForTimeout(1500); // הקוף נטען אחרי העמוד
      const btn = p.locator('button[aria-label^="מעוז, העוזר שלכם"]').first();
      if (!(await btn.count())) { console.log("SKIP ", where, "→ הקוף לא מופיע"); continue; }
      await axe(p, where + " במנוחה");
      await btn.click();
      await p.waitForTimeout(500);
      const dlg = await dialogProbe(p);
      ok(!!dlg && dlg.inside, `${where}: הפאנל נפתח והמיקוד נכנס אליו`);
      await axe(p, where + " פאנל פתוח");
      await p.keyboard.press("Escape");
      await p.waitForTimeout(500);
      ok(!(await dialogProbe(p)) && (await p.evaluate(() => document.activeElement?.getAttribute("aria-label")?.startsWith("מעוז") ?? false)), `${where}: Escape סוגר והמיקוד חוזר לכפתור הקוף`);
      await explore(p, where, p.url(), { max: 16, budget: 60_000 });
    } catch (e) {
      await flowErr("mascot", mode, e, p);
    } finally {
      await c.close();
    }
  }
}

// עורך הכתיבה: הקלדת "/" בשורה חדשה פותחת תפריט פקודות (listbox). בודקים מקלדת, הכרזה ו-Esc, ומנקים אחריהם את מה שהוקלד
async function flowSlash(mode) {
  if (!docId || MODES[mode].anon) return;
  const where = `תפריט הלוכסן בכתיבה [${mode}]`;
  const { c, p } = await newPage(mode);
  try {
    await p.goto(B + `/write/${docId}`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await settle(p);
    const ta = p.locator("textarea.write-text:visible").first();
    if (!(await ta.count())) { console.log("SKIP ", where, "→ אין שלב לכתיבה במסמך"); return; }
    const before = await ta.inputValue();
    await ta.click();
    await p.keyboard.press("Control+End");
    await p.keyboard.type("\n/", { delay: 30 });
    const menu = p.locator('ul.slash-menu[role="listbox"]');
    await menu.waitFor({ state: "visible", timeout: 6000 });
    const read = () => p.evaluate(() => {
      const m = document.querySelector("ul.slash-menu");
      const opts = [...(m?.querySelectorAll('[role="option"]') ?? [])];
      const sel = opts.filter((o) => o.getAttribute("aria-selected") === "true");
      return { n: opts.length, sel: sel.length, label: sel[0]?.querySelector("strong")?.textContent?.replace(/^\//, "") ?? "", live: m?.parentElement?.querySelector('p[role="status"]')?.textContent ?? "", inTextarea: document.activeElement?.tagName === "TEXTAREA" };
    });
    let s = await read();
    ok(s.n > 1 && s.sel === 1 && s.inTextarea, `${where}: נפתח תפריט עם אפשרויות, אחת נבחרת, והמיקוד נשאר בכתיבה (${s.n})`);
    ok(s.live.includes(s.label) && s.label.length > 0, `${where}: הבחירה מוכרזת לקורא מסך`);
    await axe(p, where + " פתוח");
    const first = s.label;
    await p.keyboard.press("ArrowDown");
    s = await read();
    ok(s.label !== first && s.live.includes(s.label), `${where}: חץ למטה מזיז את הבחירה וההכרזה מתעדכנת`);
    const url = p.url();
    await p.keyboard.press("Escape");
    await p.waitForTimeout(400);
    ok(await menu.count() === 0 && p.url() === url, `${where}: Escape סוגר את התפריט בלבד`);
    ok(await p.evaluate(() => document.activeElement?.tagName === "TEXTAREA"), `${where}: אחרי הסגירה המיקוד נשאר בכתיבה`);
    await p.keyboard.press("Backspace"); // מנקים את "/" ואת השורה החדשה
    await p.keyboard.press("Backspace");
    await p.waitForTimeout(600);
    ok((await ta.inputValue()) === before, `${where}: ניקינו את מה שהוקלד, והמסמך חזר למצבו`);
  } catch (e) {
    await flowErr("slash", mode, e, p);
  } finally {
    await c.close();
  }
}

const FLOW_FN = { sheet: async (mode) => { if (mode === "dark-desktop") await sheetRace(); }, wizard: flowWizard, palette: flowPalette, login: flowLogin, focus: flowFocus, mascot: flowMascot, slash: flowSlash };
async function runFlows() {
  for (const mode of WANT) {
    for (const name of FLOWS_WANT) {
      const t = Date.now();
      await FLOW_FN[name](mode);
      console.log(`תרחיש ${name} [${mode}] ${Math.round((Date.now() - t) / 1000)} שניות`);
    }
  }
}

await runFlows();

// עובדים במקביל, כל אחד עם הקשר דפדפן משלו
const jobs = [];
for (const mode of WANT) for (const r of ROUTES) jobs.push([r, mode]);
const t00 = Date.now();
let next = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (next < jobs.length) {
    const [r, mode] = jobs[next++];
    await sweepRoute(r, mode);
  }
}));
await browser.close();

console.log(`\nנסרקו ${jobs.length} שילובי עמוד ותצוגה, ${statesTried} מצבים, ${axeRuns} הרצות axe, ב-${Math.round((Date.now() - t00) / 1000)} שניות`);
const list2 = [...findings.values()].sort((a, b) => b.where.size - a.where.size);
ok(list2.length === 0, `axe: ${list2.length} ממצאים ייחודיים במצבים אינטראקטיביים`);
for (const f of list2) console.log(`  ${f.impact}  ${f.rule}  ${f.target.slice(0, 90)}\n      ${f.help}${f.msg ? "\n      " + f.msg : ""}\n      ${f.html}\n      ב-${f.where.size} מצבים, למשל: ${[...f.where][0]}`);
ok(focusIssues.length === 0, `מיקוד בחלונות: ${focusIssues.length} בעיות`);
for (const m of [...new Set(focusIssues)]) console.log("  " + m);
console.log(errors.size ? "שגיאות דפדפן:\n" + [...errors].join("\n") : "אין שגיאות דפדפן");
if (errors.size) fails++;
console.log(fails ? `FAILED ${fails}` : "ALL OK");
process.exit(fails ? 1 : 0);
