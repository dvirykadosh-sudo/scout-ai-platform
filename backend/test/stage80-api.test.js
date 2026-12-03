// שלב 80 (API): בנק שאלות, ייבוא וייצוא CSV, תמונות, סטים, חדרי משחק חיים (שחקנים בלי הרשמה, שעון שרת, ערבוב, קבוצות וסיסמאות),
// ליגה, מדד כיף, מחיקה אוטומטית אחרי 30 יום, הוצאת הנתונים האישיים מהגיבויים, ומחולל פעולת המשחק.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg, base } = env;
const DB = await import("../src/qz80-db.js");
const { createBackup } = await import("../src/backup.js");

const DAY = 86_400_000;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let a, b, c;

const qbody = (o = {}) => ({ kind: "mcq", prompt: "מה בירת ישראל?", options: ["חיפה", "ירושלים", "אילת", "צפת"], answer: 1, secs: 20, topic: "גיאוגרפיה", ...o });
const addQ = async (o = {}, u = a) => {
  const r = await call("POST", "/api/qz80/questions", u.token, qbody(o));
  assert.equal(r.status, 201, r.raw);
  return r.body;
};
const play = (code, p, method = "GET", tok = null, body) => call(method, `/api/qz80/play/${code}${p}`, null, body, tok ? { "x-play-token": tok } : {});
const join = async (code, nick, extra = {}) => {
  const r = await play(code, "/join", "POST", null, { nick, ...extra });
  assert.equal(r.status, 201, `${nick}: ${r.raw}`);
  return r.body;
};
const hostGet = async (g, u = a) => (await call("GET", `/api/qz80/games/${g.id}`, u.token)).body;
const step = (g, what, u = a) => call("POST", `/api/qz80/games/${g.id}/${what}`, u.token, {});
const clock = (g, startedMsAgo, secs = 20) => {
  const now = Date.now();
  db.prepare("UPDATE qz_games SET q_started_at = ?, q_ends_at = ? WHERE id = ?").run(now - startedMsAgo, now - startedMsAgo + secs * 1000, g.id);
};
const mkGame = async (ids, o = {}, u = a) => {
  const r = await call("POST", "/api/qz80/games", u.token, { title: "חידון בדיקה", questionIds: ids, ...o });
  assert.equal(r.status, 201, r.raw);
  return r.body;
};
const viewIdx = (view, text) => view.question.options.indexOf(text);
const count = (t) => db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c;

before(async () => {
  a = await reg("אורי");
  b = await reg("בת-חן");
  c = await reg("גיל");
});
after(() => env.close());

describe("80ט. הרשאות", () => {
  const owner = [
    ["GET", "/api/qz80/meta"], ["GET", "/api/qz80/questions"], ["POST", "/api/qz80/questions"], ["PUT", "/api/qz80/questions/1"], ["DELETE", "/api/qz80/questions/1"], ["POST", "/api/qz80/questions/import"],
    ["GET", "/api/qz80/questions/export.csv"], ["PUT", "/api/qz80/images"], ["GET", "/api/qz80/sets"], ["POST", "/api/qz80/sets"], ["PUT", "/api/qz80/sets/1"], ["DELETE", "/api/qz80/sets/1"],
    ["GET", "/api/qz80/leagues"], ["POST", "/api/qz80/leagues"], ["DELETE", "/api/qz80/leagues/1"], ["GET", "/api/qz80/games"], ["POST", "/api/qz80/games"], ["GET", "/api/qz80/games/1"],
    ["POST", "/api/qz80/games/1/start"], ["POST", "/api/qz80/games/1/reveal"], ["POST", "/api/qz80/games/1/next"], ["POST", "/api/qz80/games/1/end"], ["DELETE", "/api/qz80/games/1/players/1"],
    ["DELETE", "/api/qz80/games/1"], ["GET", "/api/qz80/games/1/summary"], ["GET", "/api/qz80/catalog"], ["POST", "/api/qz80/plan"],
  ];
  for (const [m, p] of owner) it(`${m} ${p} בלי התחברות: 401`, async () => assert.equal((await call(m, p, null, m === "GET" || m === "DELETE" ? undefined : {})).status, 401));
  it("נתיבי שחקן: חדר לא קיים 404, בלי אסימון 401, אסימון של חדר אחר 401", async () => {
    assert.equal((await play("ZZZZZZ", "")).status, 404);
    assert.equal((await play("abc", "")).status, 404);
    const q = await addQ();
    const g1 = await mkGame([q.id]);
    const g2 = await mkGame([q.id]);
    const p1 = await join(g1.code, "שחקן א");
    assert.equal((await play(g1.code, "/state")).status, 401, "בלי אסימון");
    assert.equal((await play(g1.code, "/state", "GET", "x".repeat(30))).status, 401, "אסימון מומצא");
    assert.equal((await play(g2.code, "/state", "GET", p1.token)).status, 401, "אסימון מחדר אחר");
    assert.equal((await play(g1.code, "/state", "GET", p1.token)).status, 200);
    await call("DELETE", `/api/qz80/games/${g1.id}`, a.token);
    await call("DELETE", `/api/qz80/games/${g2.id}`, a.token);
  });
});

