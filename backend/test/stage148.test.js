// שלב 148: סריקת נגישות של מצבים אינטראקטיביים (e2e/e2e-round-bq.mjs) והתיקונים שהיא מצאה.
// הסריקה עצמה רצה בדפדפן. כאן בדיקות סטטיות שמונעות חזרה של התקלות, ושהכלי עצמו לא לוחץ על דברים שהורסים.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

describe("148.1 חלון הגדרות המראה: מיקוד ו-Esc", () => {
  const src = read("frontend/src/components/shell/SettingsSheet.tsx");

  it("המיקוד לא מועבר בטיימר ממש בפתיחה, אלא כשהחלון באמת על המסך", () => {
    // בפעם הראשונה הקוד של החלון נטען באיחור והחלון מצויר רק אחרי הטיוטה: טיימר מוקדם מוצא ref ריק, והמיקוד נשאר מאחורי הרקע
    assert.ok(!/setTimeout\(\s*\(\)\s*=>\s*panel\.current\?\.focus\(\)\s*,\s*0\s*\)/.test(src), "אסור להעביר מיקוד לחלון בטיימר");
    assert.match(src, /const shown = open && !!saved && !!draft;/);
    const eff = src.slice(src.indexOf("if (!shown) return;"));
    assert.match(eff.slice(0, 200), /panel\.current\?\.focus\(\)/, "המיקוד מועבר בתוך ה-effect של shown");
    assert.match(eff.slice(0, 900), /\}, \[shown, close\]\);/, "ה-effect תלוי בכך שהחלון על המסך");
  });

  it("Esc ושמירת המיקוד בפנים מחוברים למסמך, ומוסרים בסגירה", () => {
    assert.match(src, /document\.addEventListener\("focusin", back\)/);
    assert.match(src, /document\.addEventListener\("keydown", esc\)/);
    assert.match(src, /document\.removeEventListener\("focusin", back\)/);
    assert.match(src, /document\.removeEventListener\("keydown", esc\)/);
    assert.match(src, /e\.key === "Escape" && close\(\)/);
  });

  it("Esc לא מטופל פעמיים: בטיפול של Tab בתוך החלון אין עוד Escape", () => {
    const onKey = src.slice(src.indexOf("const onKey = "), src.indexOf("if (!open || !saved || !draft) return null;"));
    assert.ok(!/Escape/.test(onKey), "הטיפול ב-Esc נעשה במקום אחד");
    assert.match(onKey, /e\.key !== "Tab"/);
  });

  it("שכבה אחרת שנפתחה בכוונה (alertdialog או dialog) לא נדחקת החוצה", () => {
    assert.match(src, /closest\("\[role='alertdialog'\], dialog\[open\]"\)/);
  });

  it("הכפתור שפתח מקבל את המיקוד בחזרה, והחלון נשאר dialog מודאלי עם שם", () => {
    assert.match(src, /return \(\) => opener\.current\?\.focus\?\.\(\);/);
    assert.match(src, /role="dialog" aria-modal="true" aria-labelledby="sh-sheet-title" tabIndex=\{-1\}/);
  });
});

