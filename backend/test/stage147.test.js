// שלב 147: תרגיל שחזור שבועי וכרטיס "מצב הנתונים". הבדיקות רצות על קבצי מסד אמיתיים (שלמים, פגומים, קטועים, בלי אדמין, עם תוכן שבור),
// על שרת GitHub מדומה, ועל ה-API של האדמין. הדגש: גיבוי שנראה תקין אבל אי אפשר לעבוד איתו חייב להיכשל בתרגיל, ולא רק קובץ שלא נפתח.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";

// כל המשתנים לפני הטעינה של הקוד (config נקרא פעם אחת בעת הטעינה)
process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
process.env.SIGNUP_CODE = "shevet-code";
const BACKUPS = path.join(os.tmpdir(), `scout-s147-backups-${process.pid}`);
process.env.BACKUP_DIR = BACKUPS;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const drill = await import("../src/drill147.js");
const dstatus = await import("../src/data-status147.js");
const persist = await import("../src/persist.js");
const { openDb, SCHEMA_VERSION } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");
const { ensureAdmin } = await import("../src/auth.js");
const { createBackup } = await import("../src/backup.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { startEnv } = await import("./helpers/cal76-env.js");
const { staffMayDo, STAFF_KEYS } = await import("../src/accounts.js");
const { canSee } = await import("../../frontend/src/lib/staff.ts");
const dsx = await import("../../frontend/src/lib/data-status147.ts");

const DAY = 86_400_000;
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "scout-s147-work-"));
const PS0 = { ...persist.persistState };
const resetPersist = () => Object.assign(persist.persistState, PS0);
after(() => {
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.rmSync(BACKUPS, { recursive: true, force: true });
});

let seq = 0;
const uniq = (p) => path.join(WORK, `${p}-${++seq}.db`);
/** מסד חי אמיתי (קובץ): הזרע, הספרייה המלאה (231 פעולות) ואדמין, כמו אחרי עלייה של השרת. */
function liveDb() {
  const file = uniq("live");
  const db = openDb(file);
  seedIfEmpty(db);
  ensureLibrary(db);
  ensureAdmin(db);
  return { db, file };
}
/** הבייטים של צילום עקבי של המסד, כמו זה שנשמר כגיבוי. */
function bytesOf(db) {
  const tmp = uniq("snap");
  db.exec(`VACUUM INTO '${tmp}'`);
  const b = fs.readFileSync(tmp);
  fs.rmSync(tmp, { force: true });
  return b;
}
/** גיבוי שעבר שינוי: עותק של המסד שמריצים עליו fn לפני שלוקחים את הבייטים. */
function variant(db, fn) {
  const tmp = uniq("var");
  db.exec(`VACUUM INTO '${tmp}'`);
  const d = new DatabaseSync(tmp);
  try {
    fn(d);
  } finally {
    d.close();
  }
  const b = fs.readFileSync(tmp);
  fs.rmSync(tmp, { force: true });
  return b;
}
const byId = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c]));
const drillTemps = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("scout-drill-"));
const quiet = () => {};
const BUTTON_TEXT = "הפעל תרגיל שחזור עכשיו"; // כפתור ההרצה בכרטיס, והמשפט בכרטיס שמפנה אליו
const adminOf = (db) => db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id LIMIT 1").get().id;

/** תוצאת תרגיל מלאכותית, להזנת הפונקציות שמקבלות תוצאה. */
function fakeResult(level, { at = new Date().toISOString(), detail = "פירוט", source = "github" } = {}) {
  const checks = level === "ok" ? [{ id: "file", label: "הקובץ", level: "ok", ok: true, detail: "" }] : [{ id: "integrity", label: "בדיקת תקינות מלאה", level, ok: level !== "fail", detail }];
  return { at, ok: level !== "fail", level, source, bytes: 1000, ms: 5, counts: { activities: { backup: 3, live: 3 } }, schema: null, newestAt: null, meta: {}, checks };
}

describe("147.1 compareCounts: ספי ההשוואה בין הגיבוי למסד החי", () => {
  const c = (backup, live, t = "activities") => ({ [t]: { backup, live } });
  it("פחות ממחצית נכשל, פחות מ-90% מזהיר, והשאר תקין", () => {
    assert.equal(drill.compareCounts(c(40, 100)).fail.length, 1);
    assert.equal(drill.compareCounts(c(49, 100)).fail.length, 1);
    assert.deepEqual(drill.compareCounts(c(50, 100)).fail, [], "בדיוק חצי: אזהרה ולא כשל");
    assert.equal(drill.compareCounts(c(50, 100)).warn.length, 1);
    assert.equal(drill.compareCounts(c(89, 100)).warn.length, 1);
    assert.deepEqual(drill.compareCounts(c(90, 100)), { fail: [], warn: [] });
    assert.deepEqual(drill.compareCounts(c(100, 100)), { fail: [], warn: [] });
  });
  it("במסד חי קטן (פחות מ-10 שורות) אין כשל ואין אזהרה על חוסר", () => {
    assert.deepEqual(drill.compareCounts(c(0, 9)), { fail: [], warn: [] });
    assert.deepEqual(drill.compareCounts(c(3, 9)), { fail: [], warn: [] });
    assert.equal(drill.compareCounts(c(0, 10)).fail.length, 1);
  });
  it("עודף חשוד בגיבוי: מעל 10% ולפחות 5 שורות", () => {
    assert.equal(drill.compareCounts(c(120, 100)).warn.length, 1);
    assert.match(drill.compareCounts(c(120, 100)).warn[0], /בגיבוי יש יותר/);
    assert.deepEqual(drill.compareCounts(c(110, 100)), { fail: [], warn: [] });
    assert.equal(drill.compareCounts(c(16, 10)).warn.length, 1);
    assert.deepEqual(drill.compareCounts(c(15, 10)), { fail: [], warn: [] });
    assert.equal(drill.compareCounts(c(6, 0)).warn.length, 1);
    assert.deepEqual(drill.compareCounts(c(5, 0)), { fail: [], warn: [] });
  });
  it("ערכים חסרים או טבלאות לא מוכרות מדולגים, והשורה נקראת בשם הטבלה בעברית", () => {
    assert.deepEqual(drill.compareCounts({}), { fail: [], warn: [] });
    assert.deepEqual(drill.compareCounts({ activities: { backup: null, live: 50 }, users: { backup: 5, live: null } }), { fail: [], warn: [] });
    assert.deepEqual(drill.compareCounts({ nonsense: { backup: 0, live: 500 } }), { fail: [], warn: [] });
    assert.match(drill.compareCounts(c(0, 100)).fail[0], /^פעולות: בגיבוי 0, במסד החי 100$/);
    assert.match(drill.compareCounts(c(0, 100, "write_docs")).fail[0], /^מסמכי כתיבה:/);
    assert.deepEqual(
      drill.CORE_TABLES.map(([t]) => t),
      ["users", "activities", "write_docs", "runs", "ratings", "team_events"],
    );
  });
});

