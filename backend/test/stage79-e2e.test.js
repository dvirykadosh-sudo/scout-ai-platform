// שלב 79: בדיקות מקצה לקצה של "וואטסאפ והורים", מול גשר מדומה (בלי וואטסאפ אמיתי).
// הגשר המדומה עושה בדיוק מה שהגשר האמיתי עושה מול האתר: מדווח פעימה, שואב משימה, מדווח הצלחה או כישלון ושולח הודעות נכנסות.
// לא נבדק כאן: חיבור אמיתי לוואטסאפ ווב. זה נבדק רק ביד, על המחשב של דביר.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";
process.env.SIGNUP_CODE = "shevet-code";
process.env.PUBLIC_URL = "https://maoz.test";
process.env.BACKUP_DIR = path.join(os.tmpdir(), "scout-wa79-backups-" + process.pid);

const { createApp } = await import("../src/app.js");
const { openDb } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");
const { ensureAdmin } = await import("../src/auth.js");
const { createMailer } = await import("../src/email.js");
const { ilParts } = await import("../src/wa/il-time.js");
const repo = await import("../src/wa/repo.js");
const { resetStatus } = await import("../src/wa/status.js");
const { autoWeeklyDraft } = await import("../src/wa/scheduler.js");
const { loadSettings } = await import("../src/wa/settings.js");
const { bridgeAlert, bridgeWatchTick, resetBridgeWatch } = await import("../src/wa/parents79.js");
const { PARENT_LIBRARY } = await import("../src/wa/library79.js");
const { DEFAULT_TEMPLATES } = await import("../src/wa/defaults.js");
const { createPhonebook } = await import("../../wa-bridge/src/phonebook.js");
const { checkJob } = await import("../../wa-bridge/src/loops/outbound.js");

const HOUR = 3_600_000;
const ALIAS = "local:k3m9x2ab7q";
const REAL_PHONE = "972505551234@c.us"; // המספר האמיתי של ההורה המקומי: נמצא רק בספר הטלפונים של הגשר
const BASE_SETTINGS = { quietFrom: "00:00", quietTo: "00:00", pauseShabbat: false, warmup: false, perContactCooldownSec: 0, minGapSec: 3, maxGapSec: 3, maxPerMinute: 10, maxPerHour: 200, maxPerDay: 1000, breakerFails: 20, urgentPerDay: 10 };