describe("148.2 הכלי: e2e-round-bq.mjs", () => {
  const file = read("e2e/e2e-round-bq.mjs");

  it("השורה הראשונה מתארת את הסבב (למפת הסבבים), והוא מופיע במפה", () => {
    const first = file.split("\n").find((l) => l.startsWith("//"));
    assert.match(first, /שלב 148/);
    assert.match(read("e2e/ROUNDS.md"), /\| `bq` \| בדיקות|\| `bq` \| שלב 148/);
  });

  it("רשימת הדברים שהכלי לא לוחץ עליהם חוסמת פעולות הורסות, ומתירה תפריטים רגילים", () => {
    const m = file.match(/export const DENY = \/(.+)\/(\w*);/);
    assert.ok(m, "DENY מוגדר");
    const deny = new RegExp(m[1], m[2]);
    for (const bad of ["מחק פעולה", "מחיקה", "הסר", "התנתק", "יציאה", "שלח הודעה", "פרסם", "אפס סיסמה", "ארכב", "שחזר", "הפעל תרגיל שחזור עכשיו", "החלף סיסמה", "הורד", "הדפס", "Delete", "logout"]) {
      assert.ok(deny.test(bad), `${bad} חייב להיחסם`);
    }
    for (const good of ["הגדרות מראה", "ניגודיות גבוהה", "הצג עוד", "סינון", "מיון", "פתח", "תפריט", "שתף", "קריאה נוחה"]) {
      assert.ok(!deny.test(good), `${good} חייב להיבדק`);
    }
  });

  it("מכסה את כל המסלולים של האתר שיש להם עמוד, ומשתמש במזהים אמיתיים לעמודים עם פרמטר", () => {
    const routes = [...file.matchAll(/"(\/[a-z0-9/-]*)"/g)].map((x) => x[1]);
    const pages = [];
    const walk = (dir, base) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.isDirectory()) { if (/^page\.tsx$/.test(e.name)) pages.push(base || "/"); continue; }
        const seg = /^\(.*\)$/.test(e.name) ? "" : "/" + e.name;
        walk(path.join(dir, e.name), base + seg);
      }
    };
    walk(path.join(ROOT, "frontend/src/app"), "");
    // מוחרגים בכוונה: עמודים שאי אפשר להגיע אליהם בלי קישור או פרמטרים שהאתר מקבל מבחוץ
    const EXCLUDED = ["/assistant/shared" /* קישור שיתוף */, "/calendar/print" /* עמוד הדפסה מתוך היומן */, "/share-target" /* יעד השיתוף של ה-PWA */];
    const missing = [...new Set(pages)].filter((r) => !r.includes("[") && !routes.includes(r) && !EXCLUDED.includes(r));
    assert.deepEqual(missing, [], "עמוד חדש חייב להיכנס לרשימת הסריקה (או להיות מוחרג בכוונה)");
    assert.match(file, /\/library\/\$\{actId\}\/studio/);
  });

  it("ממתין שהמסך ירגע ומאשר הפרה לפני שמדווח (בלי דיווחי שווא מאמצע מעבר)", () => {
    assert.match(file, /async function quiet\(p\)/);
    assert.match(file, /getAnimations\(\)/);
    assert.match(file, /הפרה נחשבת רק אם היא נשארת/);
  });

  it("בדיקת המירוץ של החלון מאטה את הטעינה ומפעילה את התזמון הבעייתי בכוונה", () => {
    assert.match(file, /async function sheetRace\(\)/);
    assert.match(file, /_next\/static\/chunks/);
    assert.match(file, /queueMicrotask/);
  });

  it("התרחישים: אשף היצירה, חיפוש מהיר, כניסה, קוף ותפריט הלוכסן, ומצב \"לא מחובר\" לסריקת העמודים", () => {
    for (const f of ["flowWizard", "flowPalette", "flowLogin", "flowFocus", "flowMascot", "flowSlash"]) assert.match(file, new RegExp(`async function ${f}\\(`), f);
    assert.match(file, /const FLOW_NAMES = \["sheet", "wizard", "palette", "login", "focus", "mascot", "slash"\];/);
    assert.match(file, /"anon-desktop": \{[^\n]*anon: true/);
    assert.match(file, /async function explore\(p, where, startUrl/, "אותו חוקר משמש עמודים ותרחישים");
  });

  it("יצירה אמיתית (כתיבה למסד) רק מול שרת מקומי, אלא אם ביקשו בפירוש", () => {
    assert.match(file, /const LOCAL = \/\^https\?:/);
    assert.match(file, /const CREATE = process\.env\.SWEEP_CREATE \? process\.env\.SWEEP_CREATE === "1" : LOCAL;/);
    assert.match(file, /if \(!docId && CREATE\)/, "מסמך לבדיקה נוצר רק כשמותר");
    assert.match(file, /if \(!CREATE\) \{[^}]*return;/, "האשף לא יוצר פעולה כשלא מותר");
    // הכלי לא שולח כתיבות אחרות: הקריאות הישירות שלו הן כניסה, קריאות רשימה ויצירת המסמך האחד
    const calls = [...file.matchAll(/call\("(POST|PUT|PATCH|DELETE)", "([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    assert.deepEqual([...new Set(calls)].sort(), ["POST /api/auth/change-password", "POST /api/auth/login", "POST /api/write/docs"]);
  });

  it("חלון לא מודאלי שצמוד אחרי הכפתור שפתח אותו לא נדרש לקבל מיקוד, וחלון מודאלי כן", () => {
    assert.match(file, /const disclosure = !modal && /);
    assert.match(file, /inside: d\.contains\(a\) \|\| disclosure/);
    assert.match(file, /a\.getAttribute\("aria-expanded"\) === "true"/);
    // הקוף בנוי בדיוק כך (כפתור ואחריו החלון, באותו הורה), בכוונה: Tab עובר מהנשר אל החלון
    assert.match(read("frontend/src/components/lux/Mascot.tsx"), /סדר ה-DOM: כפתור, חלון, הודעה/);
  });

  it("שליחה ריקה של טפסים: רק כשמותר לכתוב למסד, ובודקת סימון, הודעה מקושרת ומיקוד", () => {
    assert.match(file, /if \(CREATE\) await exploreForms\(/);
    assert.match(file, /שדה מסומן aria-invalid בלי הודעה מקושרת/);
    assert.match(file, /ושום שדה לא סומן aria-invalid/);
    assert.match(file, /המיקוד לא עבר לשדה הלא תקין/);
  });

  it("אפשר להגביל את החוקר לאזור, כדי שתרחיש לא יברח לשלבים או ללשוניות אחרות", () => {
    assert.match(file, /async function tagCandidates\(p, scope\)/);
    assert.match(file, /root\.querySelectorAll\(sel\)/);
    assert.match(file, /scope: "details\.external"/, "בסקירת האשף בודקים רק את אזור הצ'אט החיצוני");
  });

  it("הבוררים של כל תרחיש תואמים לרכיב שהוא בודק (שינוי שם ברכיב לא ישתיק את התרחיש בלי שמישהו ישים לב)", () => {
    const pal = read("frontend/src/components/p89/CommandPalette.tsx");
    assert.match(pal, /className="cmdk modal"/);
    assert.match(file, /dialog\.cmdk\[open\]/);
    assert.match(pal, /role="combobox"/);
    assert.match(pal, /aria-controls="cmdk-list"/);
    const wb = read("frontend/src/components/WriteBlock.tsx");
    assert.match(wb, /className="slash-menu" role="listbox"/);
    assert.match(file, /ul\.slash-menu/);
    assert.match(read("frontend/src/components/login/PullString.tsx"), /aria-label="חוט התאורה של הנשר"/);
    assert.match(file, /חוט התאורה של הנשר/);
    assert.match(read("frontend/src/components/AuthForms.tsx"), /aria-labelledby="login-title"/);
    const gen = read("frontend/src/components/Generator.tsx");
    for (const needle of ['id="step-title"', 'className="wizard-nav"', 'id="result-title"', "צור פעולה חכמה"]) assert.ok(gen.includes(needle), `Generator: ${needle}`);
    assert.match(read("frontend/src/components/lux/Mascot.tsx"), /"מעוז, העוזר שלכם/);
    assert.match(file, /button\[aria-label\^="מעוז, העוזר שלכם"\]/);
  });
});

describe("148.3 טופס הכניסה: שדות חסרים, מיקוד וכפתור שליחה", () => {
  const src = read("frontend/src/components/AuthForms.tsx");
  const login = src.slice(src.indexOf("export function LoginForm"), src.indexOf("/** 377:"));
  const submit = login.slice(login.indexOf("const submit = "), login.indexOf("const go = "));

  it("בדיקה בצד הלקוח מסמנת את השדות החסרים ומעבירה אליהם מיקוד, במקום הודעה בלבד", () => {
    assert.match(login, /const \[bad, setBad\] = useState<string\[\]>\(\[\]\);/);
    assert.match(login, /const flag = \(ids: string\[\], msg: string\) => \{[\s\S]*?document\.getElementById\(ids\[0\]\)\?\.focus\(\);/);
    assert.ok(!/return setError\(/.test(submit), "כל כשל בדיקה עובר דרך flag, לא הודעה בלי סימון");
    for (const id of ["login-user", "login-pass", "login-captcha", "login-2fa", "login-magic", "forgot-id", "forgot-new"]) {
      assert.ok(submit.includes(`"${id}"`), `${id} מסומן כשהוא חסר`);
      assert.ok(login.includes(`{...mark("${id}")}`), `${id} מקושר להודעה`);
    }
    assert.match(login, /"aria-invalid": true as const, "aria-describedby": "login-err"/);
    assert.match(login, /role="alert" id="login-err"/);
  });

  it("הסימון נעלם כשמתחילים להקליד בשדה, ונמחק בשליחה ובמעבר בין מצבים", () => {
    assert.ok((login.match(/onChange=\{edit\(/g) ?? []).length >= 9, "כל שדות הטופס מנקים את הסימון שלהם");
    assert.match(login, /setBad\(\(b\) => \(b\.includes\(id\) \? b\.filter\(\(x\) => x !== id\) : b\)\)/);
    const go = login.slice(login.indexOf("const go = "), login.indexOf("const heading"));
    assert.match(go, /setBad\(\[\]\)/);
    assert.match(login.slice(login.indexOf("const run = "), login.indexOf("const submit = ")), /setBad\(\[\]\)/);
  });

  it("כפתור השליחה לא נחסם בזמן בקשה (המיקוד לא הולך לאיבוד), ושליחה כפולה נמנעת", () => {
    assert.match(login, /<button type="submit" className="btn btn-primary" aria-disabled=\{busy \|\| undefined\}>/);
    assert.ok(!/type="submit" className="btn btn-primary" disabled=\{busy\}/.test(login), "אין disabled על כפתור השליחה");
    assert.match(submit, /if \(busy\) return;/);
    assert.match(read("frontend/src/app/globals.css"), /\.btn\[aria-disabled="true"\] \{/);
  });
});

describe("148.4 כפתור שנחסם בזמן בקשה: המיקוד חוזר אליו", () => {
  // DOM מינימלי: מספיק כדי להריץ את הלוגיקה האמיתית של התיקון בלי דפדפן (הבדיקה בדפדפן היא התרחיש focus בכלי הסריקה)
  class FakeButton {
    disabled = false;
    isConnected = true;
    focused = 0;
    focus() { this.focused++; fake.activeElement = this; }
  }
  const fake = { activeElement: null, body: { tag: "body" }, documentElement: { tag: "html" }, handlers: new Map(), addEventListener(t, f) { this.handlers.set(t, f); }, removeEventListener(t) { this.handlers.delete(t); } };
  globalThis.HTMLButtonElement = FakeButton;
  globalThis.window = globalThis; // הקוד קורא ל-window.setInterval
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = (target, relatedTarget = null) => fake.handlers.get("focusout")({ target, relatedTarget });
  const setup = async (opts = { pollMs: 5, waitMs: 400 }) => {
    const { installFocusRescue } = await import("../../frontend/src/lib/focus148.ts");
    fake.activeElement = fake.body;
    fake.handlers.clear();
    return installFocusRescue(fake, opts);
  };

  it("כפתור שנחסם בזמן שהיה ממוקד ומופעל שוב מקבל את המיקוד בחזרה", async () => {
    const off = await setup();
    const b = new FakeButton();
    b.disabled = true;
    out(b);
    await wait(30);
    assert.equal(b.focused, 0, "בזמן החסימה לא נוגעים בו");
    b.disabled = false;
    await wait(40);
    assert.equal(b.focused, 1);
    assert.equal(fake.activeElement, b);
    await wait(40);
    assert.equal(b.focused, 1, "פעם אחת בלבד");
    off();
  });

  it("לא גוזל מיקוד ממי שהעביר אותו למקום אחר בינתיים", async () => {
    const off = await setup();
    const b = new FakeButton();
    b.disabled = true;
    out(b);
    fake.activeElement = { tag: "input" };
    b.disabled = false;
    await wait(40);
    assert.equal(b.focused, 0);
    off();
  });

  it("מתעלם מכפתור שלא נחסם, ממעבר מיקוד ישיר לאלמנט אחר, ומאלמנט שאינו כפתור", async () => {
    const off = await setup();
    const a = new FakeButton();
    out(a); // לא חסום
    const b = new FakeButton();
    b.disabled = true;
    out(b, { tag: "a" }); // המיקוד עבר לאלמנט אחר
    out({ tag: "div" });
    a.disabled = b.disabled = false;
    await wait(40);
    assert.equal(a.focused + b.focused, 0);
    off();
  });

  it("כפתור שהוסר מהעמוד בזמן החסימה לא מקבל מיקוד, ואין שגיאה", async () => {
    const off = await setup();
    const b = new FakeButton();
    b.disabled = true;
    out(b);
    b.isConnected = false;
    b.disabled = false;
    await wait(40);
    assert.equal(b.focused, 0);
    off();
  });

  it("אחרי זמן המתנה מקסימלי מפסיקים לנסות, והסרת ההתקנה מנקה מאזין וטיימר", async () => {
    let off = await setup({ pollMs: 5, waitMs: 30 });
    const b = new FakeButton();
    b.disabled = true;
    out(b);
    await wait(80);
    b.disabled = false;
    await wait(40);
    assert.equal(b.focused, 0, "עבר זמן ההמתנה");
    off();
    assert.equal(fake.handlers.size, 0, "המאזין הוסר");
    off = await setup();
    const c = new FakeButton();
    c.disabled = true;
    out(c);
    off(); // הסרה באמצע המתנה
    c.disabled = false;
    await wait(40);
    assert.equal(c.focused, 0, "הטיימר נעצר");
  });

  it("מחובר למעטפת האתר פעם אחת ומוסר בעזיבה", () => {
    assert.match(read("frontend/src/components/shell/SiteShell.tsx"), /useEffect\(\(\) => installFocusRescue\(\), \[\]\);/);
    assert.match(read("e2e/e2e-round-bq.mjs"), /async function flowFocus\(/);
  });
});


describe("148.5 חלון שמוסר מהעמוד בזמן שהוא פתוח מחזיר מיקוד לכפתור שפתח אותו", () => {
  const ui = read("frontend/src/components/ui.tsx");
  const modal = ui.slice(ui.indexOf("export function Modal("));

  it("הרכיב זוכר את האלמנט הממוקד בפתיחה ומחזיר אליו מיקוד בניקוי, רק אם המיקוד נעלם לגוף העמוד", () => {
    const eff = modal.slice(modal.indexOf("const opener = "), modal.indexOf("const opener = ") + 520);
    assert.match(eff, /document\.activeElement instanceof HTMLElement/);
    assert.match(eff, /opener\?\.isConnected/);
    assert.match(eff, /!a \|\| a === document\.body/, "לא גוזלים מיקוד ממי שהועבר בכוונה למקום אחר");
    assert.match(eff, /opener\.focus\(\{ preventScroll: true \}\)/);
  });

  it("ה-effect רץ לפני פתיחת הדיאלוג (אחרת הפותח כבר לא הממוקד)", () => {
    assert.ok(modal.indexOf("const opener = ") > 0);
    assert.ok(modal.indexOf("const opener = ") < modal.indexOf("d.showModal()"), "זיכרון הפותח קודם ל-showModal");
  });

  it("מצב ריכוז בעוזר (שכבה משלו, לא Modal): הכפתור שפתח נשמר בלחיצה והמיקוד חוזר אליו בסגירה", () => {
    const a = read("frontend/src/components/AssistantPage.tsx");
    assert.match(a, /const focusOpener = useRef<HTMLElement \| null>\(null\);/);
    // נשמר בלחיצה ולא ב-effect: כפתור היציאה הוא autoFocus, ובזמן ה-effect הוא כבר הממוקד
    assert.match(a, /focusOpener\.current = e\.currentTarget;\s*setFocus\(true\);/);
    const eff = a.slice(a.indexOf("const focusOpener"), a.indexOf("const exportPdf"));
    assert.match(eff, /o\?\.isConnected && \(!a \|\| a === document\.body\)\) o\.focus\(\{ preventScroll: true \}\)/);
    assert.match(eff, /window\.removeEventListener\("keydown", k\);\s*const o = focusOpener\.current/);
  });

  it("שכבות מסך מלא בכתיבה (מצב כתיבה, מצב הרצה) משתמשות ב-useReturnFocus, שזוכר את הפותח ברינדור הראשון", () => {
    const hook = ui.slice(ui.indexOf("export function useReturnFocus("), ui.indexOf("export function Modal("));
    assert.match(hook, /useRef<HTMLElement \| null>\(typeof document !== "undefined" && document\.activeElement instanceof HTMLElement/);
    assert.match(hook, /o\?\.isConnected && \(!a \|\| a === document\.body\)\) o\.focus\(\{ preventScroll: true \}\)/);
    assert.match(read("frontend/src/components/WriteFocus.tsx"), /export function FocusMode\([\s\S]{0,260}?\) \{\s*useReturnFocus\(\);/);
    assert.match(read("frontend/src/components/WriteMore.tsx"), /export function RunMode\([\s\S]{0,120}?\) \{\s*useReturnFocus\(\);/);
  });

  it("אזהרת פקיעת ההתחברות: זוכרת איפה המשתמש היה לפני שהמיקוד עבר אליה, ומחזירה אותו לשם", () => {
    const m = read("frontend/src/components/Monitor54.tsx");
    assert.match(m, /beforeWarn\.current = a instanceof HTMLElement && a !== document\.body \? a : null;\s*extendBtn\.current\?\.focus\(\);/, "הזיכרון נלקח לפני extendBtn.focus()");
    assert.match(m, /else if \(!warn && wasWarn\.current\) \{[\s\S]{0,260}back\?\.isConnected && \(!a \|\| a === document\.body\)\) back\.focus\(\{ preventScroll: true \}\)/);
  });

  it("הכלי בודק החזרת מיקוד אחרי סגירה לכל חלון שנפתח", () => {
    const t = read("e2e/e2e-round-bq.mjs");
    assert.match(t, /אחרי הסגירה המיקוד לא חזר לכפתור שפתח/);
  });
});

describe("148.6 שגיאת אימות מהשרת: הודעות השדות בעברית מוצגות למשתמש", async () => {
  const { ApiError, errorMessage, hebrewFieldLines } = await import("../../frontend/src/lib/api.ts");
  const val = (fields) => new ApiError(400, "VALIDATION", "הנתונים שנשלחו אינם תקינים", fields);

  it("מוסיף את מה שצריך לתקן אחרי ההודעה הכללית", () => {
    assert.equal(errorMessage(val({ text: ["כתבו לפחות 5 תווים"] })), "הנתונים שנשלחו אינם תקינים: כתבו לפחות 5 תווים");
  });

  it("הודעות באנגלית (ברירת המחדל של ספריית האימות) לא מוצגות, וההודעה הכללית נשארת", () => {
    assert.equal(errorMessage(val({ text: ["Too small: expected string to have >=5 characters"] })), "הנתונים שנשלחו אינם תקינים");
    assert.deepEqual(hebrewFieldLines(val({ a: ["Too big"], b: ["עד 60 תווים"] })), ["עד 60 תווים"]);
  });

  it("בלי כפילויות ועד שלוש הודעות", () => {
    const lines = hebrewFieldLines(val({ a: ["א", "ב"], b: ["א", "ג", "ד"] }));
    assert.deepEqual(lines, ["א", "ב", "ג"]);
    assert.deepEqual(hebrewFieldLines(val({ a: ["א", "ב"] }), 1), ["א"]);
  });

  it("לא משנה שגיאות אחרות: שרת, חיבור ושגיאה רגילה", () => {
    assert.equal(errorMessage(new ApiError(500, "SERVER_ERROR", "אירעה שגיאה בשרת", undefined, "r1")), "אירעה שגיאה בשרת (קוד תקלה: r1)");
    assert.equal(errorMessage(new ApiError(409, "EXISTS", "הכתובת כבר חסומה")), "הכתובת כבר חסומה");
    assert.equal(errorMessage(new Error("x")), "x");
    assert.equal(errorMessage("x"), "אירעה שגיאה");
    assert.deepEqual(hebrewFieldLines(new Error("x")), []);
    assert.deepEqual(hebrewFieldLines(new ApiError(400, "VALIDATION", "m")), []);
  });
});

describe("148.7 טפסים: שליחה חסרה מסמנת את השדה, מקשרת הודעה ומעבירה אליו מיקוד", () => {
  const ui = read("frontend/src/components/ui.tsx");
  const community = read("frontend/src/components/CommunityParts.tsx");
  const admin = read("frontend/src/components/AdminAccess.tsx");
  const player = read("frontend/src/components/quiz80/PlayerApp.tsx");
  const pilot = read("frontend/src/components/PilotParts.tsx");
  const ratings = read("frontend/src/components/Ratings.tsx");

  it("useFieldFlags: flag מסמן ומעביר מיקוד לראשון, mark נותן aria-invalid וקישור להודעה, clear ו-reset מנקים", () => {
    const hook = ui.slice(ui.indexOf("export function useFieldFlags("), ui.indexOf("export function Modal("));
    assert.match(hook, /setBad\(ids\);\s*document\.getElementById\(ids\[0\]\)\?\.focus\(\)/);
    assert.match(hook, /"aria-invalid": true as const, "aria-describedby": errId/);
    assert.match(hook, /const clear = /);
    assert.match(hook, /const reset = /);
  });

  it("כל מזהה הודעה שנמסר ל-useFieldFlags קיים כ-id בקובץ, וכל שדה שמסומן ב-flag קיים בו", () => {
    const dir = path.join(ROOT, "frontend/src");
    const files = [];
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f);
        else if (/\.tsx$/.test(e.name)) files.push(f);
      }
    };
    walk(dir);
    let used = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/useFieldFlags\("([\w-]+)"\)/g)) {
        used++;
        assert.ok(src.includes(`id="${m[1]}"`), `${path.basename(f)}: חסר id="${m[1]}" להודעת השגיאה`);
      }
      for (const m of src.matchAll(/flag\(\[((?:"[\w-]+",?\s*)+)\]/g)) {
        for (const id of m[1].match(/[\w-]+/g)) assert.ok(src.includes(`id="${id}"`), `${path.basename(f)}: flag על שדה שלא קיים (${id})`);
      }
    }
    assert.ok(used >= 3, "הכלי המשותף בשימוש בטפסי הניהול");
  });

  it("בקשות: בדיקה לפני שליחה, הודעה מקושרת לשדה, מיקוד, וניקוי כשמתקנים", () => {
    assert.match(community, /text\.trim\(\)\.length < 5\) return flag\("כתבו לפחות 5 תווים"\)/);
    assert.match(community, /document\.getElementById\("req-text"\)\?\.focus\(\)/);
    assert.match(community, /htmlFor="req-text"[^>]*error=\{textErr\}/);
    assert.match(community, /if \(textErr\) setTextErr\(""\)/);
  });

  it("בקשות: שגיאת אימות מהשרת עם הודעה בעברית נכנסת לשדה (לא רק להודעה צפה)", () => {
    assert.match(community, /const lines = hebrewFieldLines\(e, 1\);\s*if \(lines\.length\) flag\(lines\[0\]\)/);
  });

  it("הודעות שבט: הודעה בתיבה מעל הטופס, השדה מסומן והמיקוד אליו", () => {
    assert.match(community, /useFieldFlags\("ann-err"\)/);
    assert.match(community, /text\.trim\(\)\.length < 3/);
    assert.match(community, /\{\.\.\.mark\("ann-text"\)\}/);
    assert.match(community, /clear\("ann-text"\)/);
  });

  it("חסימת כתובות: כתובת חסרה, משך לא תקין ושגיאות כתובת מהשרת מסמנים את השדה הנכון", () => {
    assert.match(admin, /useFieldFlags\("blk-err"\)/);
    assert.match(admin, /target\.trim\(\)\.length < 3/);
    assert.match(admin, /flag\(\["blk-target"\]\)/);
    assert.match(admin, /flag\(\["blk-hours"\]\)/);
    assert.match(admin, /\["BAD_IP", "SELF_BLOCK", "EXISTS"\]\.includes\(x\.code\)/);
    assert.match(admin, /\{\.\.\.mark\("blk-target"\)\}/);
    assert.match(admin, /\{\.\.\.mark\("blk-hours"\)\}/);
    assert.match(admin, /\{\.\.\.mark\("blk-note"\)\}/);
    assert.match(admin, /byName: Record<string, string> = \{ target: "blk-target", note: "blk-note", hours: "blk-hours" \}/, "שגיאת אימות מהשרת ממופה לשדה לפי שמו");
  });

  it("הגדרות אבטחה: הטווחים נבדקים לפני השליחה וההודעה אומרת איזה שדה לתקן", () => {
    assert.match(admin, /useFieldFlags\("set-err"\)/);
    for (const id of ["set-ret", "set-age", "set-auto"]) {
      assert.match(admin, new RegExp(`bad\\.push\\(\\["${id}"`), `${id} נבדק`);
      assert.match(admin, new RegExp(`\\{\\.\\.\\.mark\\("${id}"\\)\\}`), `${id} מסומן`);
    }
    assert.match(admin, /flag\(bad\.map\(\(b\) => b\[0\]\)\)/);
    // אותם טווחים כמו בשרת (routes-security.js), כדי שהבדיקה בצד הלקוח לא תחסום ערך שהשרת מקבל, או תעביר ערך שהוא דוחה
    const srv = read("backend/src/routes-security.js");
    assert.match(srv, /ipRetentionDays: z\.number\(\)\.int\(\)\.min\(7\)\.max\(365\)/);
    assert.match(srv, /passwordMaxAgeDays: z\.number\(\)\.int\(\)\.min\(0\)\.max\(730\)/);
    assert.match(srv, /o\.autoBlockAfter === 0 \|\| o\.autoBlockAfter >= 5/);
    assert.match(srv, /autoBlockAfter: z\.number\(\)\.int\(\)\.min\(0\)\.max\(1000\)/);
    assert.match(admin, /s\.ipRetentionDays < 7 \|\| s\.ipRetentionDays > 365/);
    assert.match(admin, /s\.passwordMaxAgeDays < 0 \|\| s\.passwordMaxAgeDays > 730/);
    assert.match(admin, /s\.autoBlockAfter === 0 \|\| \(s\.autoBlockAfter >= 5 && s\.autoBlockAfter <= 1000\)/);
  });

  it("הצטרפות למשחק: aria-invalid, מיקוד לשדה הקוד וניקוי כשמקלידים", () => {
    const join = player.slice(player.indexOf("export function JoinPage"));
    assert.match(join, /document\.getElementById\("q80-code"\)\?\.focus\(\)/);
    assert.match(join, /aria-invalid=\{err \? true : undefined\}/);
    assert.match(join, /aria-describedby=\{err \? "q80-code-err" : undefined\}/);
    assert.match(join, /if \(err\) setErr\(""\)/);
  });

  it("סקר הפיילוט: הודעה בעמוד (לא רק הודעה צפה), הרדיו מסומן, מקושר והמיקוד אליו", () => {
    const form = pilot.slice(pilot.indexOf("export function SurveyForm"), pilot.indexOf("/** 259"));
    assert.ok(!/toast\("בחרו ציון בין 1 ל-5"/.test(form), "אין יותר הודעה צפה בלבד");
    assert.match(form, /setEaseErr\("בחרו ציון בין 1 ל-5"\)/);
    assert.match(form, /document\.getElementById\("sv-ease-1"\)\?\.focus\(\)/);
    assert.match(form, /id=\{`sv-ease-\$\{n\}`\}/);
    assert.match(form, /aria-invalid=\{easeErr \? true : undefined\}/);
    assert.match(form, /aria-describedby=\{easeErr \? "sv-ease-err" : undefined\}/);
    assert.match(form, /id="sv-ease-err" role="alert"/);
  });

  it("דירוג פעולה: בלי כוכבים המיקוד עובר לכוכב הראשון, וההודעה מקושרת", () => {
    assert.match(ratings, /document\.getElementById\(`rt-star-\$\{activityId\}-1`\)\?\.focus\(\)/);
    assert.match(ratings, /id=\{`rt-star-\$\{activityId\}-\$\{n\}`\}/);
    assert.match(ratings, /id=\{`rt-err-\$\{activityId\}`\}/);
    assert.match(ratings, /"aria-invalid": true, "aria-describedby": `rt-err-\$\{activityId\}`/);
  });

  it("הכלי בודק כל טופס על עמוד נקי (שדה מסומן בטופס קודם לא מכתים את הבא)", () => {
    const t = read("e2e/e2e-round-bq.mjs");
    const ex = t.slice(t.indexOf("async function exploreForms("), t.indexOf("async function sweepRoute("));
    assert.match(ex, /let dirty = false;/);
    assert.match(ex, /if \(dirty\) \{\s*await p\.goto\(startUrl/);
    assert.match(ex, /dirty = true;/);
  });
});

describe("148.8 תצוגה בהירה וניגודיות גבוהה יחד: כלל של 'בהיר' לא דורס כלל של 'ניגודיות גבוהה'", () => {
  // שני המתגים בלתי תלויים, ולכן אפשר לקבל <html class="light hc">. כלל "html.light X" שמגיע אחרי "html.hc X" וקובע צבע או רקע
  // מחזיר רקע בהיר מתחת לטקסט צהוב (כך נראה שדה השאלה של העוזר: ניגודיות 1.22). הבדיקה מוצאת זוגות כאלה לפי סדר הטעינה בפועל.
  const srcDir = path.join(ROOT, "frontend/src");
  const layout = read("frontend/src/app/layout.tsx");
  const order = [...layout.matchAll(/import "(\.\/globals\.css|\.\.\/styles\/[\w.-]+\.css)"/g)].map((m) => path.join(srcDir, m[1].startsWith("./") ? "app" : "", m[1].replace(/^\.\.\//, "").replace(/^\.\//, "")));
  const rules = [];
  order.forEach((file, fi) => {
    const css = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
      for (const sel of m[1].split(",").map((x) => x.trim())) rules.push({ file: path.basename(file), at: fi * 1e7 + m.index, sel, body: m[2] });
    }
  });
  const paints = (b) => /(^|[;\s])(background|background-color|color)\s*:/.test(b);

  it("ה-CSS נטען לפי הסדר שב-layout.tsx, ויש בו מה לבדוק", () => {
    assert.ok(order.length >= 20, "נמצאו קבצי CSS");
    assert.ok(rules.filter((r) => /^html\.hc\s/.test(r.sel)).length > 50, "יש כללי ניגודיות גבוהה");
  });

  it("אין כלל 'html.light X' שקובע צבע או רקע, מגיע אחרי 'html.hc X', ואינו מוגבל ל-:not(.hc)", () => {
    const hc = new Map();
    for (const r of rules) {
      const m = /^html\.hc\s+(.+)$/.exec(r.sel);
      if (m && paints(r.body)) (hc.get(m[1]) ?? hc.set(m[1], []).get(m[1])).push(r);
    }
    const bad = [];
    for (const r of rules) {
      const m = /^html\.light\s+(.+)$/.exec(r.sel); // "html.light:not(.hc) X" לא תואם, וזה בדיוק התיקון
      if (!m || !paints(r.body)) continue;
      for (const h of hc.get(m[1]) ?? []) if (r.at > h.at) bad.push(`${r.file}: ${r.sel}`);
    }
    assert.deepEqual([...new Set(bad)], [], "הוסיפו :not(.hc) לכלל של 'בהיר'");
  });

  it("הכללים שנמצאו בסריקה מוגבלים ל-:not(.hc)", () => {
    const css = (f) => read(`frontend/src/styles/${f}`);
    for (const sel of [".maoz-reply", ".maoz-log", ".maoz-line.is-kid", ".maoz-type input", ".maoz-compose textarea"]) assert.ok(css("maoz68.css").includes(`html.light:not(.hc) ${sel}`), sel);
    for (const sel of [".eg-msg.is-eagle", ".eg-card", ".lux-mascot-panel .eg-input.eg-input"]) assert.ok(css("lux-eagle.css").includes(`html.light:not(.hc) ${sel}`), sel);
    assert.ok(css("lux-features.css").includes("html.light:not(.hc) .wr-big"));
  });

  it("הכלי מכסה את הצירוף 'בהיר + ניגודיות גבוהה'", () => {
    assert.match(read("e2e/e2e-round-bq.mjs"), /"light-hc-desktop": \{ theme: "light", hc: "1"/);
  });
});

describe("148.9 תרחיש שנכשל מדווח ולא מפיל את הכלי", () => {
  it("sheetRace עטוף ב-try/catch/finally: חלון שנשאר פתוח מאחורי הרקע (הקוד הישן) מדווח FAILED ולא קורס", () => {
    const t = read("e2e/e2e-round-bq.mjs");
    const f = t.slice(t.indexOf("async function sheetRace()"), t.indexOf("// ───────── תרחישים"));
    assert.match(f, /try \{\s*let slow = false;/);
    assert.match(f, /await flowErr\("sheet", "dark-desktop", e, p\);/);
    assert.match(f, /finally \{\s*await c\.close\(\);/);
    assert.match(f, /opener\.click\(\{ timeout: 5000 \}\)/, "ללא המתנה של 30 שניות כשהכפתור חסום");
  });
});