describe("147.2 restoreDrill על קבצי מסד אמיתיים", () => {
  let live;
  before(() => {
    live = liveDb();
  });
  after(() => live.db.close());

  it("גיבוי תקין עובר את כל הבדיקות, לפי הסדר, ומתאים למסד החי", async () => {
    const before = drillTemps();
    const r = await drill.restoreDrill(bytesOf(live.db), { live: live.db, source: "local" });
    assert.equal(r.level, "ok", JSON.stringify(r.checks.filter((c) => c.level !== "ok")));
    assert.equal(r.ok, true);
    assert.deepEqual(
      r.checks.map((c) => c.id),
      ["file", "integrity", "tables", "admin", "library", "content", "counts", "fresh", "schema", "boot"],
    );
    assert.ok(r.checks.every((c) => c.ok && c.label === drill.CHECK_LABELS[c.id] && c.label.length > 3), "כל בדיקה נושאת את השם מהטבלה המשותפת");
    assert.match(byId(r).file.detail, r.bytes >= 1048576 ? /^\d+\.\dMB$/ : /^\d+KB$/, "גודל הקובץ בקילובייט, ומגובה מגה בבייט במגה");
    assert.equal(r.source, "local");
    assert.ok(r.bytes > 100_000 && r.ms >= 0);
    assert.equal(r.schema.from, SCHEMA_VERSION);
    assert.equal(r.schema.to, SCHEMA_VERSION);
    assert.equal(r.schema.expected, SCHEMA_VERSION);
    for (const [t] of drill.CORE_TABLES) assert.deepEqual(r.counts[t], { backup: r.counts[t].live, live: r.counts[t].backup }, `${t}: אותה ספירה בגיבוי ובמסד החי`);
    assert.ok(r.counts.activities.backup > 100, "הזרע מחזיק מאות פעולות");
    assert.ok(Date.parse(r.newestAt) > Date.now() - 600_000, "הנתון החדש ביותר בגיבוי");
    assert.match(byId(r).library.detail, /\d+ פעולות מפורסמות/);
    assert.deepEqual(
      drillTemps().filter((n) => !before.includes(n)),
      [],
      "תיקיית העבודה הזמנית נמחקת",
    );
  });

  it("בלי מסד חי להשוואה אין בדיקת ספירות, והשאר עובד", async () => {
    const r = await drill.restoreDrill(bytesOf(live.db));
    assert.equal(r.level, "ok");
    assert.ok(!byId(r).counts);
    assert.ok(byId(r).fresh && byId(r).boot);
    assert.equal(r.source, "file");
  });

  it("התרגיל לא משנה את המסד החי ולא את הבייטים שקיבל", async () => {
    const bytes = bytesOf(live.db);
    const copy = Buffer.from(bytes);
    const total = () => drill.CORE_TABLES.map(([t]) => live.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n);
    const beforeRows = total();
    const dv = live.db.prepare("PRAGMA data_version").get().data_version;
    await drill.restoreDrill(bytes, { live: live.db });
    assert.deepEqual(total(), beforeRows);
    assert.equal(live.db.prepare("PRAGMA data_version").get().data_version, dv, "אף כתיבה למסד החי");
    assert.ok(bytes.equals(copy), "הבייטים לא נגעו");
  });

  it("קבצים שאינם מסד נכשלים בבדיקת הקובץ, בלי לזרוק", async () => {
    for (const bad of [null, undefined, "טקסט", Buffer.alloc(0), Buffer.from("not a database"), Buffer.alloc(8192, 0), Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.alloc(100)])]) {
      const r = await drill.restoreDrill(bad);
      assert.equal(r.level, "fail", String(bad));
      assert.equal(r.ok, false);
      assert.equal(r.checks[0].id, "file");
      assert.equal(r.checks.length, 1, "לא ממשיכים אחרי כשל בקובץ");
    }
  });

  it("גיבוי פגום נכשל בבדיקת התקינות עם הסבר", async () => {
    const bytes = bytesOf(live.db);
    const broken = Buffer.from(bytes);
    broken.fill(0xff, 100, 4096); // דף הסכמה הראשון
    const r = await drill.restoreDrill(broken, { live: live.db });
    assert.equal(r.level, "fail");
    const c = byId(r);
    assert.equal(c.integrity.level, "fail");
    assert.match(c.integrity.detail, /malformed|corrupt|not a database|disk image/i);
    assert.ok(!c.admin && !c.boot, "לא ממשיכים אחרי קובץ פגום");
  });

  it("גיבוי קטוע נכשל", async () => {
    const bytes = bytesOf(live.db);
    const r = await drill.restoreDrill(bytes.subarray(0, 40_960), { live: live.db });
    assert.equal(r.level, "fail");
    assert.equal(r.ok, false);
    assert.ok(r.checks.some((c) => c.level === "fail" && ["integrity", "read", "tables"].includes(c.id)), JSON.stringify(r.checks));
  });

  it("גיבוי בלי אדמין פעיל נכשל בבדיקת האדמין, והעלייה המדומה לא מסתירה את זה", async () => {
    for (const edit of ["UPDATE users SET role = 'USER'", "UPDATE users SET disabled = 1 WHERE role = 'ADMIN'", "UPDATE users SET password_hash = '' WHERE role = 'ADMIN'"]) {
      const r = await drill.restoreDrill(
        variant(live.db, (d) => d.exec(edit)),
        { live: live.db },
      );
      const c = byId(r);
      assert.equal(c.admin.level, "fail", edit);
      assert.match(c.admin.detail, /אי אפשר יהיה להתחבר/);
      assert.equal(r.level, "fail");
      assert.equal(c.boot.level, "ok", "העלייה עצמה עוברת: הבדיקה רצה על הקובץ כמו שהוא");
    }
  });

  it("בגיבוי בלי משתמשים התרגיל נכשל ולא יוצר אדמין, ובקוד אין קריאה ל-ensureAdmin (בייצור הוא עלול לסיים את התהליך)", async () => {
    assert.ok(!/ensureAdmin/.test(fs.readFileSync(path.join(ROOT, "backend/src/drill147.js"), "utf8").replace(/\/\/.*$/gm, "")), "אין ייבוא או קריאה, מחוץ להערות");
    const emptyUsers = variant(live.db, (d) => d.exec("PRAGMA foreign_keys = OFF; DELETE FROM users"));
    const r = await drill.restoreDrill(emptyUsers, { live: live.db });
    assert.equal(byId(r).admin.level, "fail");
    assert.equal(byId(r).boot.level, "ok");
    assert.equal(r.level, "fail");
  });

  it("גיבוי בלי פעולות מפורסמות נכשל", async () => {
    const r = await drill.restoreDrill(variant(live.db, (d) => d.exec("UPDATE activities SET status = 'DRAFT'")));
    assert.equal(byId(r).library.level, "fail");
    assert.equal(r.level, "fail");
  });

  it("תוכן שבור בתוך עמודת JSON נתפס, כי בדיקת התקינות של SQLite לא רואה אותו", async () => {
    for (const col of ["stages_json", "methods_json", "tags_json"]) {
      const bytes = variant(live.db, (d) => d.exec(`UPDATE activities SET ${col} = '{bad json' WHERE id = (SELECT MIN(id) FROM activities)`));
      const r = await drill.restoreDrill(bytes);
      const c = byId(r);
      assert.equal(c.integrity.level, "ok", `${col}: הקובץ עצמו תקין`);
      assert.equal(c.content.level, "fail", col);
      assert.match(c.content.detail, /פעולה \d+/);
    }
    const adminId = adminOf(live.db);
    const withDoc = variant(live.db, (d) => d.prepare("INSERT INTO write_docs (owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at) VALUES (?, 'מסמך', '{}', '[{{{', 1, 0, ?, ?)").run(adminId, new Date().toISOString(), new Date().toISOString()));
    const r = await drill.restoreDrill(withDoc);
    assert.equal(byId(r).content.level, "fail");
    assert.match(byId(r).content.detail, /מסמך \d+/);
  });

  it("ריבוי תקלות בתוכן: מציגים חמש ומסכמים את השאר", async () => {
    const bytes = variant(live.db, (d) => d.exec("UPDATE activities SET stages_json = 'x' WHERE id IN (SELECT id FROM activities LIMIT 8)"));
    const r = await drill.restoreDrill(bytes);
    assert.match(byId(r).content.detail, /ועוד 3$/);
  });

  it("גיבוי ריק או קטן בהרבה מהמסד החי נכשל בספירות", async () => {
    const l = liveDb();
    const empty = variant(l.db, (d) => d.exec("DELETE FROM activities"));
    const r = await drill.restoreDrill(empty, { live: l.db });
    assert.equal(byId(r).counts.level, "fail");
    assert.match(byId(r).counts.detail, /^בגיבוי חסר מאוד \(פעולות: בגיבוי 0, במסד החי \d+\)$/);
    assert.equal(r.counts.activities.backup, 0);
    l.db.close();
  });

  it("שינויים קטנים במסד החי אחרי הגיבוי לא מפילים את התרגיל, חוסר גדול מזהיר או נכשל", async () => {
    const l = liveDb();
    const ins = l.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)");
    const act = l.db.prepare("SELECT id FROM activities ORDER BY id LIMIT 1").get().id;
    const add = (n) => {
      for (let i = 0; i < n; i++) ins.run(act, 4, new Date().toISOString());
    };
    add(85);
    const backup = bytesOf(l.db);
    add(3); // 88 מול 85: תקין
    assert.equal(byId(await drill.restoreDrill(backup, { live: l.db })).counts.level, "ok");
    add(12); // 100 מול 85: אזהרה
    const warn = await drill.restoreDrill(backup, { live: l.db });
    assert.equal(byId(warn).counts.level, "warn");
    assert.equal(warn.level, "warn");
    assert.equal(warn.ok, true, "אזהרה אינה כשל");
    add(100); // 200 מול 85: כשל
    const fail = await drill.restoreDrill(backup, { live: l.db });
    assert.equal(byId(fail).counts.level, "fail");
    assert.equal(fail.level, "fail");
    l.db.close();
  });

  it("עודף בגיבוי לעומת המסד החי מזהיר (ייתכן שנמחקו נתונים)", async () => {
    const l = liveDb();
    const act = l.db.prepare("SELECT id FROM activities ORDER BY id LIMIT 1").get().id;
    for (let i = 0; i < 30; i++) l.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(act, 5, new Date().toISOString());
    const backup = bytesOf(l.db);
    l.db.exec("DELETE FROM ratings");
    const r = await drill.restoreDrill(backup, { live: l.db });
    assert.equal(byId(r).counts.level, "warn");
    assert.match(byId(r).counts.detail, /בגיבוי יש יותר/);
    l.db.close();
  });

  it("גיבוי ישן מדי לעומת המסד החי מזהיר על עדכניות", async () => {
    const l = liveDb();
    const backup = bytesOf(l.db);
    const future = new Date(Date.now() + 5 * DAY).toISOString();
    l.db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?,?,?,?)").run(future, "x", "test.fresh", "");
    const r = await drill.restoreDrill(backup, { live: l.db });
    assert.equal(byId(r).fresh.level, "warn");
    assert.match(byId(r).fresh.detail, /הנתונים בגיבוי מגיעים עד/);
    assert.equal(r.level, "warn");
    // הפרש של יומיים בלבד: תקין
    const l2 = liveDb();
    const b2 = bytesOf(l2.db);
    l2.db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?,?,?,?)").run(new Date(Date.now() + 2 * DAY).toISOString(), "x", "test.fresh", "");
    assert.equal(byId(await drill.restoreDrill(b2, { live: l2.db })).fresh.level, "ok");
    l.db.close();
    l2.db.close();
  });

  it("גרסת סכמה ישנה עולה לנוכחית, וחדשה מהקוד מזהירה בלי להיכשל", async () => {
    const old = await drill.restoreDrill(variant(live.db, (d) => d.exec("PRAGMA user_version = 30")));
    assert.equal(old.schema.from, 30);
    assert.equal(old.schema.to, SCHEMA_VERSION);
    assert.equal(byId(old).schema.level, "ok");
    assert.match(byId(old).schema.detail, new RegExp(`30 עלתה ל-${SCHEMA_VERSION}`));
    const newer = await drill.restoreDrill(variant(live.db, (d) => d.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 5}`)));
    assert.equal(newer.schema.from, SCHEMA_VERSION + 5);
    assert.equal(byId(newer).schema.level, "warn");
    assert.match(byId(newer).schema.detail, /חדשה מהקוד/);
    assert.equal(newer.level, "warn");
    assert.equal(newer.ok, true);
  });

  it("גיבוי בלי טבלאות היסוד נכשל ולא ממשיך", async () => {
    const tmp = uniq("nokern");
    const d = new DatabaseSync(tmp);
    d.exec("CREATE TABLE junk (a TEXT); " + Array.from({ length: 400 }, (_, i) => `INSERT INTO junk VALUES ('${"x".repeat(100)}${i}');`).join(""));
    d.close();
    const r = await drill.restoreDrill(fs.readFileSync(tmp));
    assert.equal(byId(r).tables.level, "fail");
    assert.match(byId(r).tables.detail, /^חסרות users, activities, settings$/);
    assert.match(byId(r).file.detail, /^\d+KB$/, "קובץ קטן מוצג בקילובייט");
    assert.ok(!byId(r).admin);
    assert.equal(r.level, "fail");
  });

  it("newestWrite: החדש ביותר מכמה טבלאות, ו-null במסד ריק", () => {
    const empty = openDb(":memory:");
    assert.equal(drill.newestWrite(empty), null);
    const d = liveDb();
    const t0 = drill.newestWrite(d.db);
    assert.ok(t0 > Date.now() - 600_000 && t0 <= Date.now() + 1000);
    const future = new Date(Date.now() + 9 * DAY);
    d.db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?,?,?,?)").run(future.toISOString(), "x", "y", "");
    assert.equal(drill.newestWrite(d.db), future.getTime());
    d.db.close();
    empty.close();
  });
});

describe("147.2ב הכשל נקרא כמשפט: <שם הבדיקה>: <מה קרה>", () => {
  let live;
  before(() => {
    live = liveDb();
  });
  after(() => live.db.close());

  it("כל סוג כשל מקבל משפט קריא עם שם עצם ופירוט", async () => {
    const problem = async (bytes, opts) => drill.firstProblem(await drill.restoreDrill(bytes, opts));
    assert.equal(await problem(Buffer.from("not a database")), "הקובץ: ריק, קטן מדי או שאינו מסד SQLite");
    const noAdmin = variant(live.db, (d) => d.exec("UPDATE users SET role = 'USER'"));
    assert.equal(await problem(noAdmin, { live: live.db }), "אדמין פעיל: אין בגיבוי אדמין פעיל עם סיסמה, ולכן אחרי שחזור אי אפשר יהיה להתחבר");
    const noLib = variant(live.db, (d) => d.exec("UPDATE activities SET status = 'DRAFT'"));
    assert.equal(await problem(noLib, { live: live.db }), "פעולות מפורסמות: אין בגיבוי אף פעולה מפורסמת");
    const small = variant(live.db, (d) => d.exec("DELETE FROM activities WHERE id NOT IN (SELECT id FROM activities ORDER BY id LIMIT 40)"));
    assert.match(await problem(small, { live: live.db }), /^השוואה למסד החי: בגיבוי חסר מאוד \(פעולות: בגיבוי 40, במסד החי \d+\)$/);
    const bad = variant(live.db, (d) => d.exec("UPDATE activities SET stages_json = 'x' WHERE id IN (SELECT id FROM activities LIMIT 2)"));
    assert.match(await problem(bad, { live: live.db }), /^קריאת הפעולות ומסמכי הכתיבה: לא נקראו פעולה \d+, פעולה \d+$/);
  });

  it("שם הבדיקה לא חוזר בתוך הפירוט, והפירוט לא מתחיל בנקודתיים או בשם בדיקה אחר", async () => {
    const results = [
      await drill.restoreDrill(Buffer.from("x")),
      await drill.restoreDrill(variant(live.db, (d) => d.exec("UPDATE users SET role = 'USER'")), { live: live.db }),
      await drill.restoreDrill(variant(live.db, (d) => d.exec("DELETE FROM activities WHERE id NOT IN (SELECT id FROM activities ORDER BY id LIMIT 40)")), { live: live.db }),
    ];
    for (const r of results) {
      for (const c of r.checks.filter((x) => x.detail)) {
        assert.ok(!c.detail.startsWith(c.label), `הפירוט של ${c.id} לא חוזר על השם`);
        assert.ok(!/^[:·,\s]/.test(c.detail), `הפירוט של ${c.id} לא מתחיל בסימן`);
      }
    }
  });

  it("גודל הקובץ: קילובייט עד מגה, ואחר כך מגה עם ספרה אחת אחרי הנקודה", async () => {
    const tmp = uniq("size");
    const d = new DatabaseSync(tmp);
    d.exec("CREATE TABLE junk (a BLOB); INSERT INTO junk VALUES (zeroblob(3500000));");
    d.close();
    const r = await drill.restoreDrill(fs.readFileSync(tmp));
    assert.match(byId(r).file.detail, /^3\.[2-4]MB$/);
    fs.rmSync(tmp, { force: true });
  });
});

describe("147.3 מקורות, היסטוריה, מתזמן והתראות", () => {
  afterEach(resetPersist);

  it("מקור local: הגיבוי המקומי האחרון, והתוצאה נשמרת", async () => {
    const l = liveDb();
    const dir = path.join(WORK, "bk-local");
    createBackup(l.db, dir);
    const r = await drill.runDrill(l.db, l.file, { source: "local", backupDir: dir, env: {} });
    assert.equal(r.level, "ok", JSON.stringify(r.checks.filter((c) => c.level !== "ok")));
    assert.equal(r.source, "local");
    assert.match(r.meta.name, /^scout-.*\.db$/);
    assert.equal(drill.lastDrill(l.db).at, r.at);
    assert.equal(drill.drillHistory(l.db).length, 1);
    assert.equal(drill.drillHistory(l.db)[0].level, "ok");
    l.db.close();
  });

  it("מקור local בלי גיבוי מקומי: תוצאה שנכשלה עם הסבר, בלי לזרוק", async () => {
    const l = liveDb();
    const r = await drill.runDrill(l.db, l.file, { source: "local", backupDir: path.join(WORK, "bk-none"), env: {} });
    assert.equal(r.ok, false);
    assert.equal(r.level, "fail");
    assert.equal(r.checks[0].id, "download");
    assert.match(r.checks[0].detail, /אין גיבוי מקומי/);
    assert.equal(drill.lastDrill(l.db).level, "fail", "גם כשל נשמר");
    l.db.close();
  });

  it("מקור snapshot: צילום טרי של המסד החי, והקובץ הזמני נמחק", async () => {
    const l = liveDb();
    const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("scout-drill-snap-"));
    const r = await drill.runDrill(l.db, l.file, { source: "snapshot", env: {} });
    assert.equal(r.level, "ok");
    assert.equal(r.source, "snapshot");
    assert.deepEqual(
      fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("scout-drill-snap-") && !before.includes(n)),
      [],
    );
    l.db.close();
  });

  it("מקור auto בלי GitHub: מקומי כשיש, אחרת צילום, ובזיכרון בלבד כשל ברור", async () => {
    const l = liveDb();
    const dir = path.join(WORK, "bk-auto");
    const noLocal = await drill.runDrill(l.db, l.file, { source: "auto", backupDir: dir, env: {} });
    assert.equal(noLocal.source, "snapshot");
    createBackup(l.db, dir);
    const withLocal = await drill.runDrill(l.db, l.file, { source: "auto", backupDir: dir, env: {} });
    assert.equal(withLocal.source, "local");
    const mem = openDb(":memory:");
    const m = await drill.runDrill(mem, ":memory:", { source: "auto", backupDir: path.join(WORK, "bk-mem"), env: {} });
    assert.equal(m.level, "fail");
    assert.match(m.checks[0].detail, /אין קובץ מסד לצלם/);
    l.db.close();
    mem.close();
  });

  it("היסטוריה: עשרים אחרונות בתמצית, הכי חדשה ראשונה, והאחרונה במלואה", () => {
    const db = openDb(":memory:");
    for (let i = 0; i < 25; i++) drill.recordDrill(db, fakeResult(i % 5 === 4 ? "fail" : "ok", { at: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), detail: `תקלה ${i}` }));
    const h = drill.drillHistory(db);
    assert.equal(h.length, 20);
    assert.equal(h[0].at, new Date(Date.UTC(2026, 10, 25)).toISOString());
    assert.equal(h[19].at, new Date(Date.UTC(2026, 10, 6)).toISOString());
    assert.deepEqual(Object.keys(h[0]).sort(), ["at", "bytes", "counts", "failed", "level", "ms", "ok", "source"]);
    assert.deepEqual(h[0].counts, { activities: 3 });
    assert.deepEqual(h[0].failed, ["integrity"], "i=24 נכשל");
    assert.deepEqual(h[1].failed, []);
    const last = drill.lastDrill(db);
    assert.equal(last.at, h[0].at);
    assert.ok(Array.isArray(last.checks), "האחרונה במלואה");
    assert.equal(drill.lastDrill(openDb(":memory:")), null);
    assert.deepEqual(drill.drillHistory(openDb(":memory:")), []);
  });

  it("נתונים שבורים ב-settings לא מפילים את הקריאה", () => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO settings (key, value) VALUES ('drill147.last', '{oops')").run();
    db.prepare("INSERT INTO settings (key, value) VALUES ('drill147.history', 'לא JSON')").run();
    assert.equal(drill.lastDrill(db), null);
    assert.deepEqual(drill.drillHistory(db), []);
    assert.equal(drill.drillDue(db), true);
  });

  it("firstProblem: הכשל הראשון, ואם אין כשל ההערה הראשונה", () => {
    assert.equal(drill.firstProblem(null), "");
    assert.equal(drill.firstProblem(fakeResult("ok")), "");
    assert.equal(drill.firstProblem(fakeResult("fail", { detail: "קטוע" })), "בדיקת תקינות מלאה: קטוע");
    assert.equal(drill.firstProblem(fakeResult("warn", { detail: "ישן" })), "בדיקת תקינות מלאה: ישן");
    assert.equal(drill.firstProblem(fakeResult("fail", { detail: "" })), "בדיקת תקינות מלאה", "בלי פירוט אין נקודתיים תלויות");
    const both = { checks: [{ label: "א", detail: "אזהרה", level: "warn" }, { label: "ב", detail: "כשל", level: "fail" }] };
    assert.equal(drill.firstProblem(both), "ב: כשל", "כשל קודם לאזהרה");
  });

  it("drillDue: שבועי אחרי הצלחה, ואחרי כשל מנסים שוב אחרי כמעט יום", () => {
    const db = openDb(":memory:");
    const now = Date.parse("2026-12-04T10:00:00Z");
    assert.equal(drill.drillDue(db, now), true, "מעולם לא רץ");
    const at = (ms) => new Date(now - ms).toISOString();
    drill.recordDrill(db, fakeResult("ok", { at: at(DAY) }));
    assert.equal(drill.drillDue(db, now), false);
    drill.recordDrill(db, fakeResult("ok", { at: at(6.9 * DAY) }));
    assert.equal(drill.drillDue(db, now), false);
    drill.recordDrill(db, fakeResult("ok", { at: at(7.1 * DAY) }));
    assert.equal(drill.drillDue(db, now), true);
    drill.recordDrill(db, fakeResult("warn", { at: at(8 * DAY) }));
    assert.equal(drill.drillDue(db, now), true, "אזהרה נחשבת הצלחה: שבועי");
    drill.recordDrill(db, fakeResult("warn", { at: at(2 * DAY) }));
    assert.equal(drill.drillDue(db, now), false);
    drill.recordDrill(db, fakeResult("fail", { at: at(10 * 3600_000) }));
    assert.equal(drill.drillDue(db, now), false, "כשל לפני 10 שעות: עוד לא");
    drill.recordDrill(db, fakeResult("fail", { at: at(21 * 3600_000) }));
    assert.equal(drill.drillDue(db, now), true, "כשל לפני 21 שעות: מנסים שוב");
    assert.equal(drill.DRILL_EVERY_DAYS, 7);
  });

  it("hydrateVerifyState: מחזיר את מצב בדיקת השחזור אחרי הפעלה מחדש, רק מתרגיל GitHub טרי", () => {
    const db = openDb(":memory:");
    const now = Date.parse("2026-12-04T10:00:00Z");
    assert.equal(drill.hydrateVerifyState(db, now), false, "אין תרגיל");
    drill.recordDrill(db, fakeResult("ok", { at: new Date(now - DAY).toISOString(), source: "local" }));
    assert.equal(drill.hydrateVerifyState(db, now), false, "מקור מקומי לא נחשב לבדיקת GitHub");
    assert.equal(persist.persistState.lastVerifiedAt, null);
    drill.recordDrill(db, fakeResult("ok", { at: new Date(now - 9 * DAY).toISOString() }));
    assert.equal(drill.hydrateVerifyState(db, now), false, "ישן מדי");
    const at = new Date(now - 2 * DAY).toISOString();
    drill.recordDrill(db, fakeResult("ok", { at }));
    assert.equal(drill.hydrateVerifyState(db, now), true);
    assert.equal(persist.persistState.lastVerifiedAt, at);
    assert.equal(persist.persistState.verifyOk, true);
    assert.equal(persist.persistState.verifyError, null);
    drill.recordDrill(db, fakeResult("fail", { at, detail: "קטוע" }));
    assert.equal(drill.hydrateVerifyState(db, now), true);
    assert.equal(persist.persistState.verifyOk, false);
    assert.match(persist.persistState.verifyError, /קטוע/);
  });

  it("drillAlert: כשל חדש מתריע מיד, כשל שנמשך פעם בשלושה ימים, והצלחה מאפסת", () => {
    const db = openDb(":memory:");
    seedIfEmpty(db);
    ensureAdmin(db);
    const sec = () => db.prepare("SELECT text FROM notifications WHERE kind = 'security' ORDER BY id").all().map((r) => r.text);
    const t0 = Date.parse("2026-12-04T10:00:00Z");
    const f = (ms, detail) => fakeResult("fail", { at: new Date(t0 + ms).toISOString(), detail });
    assert.equal(drill.drillAlert(db, null, fakeResult("ok", { at: new Date(t0).toISOString() })), false, "הצלחה: בלי התראה");
    assert.equal(drill.drillAlert(db, null, f(0, "קטוע")), true);
    assert.equal(sec().length, 1);
    assert.match(sec()[0], /תרגיל השחזור של הגיבוי נכשל: בדיקת תקינות מלאה: קטוע/);
    assert.match(sec()[0], /מצב הנתונים/);
    assert.equal(drill.drillAlert(db, null, f(DAY, "קטוע 2")), false, "אחרי יום: עוד לא");
    assert.equal(drill.drillAlert(db, null, f(2.9 * DAY, "קטוע 3")), false);
    assert.equal(sec().length, 1);
    assert.equal(drill.drillAlert(db, null, f(3.1 * DAY, "קטוע 4")), true, "אחרי שלושה ימים: תזכורת");
    assert.equal(sec().length, 2);
    assert.equal(drill.drillAlert(db, null, fakeResult("ok", { at: new Date(t0 + 4 * DAY).toISOString() })), false);
    assert.equal(drill.drillAlert(db, null, f(4.1 * DAY, "כשל חדש")), true, "אחרי הצלחה כל כשל הוא חדש ומתריע מיד");
    assert.equal(sec().length, 3);
    // אזהרה אינה כשל
    assert.equal(drill.drillAlert(db, null, fakeResult("warn", { at: new Date(t0 + 9 * DAY).toISOString() })), false, "אזהרה לא מתריעה");
  });

  it("drillIfDue: רץ כשהגיע הזמן, מתריע על כשל, ומדלג כשלא", async () => {
    const l = liveDb();
    const dir = path.join(WORK, "bk-due");
    createBackup(l.db, dir);
    const now = Date.now();
    const first = await drill.drillIfDue(l.db, l.file, { source: "local", backupDir: dir, env: {}, now });
    assert.equal(first.level, "ok");
    assert.equal(drill.drillHistory(l.db).length, 1);
    assert.equal(await drill.drillIfDue(l.db, l.file, { source: "local", backupDir: dir, env: {}, now: now + 1000 }), null, "הרגע רץ: מדלג");
    assert.equal(drill.drillHistory(l.db).length, 1);
    // שבוע ויום אחר כך, והגיבוי נעלם: נכשל ומתריע
    fs.rmSync(dir, { recursive: true, force: true });
    const later = await drill.drillIfDue(l.db, l.file, { source: "local", backupDir: dir, env: {}, now: now + 8 * DAY });
    assert.equal(later.level, "fail");
    assert.equal(drill.drillHistory(l.db).length, 2);
    assert.equal(l.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'security'").get().n, 1, "התראת אבטחה לאדמין");
    l.db.close();
  });
});

describe("147.4 הורדה מ-GitHub (שרת מדומה)", () => {
  const SECRET = "s".repeat(40);
  const seal = (bytes, env) => persist.sealBackup(zlib.gzipSync(bytes), env).buf.toString("base64");
  let srv, store, url, env, hits;
  before(async () => {
    store = { content: null, status: 0 };
    hits = 0;
    srv = http.createServer((req, res) => {
      hits++;
      if (req.headers.authorization !== "Bearer tok") return res.writeHead(401).end();
      if (store.status) return res.writeHead(store.status).end("{}");
      if (!store.content) return res.writeHead(404).end("{}");
      return res.writeHead(200).end(Buffer.from(store.content, "base64"));
    });
    await new Promise((ok) => srv.listen(0, ok));
    url = `http://127.0.0.1:${srv.address().port}`;
    env = { DATA_REPO: "me/data", DATA_TOKEN: "tok", DATA_API_URL: url, JWT_SECRET: SECRET };
  });
  after(() => srv.close());
  afterEach(() => {
    store.content = null;
    store.status = 0;
    resetPersist();
  });

  it("גיבוי מוצפן תקין מ-GitHub עובר תרגיל מלא ומעדכן את מצב בדיקת השחזור", async () => {
    const l = liveDb();
    store.content = seal(bytesOf(l.db), env);
    const r = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.equal(r.level, "ok", JSON.stringify(r.checks.filter((c) => c.level !== "ok")));
    assert.equal(r.source, "github");
    assert.equal(r.meta.encrypted, true);
    assert.equal(r.meta.keySource, "JWT_SECRET");
    assert.equal(persist.persistState.verifyOk, true);
    assert.equal(persist.persistState.lastVerifiedAt, r.at);
    assert.equal(persist.persistState.verifyError, null);
    assert.equal(drill.lastDrill(l.db).source, "github");
    l.db.close();
  });

  it("auto עם GitHub מוגדר לוקח את הגיבוי החיצוני, לא את המקומי", async () => {
    const l = liveDb();
    createBackup(l.db, path.join(WORK, "bk-gh"));
    store.content = seal(bytesOf(l.db), env);
    const r = await drill.runDrill(l.db, l.file, { source: "auto", env, backupDir: path.join(WORK, "bk-gh") });
    assert.equal(r.source, "github");
    assert.equal(r.level, "ok");
    l.db.close();
  });

  it("מפתח שלא פותח את הגיבוי נכשל בהורדה עם הסבר, ומסמן כשל בבדיקת השחזור", async () => {
    const l = liveDb();
    store.content = seal(bytesOf(l.db), env);
    const r = await drill.runDrill(l.db, l.file, { source: "github", env: { ...env, JWT_SECRET: "z".repeat(40) } });
    assert.equal(r.level, "fail");
    assert.equal(r.checks[0].id, "download");
    assert.match(r.checks[0].detail, /אף מפתח לא פותח/);
    assert.equal(persist.persistState.verifyOk, false);
    assert.match(persist.persistState.verifyError, /אף מפתח לא פותח/);
    l.db.close();
  });

  it("אין עדיין גיבוי (404), שגיאת שרת (500) והרשאה (401) נכשלים בלי לזרוק", async () => {
    const l = liveDb();
    const none = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.equal(none.level, "fail");
    assert.match(none.checks[0].detail, /אין עדיין גיבוי/);
    store.status = 500;
    const srvErr = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.match(srvErr.checks[0].detail, /GitHub 500/);
    store.status = 0;
    const noAuth = await drill.runDrill(l.db, l.file, { source: "github", env: { ...env, DATA_TOKEN: "wrong" } });
    assert.match(noAuth.checks[0].detail, /GitHub 401/);
    assert.equal(persist.persistState.verifyOk, false);
    l.db.close();
  });

  it("גיבוי שהורד אבל הוא ריק או פגום נכשל בתרגיל עצמו", async () => {
    const l = liveDb();
    store.content = seal(Buffer.alloc(100, 7), env);
    const garbage = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.equal(garbage.level, "fail");
    assert.equal(garbage.checks[0].id, "file");
    const bytes = bytesOf(l.db);
    bytes.fill(0xff, 100, 4096);
    store.content = seal(bytes, env);
    const broken = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.equal(byId(broken).integrity.level, "fail");
    assert.equal(persist.persistState.verifyOk, false);
    l.db.close();
  });

  it("שתי הרצות במקביל הן ריצה אחת", async () => {
    const l = liveDb();
    store.content = seal(bytesOf(l.db), env);
    hits = 0;
    const p1 = drill.runDrill(l.db, l.file, { source: "github", env });
    const p2 = drill.runDrill(l.db, l.file, { source: "github", env });
    assert.equal(p1, p2, "אותו promise");
    const [a, b] = await Promise.all([p1, p2]);
    assert.equal(a, b);
    assert.equal(hits, 1, "הורדה אחת");
    assert.equal(drill.drillHistory(l.db).length, 1);
    // אחרי שהסתיימה, הרצה חדשה היא ריצה חדשה
    const c = await drill.runDrill(l.db, l.file, { source: "github", env });
    assert.notEqual(c, a);
    assert.equal(drill.drillHistory(l.db).length, 2);
    l.db.close();
  });

  it("הגיבוי שנשמר על ידי startPersist הוא בדיוק מה שהתרגיל קורא (מקצה לקצה)", async () => {
    const l = liveDb();
    const gh = { content: null };
    const fake = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (d) => chunks.push(d));
      req.on("end", () => {
        if (req.method === "GET") return gh.content ? res.writeHead(200).end(Buffer.from(gh.content, "base64")) : res.writeHead(404).end("{}");
        gh.content = JSON.parse(Buffer.concat(chunks).toString()).content;
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ content: { sha: "s2" } }));
      });
    });
    await new Promise((ok) => fake.listen(0, ok));
    const e2 = { DATA_REPO: "me/data", DATA_TOKEN: "tok", DATA_API_URL: `http://127.0.0.1:${fake.address().port}`, BACKUP_KEY: "b".repeat(40), JWT_SECRET: SECRET };
    assert.equal(await persist.startPersist(l.db, l.file, { env: e2, log: quiet, pollMs: 3_600_000 }).flush(), true);
    const r = await drill.runDrill(l.db, l.file, { source: "github", env: e2 });
    assert.equal(r.level, "ok", JSON.stringify(r.checks.filter((c) => c.level !== "ok")));
    assert.equal(r.meta.keySource, "BACKUP_KEY");
    assert.equal(r.counts.activities.backup, r.counts.activities.live);
    fake.close();
    l.db.close();
  });
});