describe("80י. בנק שאלות", () => {
  it("יוצר ארבעה סוגי שאלות, מחזיר אותם בסינון ומפריד בין מדריכים", async () => {
    const m = await addQ({ prompt: "בירה של יפן?", options: ["טוקיו", "אוסקה", "קיוטו"], answer: 0, topic: "עולם", ageBand: "10-12" });
    const tf = (await call("POST", "/api/qz80/questions", a.token, { kind: "tf", prompt: "השמש היא כוכב?", answer: 0, topic: "טבע" })).body;
    const od = (await call("POST", "/api/qz80/questions", a.token, { kind: "order", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל"], topic: "טבע" })).body;
    const nm = (await call("POST", "/api/qz80/questions", a.token, { kind: "number", prompt: "כמה ימים בשבוע?", answer: { value: 7, range: 5, tol: 0 }, topic: "מספרים", secs: 30 })).body;
    assert.ok(tf.id && od.id && nm.id);
    assert.equal(nm.secs, 30);
    const all = (await call("GET", "/api/qz80/questions", a.token)).body;
    assert.ok(all.questions.length >= 5);
    assert.deepEqual((await call("GET", "/api/qz80/questions?topic=" + encodeURIComponent("עולם"), a.token)).body.questions.map((x) => x.id), [m.id]);
    assert.ok((await call("GET", "/api/qz80/questions?kind=order", a.token)).body.questions.every((x) => x.kind === "order"));
    assert.ok((await call("GET", "/api/qz80/questions?age=10-12", a.token)).body.questions.every((x) => x.ageBand === "10-12" || x.ageBand === "all"));
    assert.ok((await call("GET", "/api/qz80/questions?q=" + encodeURIComponent("יפן"), a.token)).body.questions.some((x) => x.id === m.id));
    assert.equal((await call("GET", "/api/qz80/questions", b.token)).body.questions.length, 0, "מדריך אחר לא רואה");
    assert.ok(all.topics.some((t) => t.topic === "טבע" && t.n >= 2));
  });
  it("שאלה פגומה מחזירה 400 עם הסבר בעברית ולא נשמרת", async () => {
    const before = count("qz_questions");
    for (const bad of [qbody({ prompt: "מה" }), qbody({ answer: 9 }), qbody({ options: ["א", "א"] }), qbody({ imageUrl: "http://x.com/a.png" }), { kind: "essay", prompt: "בדיקה כלשהי" }, qbody({ extra: 1 })]) {
      const r = await call("POST", "/api/qz80/questions", a.token, bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.match(r.body.error.message, /[֐-׿]/);
    }
    assert.equal(count("qz_questions"), before);
  });
  it("עדכון ומחיקה: רק הבעלים; מחיקה מסירה את השאלה מהסטים", async () => {
    const q = await addQ({ prompt: "שאלה לעדכון כאן?" });
    assert.equal((await call("PUT", `/api/qz80/questions/${q.id}`, b.token, qbody())).status, 404, "אחר לא מעדכן");
    assert.equal((await call("DELETE", `/api/qz80/questions/${q.id}`, b.token)).status, 404, "אחר לא מוחק");
    const up = await call("PUT", `/api/qz80/questions/${q.id}`, a.token, qbody({ prompt: "שאלה אחרי עדכון?", answer: 2 }));
    assert.equal(up.status, 200);
    assert.equal(up.body.prompt, "שאלה אחרי עדכון?");
    assert.equal(up.body.answer, 2);
    const set = await call("POST", "/api/qz80/sets", a.token, { title: "סט בדיקה", questionIds: [q.id] });
    assert.equal(set.status, 201);
    assert.equal((await call("DELETE", `/api/qz80/questions/${q.id}`, a.token)).status, 200);
    const sets = (await call("GET", "/api/qz80/sets", a.token)).body.sets;
    assert.deepEqual(sets.find((s) => s.id === set.body.id).questionIds, []);
    assert.equal((await call("DELETE", `/api/qz80/sets/${set.body.id}`, a.token)).status, 200);
  });
  it("סט: לא כולל שאלות של אחרים ולא כפילויות", async () => {
    const mine = await addQ();
    const other = await addQ({}, b);
    assert.equal((await call("POST", "/api/qz80/sets", a.token, { title: "סט", questionIds: [other.id] })).status, 404);
    assert.equal((await call("POST", "/api/qz80/sets", a.token, { title: "סט", questionIds: [mine.id, mine.id] })).status, 400);
    assert.equal((await call("POST", "/api/qz80/sets", a.token, { title: "סט", questionIds: [] })).status, 400);
    assert.equal((await call("POST", "/api/qz80/games", a.token, { title: "חידון", questionIds: [other.id] })).status, 404, "אי אפשר לשחק עם שאלות של מדריך אחר");
  });
});

describe("80יא. ייבוא וייצוא CSV", () => {
  const csv = ["שאלה,תשובה נכונה,שגויה 1,שגויה 2", "מה צבע השמיים,כחול,ירוק,אדום", "בלי שגויה כלל,כן,,", "מה גדול יותר,פיל,נמלה,"].join("\n");
  it("תצוגה מקדימה לא שומרת; החלה שומרת רק את התקינות ומדווחת שורות", async () => {
    const n = count("qz_questions");
    const pre = await call("POST", "/api/qz80/questions/import", a.token, { csv, topic: "ייבוא", mode: "preview" });
    assert.equal(pre.status, 200);
    assert.equal(pre.body.ok, 2);
    assert.equal(pre.body.errorCount, 1);
    assert.equal(pre.body.errors[0].line, 3);
    assert.equal(pre.body.applied, 0);
    assert.equal(count("qz_questions"), n);
    const ap = await call("POST", "/api/qz80/questions/import", a.token, { csv, topic: "ייבוא", mode: "apply" });
    assert.equal(ap.body.applied, 2);
    assert.equal(count("qz_questions"), n + 2);
    const list = (await call("GET", "/api/qz80/questions?topic=" + encodeURIComponent("ייבוא"), a.token)).body.questions;
    assert.equal(list.length, 2);
    assert.ok(list.every((q) => q.source === "csv"));
  });
  it("ייצוא CSV: קובץ להורדה עם BOM, וחוזר לאותן שאלות בייבוא", async () => {
    const r = await fetch(base + "/api/qz80/questions/export.csv?topic=" + encodeURIComponent("ייבוא"), { headers: { authorization: `Bearer ${a.token}` } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/csv/);
    assert.match(r.headers.get("content-disposition"), /attachment/);
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM כדי שאקסל יקרא עברית");
    const text = bytes.toString("utf8");
    const back = await call("POST", "/api/qz80/questions/import", c.token, { csv: text, mode: "apply" });
    assert.equal(back.body.applied, 2, "מדריך אחר מייבא את הקובץ שיוצא");
    assert.equal(back.body.errorCount, 0);
  });
  it("קובץ גדול מדי או גוף ריק נדחים", async () => {
    assert.equal((await call("POST", "/api/qz80/questions/import", a.token, { csv: "x".repeat(70_000), mode: "preview" })).status, 400);
    assert.equal((await call("POST", "/api/qz80/questions/import", a.token, { csv: "", mode: "preview" })).status, 400);
    assert.equal((await call("POST", "/api/qz80/questions/import", a.token, { csv: "a", mode: "boom" })).status, 400);
  });
});

describe("80יב. תמונות", () => {
  const put = (tok, body) => fetch(base + "/api/qz80/images", { method: "PUT", headers: { authorization: `Bearer ${tok}`, "content-type": "application/octet-stream" }, body });
  it("העלאה מאומתת לפי בתים, הכתובת אקראית ופתוחה לטלפונים, עם כותרות אבטחה", async () => {
    const up = await put(a.token, PNG);
    assert.equal(up.status, 201);
    const { id, url } = await up.json();
    assert.match(url, /^\/api\/qz80\/img\/[A-Za-z0-9_-]{20,30}$/);
    const img = await fetch(base + url);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get("content-type"), "image/png");
    assert.equal(img.headers.get("x-content-type-options"), "nosniff");
    assert.match(img.headers.get("content-security-policy"), /sandbox/);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await fetch(base + "/api/qz80/img/" + id)).status, 404, "מספר סידורי לא פותח תמונה");
    assert.equal((await fetch(base + "/api/qz80/img/" + "A".repeat(24))).status, 404);
    const q = await addQ({ imageId: id });
    assert.equal(q.image, url);
    assert.equal((await call("POST", "/api/qz80/questions", b.token, qbody({ imageId: id }))).status, 404, "מדריך אחר לא מצמיד את התמונה");
  });
  it("דוחה SVG, טקסט, ריק וקובץ גדול מדי", async () => {
    assert.equal((await put(a.token, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status, 415);
    assert.equal((await put(a.token, Buffer.from("GIF89a....."))).status, 415);
    assert.equal((await put(a.token, Buffer.alloc(0))).status, 415);
    const big = Buffer.concat([PNG, Buffer.alloc(200 * 1024)]);
    assert.ok([413, 400].includes((await put(a.token, big)).status));
    assert.equal((await put(null, PNG)).status, 401);
  });
  it("תמונה שנמחקה השאלה שלה נמחקת, אלא אם משחק פתוח מציג אותה", async () => {
    const up = await (await put(a.token, PNG)).json();
    const q1 = await addQ({ imageId: up.id });
    await call("DELETE", `/api/qz80/questions/${q1.id}`, a.token);
    assert.equal((await fetch(base + up.url)).status, 404, "אף שאלה לא משתמשת בה");
    const up2 = await (await put(a.token, PNG)).json();
    const q2 = await addQ({ imageId: up2.id });
    const g = await mkGame([q2.id]);
    await call("DELETE", `/api/qz80/questions/${q2.id}`, a.token);
    assert.equal((await fetch(base + up2.url)).status, 200, "משחק פתוח עדיין מציג אותה");
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
});

describe("80יג. משחק חי: שחקנים, שעון שרת, חשיפה, ניקוד", () => {
  let q1, q2, q3, g, ps;
  it("יצירה: סדר השאלות נשמר כצילום, ובלי שחקנים אי אפשר להתחיל", async () => {
    q1 = await addQ({ prompt: "בירת ישראל היא?" });
    q2 = (await call("POST", "/api/qz80/questions", a.token, { kind: "tf", prompt: "השמש היא כוכב?", answer: 0, secs: 10 })).body;
    q3 = (await call("POST", "/api/qz80/questions", a.token, { kind: "number", prompt: "כמה ימים בשבוע?", answer: { value: 7, range: 5, tol: 0 }, secs: 15 })).body;
    g = await mkGame([q1.id, q2.id, q3.id]);
    assert.match(g.code, /^[A-Z2-9]{6}$/);
    assert.equal(g.state, "lobby");
    assert.equal(g.total, 3);
    assert.equal((await step(g, "start")).status, 409, "אין שחקנים");
    // עריכת השאלה אחרי יצירת המשחק לא משנה את המשחק
    await call("PUT", `/api/qz80/questions/${q1.id}`, a.token, qbody({ prompt: "שאלה ששונתה אחרי?", options: ["א", "ב"], answer: 0 }));
    const info = (await play(g.code, "")).body;
    assert.equal(info.title, "חידון בדיקה");
    assert.equal(info.state, "lobby");
    assert.equal(info.needsPass, false);
    assert.ok(info.joinable);
    assert.ok(!JSON.stringify(info).includes("teamPass"));
  });
  it("הצטרפות: כינוי בלבד, כפילות נדחית עם הצעה, טלפון וכתובת נדחים", async () => {
    ps = [await join(g.code, "נשר שמח"), await join(g.code, "שועל זריז"), await join(g.code, "דוב חכם")];
    const dup = await play(g.code, "/join", "POST", null, { nick: "נשר שמח" });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, "NICK_TAKEN");
    assert.ok(dup.body.error.fields.suggestion[0], "הצעת כינוי פנוי");
    await join(g.code, "Dana1");
    assert.equal((await play(g.code, "/join", "POST", null, { nick: "dana1" })).status, 409, "אותו כינוי בלי הבדל אותיות");
    await call("DELETE", `/api/qz80/games/${g.id}/players/${db.prepare("SELECT id FROM qz_players WHERE nick = 'Dana1'").get().id}`, a.token);
    for (const bad of ["0501234567", "https://x.co", "א", "x".repeat(40)]) assert.equal((await play(g.code, "/join", "POST", null, { nick: bad })).status, 400, bad);
    assert.equal((await play(g.code, "/join", "POST", null, { nick: "דנה", extra: 1 })).status, 400, "שדה לא מוכר");
    const row = db.prepare("SELECT token FROM qz_players WHERE nick = ?").get("נשר שמח");
    assert.notEqual(row.token, ps[0].token, "בבסיס הנתונים נשמר גיבוב ולא האסימון");
    assert.match(row.token, /^[a-f0-9]{64}$/);
    const lobby = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.equal(lobby.state, "lobby");
    assert.equal(lobby.players, 3);
    assert.ok(!("question" in lobby));
  });
  it("התחלה: הספירה לאחור מהשרת, והשאלה לא חושפת את התשובה", async () => {
    assert.equal((await step(g, "start", b)).status, 404, "מדריך אחר לא מתחיל");
    const st = await step(g, "start");
    assert.equal(st.status, 200);
    assert.equal(st.body.state, "question");
    assert.ok(st.body.question.startsAt - st.body.serverNow >= DB.LEAD_MS - 50, "ספירה לאחור של שלוש שניות");
    assert.equal((await step(g, "start")).status, 409, "כבר התחיל");
    const v = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.equal(v.state, "question");
    assert.equal(v.question.prompt, "בירת ישראל היא?", "הצילום נשמר, לא העריכה");
    assert.equal(v.question.options.length, 4);
    assert.ok(!("reveal" in v));
    const raw = JSON.stringify(v);
    assert.ok(!/"answer"|"correct"|rightView|explain/.test(raw), "שום דבר שחושף את התשובה: " + raw);
    const early = await play(g.code, "/answer", "POST", ps[0].token, { qi: 0, answer: 0 });
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, "NOT_YET");
  });
  it("תשובה מהירה מדי נדחית בלי לנעול את השחקן; תשובה שנייה נדחית", async () => {
    clock(g, 100);
    const v = (await play(g.code, "/state", "GET", ps[0].token)).body;
    const right = viewIdx(v, "ירושלים");
    // הצילום נשמר בזמן היצירה, ולכן האפשרויות הן המקוריות
    assert.ok(right >= 0);
    const fast = await play(g.code, "/answer", "POST", ps[0].token, { qi: 0, answer: right });
    assert.equal(fast.status, 429);
    assert.equal(fast.body.error.code, "TOO_FAST");
    assert.equal(count("qz_answers"), 0, "לא נרשם");
    clock(g, 2000);
    assert.equal((await play(g.code, "/answer", "POST", ps[0].token, { qi: 0, answer: right })).status, 200);
    const again = await play(g.code, "/answer", "POST", ps[0].token, { qi: 0, answer: right });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "ALREADY");
    assert.equal((await play(g.code, "/answer", "POST", ps[1].token, { qi: 5, answer: 0 })).status, 409, "שאלה שלא פתוחה");
    for (const bad of [{ qi: 0, answer: 7 }, { qi: 0, answer: -1 }, { qi: 0, answer: 1.5 }, { qi: 0, answer: [1] }, { qi: 0, answer: "" }, { qi: 0 }]) {
      assert.ok([400].includes((await play(g.code, "/answer", "POST", ps[1].token, bad)).status), JSON.stringify(bad));
    }
    assert.equal(count("qz_answers"), 1);
  });
  it("כשכולם ענו החשיפה מיידית; תשובה לפי סדר הערבוב האישי מתורגמת נכון", async () => {
    const v1 = (await play(g.code, "/state", "GET", ps[1].token)).body;
    const v2 = (await play(g.code, "/state", "GET", ps[2].token)).body;
    const wrong1 = v1.question.options.findIndex((o) => o !== "ירושלים");
    assert.equal((await play(g.code, "/answer", "POST", ps[1].token, { qi: 0, answer: wrong1 })).status, 200);
    assert.equal((await play(g.code, "/state", "GET", ps[1].token)).body.state, "question", "עוד לא כולם ענו");
    assert.equal((await play(g.code, "/answer", "POST", ps[2].token, { qi: 0, answer: viewIdx(v2, "ירושלים") })).status, 200);
    const s = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.equal(s.state, "reveal");
    assert.equal(s.reveal.correct, true);
    assert.ok(s.reveal.points >= 900 && s.reveal.points <= 1000, `נקודות ${s.reveal.points}`);
    assert.equal(s.reveal.rightView, viewIdx(s, "ירושלים"));
    const s1 = (await play(g.code, "/state", "GET", ps[1].token)).body;
    assert.equal(s1.reveal.correct, false);
    assert.equal(s1.reveal.points, 0);
    assert.equal(s1.reveal.rightView, viewIdx(s1, "ירושלים"));
    assert.equal(s1.reveal.of, 3);
    assert.ok(s.reveal.place <= 2, "מי שצדק מדורג בשני המקומות הראשונים");
    assert.equal(s1.reveal.place, 3, "מי שטעה אחרון");
    const h = await hostGet(g);
    assert.equal(h.reveal.answer, 1, "המדריך רואה את האינדקס המקורי");
    assert.deepEqual(h.reveal.stats.dist.reduce((x, y) => x + y, 0), 3);
    assert.equal(h.reveal.stats.correct, 2);
    assert.equal(h.counts.answered, 3);
  });
  it("גרסה לא השתנתה: התשובה קצרה (חוסך תעבורה), ושינוי מצב מעלה גרסה", async () => {
    const v = (await play(g.code, "/state", "GET", ps[0].token)).body;
    const same = await play(g.code, `/state?v=${v.v}`, "GET", ps[0].token);
    assert.equal(same.body.unchanged, true);
    assert.ok(same.raw.length < 120);
    assert.equal((await step(g, "next")).body.qi, 1);
    const after = await play(g.code, `/state?v=${v.v}`, "GET", ps[0].token);
    assert.ok(!after.body.unchanged);
    assert.ok(after.body.v > v.v);
  });
  it("נכון/לא נכון ומספר; פקיעת זמן חושפת לבד (אחרי חסד), וההמשך מהמדריך", async () => {
    clock(g, 2000, 10);
    const tf = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.deepEqual(tf.question.options, ["נכון", "לא נכון"]);
    assert.equal((await play(g.code, "/answer", "POST", ps[0].token, { qi: 1, answer: 0 })).status, 200);
    assert.equal((await play(g.code, "/state", "GET", ps[0].token)).body.state, "question");
    clock(g, 10_000 + 1000, 10);
    assert.equal((await play(g.code, "/state", "GET", ps[0].token)).body.state, "question", "בתוך תקופת החסד");
    clock(g, 10_000 + 3000, 10);
    const r = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.equal(r.state, "reveal", "הזמן נגמר");
    assert.equal(r.reveal.correct, true);
    assert.equal((await play(g.code, "/answer", "POST", ps[1].token, { qi: 1, answer: 0 })).status, 409, "אחרי החשיפה אי אפשר לענות");
    assert.equal((await step(g, "next")).body.qi, 2);
    clock(g, 3000, 15);
    assert.equal((await play(g.code, "/answer", "POST", ps[0].token, { qi: 2, answer: "7" })).status, 200, "מחרוזת מספרית מתקבלת");
    assert.equal((await play(g.code, "/answer", "POST", ps[1].token, { qi: 2, answer: "שבע" })).status, 400);
    assert.equal((await play(g.code, "/answer", "POST", ps[1].token, { qi: 2, answer: 100 })).status, 200);
    assert.equal((await play(g.code, "/answer", "POST", ps[2].token, { qi: 2, answer: 6 })).status, 200);
    const s = (await play(g.code, "/state", "GET", ps[2].token)).body;
    assert.equal(s.state, "reveal");
    assert.equal(s.reveal.rightNumber, 7);
    assert.ok(s.reveal.points > 0 && s.reveal.points < 1000, "ניקוד חלקי לקרוב");
  });
  it("מקרן ציבורי: בלי סיסמאות ובלי מזהים פנימיים, והתשובה רק בחשיפה", async () => {
    const s = await play(g.code, "/screen");
    assert.equal(s.status, 200);
    assert.ok(!("teamPass" in s.body) && !("id" in s.body) && !("leagueId" in s.body));
    assert.equal(s.body.state, "reveal");
    assert.ok(s.body.players.length === 3 && s.body.players.every((p) => p.nick));
  });
  it("סיום: דירוג, מדד כיף אנונימי (מוסתר מתחת ל-3), סיכום להורים בלי כינויים", async () => {
    assert.equal((await play(g.code, "/fun", "POST", ps[0].token, { rating: 5 })).status, 409, "אי אפשר לדרג באמצע");
    const end = await step(g, "next");
    assert.equal(end.body.state, "end");
    const e = (await play(g.code, "/state", "GET", ps[0].token)).body;
    assert.equal(e.state, "end");
    assert.equal(e.end.of, 3);
    assert.ok(e.end.place >= 1);
    assert.equal(e.end.top.length, 3);
    assert.equal(e.fun.rated, false);
    assert.equal((await play(g.code, "/fun", "POST", ps[0].token, { rating: 7 })).status, 400);
    assert.equal((await play(g.code, "/fun", "POST", ps[0].token, { rating: 5 })).status, 200);
    assert.equal((await play(g.code, "/fun", "POST", ps[0].token, { rating: 4 })).status, 200, "שינוי דירוג, לא הצבעה כפולה");
    assert.equal(count("qz_fun"), 1);
    let sum = (await call("GET", `/api/qz80/games/${g.id}/summary`, a.token)).body;
    assert.equal(sum.fun.visible, false, "פחות מ-3 הצבעות");
    await play(g.code, "/fun", "POST", ps[1].token, { rating: 3 });
    await play(g.code, "/fun", "POST", ps[2].token, { rating: 5 });
    sum = (await call("GET", `/api/qz80/games/${g.id}/summary`, a.token)).body;
    assert.equal(sum.fun.visible, true);
    assert.equal(sum.fun.avg, 4);
    assert.equal(sum.questions.length, 3);
    assert.equal(sum.players.length, 3);
    for (const nick of ["נשר שמח", "שועל זריז", "דוב חכם"]) assert.ok(!sum.parentSummary.includes(nick), "כינוי בסיכום להורים");
    assert.match(sum.parentSummary, /כינויים בלבד/);
    assert.ok(sum.purgeOn, "תאריך מחיקה אוטומטית מוצג למדריך");
    assert.equal((await play(g.code, "/join", "POST", null, { nick: "מאחר" })).status, 409, "משחק שנגמר");
    assert.equal((await call("GET", `/api/qz80/games/${g.id}/summary`, b.token)).status, 404, "מדריך אחר לא רואה");
  });
  it("30 יום אחרי המשחק הכינויים והתשובות נמחקים והסיכום המספרי נשאר; 6 שעות בלי פעילות סוגרות משחק", async () => {
    assert.ok(count("qz_players") >= 3 && count("qz_answers") > 0);
    DB.purgeQz80(db, Date.now() + 29 * DAY);
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c === 3, "עוד לא");
    DB.purgeQz80(db, Date.now() + 31 * DAY);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_answers WHERE game_id = ?").get(g.id).c, 0, "גם תשובות");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_fun WHERE game_id = ?").get(g.id).c, 0, "גם מדד כיף");
    assert.ok(db.prepare("SELECT 1 FROM qz_games WHERE id = ?").get(g.id), "המשחק עצמו (בלי שחקנים) נשאר");
    const idle = await mkGame([q1.id]);
    await join(idle.code, "ממתין");
    db.prepare("UPDATE qz_games SET touched_at = ? WHERE id = ?").run(Date.now() - 7 * 3600_000, idle.id);
    const info = (await play(idle.code, "")).body;
    assert.equal(info.state, "end", "נסגר אחרי 6 שעות");
    assert.equal(info.joinable, false);
    await call("DELETE", `/api/qz80/games/${idle.id}`, a.token);
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c, 0);
  });
});

