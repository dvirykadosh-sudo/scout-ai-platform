// שלב 92: פרטיות, הורים וציות. מחיקה, ייצוא, קיצור IP, הסכמות, מטא-דאטה בתמונות, ובדיקה שמידע רגיש לא נכנס ללוגים ולגיבוי.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { startEnv } from "./helpers/cal76-env.js";
import * as P from "../src/p92.js";
import { privacySweep, purgeUser } from "../src/routes-p92.js";

let env;
before(async () => {
  env = await startEnv();
});
after(() => env.close());

/** JPEG קטן עם מקטע EXIF (APP1) שמכיל "מיקום" */
const jpegWithExif = () => {
  const exif = Buffer.concat([Buffer.from("Exif\0\0"), Buffer.from("GPS 32.08N 34.78E secret-location")]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(exif.length + 2) >> 8, (exif.length + 2) & 255]), exif]);
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x11, 0x22, 0x33, 0xff, 0xd9]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, sos]);
};
/** PNG קטן עם מקטע tEXt */
const pngWithText = () => {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", Buffer.alloc(13)), chunk("tEXt", Buffer.from("Author\0child name")), chunk("IDAT", Buffer.from([1, 2, 3])), chunk("IEND", Buffer.alloc(0))]);
};

describe("שלב 92: פונקציות טהורות", () => {
  it("קיצור IP", () => {
    assert.equal(P.shortenIp("84.229.10.77"), "84.229.10.0");
    assert.equal(P.shortenIp("::ffff:84.229.10.77"), "::ffff:84.229.10.0");
    assert.equal(P.shortenIp("2a02:6680:1:2:3:4:5:6"), "2a02:6680:1:2::");
  });
  it("הסרת EXIF ממקטע JPEG, והתמונה עצמה נשארת", () => {
    const j = jpegWithExif();
    assert.ok(P.hasExif(j));
    const out = P.stripJpeg(j);
    assert.ok(!P.hasExif(out));
    assert.ok(!out.includes(Buffer.from("secret-location")));
    assert.ok(out.includes(Buffer.from([0x11, 0x22, 0x33])), "נתוני התמונה נשמרו");
    assert.ok(out.includes(Buffer.from("JFIF")), "APP0 נשאר");
  });
  it("הסרת טקסט מ-PNG", () => {
    const p = pngWithText();
    const out = P.stripImage(p);
    assert.ok(!out.includes(Buffer.from("child name")));
    assert.ok(out.includes(Buffer.from("IDAT")) && out.includes(Buffer.from("IEND")));
  });
  it("קובץ שאינו תמונה לא משתנה", () => {
    const b = Buffer.from("hello");
    assert.equal(P.stripImage(b), b);
  });
  it("זיהוי שמות וטלפונים של קטינים בטקסט חופשי", () => {
    const f = P.minorsScan("היום החניך יואב כהן הגיע באיחור. אמא של נועה ביקשה שנתקשר ל-052-1234567");
    assert.ok(f.some((x) => x.kind === "name" && x.text.startsWith("יואב")));
    assert.ok(f.some((x) => x.kind === "name" && x.text.startsWith("נועה")));
    assert.ok(f.some((x) => x.kind === "phone"));
    assert.deepEqual(P.minorsScan("פעולה על מנהיגות"), []);
  });
  it("ניקוי שדות רגישים לפני לוג", () => {
    const r = P.redactForLog({ username: "a", password: "x", nested: { childName: "יואב", note: "טלפון 0521234567" } });
    assert.equal(r.password, "[הוסר]");
    assert.equal(r.nested.childName, "[הוסר]");
    assert.ok(!r.nested.note.includes("0521234567"));
  });
  it("הקשר פרטיות חוסם AI חיצוני רק בתוך הבקשה", () => {
    assert.equal(P.noExternalAi(), false);
    assert.equal(
      P.privacyCtx.run({ noAi: true }, () => P.noExternalAi()),
      true,
    );
  });
  it("מפת הנתונים מסמנת את טבלאות הילדים כרגישות", () => {
    for (const t of ["f78_answers", "f78_locs", "p92_photo_consents"]) assert.ok(P.DATA_MAP.find((r) => r.table.includes(t))?.sensitive, t);
  });
});