describe("שלב 79: וואטסאפ והורים מקצה לקצה מול גשר מדומה", () => {
  let server, base, db, mailer, adminTok, userTok, bridgeTok;
  let pA, pB, pC, pD; // הורים: שלושה עם מספר, אחד מקומי

  const call = async (method, p, tok, body, headers = {}) => {
    const r = await fetch(base + p, { method, redirect: "manual", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const ct = r.headers.get("content-type") || "";
    return { status: r.status, body: ct.includes("json") ? await r.json() : await r.text(), headers: r.headers };
  };
  const adm = (m, p, b) => call(m, p, adminTok, b);
  const br = (m, p, b, tok = bridgeTok) => call(m, p, null, b, { "x-maoz-bridge": tok ?? "" });
  const A = "/api/admin/wa";

  // ───── הגשר המדומה ─────
  const connect = (localBook = 1) => br("POST", "/api/wa/bridge/heartbeat", { state: "connected", account: { hint: "4567", name: "שבט" }, version: "1.0.0", localBook });
  const open = () => db.prepare("DELETE FROM wa_settings WHERE key IN ('next_allowed_at','breaker_until','fails')").run();
  const age = () => { const old = new Date(Date.now() - 2 * HOUR).toISOString(); db.prepare("UPDATE wa_jobs SET sent_at = ? WHERE status = 'sent' AND sent_at > ?").run(old, old); };
  const pull = async () => { open(); age(); await connect(); return (await br("GET", "/api/wa/bridge/next")).body; };
  const done = (job) => br("POST", "/api/wa/bridge/result", { jobId: job.id, ok: true });
  const failJob = (job, error = "timeout", permanent = false) => br("POST", "/api/wa/bridge/result", { jobId: job.id, ok: false, error, permanent });
  /** הגשר שולח את כל מה שמותר עכשיו, ומחזיר מה שנשלח. */
  const drain = async (max = 60) => {
    const out = [];
    for (let i = 0; i < max; i++) {
      const n = await pull();
      if (!n.job) break;
      await done(n.job);
      out.push(n.job);
    }
    return out;
  };
  const inbound = (id, from, text) => br("POST", "/api/wa/bridge/inbound", { id, from, text });
  const clearQueue = () => db.prepare("UPDATE wa_jobs SET status = 'cancelled', dedupe_key = NULL WHERE status IN ('queued','leased')").run();
  const settings = (patch) => adm("PUT", `${A}/settings`, { ...BASE_SETTINGS, ...patch });
  const send = (contactId, text, extra = {}) => adm("POST", `${A}/jobs/send`, { contactId, text, ...extra });
  const bcast = (contactIds, template, extra = {}) => adm("POST", `${A}/jobs/broadcast`, { contactIds, template, ...extra });
  const mk = async (over) => (await adm("POST", `${A}/contacts`, { audience: "parents", ...over })).body;

  before(async () => {
    db = openDb(":memory:");
    seedIfEmpty(db);
    ensureAdmin(db);
    mailer = createMailer(db, { host: "", adminEmail: "" });
    server = createApp({ db, mailer, serveStatic: false }).listen(0);
    base = `http://localhost:${server.address().port}`;
    adminTok = (await call("POST", "/api/auth/login", null, { username: "admin", password: "admin123" })).body.token;
    userTok = (await call("POST", "/api/auth/register", null, { username: "wauser79", password: "Passw0rd!xyz", displayName: "מדריכה", signupCode: "shevet-code" })).body.token;
    resetStatus();
    resetBridgeWatch();
    bridgeTok = (await adm("POST", `${A}/bridges`, { name: "המחשב של דביר" })).body.token;
    await settings({});
    await connect();
    pA = await mk({ name: "הורה א", phone: "052-1234567" });
    pB = await mk({ name: "הורה ב", phone: "050-1112222" });
    pC = await mk({ name: "הורה ג", phone: "050-2223333" });
    pD = await mk({ name: "הורה מקומי", localId: ALIAS });
  });
  after(() => server.close());

  // ───────────────────────────── הרשאות ─────────────────────────────
  it("הרשאות: כל נתיבי האדמין החדשים חסומים לאורח ולמשתמש, והנתיבים הציבוריים פתוחים בלי מידע", async () => {
    const gets = ["library79", "drafts79", "rsvp79/x", "stats79", "antiban79", "stuck79", "links79", "emails79", "newsletter79/candidates"];
    const posts = ["library79/install", "drafts79/weekly", "dryrun79", "stuck79/retry-failed", "links79", "emails79", "newsletter79/preview", "newsletter79/send", "rsvp79/x/remind"];
    for (const g of gets) {
      assert.equal((await call("GET", `${A}/${g}`)).status, 401, `GET ${g} אורח`);
      assert.ok([401, 403].includes((await call("GET", `${A}/${g}`, userTok)).status), `GET ${g} משתמש`);
    }
    for (const p of posts) {
      assert.equal((await call("POST", `${A}/${p}`, null, {})).status, 401, `POST ${p} אורח`);
      assert.ok([401, 403].includes((await call("POST", `${A}/${p}`, userTok, {})).status), `POST ${p} משתמש`);
    }
    db.prepare("UPDATE users SET staff_role = 'CONTENT' WHERE username = 'admin'").run();
    const content = await adm("GET", `${A}/library79`);
    db.prepare("UPDATE users SET staff_role = NULL WHERE username = 'admin'").run();
    assert.equal(content.status, 403, "מנהל תוכן לא מגיע לוואטסאפ");
    assert.equal((await adm("GET", `${A}/library79`)).status, 200);
    // ציבורי: אין 401, והתשובה לא מגלה אם הקוד קיים
    assert.equal((await call("GET", "/l/zzzzzzz")).status, 404);
    assert.equal((await call("GET", `/api/wa/unsub/${"0".repeat(32)}`)).status, 404);
  });

  // ───────────────────────────── ספריית תבניות ─────────────────────────────
  it("ספרייה: התקנה לפי שפה, בלי כפילות, ושדה לא מוכר נדחה", async () => {
    const list = (await adm("GET", `${A}/library79`)).body;
    assert.equal(list.items.length, PARENT_LIBRARY.length);
    assert.equal(list.items.length, 28);
    assert.ok(list.items.every((i) => i.installed === false));
    assert.match(list.note, /ביד/);
    const ar = await adm("POST", `${A}/library79/install`, { lang: "ar" });
    assert.deepEqual(ar.body, { added: 7, skipped: 0 });
    assert.deepEqual((await adm("POST", `${A}/library79/install`, { lang: "ar" })).body, { added: 0, skipped: 7 });
    const rest = await adm("POST", `${A}/library79/install`, {});
    assert.deepEqual(rest.body, { added: 21, skipped: 7 });
    assert.ok((await adm("GET", `${A}/library79`)).body.items.every((i) => i.installed));
    assert.equal((await adm("GET", `${A}/templates`)).body.templates.length, 28 + DEFAULT_TEMPLATES.length, "גם תבניות ברירת המחדל נשמרות כשמתקינים את הספרייה ראשונה");
    assert.equal((await adm("POST", `${A}/library79/install`, { ids: ["nope"] })).status, 400);
    assert.equal((await adm("POST", `${A}/library79/install`, { lang: "fr" })).status, 400);
    assert.equal((await adm("POST", `${A}/library79/install`, { lang: "he", extra: 1 })).status, 400);
  });

  // ───────────────────────────── מספרים מקומיים ─────────────────────────────
  it("איש קשר מקומי: באתר רק כינוי, והגשר מתרגם אותו למספר אמיתי ברגע השליחה", async () => {
    assert.equal(pD.waId, ALIAS);
    assert.equal((await adm("POST", `${A}/contacts`, { name: "כפול", localId: ALIAS })).status, 409);
    assert.equal((await adm("POST", `${A}/contacts`, { name: "רע", localId: "local:UPPER" })).status, 400);
    const dump = JSON.stringify(["wa_contacts", "wa_jobs", "wa_log", "audit_log", "wa_inbox"].map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
    assert.ok(!dump.includes("505551234"), "המספר האמיתי לא נשמר בשום טבלה באתר");

    clearQueue();
    const s = await send(pD.id, "בדיקת מספר מקומי");
    assert.equal(s.status, 201);
    const n = await pull();
    assert.equal(n.job.to, ALIAS, "האתר מוסר לגשר כינוי בלבד");

    // הגשר האמיתי (הקוד עצמו, לא חיקוי): בלי רשומה בספר השליחה נכשלת סופית, ועם רשומה היא מתורגמת
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wa79-book-"));
    const file = path.join(dir, "phonebook.json");
    const empty = createPhonebook(file);
    assert.equal(empty.size(), 0);
    assert.equal(checkJob(n.job, empty), "המספר המקומי לא נמצא בספר הטלפונים של הגשר (phonebook.json)");
    fs.writeFileSync(file, JSON.stringify({ version: 1, entries: { [ALIAS]: REAL_PHONE } }));
    const book = createPhonebook(file);
    assert.equal(checkJob(n.job, book), null);
    assert.equal(book.resolve(ALIAS), REAL_PHONE);
    await done(n.job);
    assert.ok(!JSON.stringify(db.prepare("SELECT * FROM wa_log").all()).includes("505551234"));
    assert.equal(db.prepare("SELECT wa_hint FROM wa_log ORDER BY id DESC LIMIT 1").get().wa_hint, "מקומי");

    // הודעה נכנסת: הגשר מתרגם מספר מוכר לכינוי, והאתר מזהה אותו כאיש קשר. קיצור של מספר זר לא מזוהה ולא נשמר
    assert.equal((await inbound("loc-in-1", ALIAS, "שלום, תודה")).body.handled, "stored");
    assert.equal((await inbound("loc-in-2", "unknown:0123456789abcdef", "מי אתם?")).body.handled, "unknown");
    assert.ok(!db.prepare("SELECT text FROM wa_inbox WHERE msg_id = 'loc-in-2'").get()?.text, "טקסט של שולח לא מוכר לא נשמר");

    // פעימה מדווחת רק כמה מספרים יש בספר, לא איזה
    await connect(1);
    const st = (await adm("GET", `${A}/status`)).body;
    assert.equal(st.bridge.localBook, 1);
    assert.ok(typeof st.alert.down === "boolean");
    assert.equal((await br("POST", "/api/wa/bridge/heartbeat", { state: "connected", localBook: -1 })).status, 400);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // ───────────────────────────── הגנה מכפל-שליחה ─────────────────────────────
  it("הגנה מכפל-שליחה: אותו מפתח, אותו טקסט בחלון קצר, וביטול משחרר", async () => {
    clearQueue();
    const key = "idem-key-0001";
    const first = await send(pA.id, "הודעה עם מפתח", { idemKey: key });
    assert.equal(first.status, 201);
    const dup = await send(pA.id, "הודעה עם מפתח", { idemKey: key });
    assert.equal(dup.status, 422);
    assert.match(dup.body.error.message, /כבר נשלחה/);
    assert.equal((await send(pA.id, "הודעה עם מפתח", { idemKey: "idem-key-0002" })).status, 201, "מפתח חדש = פעולה חדשה");
    assert.equal((await send(pB.id, "הודעה עם מפתח", { idemKey: key })).status, 201, "אותו מפתח לנמען אחר מותר");
    assert.equal((await send(pA.id, "x", { idemKey: "short" })).status, 400, "מפתח קצר מדי");

    clearQueue();
    const a = await send(pA.id, "בלי מפתח, אותו טקסט");
    assert.equal(a.status, 201);
    assert.equal((await send(pA.id, "בלי מפתח, אותו טקסט")).status, 422, "לחיצה כפולה נחסמת גם בלי מפתח");
    assert.equal((await send(pA.id, "בלי מפתח, טקסט אחר")).status, 201);
    assert.equal((await adm("POST", `${A}/jobs/${a.body.jobId}/cancel`)).status, 200);
    assert.equal((await send(pA.id, "בלי מפתח, אותו טקסט")).status, 201, "ביטול משחרר את ההגנה: ההודעה לא יצאה");
  });

  it("שידור זהה פעמיים: השני מדלג על כולם ולא יוצר כפילות", async () => {
    clearQueue();
    const t = "שלום {{שם}}, הודעת בדיקה לשידור";
    const one = await bcast([pA.id, pB.id], t);
    assert.equal(one.status, 201);
    assert.equal(one.body.created.length, 2);
    const two = await bcast([pA.id, pB.id], t);
    assert.equal(two.status, 201);
    assert.equal(two.body.created.length, 0);
    assert.equal(two.body.skipped.length, 2);
    assert.ok(two.body.skipped.every((s) => /כבר נשלחה/.test(s.reason)));
    const three = await bcast([pA.id, pB.id, pC.id], t);
    assert.equal(three.body.created.length, 1, "רק מי שעוד לא קיבל");
    const keyed = await bcast([pA.id], t, { idemKey: "bcast-key-0001" });
    assert.equal(keyed.body.created.length, 1, "מפתח מפורש הוא פעולה חדשה");
    assert.equal((await bcast([pA.id], t, { idemKey: "bcast-key-0001" })).body.created.length, 0);
    clearQueue();
  });

  // ───────────────────────────── דחוף ─────────────────────────────
  it("הודעה דחופה: מכסה יומית, עדיפות, ועוקפת שעות שקט והשהיה (רגילה נחסמת)", async () => {
    clearQueue();
    db.prepare("UPDATE wa_jobs SET urgent = 0").run();
    await settings({ urgentPerDay: 2 });
    const over = await bcast([pA.id, pB.id, pC.id], "דחוף: שינוי פתאומי {{שם}}", { urgent: true });
    assert.equal(over.status, 422);
    assert.match(over.body.error.message, /נשארו 2 שליחות דחופות/);
    const ok = await bcast([pA.id, pB.id], "דחוף: שינוי פתאומי {{שם}}", { urgent: true });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.created.length, 2);
    const rows = db.prepare("SELECT priority, urgent FROM wa_jobs WHERE urgent = 1").all();
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.priority === 1));
    const third = await send(pC.id, "עוד אחת דחופה", { urgent: true });
    assert.equal(third.status, 422);
    assert.match(third.body.error.message, /מכסת ההודעות הדחופות/);
    const b = (await adm("GET", `${A}/antiban79`)).body;
    assert.deepEqual([b.urgent.used, b.urgent.cap], [2, 2]);

    // שעות שקט שמכסות את הרגע הנוכחי: דחוף יוצא, רגיל מחכה
    const h = Math.floor(ilParts().minutes / 60);
    const pad = (n) => String((n + 24) % 24).padStart(2, "0");
    await settings({ urgentPerDay: 2, quietFrom: `${pad(h - 1)}:00`, quietTo: `${pad(h + 2)}:00` });
    await send(pC.id, "רגילה בשעת שקט");
    for (let i = 0; i < 2; i++) {
      const u = await pull();
      assert.ok(u.job, `הדחוף ה-${i + 1} יוצא בשעת שקט`);
      assert.match(u.job.text, /דחוף/);
      await done(u.job);
    }
    const normal = await pull();
    assert.equal(normal.job, null, "ההודעה הרגילה לא יוצאת בשעת שקט");
    assert.equal(normal.reason, "quiet");
    await settings({});
    clearQueue();
    db.prepare("UPDATE wa_jobs SET urgent = 0").run();
  });

  // ───────────────────────────── ניסיון חוזר ותקועות ─────────────────────────────
  it("כישלון זמני: ההשהיה גדלה בכל ניסיון, ההודעה מופיעה ברשימת התקועות, וכישלון סופי אפשר לנסות שוב", async () => {
    clearQueue();
    const sent = await send(pA.id, "הודעה שתיכשל פעמיים");
    const id = sent.body.jobId;
    const n1 = await pull();
    assert.equal(n1.job.id, id);
    await failJob(n1.job, "timeout");
    let j = repo.getJob(db, id);
    assert.equal(j.status, "queued");
    assert.equal(j.attempts, 1);
    const d1 = Date.parse(j.runAt) - Date.now();
    assert.ok(d1 > 110_000 && d1 < 130_000, `ניסיון ראשון: ~2 דקות, התקבל ${d1}`);
    let st = (await adm("GET", `${A}/stuck79`)).body;
    assert.equal(st.counts.retry, 1);
    const row = st.items.find((x) => x.id === id);
    assert.equal(row.kind, "retry");
    assert.match(row.why, /ההשהיה גדלה/);

    db.prepare("UPDATE wa_jobs SET run_at = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), id);
    const n2 = await pull();
    assert.equal(n2.job.id, id);
    await failJob(n2.job, "timeout");
    j = repo.getJob(db, id);
    const d2 = Date.parse(j.runAt) - Date.now();
    assert.ok(d2 > 230_000 && d2 < 250_000, `ניסיון שני: ~4 דקות, התקבל ${d2}`);

    // באיחור (לא יצאה 10 דקות), בחכירה שפגה, ושנכשלה סופית
    clearQueue();
    const late = (await send(pB.id, "באיחור")).body.jobId;
    db.prepare("UPDATE wa_jobs SET run_at = ? WHERE id = ?").run(new Date(Date.now() - 20 * 60_000).toISOString(), late);
    const lost = (await send(pC.id, "חכירה שפגה")).body.jobId;
    db.prepare("UPDATE wa_jobs SET status = 'leased', lease_until = ?, attempts = 1 WHERE id = ?").run(new Date(Date.now() - 5 * 60_000).toISOString(), lost);
    const bad = (await send(pA.id, "מספר שגוי")).body.jobId;
    db.prepare("UPDATE wa_jobs SET status = 'failed', error = 'not on whatsapp' WHERE id = ?").run(bad);
    st = (await adm("GET", `${A}/stuck79`)).body;
    const kinds = Object.fromEntries(st.items.map((x) => [x.id, x.kind]));
    assert.equal(kinds[late], "overdue");
    assert.equal(kinds[lost], "lease");
    assert.equal(kinds[bad], "failed");
    assert.equal((await adm("POST", `${A}/stuck79/retry-failed`)).body.retried >= 1, true);
    assert.equal(repo.getJob(db, bad).status, "queued");
    assert.equal((await adm("POST", `${A}/stuck79/retry-failed`)).body.retried, 0);
    clearQueue();
    open();
  });

  // ───────────────────────────── אישור הורים בשפות ─────────────────────────────
  let heKey, arKey;
  it("בקשת אישור הורים בעברית: אירוע מסוג approval, חובה הוראת תשובה, והתשובה נרשמת עם אישור בעברית", async () => {
    clearQueue();
    const noInstruction = await bcast([pA.id, pD.id], "שלום {{שם}}, מבקשים את אישורכם ליציאה לטיול", { rsvp: true, kind: "approval", eventTitle: "טיול שנתי" });
    assert.equal(noInstruction.status, 422);
    assert.match(noInstruction.body.error.message, /הוראת תשובה/);
    const tpl = "שלום {{שם}}, מבקשים את אישורכם ליציאה לטיול השנתי. השיבו 1 לאישור או 2 לסירוב.";
    const r = await bcast([pA.id, pD.id], tpl, { rsvp: true, kind: "approval", eventTitle: "טיול שנתי" });
    assert.equal(r.status, 201);
    heKey = r.body.eventKey;
    assert.match(heKey, /^ap:/);
    assert.equal(r.body.created.length, 2);
    assert.equal(repo.eventByKey(db, heKey).kind, "approval");
    // לחיצה כפולה על "שלח" לא יוצרת אירוע ריק ברשימת אישורי ההגעה
    const eventsBefore = db.prepare("SELECT COUNT(*) AS c FROM wa_events").get().c;
    const twice = await bcast([pA.id, pD.id], tpl, { rsvp: true, kind: "approval", eventTitle: "טיול שנתי" });
    assert.equal(twice.status, 201);
    assert.equal(twice.body.created.length, 0);
    assert.equal(twice.body.eventKey, undefined);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM wa_events").get().c, eventsBefore);
    const bodies = db.prepare("SELECT body FROM wa_jobs WHERE event_key = ?").all(heKey).map((x) => x.body);
    assert.ok(bodies.every((b) => !/אישור הגעה: השיבו/.test(b)), "בבקשת אישור אין שורת 'אישור הגעה' אוטומטית");
    await drain();
    const d = (await adm("GET", `${A}/rsvp79/${heKey}`)).body;
    assert.equal(d.kind, "approval");
    assert.equal(d.title, "טיול שנתי");
    assert.deepEqual([d.summary.yes, d.summary.none], [0, 2]);

    clearQueue();
    assert.equal((await inbound("ap-he-1", pA.waId, "1")).body.handled, "rsvp");
    const ack = db.prepare("SELECT body FROM wa_jobs WHERE source = 'bot' ORDER BY id DESC LIMIT 1").get().body;
    assert.match(ack, /[א-ת]/);
    assert.doesNotMatch(ack, /[؀-ۿ]/);
    const d2 = (await adm("GET", `${A}/rsvp79/${heKey}`)).body;
    assert.equal(d2.summary.yes, 1);
    assert.equal(d2.summary.people.find((p) => p.id === pA.id).via, "chat");
  });

  it("בקשת אישור בערבית מהספרייה: התשובה נרשמת, ואישור הקבלה חוזר בערבית", async () => {
    clearQueue();
    const dep = PARENT_LIBRARY.find((t) => t.kind === "departure" && t.lang === "ar");
    assert.ok(dep.rsvp === "approval");
    const extra = { "שם_הפעולה": "رحلة", "תאריך": "5.12", "מקום": "المقر", "שעת_סיום": "18:00" };
    const r = await bcast([pB.id, pC.id], dep.body, { rsvp: true, kind: "approval", eventTitle: "رحلة", extra });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    arKey = r.body.eventKey;
    assert.equal(r.body.created.length, 2);
    await drain();
    clearQueue();
    assert.equal((await inbound("ap-ar-1", pB.waId, "1")).body.handled, "rsvp");
    const ack = db.prepare("SELECT body FROM wa_jobs WHERE source = 'bot' ORDER BY id DESC LIMIT 1").get().body;
    assert.match(ack, /[؀-ۿ]/, "אישור קבלה בערבית");
    assert.equal((await adm("GET", `${A}/rsvp79/${arKey}`)).body.summary.yes, 1);
  });

  it("תזכורת אחת למי שלא ענה: פעם אחת בלבד, גם בלחיצה חוזרת ובשפה אחרת", async () => {
    clearQueue();
    const none = (await adm("GET", `${A}/rsvp79/${arKey}`)).body.summary.people.filter((p) => !p.answer).map((p) => p.id);
    assert.deepEqual(none, [pC.id]);
    const r1 = await adm("POST", `${A}/rsvp79/${arKey}/remind`, { lang: "ar" });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.queued, 1);
    assert.match(r1.body.text, /[؀-ۿ]/);
    const job = db.prepare("SELECT contact_id, dedupe_key, expects_rsvp FROM wa_jobs WHERE source = 'rsvp-remind'").get();
    assert.equal(job.contact_id, pC.id);
    assert.equal(job.dedupe_key, `rsvp-remind:${arKey}:${pC.id}`);
    assert.equal(job.expects_rsvp, 1);
    const r2 = await adm("POST", `${A}/rsvp79/${arKey}/remind`, { lang: "ar" });
    assert.equal(r2.body.queued, 0);
    assert.ok(r2.body.skipped.every((s) => /כבר נשלחה/.test(s.reason)));
    assert.equal((await adm("POST", `${A}/rsvp79/${arKey}/remind`, { lang: "he" })).body.queued, 0, "שפה אחרת לא יוצרת תזכורת שנייה");
    assert.equal((await adm("POST", `${A}/rsvp79/nope/remind`, {})).status, 404);
    assert.equal((await adm("POST", `${A}/rsvp79/${arKey}/remind`, { lang: "fr" })).status, 400);
    await drain();
    // מי שענה לתזכורת נרשם
    assert.equal((await inbound("ap-ar-2", pC.waId, "2")).body.handled, "rsvp");
    const d = (await adm("GET", `${A}/rsvp79/${arKey}`)).body;
    assert.deepEqual([d.summary.yes, d.summary.no, d.summary.none], [1, 1, 0]);
    assert.equal((await adm("POST", `${A}/rsvp79/${arKey}/remind`, { lang: "ar" })).body.queued, 0, "כולם ענו");
    clearQueue();
  });

  it("סימון ידני 'ההורה אישר', ביטול סימון, ושגיאות", async () => {
    const dn = (await adm("GET", `${A}/rsvp79/${heKey}`)).body.summary.people.find((p) => p.id === pD.id);
    assert.equal(dn.answer, null);
    const m = await adm("PUT", `${A}/rsvp79/${heKey}/contacts/${pD.id}`, { answer: "yes" });
    assert.equal(m.status, 200);
    const mine = m.body.summary.people.find((p) => p.id === pD.id);
    assert.deepEqual([mine.answer, mine.via], ["yes", "manual"]);
    assert.equal(m.body.summary.yes, 2);
    const cleared = await adm("PUT", `${A}/rsvp79/${heKey}/contacts/${pD.id}`, { answer: null });
    assert.equal(cleared.body.summary.people.find((p) => p.id === pD.id).answer, null);
    assert.equal((await adm("PUT", `${A}/rsvp79/${heKey}/contacts/${pD.id}`, { answer: "yes" })).status, 200);
    assert.equal((await adm("PUT", `${A}/rsvp79/${heKey}/contacts/${pD.id}`, { answer: "בטח" })).status, 400);
    assert.equal((await adm("PUT", `${A}/rsvp79/nope/contacts/${pD.id}`, { answer: "yes" })).status, 404);
    assert.equal((await adm("PUT", `${A}/rsvp79/${heKey}/contacts/99999`, { answer: "yes" })).status, 404);
  });

  it("סטטיסטיקת מענה: ספירות וממוצעים בלבד, בלי שמות או מספרים", async () => {
    const s = (await adm("GET", `${A}/stats79?days=30`)).body;
    const ev = s.byEvent.find((e) => e.key === heKey);
    assert.equal(ev.kind, "approval");
    assert.equal(ev.sent, 2);
    assert.equal(ev.yes, 2);
    assert.equal(ev.manual, 1);
    assert.equal(ev.rate, 100);
    assert.ok(s.bySource.some((x) => x.source === "broadcast" && x.asked >= 4));
    const text = JSON.stringify(s);
    for (const secret of ["הורה א", "הורה ב", "הורה מקומי", "1234567", "1112222", ALIAS, "@c.us"]) assert.ok(!text.includes(secret), `אין "${secret}" בסטטיסטיקה`);
    assert.equal((await adm("GET", `${A}/stats79?days=99999`)).body.days, 365);
  });

  // ───────────────────────────── טיוטה שבועית ─────────────────────────────
  let draft, weekStart;
  it("טיוטה שבועית: נבנית מהיומן, ערוכה, דורשת אישור, ואחרי שליחה לא משתנה", async () => {
    clearQueue();
    const next = (await adm("GET", `${A}/drafts79`)).body.nextWeekStart;
    weekStart = "2026-12-06"; // יום ראשון
    assert.equal(ilParts(Date.parse(`${weekStart}T12:00:00Z`)).weekday, 0);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(next));
    const u = db.prepare("SELECT id FROM users WHERE username = 'wauser79'").get().id;
    const ins = db.prepare("INSERT INTO schedule (user_id, activity_id, title, date, time, group_label, dismissed, created_at) VALUES (?,?,?,?,?,?,0,?)");
    const nowIso = new Date().toISOString();
    ins.run(u, null, "משחק חיפוש", "2026-12-08", "17:30", "שכבה ד", nowIso);
    ins.run(u, null, "משחק חיפוש", "2026-12-08", "17:30", "שכבה ד", nowIso); // אותה פעולה אצל מדריך אחר: נספרת פעם אחת
    ins.run(u, null, "בישול על האש", "2026-12-10", "18:00", "שכבה ו", nowIso);
    db.prepare("INSERT INTO team_events (user_id, leader, title, date, age_group, note, created_at) VALUES (?,?,?,?,?,?,?)").run(u, "דביר", "ערב הורים", "2026-12-11", "כל השבט", "", nowIso);

    assert.equal((await adm("POST", `${A}/drafts79/weekly`, { weekStart: "2026-12-07" })).status, 400, "רק יום ראשון");
    const c = await adm("POST", `${A}/drafts79/weekly`, { weekStart });
    assert.equal(c.status, 201);
    draft = c.body.draft;
    assert.equal(draft.status, "draft");
    assert.equal((draft.body.match(/משחק חיפוש/g) || []).length, 1);
    assert.match(draft.body, /בישול על האש/);
    assert.match(draft.body, /ערב הורים/);
    assert.match(draft.body, /\*יום שלישי, 8\.12\*/);
    assert.equal((await adm("POST", `${A}/drafts79/weekly`, { weekStart })).status, 200, "טיוטה אחת לשבוע");
    assert.equal((await adm("POST", `${A}/drafts79/weekly`, { weekStart })).body.draft.id, draft.id);

    const parentsIds = [pA.id, pB.id];
    const early = await adm("POST", `${A}/drafts79/${draft.id}/send`, { contactIds: parentsIds });
    assert.equal(early.status, 409, "אי אפשר לשלוח לפני אישור");
    assert.match(early.body.error.message, /עוד לא אושרה/);
    const edited = await adm("PUT", `${A}/drafts79/${draft.id}`, { title: "מה עושים השבוע", body: `${draft.body}\n\nנשמח לראותכם!` });
    assert.equal(edited.status, 200);
    assert.match(edited.body.body, /נשמח לראותכם/);
    assert.equal((await adm("PUT", `${A}/drafts79/${draft.id}`, { title: "x", body: "y" })).status, 400);
    assert.equal((await adm("PUT", `${A}/drafts79/99999`, { title: "שם", body: "טקסט" })).status, 404);

    const ap = await adm("POST", `${A}/drafts79/${draft.id}/approve`);
    assert.equal(ap.body.status, "approved");
    assert.equal((await adm("POST", `${A}/drafts79/${draft.id}/approve`)).status, 409, "אישור כפול נדחה");
    // עריכה אחרי אישור מחזירה לטיוטה: האישור היה על טקסט אחר
    assert.equal((await adm("PUT", `${A}/drafts79/${draft.id}`, { title: "מה עושים השבוע", body: `${edited.body.body}\nPS` })).body.status, "draft");
    await adm("POST", `${A}/drafts79/${draft.id}/approve`);

    // הורה מקהל חניכים דורש אישור מפורש
    const kid = await mk({ name: "חניך", phone: "050-3334444", audience: "trainees" });
    const guard = await adm("POST", `${A}/drafts79/${draft.id}/send`, { contactIds: [pA.id, kid.id] });
    assert.equal(guard.status, 400);
    assert.match(guard.body.error.message, /חניכים/);
    assert.equal(repo79Status(draft.id), "approved");
    assert.equal((await adm("POST", `${A}/drafts79/${draft.id}/send`, { contactIds: [] })).status, 400);

    const sent = await adm("POST", `${A}/drafts79/${draft.id}/send`, { contactIds: parentsIds });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.created.length, 2);
    assert.equal(sent.body.draft.status, "sent");
    const keys = db.prepare("SELECT dedupe_key FROM wa_jobs WHERE source = 'weekly' ORDER BY id").all().map((x) => x.dedupe_key);
    assert.deepEqual(keys, [`weekly:${weekStart}:${pA.id}`, `weekly:${weekStart}:${pB.id}`]);
    assert.equal((await adm("POST", `${A}/drafts79/${draft.id}/send`, { contactIds: parentsIds })).status, 409, "אי אפשר לשלוח טיוטה ששלחו");
    assert.equal((await adm("PUT", `${A}/drafts79/${draft.id}`, { title: "שם חדש", body: "טקסט חדש" })).status, 409);
    assert.equal((await adm("DELETE", `${A}/drafts79/${draft.id}`)).status, 404, "טיוטה ששלחו לא נמחקת");
    assert.equal((await adm("GET", `${A}/drafts79`)).body.drafts.length, 1);
    clearQueue();
  });
  const repo79Status = (id) => db.prepare("SELECT status FROM wa_drafts WHERE id = ?").get(id).status;

  it("טיוטה אוטומטית: פעם בשבוע, רק בשעה ובמועד שנקבעו, ולא כשהשבוע ריק", async () => {
    assert.equal((await settings({ weeklyDraft: true, weeklyDraftDay: 4, weeklyDraftHour: 9 })).status, 200);
    const thu = Date.parse("2026-12-10T09:30:00+02:00"); // חמישי: מכאן זה השבוע הבא (13.12 עד 19.12)
    const notify = [];
    const spy = (_db, kind, msg, link) => notify.push({ kind, msg, link });
    const s = () => loadSettings(db);
    assert.equal(autoWeeklyDraft(db, s(), Date.parse("2026-12-10T08:30:00+02:00"), spy), null, "לפני השעה");
    assert.equal(autoWeeklyDraft(db, s(), Date.parse("2026-12-09T10:00:00+02:00"), spy), null, "ביום אחר");
    assert.equal(autoWeeklyDraft(db, s(), thu, spy), null, "שבוע ריק: לא נוצרת טיוטה ריקה");
    assert.equal(notify.length, 0);
    const u = db.prepare("SELECT id FROM users WHERE username = 'wauser79'").get().id;
    db.prepare("INSERT INTO schedule (user_id, activity_id, title, date, time, group_label, dismissed, created_at) VALUES (?,?,?,?,?,?,0,?)").run(u, null, "פעולת ערב", "2026-12-14", "17:00", "שכבה ה", new Date().toISOString());
    const id = autoWeeklyDraft(db, s(), thu + 30_000, spy);
    assert.ok(id > 0, "נוספה פעולה: הפעימה הבאה באותו יום יוצרת טיוטה");
    assert.equal(notify.length, 1);
    assert.match(notify[0].msg, /לא נשלחת עד שתאשרו/);
    assert.equal(notify[0].link, "/whatsapp");
    const row = db.prepare("SELECT auto, status, week_start FROM wa_drafts WHERE id = ?").get(id);
    assert.deepEqual([row.auto, row.status, row.week_start], [1, "draft", "2026-12-13"]);
    assert.equal(autoWeeklyDraft(db, s(), thu + 60_000, spy), null, "פעם אחת בשבוע");
    db.prepare("DELETE FROM wa_drafts WHERE id = ?").run(id);
    assert.equal(autoWeeklyDraft(db, s(), thu + 90_000, spy), null, "גם אחרי מחיקה הטיוטה לא חוזרת באותו שבוע");
    await settings({ weeklyDraft: false });
    assert.equal(autoWeeklyDraft(db, loadSettings(db), thu, spy), null, "כבוי");
    assert.equal((await settings({ weeklyDraftDay: 9 })).status, 400);
    assert.equal((await settings({ weeklyDraftHour: 30 })).status, 400);
    await settings({});
  });

  // ───────────────────────────── ניוזלטר במייל ─────────────────────────────
  const items = [{ title: "משחק <b>חיפוש</b>", summary: "למדנו לעבוד בצוות & להקשיב", date: "2026-12-08" }, { title: "בישול על האש" }];
  it("רשימת מיילים: הוספה, כפילויות ופסולים, ואסימון הסרה לא מוצג בממשק", async () => {
    const r = await adm("POST", `${A}/emails79`, { raw: "Mom@Example.com\ndad@example.com, שם <aunt@example.org>\nmom@example.com\nלא-מייל\nbad@@x" });
    assert.equal(r.status, 201);
    assert.equal(r.body.added, 3);
    assert.equal(r.body.existing, 1);
    assert.equal(r.body.invalid.length, 2);
    const list = (await adm("GET", `${A}/emails79`)).body;
    assert.equal(list.emails.length, 3);
    assert.ok(list.emails.every((e) => !("token" in e)));
    assert.equal(list.mailReady, true);
    assert.equal((await adm("POST", `${A}/emails79`, { raw: "mom@example.com" })).status, 200, "כלום חדש: לא 201");
    const aunt = list.emails.find((e) => e.email === "aunt@example.org");
    assert.equal(aunt.name, "שם");
    assert.equal((await adm("PUT", `${A}/emails79/${aunt.id}`, { optedOut: true })).status, 200);
    assert.equal((await adm("PUT", `${A}/emails79/99999`, { optedOut: true })).status, 404);
    assert.equal((await adm("PUT", `${A}/emails79/${aunt.id}`, { optedOut: "כן" })).status, 400);
    assert.equal((await adm("PUT", `${A}/emails79/${aunt.id}`, { optedOut: false })).status, 200);
  });

  it("ניוזלטר: מועמדים מהיומן, תצוגה בטוחה מהזרקת HTML, ושליחה לתור המיילים עם קישור הסרה אישי", async () => {
    const cand = (await adm("GET", `${A}/newsletter79/candidates?from=2026-12-01&to=2026-12-14`)).body;
    assert.ok(cand.items.some((c) => c.title === "משחק חיפוש"));
    assert.equal(cand.items.filter((c) => c.title === "משחק חיפוש").length, 1);

    const prev = await adm("POST", `${A}/newsletter79/preview`, { subject: "עדכון להורים", intro: "שלום <script>alert(1)</script>", items });
    assert.equal(prev.status, 200);
    assert.ok(!prev.body.html.includes("<script>") && !prev.body.html.includes("<b>חיפוש"));
    assert.match(prev.body.html, /&lt;b&gt;/);
    assert.match(prev.body.html, /&amp;/);
    assert.match(prev.body.text, /להסרה מהרשימה/);
    assert.equal((await adm("POST", `${A}/newsletter79/preview`, { subject: "x", items })).status, 400, "נושא קצר");
    assert.equal((await adm("POST", `${A}/newsletter79/preview`, { subject: "נושא תקין", items: [] })).status, 400);
    assert.equal((await adm("POST", `${A}/newsletter79/preview`, { subject: "נושא תקין", items: [{ title: "x", bogus: 1 }] })).status, 400);

    const before = db.prepare("SELECT COUNT(*) AS c FROM email_queue").get().c;
    const sent = await adm("POST", `${A}/newsletter79/send`, { subject: "עדכון להורים", intro: "מה היה אצלנו", items });
    assert.equal(sent.status, 200);
    assert.equal(sent.body.queued, 3);
    const rows = db.prepare("SELECT to_addr, subject, html FROM email_queue ORDER BY id DESC LIMIT 3").all();
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM email_queue").get().c - before, 3);
    const tokens = new Map(db.prepare("SELECT email, token FROM wa_emails").all().map((r) => [r.email, r.token]));
    for (const r of rows) {
      assert.ok(r.html.includes(`https://maoz.test/api/wa/unsub/${tokens.get(r.to_addr)}`), `קישור אישי ל-${r.to_addr}`);
      for (const [other, tok] of tokens) if (other !== r.to_addr) assert.ok(!r.html.includes(tok), "הקישור של אחרים לא מופיע");
    }
    const again = await adm("POST", `${A}/newsletter79/send`, { subject: "עדכון להורים", intro: "מה היה אצלנו", items });
    assert.equal(again.status, 409);
    assert.match(again.body.error.message, /24 השעות/);
    assert.equal((await adm("GET", `${A}/emails79`)).body.newsletters[0].recipients, 3);
  });

  it("הסרה מהניוזלטר: קישור אישי מסיר, קוד לא תקין לא מגלה כלום, ושליחה הבאה מדלגת עליו", async () => {
    const row = db.prepare("SELECT id, email, token FROM wa_emails WHERE email = 'dad@example.com'").get();
    const bad = await call("GET", `/api/wa/unsub/${"a".repeat(32)}`);
    assert.equal(bad.status, 404);
    assert.equal((await call("GET", "/api/wa/unsub/not-a-token")).status, 404);
    const ok = await call("GET", `/api/wa/unsub/${row.token}`);
    assert.equal(ok.status, 200);
    assert.match(String(ok.headers.get("content-type")), /html/);
    assert.equal(ok.headers.get("cache-control"), "no-store");
    assert.match(ok.body, /הוסרתם מרשימת התפוצה/);
    assert.equal(db.prepare("SELECT opted_out FROM wa_emails WHERE id = ?").get(row.id).opted_out, 1);
    assert.equal((await call("GET", `/api/wa/unsub/${row.token}`)).status, 200, "קישור שנלחץ פעמיים לא נכשל");
    const q0 = db.prepare("SELECT COUNT(*) AS c FROM email_queue").get().c;
    const s = await adm("POST", `${A}/newsletter79/send`, { subject: "עדכון נוסף להורים", items });
    assert.equal(s.body.queued, 2);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM email_queue").get().c - q0, 2);
    assert.ok(!db.prepare("SELECT to_addr FROM email_queue ORDER BY id DESC LIMIT 2").all().some((r) => r.to_addr === "dad@example.com"));
    assert.equal((await adm("DELETE", `${A}/emails79/${row.id}`)).status, 200);
    assert.equal((await adm("DELETE", `${A}/emails79/${row.id}`)).status, 404);
  });

  // ───────────────────────────── קישורים קצרים ─────────────────────────────
  it("קישור קצר: יצירה, שימוש חוזר, הפניה בלי תיעוד, וקיצור אוטומטי בהודעה", async () => {
    const url = "https://example.org/forms/trip?id=7&utm_source=x";
    const c1 = await adm("POST", `${A}/links79`, { url });
    assert.equal(c1.status, 201);
    assert.match(c1.body.code, /^[a-z0-9]{7}$/);
    assert.equal(c1.body.short, `https://maoz.test/l/${c1.body.code}`);
    const c2 = await adm("POST", `${A}/links79`, { url });
    assert.equal(c2.status, 200);
    assert.equal(c2.body.reused, true);
    assert.equal(c2.body.code, c1.body.code);
    for (const bad of ["http://localhost/x", "ftp://example.org/a", "https://user:pw@example.org/", "javascript:alert(1)", "https://127.0.0.1/a"]) assert.equal((await adm("POST", `${A}/links79`, { url: bad })).status, 400, bad);

    const snapshot = JSON.stringify(["wa_links", "wa_log", "audit_log"].map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
    const logsBefore = db.prepare("SELECT COUNT(*) AS c FROM audit_log").get().c;
    const hop = await call("GET", `/l/${c1.body.code}`, null, undefined, { referer: "https://secret.example/page", "x-forwarded-for": "9.9.9.9" });
    assert.equal(hop.status, 302);
    assert.ok(String(hop.headers.get("location")).startsWith("https://example.org/forms/trip"));
    assert.equal(hop.headers.get("cache-control"), "no-store");
    assert.equal(hop.headers.get("referrer-policy"), "no-referrer");
    assert.match(String(hop.headers.get("x-robots-tag")), /noindex/);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM audit_log").get().c, logsBefore, "הפניה לא נרשמת ביומן");
    assert.equal(JSON.stringify(["wa_links", "wa_log", "audit_log"].map((t) => db.prepare(`SELECT * FROM ${t}`).all())), snapshot, "אין ספירת קליקים ואין מידע על מי לחץ");
    assert.deepEqual(Object.keys(db.prepare("SELECT * FROM wa_links").get()).sort(), ["code", "created_at", "created_by", "url"]);
    assert.equal((await call("GET", "/l/zzzzzzz")).status, 404);
    assert.equal((await call("GET", "/l/ab")).status, 404);
    assert.equal((await call("GET", "/l/..%2Fadmin")).status, 404);

    clearQueue();
    const long = "https://example.org/some/very/long/path/for/the/parents/form?x=12345678901234567890";
    const s = await send(pA.id, `לפרטים: ${long}`, { shorten: true });
    assert.equal(s.status, 201);
    const body = repo.getJob(db, s.body.jobId).body;
    assert.match(body, /^לפרטים: https:\/\/maoz\.test\/l\/[a-z0-9]{7}$/);
    assert.ok(!body.includes("very/long"));
    const plain = await send(pB.id, `לפרטים: ${long}`);
    assert.ok(repo.getJob(db, plain.body.jobId).body.includes("very/long"), "בלי shorten הקישור נשאר כמו שהוא");
    clearQueue();

    const links = (await adm("GET", `${A}/links79`)).body;
    assert.equal(links.base, "https://maoz.test");
    assert.ok(links.links.length >= 2);
    assert.equal((await adm("DELETE", `${A}/links79/${c1.body.code}`)).status, 200);
    assert.equal((await call("GET", `/l/${c1.body.code}`)).status, 404);
    assert.equal((await adm("DELETE", `${A}/links79/${c1.body.code}`)).status, 404);
  });

  // ───────────────────────────── לוח Anti-Ban והרצה יבשה ─────────────────────────────
  it("הרצה יבשה: מחשבת בלי ליצור משימות, ומתריעה על שליחה גדולה של אותו טקסט", async () => {
    const before = db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c;
    const small = await adm("POST", `${A}/dryrun79`, { count: 3, text: "שלום" });
    assert.equal(small.status, 200);
    assert.equal(small.body.risk, "low");
    const big = await adm("POST", `${A}/dryrun79`, { count: 45, text: "אותו טקסט לכולם", sameText: true });
    assert.equal(big.body.risk, "medium");
    assert.ok(big.body.warnings.length > 0);
    const viaIds = await adm("POST", `${A}/dryrun79`, { contactIds: [pA.id, pB.id, pC.id], text: "x" });
    assert.equal(viaIds.body.count, 3);
    assert.equal(viaIds.body.skippedOptOut, 0);
    assert.equal((await adm("POST", `${A}/dryrun79`, { text: "x" })).status, 400, "בלי נמענים");
    assert.equal((await adm("POST", `${A}/dryrun79`, { count: 501 })).status, 400);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c, before, "הרצה יבשה לא יוצרת הודעות");
    const b = (await adm("GET", `${A}/antiban79`)).body;
    assert.ok(b.quota.day.cap > 0 && b.quota.day.used >= 0);
    assert.ok(Array.isArray(b.tips));
  });

  // ───────────────────────────── ניתוק גשר ─────────────────────────────
  it("התראת ניתוק גשר: רק אחרי 90 שניות, פעם אחת, והודעה נוספת כשהגשר חוזר", async () => {
    resetBridgeWatch();
    await connect();
    const t0 = Date.now();
    assert.equal(bridgeAlert(db, t0).down, false, "גשר מחובר: אין התראה");
    const notices2 = [];
    const notify = (_db, kind, msg, link) => notices2.push({ kind, msg, link });
    assert.equal(bridgeWatchTick(db, t0, notify), null);

    // הגשר שותק: הפעימה האחרונה ישנה. עד 90 שניות מחכים (הפעלה מחדש קצרה לא מתריעה)
    const at = (ms) => t0 + ms;
    clearQueue();
    await send(pA.id, "מחכה לגשר שיחזור", { idemKey: "alert-key-0001" });
    assert.equal(bridgeAlert(db, at(50_000)).down, false, "ניתוק קצר");
    assert.equal(bridgeWatchTick(db, at(50_000), notify), null);
    // מעבר ל-45 שניות הסטטוס החי נחשב ישן, ומעבר ל-90 שניות מתריעים
    const late = at(46_000 + 95_000);
    const a = bridgeAlert(db, late);
    assert.equal(a.down, true);
    assert.ok(a.queued >= 1);
    assert.equal(bridgeWatchTick(db, late, notify), "alerted");
    assert.equal(bridgeWatchTick(db, late + 30_000, notify), null, "פעם אחת בכל ניתוק");
    assert.equal(notices2.length, 1);
    assert.match(notices2[0].msg, /מנותק/);
    assert.equal(notices2[0].link, "/whatsapp");

    // הגשר חוזר
    await connect();
    assert.equal(bridgeWatchTick(db, Date.now(), notify), "recovered");
    assert.equal(notices2.length, 2);
    assert.match(notices2[1].msg, /חזר לפעול/);
    assert.equal(bridgeWatchTick(db, Date.now() + 1000, notify), null);
    const st = (await adm("GET", `${A}/status`)).body;
    assert.equal(st.alert.down, false);
    clearQueue();
  });

  // ───────────────────────────── ניקוי ─────────────────────────────
  it("כל הנתיבים החדשים מחזירים כותרות אבטחה ולא מדליפים מבנה פנימי בשגיאה", async () => {
    const r = await adm("POST", `${A}/library79/install`, { lang: 5 });
    assert.equal(r.status, 400);
    assert.ok(!JSON.stringify(r.body).includes("node_modules"));
    assert.ok(!JSON.stringify(r.body).includes("SELECT"));
    const g = await adm("GET", `${A}/drafts79`);
    assert.equal(g.status, 200);
    assert.ok(g.headers.get("x-content-type-options"));
    assert.equal((await adm("DELETE", `${A}/drafts79/abc`)).status === 500, false);
    assert.equal((await adm("GET", `${A}/rsvp79/${"k".repeat(300)}`)).status, 404);
  });
});
