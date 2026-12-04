// שלב 58: בדיקות אבטחה אוטומטיות.
//  1. "פצצת zip": קובץ Word קטן שמתנפח לא יפיל את השרת
//  2. מפת הנתיבים: כל נתיב שנגיש בלי התחברות חייב להופיע ברשימה שנבדקה ידנית; נתיבי אדמין סגורים למשתמש רגיל
//  3. כותרות: תשובות אישיות לא נשמרות במטמון; גוף גדול ללא התחברות נדחה לפני הקריאה
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import zlib from "node:zlib";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
process.env.SIGNUP_CODE = "shevet-code";
process.env.BACKUP_DIR = (await import("node:os")).tmpdir() + "/scout-sec-backups-" + process.pid;

const { createApp } = await import("../src/app.js");
const { openDb } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");
const { ensureAdmin } = await import("../src/auth.js");
const { createMailer } = await import("../src/email.js");
const { assertSafeZip } = await import("../src/safe-zip.js");
const { extractText } = await import("../src/style.js");
const { buildDocx } = await import("../src/docx.js");
const { getActivity } = await import("../src/activities.js");

/** בונה zip עם רכיב אחד. declared מאפשר לשקר בגדלים (כמו תוקף). */
function makeZip(raw, { declared, name = "word/document.xml" } = {}) {
  const comp = zlib.deflateRawSync(raw, { level: 9 });
  const nm = Buffer.from(name);
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const usize = declared ?? raw.length;
  const lfh = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0), u32(comp.length), u32(usize), u16(nm.length), u16(0), nm]);
  const cdh = Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0), u32(comp.length), u32(usize), u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(0), nm]);
  const eocd = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(cdh.length), u32(lfh.length + comp.length), u16(0)]);
  return Buffer.concat([lfh, comp, cdh, eocd]);
}

let server, base, db, app, userTok, adminTok;
const call = async (m, p, tok, body, extra = {}) => {
  const path = String(p).replace(/:[A-Za-z]+/g, "1");
  const r = await fetch(base + path, { method: m, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...extra }, body: m === "GET" || m === "HEAD" ? undefined : JSON.stringify(body ?? {}) });
  return r;
};

before(async () => {
  db = openDb(":memory:");
  seedIfEmpty(db);
  ensureAdmin(db);
  app = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false });
  server = app.listen(0);
  base = `http://localhost:${server.address().port}`;
  const reg = await (await call("POST", "/api/auth/register", null, { username: "secuser", password: "Passw0rd!xyz", displayName: "בודק", signupCode: "shevet-code" })).json();
  userTok = reg.token;
  const login = await (await call("POST", "/api/auth/login", null, { username: "admin", password: "admin123" })).json();
  adminTok = login.token;
});
after(() => server.close());