describe("147.5 buildDataStatus: מצב הנתונים בעברית פשוטה", () => {
  const NOW = Date.parse("2026-12-04T10:00:00Z");
  const iso = (ms) => new Date(ms).toISOString();
  const okDrill = (over = {}) => fakeResult("ok", { at: iso(NOW - 2 * DAY), ...over });
  const good = (over = {}) => ({
    now: NOW,
    isProd: true,
    hasDisk: false,
    env: { BACKUP_KEY: "k".repeat(40) },
    startedAtMs: NOW - 3600_000,
    persist: { configured: true, lastGoodAt: NOW - 60_000, lastSavedAt: iso(NOW - 60_000), encrypted: true, keySource: "BACKUP_KEY", saves: 12, failStreak: 0, blocked: null, lastError: null },
    integrity: { ok: true, result: "ok", at: iso(NOW - 3600_000) },
    dbBytes: 4_000_000,
    schema: { version: SCHEMA_VERSION, expected: SCHEMA_VERSION },
    backups: { count: 0, newest: null },
    drill: okDrill(),
    history: [],
    ...over,
  });
  const run = (over) => dstatus.buildDataStatus(good(over));
  const ids = (s) => s.issues.map((i) => i.id);
  const p = (over) => ({ ...good().persist, ...over });

  it("הכול תקין: רמה ok, כותרת קצרה ואין בעיות", () => {
    const s = run();
    assert.equal(s.level, "ok");
    assert.equal(s.headline, "הנתונים מוגנים");
    assert.deepEqual(s.issues, []);
    assert.equal(s.storage.mode, "github");
    assert.equal(s.storage.encrypted, true);
    assert.equal(s.storage.keySource, "BACKUP_KEY");
    assert.equal(s.storage.saves, 12);
    assert.equal(s.live.dbBytes, 4_000_000);
    assert.equal(s.drill.everyDays, 7);
    assert.equal(s.drill.last.level, "ok");
    assert.equal(s.drill.nextDueAt, iso(NOW - 2 * DAY + 7 * DAY));
  });

  it("שמירה עצורה או תקועה היא כשל, עם מה לעשות", () => {
    const blocked = run({ persist: p({ blocked: "אין מפתח" }) });
    assert.equal(blocked.level, "fail");
    assert.equal(blocked.headline, "יש בעיה בהגנה על הנתונים");
    assert.equal(blocked.issues[0].id, "blocked");
    assert.match(blocked.issues[0].text, /אין מפתח/);
    assert.match(blocked.issues[0].action, /אל תמחקו כלום/);
    const stuck = run({ persist: p({ lastGoodAt: NOW - 20 * 60_000 }) });
    assert.equal(stuck.issues[0].id, "stuck");
    assert.equal(stuck.level, "fail");
    assert.match(stuck.issues[0].action, /DATA_TOKEN/);
    assert.deepEqual(ids(run({ persist: p({ lastGoodAt: NOW - 14 * 60_000 }) })), [], "14 דקות: עוד תקין");
    assert.ok(!ids(run({ persist: p({ lastGoodAt: null }), startedAtMs: NOW - 60_000 })).includes("stuck"), "שרת שהרגע עלה, עוד לא שמר: לא תקוע");
    assert.ok(ids(run({ persist: p({ lastGoodAt: null }), startedAtMs: NOW - 30 * 60_000 })).includes("stuck"));
  });

  it("שגיאת שמירה אחרונה מזהירה, והצפנה ומפתח מזהירים רק כשצריך", () => {
    const err = run({ persist: p({ lastError: "GitHub 502" }) });
    assert.deepEqual(ids(err), ["save-error"]);
    assert.equal(err.level, "warn");
    assert.match(err.issues[0].text, /GitHub 502/);
    assert.deepEqual(ids(run({ persist: p({ encrypted: false }) })), ["plain"]);
    assert.deepEqual(ids(run({ persist: p({ encrypted: null }) })), [], "עוד לא ידוע: לא מזהירים");
    assert.deepEqual(ids(run({ persist: p({ keySource: "JWT_SECRET" }), env: {} })), ["key"]);
    assert.deepEqual(ids(run({ persist: p({ keySource: "JWT_SECRET" }), env: { BACKUP_KEY: "k".repeat(40) } })), [], "יש BACKUP_KEY: מפתח נפרד");
  });

  it("בלי שמירה ב-GitHub: בייצור בלי דיסק זה כשל, עם דיסק בודקים את הגיבוי המקומי", () => {
    const base = { persist: { configured: false }, backups: { count: 0, newest: null } };
    const off = run({ ...base });
    assert.equal(off.level, "fail");
    assert.deepEqual(ids(off), ["no-offsite"]);
    assert.equal(off.storage.mode, "none");
    assert.match(off.issues[0].action, /DATA_REPO/);
    const disk = run({ ...base, hasDisk: true });
    assert.equal(disk.storage.mode, "disk");
    assert.deepEqual(ids(disk), ["no-local"]);
    assert.equal(disk.issues[0].level, "warn");
    const fresh = { count: 3, newest: { name: "scout-x.db", size: 1, createdAt: iso(NOW - DAY) } };
    assert.deepEqual(ids(run({ ...base, hasDisk: true, backups: fresh })), []);
    const old = { count: 3, newest: { name: "scout-x.db", size: 1, createdAt: iso(NOW - 4 * DAY) } };
    const oldS = run({ ...base, hasDisk: true, backups: old });
    assert.deepEqual(ids(oldS), ["local-old"]);
    assert.match(oldS.issues[0].text, /4 ימים/);
    const dev = run({ ...base, isProd: false });
    assert.deepEqual(ids(dev), ["no-local"]);
    assert.equal(dev.issues[0].level, "info", "בפיתוח זה רק הערה");
    assert.equal(dev.level, "ok", "הערה לא משנה את הרמה");
  });

  it("המסד החי: תקינות, גודל וגרסת סכמה", () => {
    const bad = run({ integrity: { ok: false, result: "page 7: malformed" } });
    assert.equal(bad.level, "fail");
    assert.match(bad.issues[0].text, /page 7/);
    assert.deepEqual(ids(run({ integrity: null })), [], "עוד לא נבדק");
    assert.deepEqual(ids(run({ dbBytes: 49 * 1048576 })), []);
    const big = run({ dbBytes: 60 * 1048576 });
    assert.deepEqual(ids(big), ["size"]);
    assert.match(big.issues[0].text, /60MB/);
    assert.deepEqual(ids(run({ dbBytes: null })), []);
    const sc = run({ schema: { version: SCHEMA_VERSION - 3, expected: SCHEMA_VERSION } });
    assert.deepEqual(ids(sc), ["schema"]);
    assert.equal(sc.level, "warn");
  });

  it("תרגיל השחזור: עוד לא רץ, נכשל, עבר עם הערה, ישן, או רץ על צילום", () => {
    const never = run({ drill: null });
    assert.deepEqual(ids(never), ["drill-never"]);
    assert.ok(never.issues[0].action.includes(`״${BUTTON_TEXT}״`), "ההנחיה מצטטת את שם הכפתור המדויק שבכרטיס");
    assert.equal(never.level, "warn");
    assert.equal(never.drill.nextDueAt, null);
    const failed = run({ drill: fakeResult("fail", { at: iso(NOW - 3600_000), detail: "קטוע" }) });
    assert.equal(failed.level, "fail");
    assert.equal(failed.issues[0].id, "drill-fail");
    assert.match(failed.issues[0].text, /תרגיל השחזור האחרון נכשל: בדיקת תקינות מלאה: קטוע/);
    assert.match(failed.issues[0].action, /הנתונים החיים לא נפגעו/);
    assert.equal(failed.drill.nextDueAt, iso(NOW - 3600_000 + DAY - 4 * 3600_000), "אחרי כשל ינסה שוב אחרי כמעט יום");
    const warned = run({ drill: fakeResult("warn", { at: iso(NOW - DAY), detail: "ישן" }) });
    assert.deepEqual(ids(warned), ["drill-warn"]);
    const stale = run({ drill: okDrill({ at: iso(NOW - 11 * DAY) }) });
    assert.deepEqual(ids(stale), ["drill-old"]);
    assert.match(stale.issues[0].text, /11 ימים/);
    assert.deepEqual(ids(run({ drill: okDrill({ at: iso(NOW - 10 * DAY) }) })), [], "10 ימים בדיוק: עוד בסדר");
    const snap = run({ drill: okDrill({ source: "snapshot" }) });
    assert.deepEqual(ids(snap), ["drill-snapshot"]);
  });

  it("מיון מהחמור לקל, וניסוח הכותרת", () => {
    const many = run({ persist: p({ encrypted: false, lastError: "x" }), dbBytes: 60 * 1048576, integrity: { ok: false, result: "bad" }, drill: null });
    const levels = many.issues.map((i) => i.level);
    assert.deepEqual(levels, [...levels].sort((a, b) => ({ fail: 0, warn: 1, info: 2 })[a] - ({ fail: 0, warn: 1, info: 2 })[b]));
    assert.equal(many.issues[0].level, "fail");
    assert.equal(many.headline, "יש בעיה בהגנה על הנתונים");
    assert.equal(run({ drill: null }).headline, "הנתונים מוגנים, אבל יש דבר אחד לטפל בהם");
    assert.equal(run({ drill: null, dbBytes: 60 * 1048576 }).headline, "הנתונים מוגנים, אבל יש 2 דברים לטפל בהם");
    for (const i of many.issues) {
      assert.ok(i.text && i.text.length > 10, i.id);
      assert.ok(["fail", "warn", "info"].includes(i.level));
      assert.equal(typeof i.action, "string");
    }
  });

  it("ההיסטוריה ועובדות האחסון עוברות כמו שהן", () => {
    const hist = [{ at: iso(NOW), ok: true, level: "ok", source: "github", ms: 10, bytes: 5, failed: [], counts: {} }];
    const s = run({ history: hist });
    assert.deepEqual(s.drill.history, hist);
    assert.equal(run({ persist: p({ saves: undefined, failStreak: undefined, lastSavedAt: undefined }) }).storage.saves, 0);
    assert.deepEqual(run({ backups: { count: 2, newest: { name: "n", size: 1, createdAt: iso(NOW) } } }).localBackup.count, 2);
  });

  it("dataStatusFor: אוסף מהמסד האמיתי (קובץ, גיבויים מקומיים, תרגיל אחרון)", async () => {
    const l = liveDb();
    const dir = path.join(WORK, "bk-status");
    const before = dstatus.dataStatusFor(l.db, l.file, { isProd: false, startedAtMs: Date.now(), env: {}, backupDir: dir });
    assert.ok(before.live.dbBytes > 100_000);
    assert.equal(before.live.schema.version, SCHEMA_VERSION);
    assert.equal(before.localBackup.count, 0);
    assert.equal(before.drill.last, null);
    assert.ok(before.issues.some((i) => i.id === "drill-never"));
    createBackup(l.db, dir);
    await drill.runDrill(l.db, l.file, { source: "local", backupDir: dir, env: {} });
    const after = dstatus.dataStatusFor(l.db, l.file, { isProd: false, startedAtMs: Date.now(), env: {}, backupDir: dir });
    assert.equal(after.localBackup.count, 1);
    assert.equal(after.drill.last.level, "ok");
    assert.equal(after.drill.history.length, 1);
    assert.equal(after.level, "ok", JSON.stringify(after.issues));
    assert.equal(dstatus.dataStatusFor(l.db, ":memory:", { env: {}, backupDir: dir }).live.dbBytes, null, "בזיכרון אין גודל קובץ");
    l.db.close();
  });
});