describe("80יד. נגד העתקה, תקרות ושליטה של המדריך", () => {
  it("שחקנים שונים רואים סדר תשובות שונה, וכל אחד מדורג לפי מה שראה", async () => {
    const q = await addQ();
    const g = await mkGame([q.id], { maxPlayers: 40 });
    const ps = [];
    for (let i = 0; i < 14; i++) ps.push(await join(g.code, `שחקן ${String.fromCharCode(1488 + i)}${String.fromCharCode(1488 + i)}`));
    await step(g, "start");
    clock(g, 2000);
    const orders = new Set();
    let right = 0;
    for (const p of ps) {
      const v = (await play(g.code, "/state", "GET", p.token)).body;
      orders.add(v.question.options.join("|"));
      const r = await play(g.code, "/answer", "POST", p.token, { qi: 0, answer: viewIdx(v, "ירושלים") });
      assert.equal(r.status, 200);
      right++;
    }
    assert.ok(orders.size >= 4, `רק ${orders.size} סדרים שונים מתוך 14 שחקנים`);
    const h = await hostGet(g);
    assert.equal(h.state, "reveal");
    assert.equal(h.reveal.stats.correct, right, "כולם צדקו, בכל סדר שראו");
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
  it("תקרת שחקנים, הוצאת שחקן על ידי המדריך, ומגבלת משחקים פתוחים", async () => {
    const q = await addQ({}, c);
    const g = await mkGame([q.id], { maxPlayers: 2 }, c);
    const p1 = await join(g.code, "ראשון א");
    await join(g.code, "שני בב");
    const full = await play(g.code, "/join", "POST", null, { nick: "שלישי גג" });
    assert.equal(full.status, 409);
    assert.equal(full.body.error.code, "FULL");
    assert.equal((await play(g.code, "")).body.joinable, false);
    const h = await hostGet(g, c);
    const kick = await call("DELETE", `/api/qz80/games/${g.id}/players/${h.players[0].id}`, c.token);
    assert.equal(kick.status, 200);
    assert.equal(kick.body.counts.players, 1);
    assert.equal((await call("DELETE", `/api/qz80/games/${g.id}/players/99999`, c.token)).status, 404);
    assert.equal((await call("DELETE", `/api/qz80/games/${g.id}/players/${h.players[1].id}`, b.token)).status, 404, "מדריך אחר לא מוציא");
    const gone = [p1].find((p) => p.nick === h.players[0].nick);
    if (gone) assert.equal((await play(g.code, "/state", "GET", gone.token)).status, 401, "מי שהוצא מנותק");
    await join(g.code, "שלישי גג");
    // מגבלת משחקים פתוחים
    const made = [g];
    for (let i = 1; i < 5; i++) made.push(await mkGame([q.id], {}, c));
    const sixth = await call("POST", "/api/qz80/games", c.token, { title: "עוד אחד", questionIds: [q.id] });
    assert.equal(sixth.status, 409);
    assert.equal(sixth.body.error.code, "LIMIT");
    await step(made[1], "end", c);
    assert.equal((await call("POST", "/api/qz80/games", c.token, { title: "עוד אחד", questionIds: [q.id] })).status, 201, "אחרי סיום משחק יש מקום");
    for (const m of made) await call("DELETE", `/api/qz80/games/${m.id}`, c.token);
    for (const m of (await call("GET", "/api/qz80/games", c.token)).body.games) await call("DELETE", `/api/qz80/games/${m.id}`, c.token);
  });
  it("יציאה עצמית מהחדר, ושחקן שיצא לא יכול להמשיך", async () => {
    const q = await addQ();
    const g = await mkGame([q.id]);
    const p = await join(g.code, "עוזב מהר");
    assert.equal((await play(g.code, "/leave", "POST", p.token, {})).status, 200);
    assert.equal((await play(g.code, "/state", "GET", p.token)).status, 401);
    assert.equal((await play(g.code, "")).body.players, 0);
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
  it("מחיקת משחק מוחקת גם שחקנים ותשובות", async () => {
    const q = await addQ();
    const g = await mkGame([q.id]);
    const p = await join(g.code, "יימחק מהר");
    await step(g, "start");
    clock(g, 2000);
    await play(g.code, "/answer", "POST", p.token, { qi: 0, answer: 0 });
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM qz_answers WHERE game_id = ?").get(g.id).c > 0);
    assert.equal((await call("DELETE", `/api/qz80/games/${g.id}`, b.token)).status, 404);
    assert.equal((await call("DELETE", `/api/qz80/games/${g.id}`, a.token)).status, 200);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_answers WHERE game_id = ?").get(g.id).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM qz_players WHERE game_id = ?").get(g.id).c, 0);
    assert.equal((await play(g.code, "")).status, 404);
  });
});

describe("80טו. קבוצות מול קבוצות, סיסמאות וליגה", () => {
  let q, lg;
  it("משחק קבוצות: מינימום שתי קבוצות, ליגה רק במצב קבוצות", async () => {
    q = await addQ({ prompt: "שאלה לקבוצות כאן?" });
    assert.equal((await call("POST", "/api/qz80/games", a.token, { title: "חידון", questionIds: [q.id], mode: "teams", teams: ["יחידה"] })).status, 400);
    assert.equal((await call("POST", "/api/qz80/games", a.token, { title: "חידון", questionIds: [q.id], mode: "teams", teams: ["זהה", "זהה"] })).status, 400);
    lg = (await call("POST", "/api/qz80/leagues", a.token, { name: "ליגת סתיו", seasonStart: "2020-01-01", seasonEnd: "2099-12-31" })).body;
    assert.ok(lg.id);
    assert.equal((await call("POST", "/api/qz80/leagues", a.token, { name: "הפוכה", seasonStart: "2026-12-01", seasonEnd: "2026-01-01" })).status, 400);
    assert.equal((await call("POST", "/api/qz80/leagues", a.token, { name: "תאריך", seasonStart: "אתמול", seasonEnd: "2026-01-01" })).status, 400);
    const solo = await call("POST", "/api/qz80/games", a.token, { title: "סולו", questionIds: [q.id], leagueId: lg.id });
    assert.equal(solo.status, 400);
    assert.equal(solo.body.error.code, "LEAGUE_NEEDS_TEAMS");
    assert.equal((await call("POST", "/api/qz80/games", b.token, { title: "חטיפה", questionIds: [q.id], mode: "teams", teams: ["א", "ב"], leagueId: lg.id })).status, 404, "ליגה של מדריך אחר");
  });
  it("סיסמאות: חובה בחירת קבוצה וסיסמה נכונה; הדף הציבורי לא חושף סיסמאות", async () => {
    const g = await mkGame([q.id], { mode: "teams", teams: ["נמרים", "זאבים"], teamPasswords: true });
    assert.equal(g.teamPass.length, 2);
    assert.notEqual(g.teamPass[0], g.teamPass[1]);
    const info = (await play(g.code, "")).body;
    assert.equal(info.needsPass, true);
    assert.deepEqual(info.teams.map((t) => t.name), ["נמרים", "זאבים"]);
    assert.ok(info.teams.every((t) => t.color && t.shape), "צבע וצורה, לא רק צבע");
    assert.ok(!JSON.stringify(info).includes(g.teamPass[0]));
    assert.equal((await play(g.code, "/join", "POST", null, { nick: "בלי קבוצה" })).status, 400);
    const wrong = await play(g.code, "/join", "POST", null, { nick: "סיסמה שגויה", team: 0, pass: g.teamPass[1] });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.error.code, "BAD_PASS");
    const ok = await play(g.code, "/join", "POST", null, { nick: "סיסמה נכונה", team: 0, pass: g.teamPass[0].toLowerCase() });
    assert.equal(ok.status, 201, "אותיות קטנות מתקבלות");
    assert.equal(ok.body.team, 0);
    const screen = (await play(g.code, "/screen")).body;
    assert.ok(!JSON.stringify(screen).includes(g.teamPass[0]));
    assert.equal((await call("POST", "/api/qz80/games", a.token, { title: "חידון", questionIds: [q.id], mode: "teams", teams: ["א", "ב"], teamPass: ["abc", "abc"] })).status, 400);
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
  it("סכום מול ממוצע: קבוצה גדולה מנצחת בסכום ולא בממוצע; התוצאות נכנסות לליגה", async () => {
    const run = async (scoring) => {
      const g = await mkGame([q.id], { mode: "teams", teams: ["גדולים", "קטנים"], teamScoring: scoring, leagueId: lg.id });
      const ps = [];
      for (const [nick, team] of [["גדול א", 0], ["גדול ב", 0], ["גדול ג", 0], ["קטן א", 1]]) ps.push(await join(g.code, nick, { team }));
      await step(g, "start");
      clock(g, 2000);
      for (const p of ps) {
        const v = (await play(g.code, "/state", "GET", p.token)).body;
        await play(g.code, "/answer", "POST", p.token, { qi: 0, answer: viewIdx(v, "ירושלים") });
      }
      const h = await hostGet(g);
      assert.equal(h.state, "reveal");
      const end = await step(g, "next");
      assert.equal(end.body.state, "end");
      return end.body;
    };
    const sum = await run("sum");
    const t = Object.fromEntries(sum.teams.map((x) => [x.name, x]));
    assert.ok(t["גדולים"].points >= 2.8 * t["קטנים"].points, `סכום: ${t["גדולים"].points} מול ${t["קטנים"].points}`);
    assert.equal(t["גדולים"].place, 1);
    const avg = await run("avg");
    const u = Object.fromEntries(avg.teams.map((x) => [x.name, x]));
    assert.ok(Math.abs(u["גדולים"].points - u["קטנים"].points) <= 6, `ממוצע: ${u["גדולים"].points} מול ${u["קטנים"].points}`);
    const table = (await call("GET", "/api/qz80/leagues", a.token)).body.leagues.find((x) => x.id === lg.id);
    assert.equal(table.games, 2);
    const big = table.standings.find((s) => s.name === "גדולים");
    assert.equal(big.games, 2);
    assert.ok(big.points > t["גדולים"].points, "הנקודות נצברו");
    assert.equal(table.standings.length, 2);
    assert.equal((await call("GET", "/api/qz80/leagues", b.token)).body.leagues.length, 0, "מדריך אחר לא רואה");
    // אחרי המחיקה האוטומטית של השחקנים נשארות התוצאות של הקבוצות בלבד
    DB.purgeQz80(db, Date.now() + 31 * DAY);
    assert.equal(count("qz_players"), 0);
    const later = (await call("GET", "/api/qz80/leagues", a.token)).body.leagues.find((x) => x.id === lg.id);
    assert.deepEqual(later.standings.map((s) => s.points), table.standings.map((s) => s.points), "טבלת הליגה נשמרת");
    assert.equal((await call("DELETE", `/api/qz80/leagues/${lg.id}`, b.token)).status, 404);
    assert.equal((await call("DELETE", `/api/qz80/leagues/${lg.id}`, a.token)).status, 200);
  });
});

describe("80טז. מחולל פעולת משחק וספריית חימומים", () => {
  it("קטלוג: רמות אנרגיה, שכבות גיל, הספרייה והמשחקים", async () => {
    const r = await call("GET", "/api/qz80/catalog?energy=low&maxMinutes=4", a.token);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.energies.map((e) => e.id), ["low", "mid", "high"]);
    assert.ok(r.body.library.length > 3 && r.body.library.every((g) => g.energy === "low" && g.minutes <= 4));
    assert.equal(r.body.games.length, 8);
    assert.equal(r.body.bands.length, 4);
    assert.ok((await call("GET", "/api/qz80/catalog?q=" + encodeURIComponent("מחיאות"), a.token)).body.library.length >= 1);
  });
  it("תוכנית: מבנה שמסתכם בזמן, טקסט להעתקה ודף חוקים; תנאים לא אפשריים 422", async () => {
    const r = await call("POST", "/api/qz80/plan", a.token, { band: "10-12", minutes: 45, groupSize: 24, place: "outdoor", seed: 4 });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.plan.minutes, 45);
    assert.equal(r.body.plan.stages.reduce((s, x) => s + x.minutes, 0), 45);
    assert.ok(r.body.text.includes("בטיחות"));
    assert.equal(r.body.sheet.title, r.body.plan.game.name);
    const same = await call("POST", "/api/qz80/plan", a.token, { band: "10-12", minutes: 45, groupSize: 24, place: "outdoor", seed: 4 });
    assert.deepEqual(same.body.plan, r.body.plan);
    const no = await call("POST", "/api/qz80/plan", a.token, { band: "7-9", minutes: 45, groupSize: 20, gameId: "trust-walk" });
    assert.equal(no.status, 422);
    assert.equal(no.body.error.code, "NO_PLAN");
    assert.equal((await call("POST", "/api/qz80/plan", a.token, { band: "גיל" })).status, 400);
    assert.equal((await call("POST", "/api/qz80/plan", a.token, { minutes: 5 })).status, 422);
    assert.equal((await call("POST", "/api/qz80/plan", a.token, { extra: 1 })).status, 400);
  });
});

describe("80יז. גיבויים, מחיקה אוטומטית וחיווט", () => {
  it("קובץ גיבוי לא כולל כינויים, תשובות או דירוגי כיף; שאר הנתונים (כולל תוצאות קבוצה) נשארים", async () => {
    const q = await addQ({ prompt: "שאלה לגיבוי כאן?" });
    const g = await mkGame([q.id], { mode: "teams", teams: ["אדומים", "כחולים"] });
    const p = await join(g.code, "כינוי לגיבוי", { team: 0 });
    await step(g, "start");
    clock(g, 2000);
    await play(g.code, "/answer", "POST", p.token, { qi: 0, answer: 0 });
    await step(g, "end");
    await play(g.code, "/fun", "POST", p.token, { rating: 5 });
    assert.ok(count("qz_players") > 0 && count("qz_answers") > 0 && count("qz_fun") > 0 && count("qz_results") > 0, "בשרת החי יש נתונים");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m80-bak-"));
    const bk = createBackup(db, dir);
    const { DatabaseSync } = await import("node:sqlite");
    const copy = new DatabaseSync(path.join(dir, bk.name), { readOnly: true });
    for (const t of ["qz_players", "qz_answers", "qz_fun"]) assert.equal(copy.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c, 0, t);
    assert.ok(copy.prepare("SELECT COUNT(*) AS c FROM qz_games").get().c > 0, "המשחקים עצמם נשמרים");
    assert.ok(copy.prepare("SELECT COUNT(*) AS c FROM qz_results").get().c > 0, "תוצאות קבוצה נשמרות");
    assert.ok(copy.prepare("SELECT COUNT(*) AS c FROM qz_questions").get().c > 0, "בנק השאלות נשמר");
    copy.close();
    assert.equal(fs.readFileSync(path.join(dir, bk.name)).includes(Buffer.from("כינוי לגיבוי")), false, "גם בעמודים פנויים אין שאריות");
    fs.rmSync(dir, { recursive: true, force: true });
    assert.ok(count("qz_players") > 0, "ובשרת החי נשאר");
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
  it("הניקוי האוטומטי מחובר לשעון התחזוקה, ונתיבי השחקן מוחרגים מהגבלת הקצב לפי כתובת", () => {
    const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    assert.match(read("ops.js"), /purgeQz80\(db\)/);
    assert.match(read("app.js"), /\/qz80\/play\//);
    assert.match(read("app.js"), /registerQuiz80Routes\(/);
    assert.match(read("db.js"), /QZ80_SCHEMA/);
    const tables = read("field78-schema.js");
    for (const t of ["qz_fun", "qz_answers", "qz_players"]) assert.match(tables, new RegExp(t));
  });
  it("אף טבלת משחק לא שומרת שם, טלפון או מייל: רק עמודות הכינוי והניקוד", () => {
    const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((r) => r.name);
    assert.deepEqual(cols("qz_players"), ["id", "game_id", "token", "nick", "team", "score", "joined_at", "seen_at"]);
    assert.deepEqual(cols("qz_answers"), ["game_id", "player_id", "qi", "answer", "ms", "correct", "points"]);
    assert.deepEqual(cols("qz_fun"), ["game_id", "player_id", "rating"]);
  });
});

describe("80יח. המקרן הציבורי לא חושף את התשובה", () => {
  it("בשאלת סידור הפריטים מוצגים בערבוב כל עוד השאלה פתוחה, ובסדר הנכון רק בחשיפה", async () => {
    const q = (await call("POST", "/api/qz80/questions", a.token, { kind: "order", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל", "לוויתן"], secs: 20 })).body;
    const g = await mkGame([q.id]);
    const p = await join(g.code, "מסדר ראשון");
    await step(g, "start");
    const open = (await play(g.code, "/screen")).body;
    assert.equal(open.state, "question");
    assert.deepEqual([...open.question.options].sort(), ["חתול", "לוויתן", "נמלה", "פיל"]);
    assert.notDeepEqual(open.question.options, ["נמלה", "חתול", "פיל", "לוויתן"], "לא בסדר הנכון");
    assert.ok(!("reveal" in open));
    const host = await hostGet(g);
    assert.deepEqual(host.question.options, open.question.options, "גם אצל המדריך, כדי שלא יחשפו בטעות על מסך משותף");
    // שחקן בונה את הסדר הנכון לפי מה שהוא רואה
    clock(g, 2000);
    const mine = (await play(g.code, "/state", "GET", p.token)).body.question.options;
    const right = ["נמלה", "חתול", "פיל", "לוויתן"].map((t) => mine.indexOf(t));
    assert.equal((await play(g.code, "/answer", "POST", p.token, { qi: 0, answer: right })).status, 200);
    const shown = (await play(g.code, "/screen")).body;
    assert.equal(shown.state, "reveal");
    assert.deepEqual(shown.question.options, ["נמלה", "חתול", "פיל", "לוויתן"], "בחשיפה: הסדר הנכון");
    const me = (await play(g.code, "/state", "GET", p.token)).body;
    assert.equal(me.reveal.correct, true);
    assert.ok(me.reveal.points >= 900);
    await call("DELETE", `/api/qz80/games/${g.id}`, a.token);
  });
});