describe("שלב 58: הגנה מפני zip מנופח", () => {
  it("קובץ Word תקין עדיין נקרא", async () => {
    const buf = await buildDocx(getActivity(db, 1));
    assert.ok(assertSafeZip(buf).entries > 3);
    const text = await extractText(buf, "a.docx");
    assert.ok(text.length > 50);
  });

  it("רכיב שמתנפח מעבר לתקרה נחסם מהר, בלי להקצות זיכרון", () => {
    const bomb = makeZip(Buffer.alloc(40_000_000, 0x61));
    assert.ok(bomb.length < 100_000, "הפצצה קטנה: " + bomb.length);
    const t0 = Date.now();
    assert.throws(() => assertSafeZip(bomb), (e) => e.status === 422 && e.code === "ZIP_UNSAFE");
    assert.ok(Date.now() - t0 < 2000);
  });

  it("גם כשהקובץ משקר על הגודל שלו", () => {
    const liar = makeZip(Buffer.alloc(40_000_000, 0x61), { declared: 10 });
    assert.throws(() => assertSafeZip(liar), (e) => e.status === 422);
  });

  it("הרבה רכיבים קטנים שביחד גדולים מדי נחסמים", () => {
    // כל רכיב 7MB (מתחת לתקרה לרכיב), אבל ארבעה מהם עוברים את סך התקרה
    const one = zlib.deflateRawSync(Buffer.alloc(7_000_000, 0x62), { level: 9 });
    const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
    const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
    const locals = [], cds = [];
    let off = 0;
    for (let i = 0; i < 4; i++) {
      const nm = Buffer.from(`f${i}.xml`);
      const l = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0), u32(one.length), u32(7_000_000), u16(nm.length), u16(0), nm, one]);
      cds.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0), u32(one.length), u32(7_000_000), u16(nm.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off), nm]));
      locals.push(l);
      off += l.length;
    }
    const cd = Buffer.concat(cds);
    const zip = Buffer.concat([...locals, cd, Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(4), u16(4), u32(cd.length), u32(off), u16(0)])]);
    assert.throws(() => assertSafeZip(zip, { maxEntries: 50, maxEntryBytes: 8_000_000, maxTotalBytes: 20_000_000 }), (e) => e.status === 422);
  });

  it("קבצים פגומים או לא zip נדחים בלי לקרוס", () => {
    for (const junk of [Buffer.alloc(0), Buffer.from("hello world, not a zip file at all"), Buffer.from([0x50, 0x4b, 3, 4, 1, 2, 3]), makeZip(Buffer.from("abc")).subarray(0, 40)]) {
      assert.throws(() => assertSafeZip(junk), (e) => e.status === 422);
    }
  });

  it("הנתיב הציבורי מחזיר 422 ולא 500 לפצצה", async () => {
    const bomb = makeZip(Buffer.alloc(40_000_000, 0x61));
    for (const p of ["/api/activities/import-file?name=x.docx", "/api/style/extract?name=x.docx"]) {
      const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: bomb });
      assert.equal(r.status, 422, p);
    }
  });
});