describe("147.6 ה-API של האדמין", () => {
  let e;
  let user;
  const saved = {};
  before(async () => {
    resetPersist();
    e = await startEnv();
    user = await e.reg("drill");
  });
  after(() => {
    e.close();
    resetPersist();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("GET /api/admin/data-status: רק לאדמין, בלי מטמון, עם מבנה מלא", async () => {
    assert.equal((await e.call("GET", "/api/admin/data-status")).status, 401);
    assert.equal((await e.call("GET", "/api/admin/data-status", user.token)).status, 401, "מדריך רגיל: כמו כל נתיבי האדמין (נדרשת התחברות אדמין)");
    const r = await e.call("GET", "/api/admin/data-status", e.adminTok);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") || "", /no-store/);
    const s = r.body;
    assert.ok(["ok", "warn", "fail"].includes(s.level));
    assert.equal(typeof s.headline, "string");
    assert.ok(Array.isArray(s.issues));
    for (const k of ["mode", "encrypted", "keySource", "lastGoodAt", "lastSavedAt", "saves", "failStreak", "blocked"]) assert.ok(k in s.storage, `storage.${k}`);
    for (const k of ["dbBytes", "integrity", "schema"]) assert.ok(k in s.live, `live.${k}`);
    assert.ok("count" in s.localBackup);
    assert.deepEqual(Object.keys(s.drill).sort(), ["everyDays", "history", "last", "nextDueAt"]);
    assert.equal(s.drill.last, null);
    assert.ok(s.issues.some((i) => i.id === "drill-never"), "עוד לא רץ תרגיל");
  });

  it("התשובה לא חושפת טוקנים או מפתחות", async () => {
    for (const k of ["DATA_TOKEN", "BACKUP_KEY"]) saved[k] = process.env[k];
    process.env.DATA_TOKEN = "ghp_secret_token_147_value";
    process.env.BACKUP_KEY = "backup-key-147-should-never-leak-xyz"; // secret-scan: allow (ערך מדומה, כדי לבדוק שהוא לא דולף)
    const r = await e.call("GET", "/api/admin/data-status", e.adminTok);
    assert.ok(!r.raw.includes("ghp_secret_token_147_value"));
    assert.ok(!r.raw.includes("backup-key-147-should-never-leak-xyz"));
    delete process.env.DATA_TOKEN;
    delete process.env.BACKUP_KEY;
    for (const k of ["DATA_TOKEN", "BACKUP_KEY"]) {
      if (saved[k] !== undefined) process.env[k] = saved[k];
    }
  });

  it("POST drill: אדמין בלבד, ובקשה לא תקינה נדחית", async () => {
    assert.equal((await e.call("POST", "/api/admin/data-status/drill", null, {})).status, 401);
    assert.equal((await e.call("POST", "/api/admin/data-status/drill", user.token, {})).status, 401);
    assert.equal((await e.call("POST", "/api/admin/data-status/drill", e.adminTok, { source: "bogus" })).status, 400);
    const gh = await e.call("POST", "/api/admin/data-status/drill", e.adminTok, { source: "github" });
    assert.equal(gh.status, 400);
    assert.equal(gh.body.error.code, "NOT_CONFIGURED");
  });

  it("POST drill בלי גיבוי לבדוק מחזיר תוצאה שנכשלה (200), שנרשמת בהיסטוריה וביומן", async () => {
    const r = await e.call("POST", "/api/admin/data-status/drill", e.adminTok, { source: "snapshot" });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.result.level, "fail", "מסד בזיכרון אין מה לצלם");
    assert.equal(r.body.result.checks[0].id, "download");
    assert.equal(r.body.status.drill.last.at, r.body.result.at);
    assert.equal(r.body.status.level, "fail");
    assert.ok(r.body.status.issues.some((i) => i.id === "drill-fail"));
    const row = e.db.prepare("SELECT details FROM audit_log WHERE action = 'drill.run' ORDER BY id DESC LIMIT 1").get();
    assert.match(row.details, /"level":"fail"/);
  });

  it("POST drill על גיבוי מקומי: עובר, ונכנס לכרטיס", async () => {
    const mk = await e.call("POST", "/api/admin/backups", e.adminTok, {});
    assert.equal(mk.status, 201);
    const r = await e.call("POST", "/api/admin/data-status/drill", e.adminTok, { source: "local" });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.result.level, "ok", JSON.stringify(r.body.result.checks.filter((c) => c.level !== "ok")));
    assert.equal(r.body.result.source, "local");
    assert.equal(r.body.status.drill.last.source, "local");
    assert.ok(r.body.status.drill.history.length >= 2);
    assert.ok(r.body.status.drill.history.some((h) => h.level === "ok"));
    assert.ok(!r.body.status.issues.some((i) => i.id === "drill-never"));
    const again = await e.call("GET", "/api/admin/data-status", e.adminTok);
    assert.equal(again.body.drill.last.at, r.body.result.at);
    assert.equal(again.body.localBackup.count >= 1, true);
    assert.equal((await e.call("POST", "/api/admin/data-status/drill", e.adminTok)).status, 200, "גוף ריק: auto");
  });

  it("POST /api/admin/persist/verify: תואם לאחור (ok ו-error) ועכשיו גם עם הבדיקות", async () => {
    assert.equal((await e.call("POST", "/api/admin/persist/verify", e.adminTok, {})).status, 400, "GitHub לא מוגדר");
    // שרת GitHub מדומה, והגדרות בסביבה של התהליך (הנתיב קורא אותן משם)
    for (const k of ["DATA_REPO", "DATA_TOKEN", "DATA_API_URL", "JWT_SECRET", "BACKUP_KEY"]) saved[k] = process.env[k];
    const store = { content: null };
    const fake = http.createServer((req, res) => (store.content ? res.writeHead(200).end(Buffer.from(store.content, "base64")) : res.writeHead(404).end("{}")));
    await new Promise((ok) => fake.listen(0, ok));
    Object.assign(process.env, { DATA_REPO: "me/data", DATA_TOKEN: "tok", DATA_API_URL: `http://127.0.0.1:${fake.address().port}`, JWT_SECRET: "j".repeat(40) });
    delete process.env.BACKUP_KEY;
    persist.persistState.configured = true;
    try {
      const none = await e.call("POST", "/api/admin/persist/verify", e.adminTok, {});
      assert.equal(none.status, 200);
      assert.equal(none.body.ok, false);
      assert.match(none.body.error, /אין עדיין גיבוי/);
      assert.equal(none.body.level, "fail");
      const bytes = bytesOf(e.db);
      store.content = persist.sealBackup(zlib.gzipSync(bytes), process.env).buf.toString("base64");
      const ok = await e.call("POST", "/api/admin/persist/verify", e.adminTok, {});
      assert.equal(ok.body.ok, true, ok.raw);
      assert.equal(ok.body.error, null);
      assert.equal(ok.body.level, "ok");
      assert.ok(Array.isArray(ok.body.checks) && ok.body.checks.length >= 9);
      assert.equal(typeof ok.body.ms, "number");
      assert.equal(persist.persistState.verifyOk, true);
      const st = await e.call("GET", "/api/admin/data-status", e.adminTok);
      assert.equal(st.body.drill.last.source, "github");
      assert.equal(st.body.storage.mode, "github");
      assert.equal(st.body.storage.keySource, null, "עוד לא נשמר צילום בהרצה הזו");
    } finally {
      fake.close();
    }
  });
});