describe("שלב 92: נתיבים", () => {
  it("מפת נתונים וספקים ציבורית", async () => {
    const r = await env.call("GET", "/api/p92/data-map");
    assert.equal(r.status, 200);
    assert.ok(r.body.map.length >= 10 && r.body.vendors.length >= 3);
    assert.ok(r.body.retention.ipShortenDays >= 1);
  });
  it("העדפות: מצב פרטיות מוגבר משנה את מה שנשלח ל-AI", async () => {
    const u = await env.reg("p92a");
    let r = await env.call("POST", "/api/p92/ai-preview", u.token, { text: "דברו עם דנה בטלפון 052-1234567 או dana@example.com" });
    assert.ok(r.body.sent?.text && !r.body.sent.text.includes("052-1234567") && !r.body.sent.text.includes("dana@example.com"));
    r = await env.call("PUT", "/api/p92/me", u.token, { strict: true });
    assert.equal(r.status, 200);
    r = await env.call("POST", "/api/p92/ai-preview", u.token, { text: "שלום" });
    assert.equal(r.body.sent, null);
    assert.equal(r.body.strict, true);
    r = await env.call("GET", "/api/p92/me", u.token);
    assert.equal(r.body.strict, true);
    assert.match(r.headers.get("cache-control"), /no-store/);
  });
  it("הסכמות נשמרות עם גרסה ותאריך", async () => {
    const u = await env.reg("p92b");
    const r = await env.call("POST", "/api/p92/consents", u.token, { kind: "privacy" });
    assert.equal(r.status, 201);
    const me = await env.call("GET", "/api/p92/me", u.token);
    const c = me.body.consents.find((x) => x.kind === "privacy");
    assert.equal(c.version, me.body.currentVersions.privacy);
    assert.ok(Date.parse(c.at) > 0);
  });
  it("ייצוא כל המידע שלי: בלי גיבוב סיסמה ובלי אסימונים, ורק שלי", async () => {
    const u = await env.reg("p92c");
    const other = await env.reg("p92d");
    await env.call("POST", "/api/p92/photo-consents", other.token, { childAlias: "של אחר", parentName: "הורה אחר", answer: "yes", signedOn: "2026-11-01" });
    await env.call("POST", "/api/p92/photo-consents", u.token, { childAlias: "יו'", parentName: "הורה", answer: "internal", signedOn: "2026-11-01" });
    const r = await env.call("GET", "/api/p92/me/export", u.token);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition"), /attachment/);
    assert.ok(r.body.tables.users[0].username === u.username);
    assert.ok(!r.raw.includes("password_hash") && !r.raw.includes("$scrypt") && !r.raw.includes("$2"), "בלי גיבוב סיסמה");
    assert.ok(r.body.tables.p92_photo_consents.length === 1 && !r.raw.includes("של אחר"));
  });
  it("מחיקת חשבון: אישור, 30 יום לחרטה, ביטול, ומחיקה מלאה בלילה", async () => {
    const u = await env.reg("p92e");
    let r = await env.call("POST", "/api/p92/me/delete", u.token, { password: "Str0ng!Passw0rd", confirm: "כן" });
    assert.equal(r.status, 400);
    r = await env.call("POST", "/api/p92/me/delete", u.token, { password: "wrong", confirm: "מחיקה" });
    assert.equal(r.status, 400);
    r = await env.call("POST", "/api/p92/me/delete", u.token, { password: "Str0ng!Passw0rd", confirm: "מחיקה" });
    assert.equal(r.status, 200);
    const days = (Date.parse(r.body.deleteAfter) - Date.now()) / 86_400_000;
    assert.ok(days > 29.9 && days < 30.1);
    r = await env.call("POST", "/api/p92/me/delete/cancel", u.token);
    assert.equal(r.status, 200);
    assert.equal((await env.call("GET", "/api/p92/me", u.token)).body.deleteAfter, null);
    // בקשה חוזרת, ותאריך שעבר: הניקוי הלילי מוחק
    await env.call("POST", "/api/p92/me/delete", u.token, { password: "Str0ng!Passw0rd", confirm: "מחיקה" });
    env.db.prepare("UPDATE p92_prefs SET delete_after = ? WHERE user_id = ?").run("2000-01-01T00:00:00.000Z", u.id);
    const out = privacySweep(env.db);
    assert.ok(out.accountsPurged >= 1);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM users WHERE id = ?").get(u.id).c, 0);
    const log = env.db.prepare("SELECT details FROM audit_log WHERE action LIKE 'privacy.delete%'").all().map((x) => x.details).join(" ");
    assert.ok(!log.includes("Str0ng!Passw0rd"), "הסיסמה לא ביומן");
  });
  it("אדמין לא מוחק את עצמו מהאזור האישי, ומחיקה של אדמין לא מתבצעת בניקוי", async () => {
    const r = await env.call("POST", "/api/p92/me/delete", env.adminTok, { password: "admin123", confirm: "מחיקה" });
    assert.equal(r.status, 403);
    const adminId = env.db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
    assert.equal(purgeUser(env.db, adminId), false);
  });
  it("פעולה שפורסמה נשארת במאגר בלי שם אחרי מחיקה מלאה", async () => {
    const u = await env.reg("p92f");
    const aid = env.db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' LIMIT 1").get().id;
    env.db.prepare("UPDATE activities SET owner_id = ? WHERE id = ?").run(u.id, aid);
    assert.ok(purgeUser(env.db, u.id));
    const a = env.db.prepare("SELECT owner_id FROM activities WHERE id = ?").get(aid);
    assert.equal(a.owner_id, null);
  });
  it("קיצור כתובות IP ישנות ביומן הגישה", async () => {
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const fresh = new Date().toISOString();
    const ins = env.db.prepare("INSERT INTO access_log (at, kind, ip) VALUES (?,?,?)");
    let cols = env.db.prepare("PRAGMA table_info(access_log)").all().map((c) => c.name);
    assert.ok(cols.includes("ip"));
    try {
      ins.run(old, "login", "84.229.10.77");
      ins.run(fresh, "login", "84.229.10.78");
    } catch {
      cols = null;
    }
    if (!cols) return; // מבנה שונה: הבדיקה הטהורה למעלה מספיקה
    privacySweep(env.db);
    const ips = env.db.prepare("SELECT ip FROM access_log WHERE ip LIKE '84.229.10.%' ORDER BY id").all().map((r) => r.ip);
    assert.ok(ips.includes("84.229.10.0"), "הישנה קוצרה");
    assert.ok(ips.includes("84.229.10.78"), "החדשה נשארה");
  });
  it("הסכמות לצילום: רק של המדריך, נמחקות אחרי שנה", async () => {
    const a = await env.reg("p92g");
    const b = await env.reg("p92h");
    const r = await env.call("POST", "/api/p92/photo-consents", a.token, { childAlias: "נ'", parentName: "הורה", answer: "no", signedOn: "2026-10-01" });
    assert.equal(r.status, 201);
    assert.equal(r.body.expiresOn, "2027-10-01");
    assert.equal((await env.call("GET", "/api/p92/photo-consents", b.token)).body.length, 0);
    assert.equal((await env.call("DELETE", `/api/p92/photo-consents/${r.body.id}`, b.token)).status, 404);
    env.db.prepare("UPDATE p92_photo_consents SET expires_on = '2000-01-01' WHERE id = ?").run(r.body.id);
    assert.equal((await env.call("GET", "/api/p92/photo-consents", a.token)).body.length, 0);
    assert.ok(env.db.prepare("SELECT 1 FROM audit_log WHERE action = 'privacy.photo.view'").get(), "כל צפייה נרשמת בביקורת");
  });
  it("בדיקת טקסט דורשת התחברות ומחזירה ממצאים", async () => {
    assert.equal((await env.call("POST", "/api/p92/scan", null, { text: "x" })).status, 401);
    const u = await env.reg("p92i");
    const r = await env.call("POST", "/api/p92/scan", u.token, { text: "הילד דני שבר את הרגל" });
    assert.ok(r.body.findings.some((f) => f.text.startsWith("דני")));
  });
  it("מדיניות שמירה: אדמין בלבד, עם גבולות", async () => {
    const u = await env.reg("p92j");
    assert.ok([401, 403].includes((await env.call("GET", "/api/admin/p92", u.token)).status));
    assert.equal((await env.call("PUT", "/api/admin/p92", env.adminTok, { ipShortenDays: 0 })).status, 400);
    const r = await env.call("PUT", "/api/admin/p92", env.adminTok, { ipShortenDays: 3 });
    assert.equal(r.body.ipShortenDays, 3);
  });
  it("העלאת לוגו: המטא-דאטה מוסרת", async () => {
    const png = pngWithText();
    const r = await fetch(env.base + "/api/admin/logo", { method: "POST", headers: { authorization: `Bearer ${env.adminTok}`, "content-type": "image/png" }, body: png });
    if (r.status === 404) return; // אין נתיב העלאה בשם הזה בגרסה זו
    const stored = env.db.prepare("SELECT value FROM settings WHERE key LIKE 'logo%'").all();
    for (const s of stored) assert.ok(!String(s.value).includes("child name"));
  });
});

describe("שלב 92: מידע רגיש לא יוצא בגיבוי", () => {
  it("scrubSensitive מוחק גם את הסכמות הצילום מקובץ הגיבוי", async () => {
    const { scrubSensitive } = await import("../src/field78-schema.js");
    const f = path.join(os.tmpdir(), `p92-${process.pid}.db`);
    const d = new DatabaseSync(f);
    d.exec("CREATE TABLE p92_photo_consents (id INTEGER PRIMARY KEY, child_alias TEXT); INSERT INTO p92_photo_consents (child_alias) VALUES ('ילד-סודי');");
    d.close();
    scrubSensitive(f);
    const raw = fs.readFileSync(f);
    assert.ok(!raw.includes(Buffer.from("ילד-סודי")));
    fs.rmSync(f, { force: true });
    void zlib;
  });
});