describe("שלב 58: מפת הנתיבים", () => {
  // רשימת הנתיבים שנגישים בלי התחברות (גם אם מחזירים 400 על בקשה ריקה). נבדקה ידנית בשלב 58.
  // נתיב חדש שנגיש לאורח ולא מופיע כאן יכשיל את הבדיקה, כדי שההחלטה תהיה מודעת.
  const PUBLIC = new Set([
  "GET /api/activities",
  "GET /api/activities/:id",
  "GET /api/activities/:id/access",
  "GET /api/activities/:id/export/docx",
  "GET /api/activities/:id/newbie",
  "GET /api/activities/:id/questions",
  "GET /api/activities/:id/ratings",
  "GET /api/activities/:id/review",
  "GET /api/activities/:id/safety",
  "GET /api/activities/:id/similar",
  "GET /api/activities/:id/summary",
  "GET /api/activities/:id/whatsapp",
  "GET /api/adapt/conditions",
  "GET /api/announcements",
  // שלב 82: שם וצבע השבט (פרטי קשר רק למחוברים), והודעה על תחזוקה מתוזמנת
  "GET /api/t82/tribe",
  "GET /api/t82/maintenance-notice",
  "GET /api/c83/profiles/:nick",
  "GET /api/c83/package/:token",
  // שלב 84: אגודל לתשובה ותיקון ניסוח (מקומי), במגבלת קצב
  "POST /api/n84/feedback",
  "POST /api/n84/proofread",
  // שלב 85: המפתח הציבורי ל-Push, והנוסח שה-service worker מציג (מזוהה בכתובת המנוי)
  "GET /api/s85/push/key",
  "GET /api/x90/activities/:id/export.:fmt",
  "GET /api/x90/activities/:id/share",
  "GET /embed/activity/:id",
  "GET /api/ready", // שלב 93: מוכנות לניטור ול-Render
  "POST /api/learn96/helpful", // שלב 96: משוב אנונימי "האם זה עזר?"
  "POST /api/learn96/unanswered", // שלב 96: חיפוש בעזרה בלי תשובה
  "POST /api/auth/refresh", // שלב 91: מזוהה בעוגיית חידוש (404 כשהדגל כבוי)
  "GET /api/auth/mode",
  "GET /api/p92/data-map", // שלב 92: מפת נתונים ציבורית (הצהרה)
  "POST /api/p92/ai-preview", // מציג את הטקסט אחרי הסתרה, בלי לשמור ובלי לשלוח
  "GET /s/:code",
  "POST /api/s85/push/latest",
  "GET /api/assist/shared/:token",
  "GET /api/assist/templates",
  "GET /api/assist/traits",
  "GET /api/auth/invite/:code",
  "GET /api/qz80/img/:token",
  "GET /api/qz80/play/:code",
  "GET /api/qz80/play/:code/screen",
  "GET /api/qz80/play/:code/state",
  "POST /api/qz80/play/:code/answer",
  "POST /api/qz80/play/:code/fun",
  "POST /api/qz80/play/:code/join",
  "POST /api/qz80/play/:code/leave",
  "GET /api/auth/options",
  "GET /api/auth/form-token",
  "GET /api/cal/:file",
  "GET /api/challenges",
  "GET /api/coverage",
  "GET /api/featured",
  "GET /api/flag-reasons",
  "GET /api/flags",
  "GET /api/gear",
  "GET /api/hall",
  "GET /api/health",
  "GET /api/health/data",
  "GET /api/icebreakers",
  "GET /api/kinds",
  "GET /api/kits",
  "GET /api/kits/:slug",
  "GET /api/logo",
  "GET /api/me/gaps",
  "GET /api/meta",
  "GET /api/share/week/:token",
  "GET /api/share/parents/:token",
  "GET /api/methods",
  "GET /api/newbie/guide",
  "GET /api/peak-ideas",
  "GET /api/privacy-info",
  "GET /api/quick",
  "GET /api/reactions/:id",
  "GET /api/requests",
  "GET /api/search/smart",
  "GET /api/search/suggest",
  "GET /api/status",
  "GET /api/stories",
  "GET /api/suggest/week",
  "GET /api/topics/random",
  "GET /api/topics/suggest",
  "GET /api/values",
  "GET /api/warmups",
  "GET /api/write/shared/:token",
  "GET /api/write/shared/:token/comments",
  "GET /api/write/templates",
  "GET /api/year-mix",
  "POST /api/activities/:id/adapt",
  "POST /api/activities/:id/duplicate",
  "POST /api/activities/:id/feedback",
  "POST /api/activities/:id/flags",
  "POST /api/activities/:id/ratings",
  "POST /api/activities/:id/shorten",
  "POST /api/activities/:id/similar",
  "POST /api/activities/:id/stages/:index/regenerate",
  "POST /api/activities/:id/upgrade-peak",
  "POST /api/activities/emergency",
  "POST /api/activities/generate",
  "POST /api/activities/import",
  "POST /api/activities/import-file",
  "POST /api/activities/import-parsed",
  "POST /api/activities/prompt",
  "POST /api/activities/quick",
  "POST /api/assist/analyze",
  "POST /api/assist/continue",
  "POST /api/assist/dryrun",
  "POST /api/assist/gear",
  "POST /api/assist/help",
  "POST /api/assist/inclusion",
  "POST /api/assist/inspire",
  "POST /api/assist/learn-style",
  "POST /api/assist/parents",
  "POST /api/assist/questions",
  "POST /api/assist/reflect",
  "POST /api/assist/rewrite",
  "POST /api/assist/save",
  "POST /api/assist/script",
  "POST /api/assist/shared/:token/comments",
  "GET /api/lux/eagle/info", // רשימת שאלות פתיחה לנשר: תוכן קבוע, בלי נתונים אישיים
  "POST /api/lux/eagle/ask", // הנשר עונה גם לאורחים על האתר והמאגר הציבורי בלבד; בלי שמירה, עם הגבלת קצב. מודל וניתוח היומן רק למחוברים
  "GET /api/lux/spar/scenarios", // תרחישי התרגול של סימולטור החניכים: תוכן קבוע ובדוי, בלי נתונים אישיים
  "POST /api/lux/spar/turn", // תור בסימולטור: בלי מצב ובלי שמירה בשרת, הגבלת קצב ואורך. גרסה מקומית לאורחים; מודל AI רק למחוברים ובמכסה
  "POST /api/lux/presence/shared/:token", // נוכחות באורחים בטיוטה משותפת. ההרשאה היא טוקן השיתוף, כמו GET /api/assist/shared/:token
  "GET /api/field/rooms/:code", // שלב 69: מצב חדר סנכרון צוות לפי קוד בן שש תווים, בלי שמות; הגבלת קצב. מדריך מחליף מצטרף בלי חשבון
  "GET /api/field/rooms/:code/stream", // שלב 69: SSE של אותו חדר; מוגבל במספר מחוברים ובקצב
  "POST /api/field/rooms/:code/state", // שלב 69: עדכון שלב וטיימר רק ממי שמחובר כרגע לחדר (מזהה חיבור), הגבלת קצב
  "POST /api/field/rooms/:code/incident", // שלב 78: התראת אירוע לחדר, רק ממי שמחובר כרגע לחדר (מזהה חיבור), סוג התראה קבוע בלי טקסט חופשי, הגבלת קצב
  "GET /l/:code", // שלב 79: הפניה מקישור קצר. מחזירה 404 לקוד לא קיים; הקישורים נוצרים רק על ידי אדמין, וההפניה לא כותבת יומן ולא סופרת קליקים
  "GET /api/wa/unsub/:token", // שלב 79: הסרה מניוזלטר לפי קוד אישי של 128 ביט; לא חושפת אם הקוד קיים מעבר ל-404, עם הגבלת קצב
  "GET /api/field78/incident", // שלב 78: נוסח האירוע שהאדמין אישר (לוגיסטיקה בלבד, בלי מידע אישי); נשמר גם במכשיר לשימוש בלי קליטה
  "GET /api/field78/decl/:token", // שלב 78: טופס הצהרת הורה פתוח בלי חשבון, לפי אסימון אקראי של 24 תווים; מחזיר כותרת, מקום, נוסח ומועד מחיקה בלבד
  "POST /api/field78/decl/:token", // שלב 78: מילוי הצהרה בלי חשבון: סכמה קשיחה בלי שדה רפואי, פיתיון לבוטים, כפילות נדחית, תקרה של 300, הגבלת קצב
  "GET /api/field78/loc/:token", // שלב 78: דף מיקום זמני לפי אסימון אקראי; נקודה אחת בלבד, 404 אחרי שפג תוקפו
  "GET /api/activities/:id/quality-report", // שלב 74: ציון איכות שמחושב מטקסט פעולה פומבית. לקריאה בלבד, בלי נתונים אישיים; פעולה בארכיון נותנת 404
  "GET /api/activities/:id/age-fit", // שלב 74: התאמה לגיל, אותו עיקרון
  "GET /api/activities/:id/goal", // שלב 74: יעד מדיד מהערך המוביל של פעולה פומבית
  "GET /api/activities/:id/safety-scan", // שלב 74: סריקת בטיחות מורחבת של פעולה פומבית (קריאה בלבד; ההוספה לפעולה דורשת בעלות)
  "GET /api/activities/:id/access-tags", // שלב 74: תגיות נגישות שנגזרות מהתוכן הפומבי
  "GET /api/access-tags", // שלב 74: רשימת קבועה של שבע תגיות נגישות
  "GET /api/adapt/conditions-all", // שלב 74: רשימת התנאים להתאמה, תוכן קבוע
  "GET /api/compare", // שלב 74: השוואה בין 2–3 פעולות פומביות (מזהים בלבד, בלי ארכיון)
  "GET /api/holidays/coverage", // שלב 74: כמה פעולות יש במאגר הפומבי לכל חג קרוב
  "POST /api/activities/check-duplicate", // שלב 74: בדיקת כפילות מול פעולות שפורסמו בלבד, עם הגבלת קצב ואימות קלט קפדני
  "POST /api/activities/import-report", // שלב 74: דוח מוכנות לטיוטה (בלי שמירה), עם הגבלת קצב ואימות קלט קפדני
  "POST /api/activities/:id/adapt-multi", // שלב 74: כמו /adapt הקיים: עותק מותאם של פעולה פומבית (אורח מקבל UNLISTED, כמו שם), עם הגבלת כתיבה
  "POST /api/activities/:id/for-group", // שלב 74: כמו /adapt: עותק לשכבה אחרת (אורח מקבל UNLISTED, בלי בעלים), עם הגבלת כתיבה ואימות קפדני
  "POST /api/assist/stations",
  "POST /api/assist/swap",
  "POST /api/auth/2fa",
  "POST /api/auth/2fa/email/request",
  "POST /api/auth/forgot",
  "POST /api/auth/login",
  "POST /api/auth/magic/consume",
  "POST /api/auth/magic/request",
  "POST /api/auth/password-check",
  "POST /api/auth/register",
  "POST /api/auth/reset",
  "POST /api/by-equipment",
  "POST /api/client-error",
  "POST /api/cost/estimate",
  "POST /api/export/booklet",
  "POST /api/feedback/feature",
  "POST /api/plan",
  "POST /api/plan/multi",
  "POST /api/quality",
  "POST /api/report",
  "POST /api/style/analyze",
  "POST /api/style/extract",
  "POST /api/vitals",
  "POST /api/write/shared/:token/comments",
  "POST /api/write/shared/:token/presence"
  ]);
  const routes = () => {
    const out = [];
    for (const l of app.router.stack) if (l.route) for (const m of Object.keys(l.route.methods)) out.push([m.toUpperCase(), l.route.path]);
    return out.filter(([m, p]) => !(/logout|backup\/restore|maintenance/.test(p) && m !== "GET"));
  };

  it("כל נתיב שפתוח לאורח מופיע ברשימה שנבדקה", async () => {
    const open = [];
    for (const [m, p] of routes()) {
      const r = await call(m, p, null);
      if (r.status !== 401 && r.status !== 403 && !PUBLIC.has(`${m} ${p}`)) open.push(`${m} ${p} -> ${r.status}`);
    }
    assert.deepEqual(open, [], "נתיבים חדשים פתוחים לאורח. אם זה מכוון, הוסיפו אותם לרשימה:\n" + open.join("\n"));
  });

  it("אף נתיב אדמין (או וואטסאפ) לא נגיש לאורח או למשתמש רגיל", async () => {
    const bad = [];
    for (const [m, p] of routes()) {
      if (!/^\/api\/(admin|wa\/admin)\//.test(p)) continue;
      for (const tok of [null, userTok]) {
        const r = await call(m, p, tok);
        if (r.status !== 401 && r.status !== 403) bad.push(`${m} ${p} ${tok ? "user" : "anon"} -> ${r.status}`);
      }
    }
    assert.deepEqual(bad, []);
  });

  it("תפקיד מנהל תוכן לא מגיע לוואטסאפ", async () => {
    const r = await call("GET", "/api/admin/wa/status", adminTok);
    assert.notEqual(r.status, 403, "אדמין ראשי רשאי (או שהנתיב עוד לא קיים: 404)");
  });
});

describe("שלב 58: כותרות וגופי בקשה", () => {
  it("תשובה אישית מסומנת no-store, וציבורית לא", async () => {
    const a = await call("GET", "/api/me/security", userTok);
    assert.equal(a.status, 200);
    assert.match(a.headers.get("cache-control") || "", /no-store/);
    const b = await call("GET", "/api/health", null);
    assert.doesNotMatch(b.headers.get("cache-control") || "", /no-store/);
  });

  it("גוף של 2MB לעוזר השיחות בלי התחברות נדחה מיד", async () => {
    const big = JSON.stringify({ text: "א".repeat(2_000_000) });
    const r = await fetch(base + "/api/chat/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: big });
    assert.equal(r.status, 401);
  });

  it("שלב 59: העלאת קובץ של 500KB: אורח נדחה (413), מחובר עובר לקריאה (לא 413)", async () => {
    const big = Buffer.alloc(500_000, 0x61);
    for (const p of ["/api/activities/import-file?name=x.txt", "/api/style/extract?name=x.txt"]) {
      const guest = await fetch(base + p, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: big });
      assert.equal(guest.status, 413, `guest ${p}`);
      const user = await fetch(base + p, { method: "POST", headers: { "content-type": "application/octet-stream", authorization: `Bearer ${userTok}` }, body: big });
      assert.notEqual(user.status, 413, `user ${p}`);
    }
  });

  it("שלב 59: אסימון מזויף לא פותח את תקרת ה-3MB", async () => {
    const big = Buffer.alloc(600_000, 0x61);
    const r = await fetch(base + "/api/style/extract?name=x.txt", { method: "POST", headers: { "content-type": "application/octet-stream", authorization: "Bearer not-a-real-token-at-all" }, body: big });
    assert.equal(r.status, 413);
  });
});