describe("147.7 חיווט: מתזמן, נתיבים, מסך הניהול ותיעוד", () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

  it("מצב הנתונים ותרגיל השחזור לאדמין הראשי בלבד, כמו הגיבויים, והממשק מתאים לשרת", () => {
    for (const staff of STAFF_KEYS) {
      for (const [method, p] of [["GET", "/api/admin/data-status"], ["POST", "/api/admin/data-status/drill"], ["GET", "/api/admin/backups"]]) {
        assert.equal(staffMayDo(staff, method, p), staff === "SUPER", `${staff} ${method} ${p}`);
        assert.equal(canSee(staff, "backups"), staffMayDo(staff, method, p), `ממשק מול שרת: ${staff} ${p}`);
      }
    }
    assert.equal(staffMayDo(null, "GET", "/api/admin/data-status"), true, "בלי תפקיד מוגדר: אדמין ראשי");
  });

  it("המתזמן של התפעול מריץ את התרגיל השבועי במקום בדיקת ה-GitHub הקלה, ולא כשהשמירה עצורה", () => {
    const ops = read("backend/src/ops.js");
    assert.match(ops, /import \{ drillIfDue, hydrateVerifyState \} from "\.\/drill147\.js"/);
    assert.match(ops, /hydrateVerifyState\(db\)/);
    assert.match(ops, /!persistState\.blocked && process\.uptime\(\) > 180\) await drillIfDue\(db, dbFile, \{ mailer \}\)\.catch\(\(\) => \{\}\)/);
    assert.ok(!/verifyRemoteBackup/.test(ops), "הבדיקה הקלה הוחלפה");
  });

  it("הנתיבים רשומים ב-app.js אחרי נתיבי המערכת, ו-persist/verify משתמש במנוע החדש", () => {
    const app = read("backend/src/app.js");
    assert.match(app, /registerDrillRoutes\(app, \{ db, dbFile, config, requireAdmin, limiter, audit, fail \}\)/);
    assert.ok(app.indexOf("registerSystemRoutes(app") < app.indexOf("registerDrillRoutes(app"));
    const sys = read("backend/src/routes-system.js");
    assert.match(sys, /runDrill\(db, dbFile, \{ source: "github" \}\)/);
    assert.ok(!/verifyRemoteBackup\(/.test(sys));
  });

  it("verifyRemoteBackup הישן נשאר (בדיקות שלב 64 תלויות בו) ו-fetchRemoteBackup חדש", () => {
    assert.equal(typeof persist.verifyRemoteBackup, "function");
    assert.equal(typeof persist.fetchRemoteBackup, "function");
  });
});

describe("147.8 הניסוח של הכרטיס (frontend/src/lib/data-status147.ts) והרכיב", () => {
  const NOW = Date.parse("2026-12-04T10:00:00Z");
  const ago = (ms) => dsx.agoHe(NOW - ms, NOW);
  const inn = (ms) => dsx.inHe(NOW + ms, NOW);
  const MIN = 60_000;
  const HOUR = 3_600_000;
  const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

  it("agoHe: ניסוח עברי תקין, כולל זוגי (שתי דקות, שעתיים, יומיים) ותאריך לא תקין", () => {
    assert.equal(ago(20_000), "ממש עכשיו");
    assert.equal(ago(-5 * MIN), "ממש עכשיו", "שעון לא מסונכרן: לא כותבים זמן שלילי");
    assert.equal(ago(MIN), "לפני דקה");
    assert.equal(ago(2 * MIN), "לפני שתי דקות");
    assert.equal(ago(45 * MIN), "לפני 45 דקות");
    assert.equal(ago(HOUR), "לפני שעה");
    assert.equal(ago(2 * HOUR), "לפני שעתיים");
    assert.equal(ago(5 * HOUR), "לפני 5 שעות");
    assert.equal(ago(24 * HOUR), "לפני יום");
    assert.equal(ago(48 * HOUR), "לפני יומיים");
    assert.equal(ago(10 * 24 * HOUR), "לפני 10 ימים");
    assert.equal(dsx.agoHe(null, NOW), "עדיין לא");
    assert.equal(dsx.agoHe(undefined, NOW), "עדיין לא");
    assert.equal(dsx.agoHe("לא תאריך", NOW), "עדיין לא");
    assert.equal(dsx.agoHe(new Date(NOW - 3 * HOUR).toISOString(), NOW), "לפני 3 שעות", "מקבל גם מחרוזת ISO");
  });

  it("inHe: זמן עתידי, ו'עכשיו' כשכבר עבר", () => {
    assert.equal(inn(-1), "עכשיו");
    assert.equal(inn(0), "עכשיו");
    assert.equal(inn(30_000), "בעוד דקה");
    assert.equal(inn(5 * MIN), "בעוד 5 דקות");
    assert.equal(inn(61 * MIN), "בעוד שעה");
    assert.equal(inn(90 * MIN), "בעוד שעתיים");
    assert.equal(inn(3 * HOUR), "בעוד 3 שעות");
    assert.equal(inn(24 * HOUR), "בעוד יום");
    assert.equal(inn(48 * HOUR), "בעוד יומיים");
    assert.equal(inn(5 * 24 * HOUR), "בעוד 5 ימים");
    assert.equal(dsx.inHe(null, NOW), "עכשיו");
  });

  it("גודל, משך ומספרים", () => {
    assert.equal(dsx.bytesHe(null), "—");
    assert.equal(dsx.bytesHe(512_000), "500 KB");
    assert.equal(dsx.bytesHe(4_194_304), "4.0 MB");
    assert.equal(dsx.msHe(28), "פחות משנייה");
    assert.equal(dsx.msHe(1500), "1.5 שניות");
    assert.equal(dsx.countHe(null), "—");
    assert.equal(dsx.countHe(231), "231");
  });

  const storage = (o = {}) => ({ mode: "github", encrypted: true, keySource: "BACKUP_KEY", lastGoodAt: NOW - 3 * MIN, lastSavedAt: null, saves: 4, failStreak: 0, blocked: null, ...o });
  it("storageLine: GitHub (מוצפן או לא), עצור, דיסק, ובלי שמירה חיצונית", () => {
    assert.equal(dsx.storageLine(storage(), NOW), "ב-GitHub (מוצפן). שמירה תקינה אחרונה: לפני 3 דקות");
    assert.match(dsx.storageLine(storage({ encrypted: false }), NOW), /^ב-GitHub \(לא מוצפן\)/);
    assert.equal(dsx.storageLine(storage({ encrypted: null }), NOW), "ב-GitHub. שמירה תקינה אחרונה: לפני 3 דקות");
    assert.match(dsx.storageLine(storage({ lastGoodAt: null }), NOW), /עוד לא נשמר מאז שהשרת עלה/);
    assert.match(dsx.storageLine(storage({ blocked: "x" }), NOW), /עצורה/);
    assert.equal(dsx.storageLine(storage({ mode: "disk" }), NOW), "על דיסק קבוע בשרת, בלי עותק חיצוני ב-GitHub");
    assert.equal(dsx.storageLine(storage({ mode: "none" }), NOW), "רק בקובץ המסד של השרת, בלי שמירה חיצונית");
  });

  const okR = () => ({ at: new Date(NOW - 2 * 24 * HOUR).toISOString(), ok: true, level: "ok", source: "github", bytes: 2_000_000, ms: 40, counts: {}, schema: null, newestAt: null, checks: Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, label: `בדיקה ${i}`, level: "ok", ok: true, detail: "" })) });
  const status = (o = {}) => ({ level: "ok", headline: "הנתונים מוגנים", issues: [], storage: storage(), live: { dbBytes: 4_194_304, integrity: { ok: true, result: "ok", at: new Date(NOW - HOUR).toISOString() }, schema: { version: 66, expected: 66 } }, localBackup: { count: 0, newest: null }, drill: { last: okR(), history: [], everyDays: 7, nextDueAt: new Date(NOW + 5 * 24 * HOUR).toISOString() }, ...o });
  it("drillLine, nextDrillText ו-summaryLine", () => {
    assert.equal(dsx.drillLine(null, NOW), "עוד לא רץ");
    assert.equal(dsx.drillLine(okR(), NOW), "עבר לפני יומיים · הגיבוי ב-GitHub · פחות משנייה");
    assert.match(dsx.drillLine({ ...okR(), level: "fail", ok: false, source: "snapshot", ms: 2500 }, NOW), /^נכשל לפני יומיים · צילום טרי של המסד החי · 2\.5 שניות$/);
    assert.match(dsx.drillLine({ ...okR(), level: "warn" }, NOW), /^עבר עם הערה/);
    const d = status();
    assert.equal(dsx.nextDrillText(d.drill, NOW), "התרגיל ירוץ לבד פעם בשבוע. הבא בתור בעוד 5 ימים.");
    assert.match(dsx.nextDrillText({ ...d.drill, nextDueAt: new Date(NOW - 1000).toISOString() }, NOW), /הגיע הזמן לתרגיל הבא/);
    assert.match(dsx.nextDrillText({ ...d.drill, last: null, nextDueAt: null }, NOW), /^אפשר להריץ את הראשון עכשיו\. אחר כך התרגיל ירוץ לבד פעם בשבוע\.$/);
    assert.match(dsx.nextDrillText({ ...d.drill, everyDays: 3 }, NOW), /כל 3 ימים/);
    const failedAt = new Date(NOW - 3 * HOUR).toISOString();
    const afterFail = { ...d.drill, last: { ...okR(), ok: false, level: "fail", at: failedAt }, nextDueAt: new Date(NOW + 17 * HOUR).toISOString() };
    assert.equal(dsx.nextDrillText(afterFail, NOW), "אחרי כישלון התרגיל ינסה שוב לבד בעוד 17 שעות.", "אחרי כישלון לא מבטיחים 'פעם בשבוע'");
    assert.ok(!/פעם בשבוע/.test(dsx.nextDrillText(afterFail, NOW)));
    assert.match(dsx.nextDrillText({ ...afterFail, nextDueAt: new Date(NOW - 1000).toISOString() }, NOW), /הגיע הזמן לתרגיל הבא/, "ואם הגיע הזמן, זה מה שנאמר");
    assert.equal(dsx.summaryLine(d, NOW), "שמירה אחרונה ל-GitHub לפני 3 דקות. תרגיל השחזור האחרון עבר לפני יומיים.");
    assert.equal(dsx.summaryLine(status({ drill: { ...d.drill, last: null } }), NOW), "שמירה אחרונה ל-GitHub לפני 3 דקות. תרגיל השחזור עוד לא רץ.");
    assert.equal(dsx.summaryLine(status({ storage: storage({ mode: "disk" }) }), NOW), "הנתונים על דיסק קבוע בשרת. תרגיל השחזור האחרון עבר לפני יומיים.");
    assert.match(dsx.summaryLine(status({ storage: storage({ mode: "none" }) }), NOW), /^אין שמירה מחוץ לשרת\. /);
    assert.match(dsx.summaryLine(status({ storage: storage({ blocked: "x" }) }), NOW), /^השמירה ל-GitHub עצורה\./);
    assert.ok(!/\.\./.test(dsx.summaryLine(d, NOW)), "בלי כפל נקודות");
  });

  it("integrityLine ו-localLine", () => {
    assert.equal(dsx.integrityLine(status().live, NOW), "4.0 MB. המסד החי תקין (נבדק לפני שעה)");
    assert.equal(dsx.integrityLine({ dbBytes: 1024, integrity: null, schema: null }, NOW), "1 KB. בדיקת התקינות של המסד החי עוד לא רצה");
    assert.match(dsx.integrityLine({ dbBytes: null, integrity: { ok: false, result: "page 3 bad", at: "x" }, schema: null }, NOW), /^—\. המסד החי לא עבר בדיקת תקינות: page 3 bad$/);
    assert.equal(dsx.localLine({ count: 0, newest: null }, NOW), "אין גיבוי מקומי");
    assert.equal(dsx.localLine({ count: 1, newest: { name: "n", size: 2_097_152, createdAt: new Date(NOW - 5 * HOUR).toISOString() } }, NOW), "גיבוי אחד, האחרון לפני 5 שעות (2.0 MB)");
    assert.match(dsx.localLine({ count: 3, newest: { name: "n", size: 1024, createdAt: new Date(NOW - 30 * MIN).toISOString() } }, NOW), /^3 גיבויים, האחרון לפני 30 דקות/);
  });

  it("firstProblem בצד הלקוח זהה לזה של השרת, על תוצאות אמיתיות ומלאכותיות", async () => {
    const l = liveDb();
    const cases = [null, fakeResult("ok"), fakeResult("fail", { detail: "קטוע" }), fakeResult("warn", { detail: "ישן" }), fakeResult("fail", { detail: "" })];
    cases.push(await drill.restoreDrill(variant(l.db, (d) => d.exec("UPDATE users SET role = 'USER'")), { live: l.db }));
    cases.push(await drill.restoreDrill(variant(l.db, (d) => d.exec("PRAGMA user_version = 99")), { live: l.db }));
    cases.push(await drill.restoreDrill(bytesOf(l.db), { live: l.db }));
    for (const r of cases) assert.equal(dsx.firstProblem(r), drill.firstProblem(r), JSON.stringify(r?.checks?.map((c) => c.id)));
    l.db.close();
  });

  it("resultMessage: עבר, עבר עם הערה, ונכשל (רק כשל מוקרא כהתראה)", async () => {
    const ok = dsx.resultMessage(okR());
    assert.deepEqual(ok, { ok: true, text: "התרגיל עבר: כל 10 הבדיקות תקינות (פחות משנייה). אפשר לשחזר מהגיבוי." });
    const warn = dsx.resultMessage(fakeResult("warn", { detail: "ישן" }));
    assert.equal(warn.ok, true);
    assert.equal(warn.text, "התרגיל עבר עם הערה: בדיקת תקינות מלאה: ישן");
    const fail = dsx.resultMessage(fakeResult("fail", { detail: "קטוע" }));
    assert.equal(fail.ok, false);
    assert.equal(fail.text, "התרגיל מצא בעיה: בדיקת תקינות מלאה: קטוע");
    const l = liveDb();
    const real = dsx.resultMessage(await drill.restoreDrill(bytesOf(l.db), { live: l.db }));
    assert.equal(real.ok, true);
    assert.match(real.text, /^התרגיל עבר: כל 10 הבדיקות תקינות/);
    l.db.close();
  });

  it("failedText: שמות בעברית ומזהה לא מוכר נשאר כמו שהוא", () => {
    assert.equal(dsx.failedText(["integrity", "counts"]), "בדיקת תקינות מלאה, השוואה למסד החי");
    assert.equal(dsx.failedText(["mystery"]), "mystery");
    assert.equal(dsx.failedText([]), "");
  });

  it("התוויות בלקוח מכסות כל מה שהשרת יכול לשלוח", () => {
    assert.deepEqual(dsx.COUNT_LABEL, Object.fromEntries(drill.CORE_TABLES), "שמות הטבלאות זהים ל-CORE_TABLES");
    const src = read("backend/src/drill147.js");
    const ids = new Set([...src.matchAll(/\badd\("(\w+)",/g)].map((m) => m[1]));
    for (const id of ["file", "integrity", "tables", "admin", "library", "content", "counts", "fresh", "schema", "boot"]) assert.ok(ids.has(id), `השרת עדיין שולח ${id}`);
    const all = new Set([...ids, "download", "read"]); // download נבנה ישירות ב-runDrill כשההשגה נכשלת
    for (const id of all) assert.ok(dsx.CHECK_LABEL[id], `חסר שם בעברית לבדיקה ${id}`);
    assert.deepEqual(dsx.CHECK_LABEL, drill.CHECK_LABELS, "הלקוח והשרת קוראים לכל בדיקה באותו שם");
    assert.deepEqual(Object.keys(drill.CHECK_LABELS).sort(), [...all].sort(), "אין שם לבדיקה שהשרת לא שולח, ולא להפך");
    for (const s of drill.DRILL_SOURCES.filter((x) => x !== "auto")) assert.ok(dsx.SOURCE_LABEL[s], `חסר שם למקור ${s}`);
    for (const lv of ["ok", "warn", "fail"]) assert.ok(dsx.DRILL_WORD[lv] && dsx.CHECK_WORD[lv] && dsx.LEVEL_WORD[lv] && dsx.LEVEL_GLYPH[lv]);
    assert.ok(dsx.LEVEL_WORD.info && dsx.LEVEL_GLYPH.info);
    // הסדר של הרמות בכל אחת מהטבלאות שונה בין מילים לאייקונים: אסור שתי רמות ישתפו אייקון
    assert.equal(new Set(["ok", "warn", "fail", "info"].map((k) => dsx.LEVEL_GLYPH[k])).size, 4);
  });

  it("הרכיב: קורא את שני הנתיבים, מקריא תוצאה, והמצב לא נשען על צבע בלבד", () => {
    const c = read("frontend/src/components/h147/DataStatus.tsx");
    assert.match(c, /^"use client";/);
    assert.match(c, /export function AdminDataStatus\(/);
    assert.ok(c.includes(BUTTON_TEXT), "הכפתור נקרא כך");
    assert.match(c, /<summary>פירוט התרגיל האחרון<\/summary>/, "כותרת הפירוט קצרה, והמקור והזמן בשורה נפרדת");
    assert.match(c, /"\/api\/admin\/data-status"/);
    assert.match(c, /"\/api\/admin\/data-status\/drill", \{ method: "POST", token, body: \{ source: pick \}/);
    assert.match(c, /role=\{msg && !msg\.ok \? "alert" : "status"\}/, "כשל מוקרא כהתראה והצלחה כהודעת מצב");
    assert.match(c, /aria-busy=\{busy\}/);
    assert.match(c, /disabled=\{busy\}/, "אי אפשר ללחוץ פעמיים");
    assert.equal((c.match(/className="h147-glyph"\s+aria-hidden="true"/g) ?? []).length, 2, "האייקון נסתר מקורא מסך, והמילה באה לידו");
    assert.match(c, /<span className="sr-only">\{LEVEL_WORD\[i\.level\]\}: <\/span>/);
    assert.match(c, /<caption className="sr-only">/);
    assert.match(c, /<details className="h147-details">/);
    assert.match(c, /<dl className="h147-facts">/);
    assert.ok(!/dangerouslySetInnerHTML/.test(c));
    assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(c), "צבעים רק ב-CSS");
  });

  it("הכרטיס מחובר למסך הניהול רק לאדמין הראשי, ממש לפני 'מצב המערכת וגיבוי'", () => {
    const panel = read("frontend/src/components/AdminPanel.tsx");
    assert.match(panel, /import \{ AdminDataStatus \} from "\.\/h147\/DataStatus";/);
    assert.match(panel, /\{canSee\(staff, "backups"\) && <AdminDataStatus \/>\}\s+<AdminSystem \/>/);
    assert.equal((panel.match(/<AdminDataStatus \/>/g) ?? []).length, 1);
  });

  it("העיצוב: מצב ניגודיות גבוהה, צבעים מאולצים, ואין שימוש בצבע כמידע יחיד", () => {
    const css = read("frontend/src/app/globals.css");
    for (const sel of [".h147-banner", ".h147-glyph", ".h147-issue", ".h147-facts", ".h147-msg", ".h147-details"]) assert.ok(css.includes(sel), sel);
    assert.match(css, /html\.hc \.h147-banner, html\.hc \.h147-issue \{ background: #000; \}/);
    assert.match(css, /@media \(forced-colors: active\) \{\s+\.h147-banner,/);
    assert.match(css, /\.h147-msg\[role="alert"\]:not\(:empty\)/);
    assert.match(css, /@media \(max-width: 40rem\) \{\s+\.h147-facts \{ grid-template-columns: 1fr;/, "בנייד השורות בטור אחד");
  });
});
