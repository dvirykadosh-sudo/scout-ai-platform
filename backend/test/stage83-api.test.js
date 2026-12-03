// שלב 83 (API): פרופיל עם כינוי, פרסום לקהילה עם סריקת פרטיות ותגית רגישות, תור אישור, פיד ומעקב, תגובות ודיווח (הסתרה אוטומטית),
// אוספים משותפים וייצוא Word, דירוג הוגן, שרשרת גרסאות, הצעות איחוד, בקשות נושא, שיתוף בין שבטים, והרשאות ו-IDOR בכל נתיב.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg, adminTok } = env;
let a, b, c, d, contentA;
const stages = (t) => JSON.stringify([{ name: "פתיחה", minutes: 10, content: t }]);
const mkAct = (title, owner, { status = "PUBLISHED", content = "משחק פתיחה", value = "אחריות" } = {}) =>
  Number(
    db
      .prepare("INSERT INTO activities (title, duration_min, age_group, leading_value, equipment, safety_notes, stages_json, methods_json, owner_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(title, 45, "ז'", value, "", "", stages(content), JSON.stringify(["משחק"]), owner, status, new Date().toISOString(), new Date().toISOString()).lastInsertRowid,
  );
const nick = (u, n) => call("PUT", "/api/c83/me/profile", u.token, { nick: n, bio: "" });

before(async () => {
  a = await reg("א");
  b = await reg("ב");
  c = await reg("ג");
  d = await reg("ד");
  contentA = await reg("תוכן");
  db.prepare("UPDATE users SET role = 'ADMIN', staff_role = 'CONTENT' WHERE id = ?").run(contentA.id);
});
after(() => env.close());

describe("83א. פרופיל עם כינוי בלבד", () => {
  it("בלי התחברות: 401", async () => {
    assert.equal((await call("GET", "/api/c83/me")).status, 401);
    assert.equal((await call("PUT", "/api/c83/me/profile", null, { nick: "abc" })).status, 401);
  });
  it("כינוי תקין נשמר, תפוס נדחה (בלי תלות באותיות גדולות)", async () => {
    assert.equal((await nick(a, "Guide_A")).status, 200);
    assert.equal((await nick(b, "guide_a")).status, 409);
    assert.equal((await nick(b, "guide_b")).status, 200);
    assert.equal((await nick(c, "guide_c")).status, 200);
  });
  it("כינוי לא יכול להיות שם המשתמש, וביו בלי טלפון", async () => {
    assert.equal((await nick(d, d.username)).body.error.code, "REAL_NAME");
    assert.equal((await call("PUT", "/api/c83/me/profile", d.token, { nick: "guide_d", bio: "התקשרו 050-1234567" })).body.error.code, "PII");
  });
  it("עמוד פרופיל ציבורי: כינוי ופעולות בלבד, בלי שם אמיתי", async () => {
    const r = await call("GET", "/api/c83/profiles/guide_a");
    assert.equal(r.status, 200);
    assert.equal(r.body.nick, "Guide_A");
    assert.ok(!r.raw.includes(a.username) && !r.raw.includes(a.name));
    assert.equal((await call("GET", "/api/c83/profiles/nobody_here")).status, 404);
  });
});

let pub, priv;
describe("83ב. פרסום לקהילה", () => {
  before(() => {
    pub = mkAct("משחק אמון", a.id);
    priv = mkAct("עם טלפון", a.id, { content: "התקשרו להורים 050-1234567" });
  });
  it("רק הבעלים רואה בדיקת פרסום (IDOR)", async () => {
    assert.equal((await call("GET", `/api/c83/activities/${pub}/publish-check`, b.token)).status, 404);
    const r = await call("GET", `/api/c83/activities/${pub}/publish-check`, a.token);
    assert.equal(r.status, 200);
    assert.equal(r.body.privacy.ok, true);
  });
  it("בלי כינוי אי אפשר לפרסם", async () => {
    const x = mkAct("של ד", d.id);
    assert.equal((await call("POST", `/api/c83/activities/${x}/publish`, d.token, {})).body.error.code, "NO_NICK");
  });
  it("פרטים אישיים חוסמים פרסום", async () => {
    const r = await call("POST", `/api/c83/activities/${priv}/publish`, a.token, {});
    assert.equal(r.status, 422);
    assert.equal(r.body.error.code, "PRIVACY");
  });
  it("נושא רגיש מחייב תגית", async () => {
    const s = mkAct("יום הזיכרון", a.id, { content: "שיחה על הנופלים" });
    const r = await call("POST", `/api/c83/activities/${s}/publish`, a.token, {});
    assert.equal(r.body.error.code, "SENSITIVE");
    assert.equal((await call("POST", `/api/c83/activities/${s}/publish`, a.token, { sensitive: ["loss"] })).status, 201);
    const feed = await call("GET", "/api/c83/feed?tab=new", b.token);
    assert.deepEqual(feed.body.items.find((x) => x.id === s).sensitive, ["אובדן ושכול"]);
  });
  it("לא אפשר לפרסם פעולה של מישהו אחר, או טיוטה", async () => {
    assert.equal((await call("POST", `/api/c83/activities/${pub}/publish`, b.token, {})).status, 404);
    const draft = mkAct("טיוטה", a.id, { status: "PENDING" });
    assert.equal((await call("POST", `/api/c83/activities/${draft}/publish`, a.token, {})).body.error.code, "NOT_IN_LIBRARY");
  });
  it("פרסום מופיע בפיד ובפרופיל, ועוקבים מקבלים התראה", async () => {
    assert.equal((await call("POST", "/api/c83/follows", b.token, { kind: "guide", target: "guide_a" })).status, 201);
    assert.equal((await call("POST", `/api/c83/activities/${pub}/publish`, a.token, {})).body.status, "published");
    assert.ok((await call("GET", "/api/c83/feed?tab=new", c.token)).body.items.some((x) => x.id === pub && x.nick === "Guide_A"));
    assert.ok((await call("GET", "/api/c83/profiles/guide_a")).body.posts.some((x) => x.id === pub));
    assert.ok((await call("GET", "/api/c83/feed?tab=following", b.token)).body.items.some((x) => x.id === pub));
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND text LIKE '%משחק אמון%'").get(b.id));
  });
  it("מעקב: לא אחרי עצמי, לא אחרי כינוי שלא קיים", async () => {
    assert.equal((await call("POST", "/api/c83/follows", a.token, { kind: "guide", target: "guide_a" })).status, 400);
    assert.equal((await call("POST", "/api/c83/follows", a.token, { kind: "guide", target: "ghost_x" })).status, 404);
    assert.equal((await call("POST", "/api/c83/follows", c.token, { kind: "topic", target: "אחריות" })).status, 201);
    assert.equal((await call("DELETE", "/api/c83/follows", c.token, { kind: "topic", target: "אחריות" })).status, 200);
  });
  it("ביטול שיתוף רק לבעלים", async () => {
    const x = mkAct("לביטול", a.id);
    await call("POST", `/api/c83/activities/${x}/publish`, a.token, {});
    assert.equal((await call("DELETE", `/api/c83/activities/${x}/publish`, b.token)).status, 404);
    assert.equal((await call("DELETE", `/api/c83/activities/${x}/publish`, a.token)).status, 200);
    assert.ok(!(await call("GET", "/api/c83/feed?tab=new", b.token)).body.items.some((i) => i.id === x));
  });
});

describe("83ג. תור אישור (אופציונלי)", () => {
  let q;
  it("רק אדמין משנה הגדרות ורואה את התור", async () => {
    assert.equal((await call("PUT", "/api/admin/c83/settings", b.token, { requireApproval: true })).status, 401);
    assert.equal((await call("GET", "/api/admin/c83/queue", b.token)).status, 401);
    assert.equal((await call("PUT", "/api/admin/c83/settings", adminTok, { requireApproval: true })).status, 200);
  });
  it("כשהתור פעיל, הפרסום ממתין ולא מופיע בפיד", async () => {
    q = mkAct("ממתינה", c.id);
    assert.equal((await call("POST", `/api/c83/activities/${q}/publish`, c.token, {})).body.status, "pending");
    assert.ok(!(await call("GET", "/api/c83/feed?tab=new", b.token)).body.items.some((x) => x.id === q));
    assert.ok((await call("GET", "/api/admin/c83/queue", adminTok)).body.posts.some((x) => x.id === q));
  });
  it("דחייה עם הערה מודיעה לכותב; אישור מפרסם", async () => {
    assert.equal((await call("POST", `/api/admin/c83/posts/${q}`, adminTok, { approve: false, note: "חסר סיכום" })).status, 200);
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND text LIKE '%חסר סיכום%'").get(c.id));
    await call("POST", `/api/c83/activities/${q}/publish`, c.token, {});
    assert.equal((await call("POST", `/api/admin/c83/posts/${q}`, contentA.token, { approve: true })).status, 200);
    assert.ok((await call("GET", "/api/c83/feed?tab=new", b.token)).body.items.some((x) => x.id === q));
    await call("PUT", "/api/admin/c83/settings", adminTok, { requireApproval: false });
  });
});

let comment;
describe("83ד. תגובות ודיווח", () => {
  it("רק משתמש עם כינוי מגיב; בעל הפעולה מקבל התראה", async () => {
    assert.equal((await call("POST", `/api/c83/activities/${pub}/comments`, d.token, { text: "עבד מעולה" })).body.error.code, "NO_NICK");
    const r = await call("POST", `/api/c83/activities/${pub}/comments`, b.token, { text: "עבד מעולה עם ז'" });
    assert.equal(r.status, 201);
    comment = r.body.id;
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'comment'").get(a.id));
  });
  it("תגובה עם טלפון או קישור נחסמת", async () => {
    assert.equal((await call("POST", `/api/c83/activities/${pub}/comments`, b.token, { text: "דברו איתי 050-1234567" })).status, 422);
    assert.equal((await call("POST", `/api/c83/activities/${pub}/comments`, b.token, { text: "ראו https://x.co" })).status, 400);
  });
  it("אי אפשר להגיב על פעולה שלא במאגר", async () => {
    const x = mkAct("פרטית", a.id, { status: "PENDING" });
    assert.equal((await call("POST", `/api/c83/activities/${x}/comments`, b.token, { text: "שלום שלום" })).status, 404);
    assert.equal((await call("GET", `/api/c83/activities/${x}/comments`, b.token)).status, 404);
  });
  it("מחיקה רק למגיב או לאדמין", async () => {
    assert.equal((await call("DELETE", `/api/c83/comments/${comment}`, c.token)).status, 404);
  });
  it("דיווח: לא על עצמי, פעם אחת, הסתרה אוטומטית אחרי 3", async () => {
    assert.equal((await call("POST", `/api/c83/comments/${comment}/report`, b.token, { reason: "spam" })).status, 400);
    assert.equal((await call("POST", `/api/c83/comments/${comment}/report`, a.token, { reason: "spam" })).body.hidden, false);
    assert.equal((await call("POST", `/api/c83/comments/${comment}/report`, a.token, { reason: "spam" })).status, 409);
    await call("POST", `/api/c83/comments/${comment}/report`, c.token, { reason: "rude" });
    const r = await call("POST", `/api/c83/comments/${comment}/report`, d.token, { reason: "other" });
    assert.equal(r.body.hidden, true);
    const list = await call("GET", `/api/c83/activities/${pub}/comments`, c.token);
    assert.ok(!list.body.items.some((x) => x.id === comment));
    const own = await call("GET", `/api/c83/activities/${pub}/comments`, b.token);
    assert.equal(own.body.items.find((x) => x.id === comment).hidden, true);
  });
  it("אדמין רואה בתור ומחזיר; דיווח 'פרטים של ילדים' מסתיר מיד", async () => {
    assert.ok((await call("GET", "/api/admin/c83/queue", adminTok)).body.comments.some((x) => x.id === comment && x.reports === 3));
    assert.equal((await call("POST", `/api/admin/c83/comments/${comment}`, adminTok, { hidden: false })).status, 200);
    assert.ok((await call("GET", `/api/c83/activities/${pub}/comments`, c.token)).body.items.some((x) => x.id === comment));
    const r = await call("POST", `/api/c83/comments/${comment}/report`, c.token, { reason: "privacy" });
    assert.equal(r.body.hidden, true);
  });
});

describe("83ה. אוספים משותפים", () => {
  let cid;
  before(() => {
    cid = Number(db.prepare("INSERT INTO collections (owner_id, name, created_at) VALUES (?,?,?)").run(a.id, "פעולות פתיחת שנה", new Date().toISOString()).lastInsertRowid);
    db.prepare("INSERT INTO collection_items (collection_id, activity_id, added_at) VALUES (?,?,?)").run(cid, pub, new Date().toISOString());
  });
  it("זר לא רואה ולא מוסיף (IDOR)", async () => {
    assert.equal((await call("GET", `/api/c83/collections/${cid}`, b.token)).status, 404);
    assert.equal((await call("POST", `/api/c83/collections/${cid}/items`, b.token, { activityId: pub })).status, 404);
    assert.equal((await call("POST", `/api/c83/collections/${cid}/members`, b.token, { username: c.username })).status, 404);
    assert.equal((await call("GET", `/api/c83/collections/${cid}/docx`, b.token)).status, 404);
  });
  it("שותף לקריאה רואה ולא עורך; שותף לעריכה מוסיף", async () => {
    assert.equal((await call("POST", `/api/c83/collections/${cid}/members`, a.token, { username: b.username })).status, 201);
    assert.equal((await call("POST", `/api/c83/collections/${cid}/members`, a.token, { username: c.username, canEdit: true })).status, 201);
    assert.ok((await call("GET", "/api/c83/collections", b.token)).body.shared.some((x) => x.id === cid));
    assert.equal((await call("GET", `/api/c83/collections/${cid}`, b.token)).body.canEdit, false);
    assert.equal((await call("POST", `/api/c83/collections/${cid}/items`, b.token, { activityId: pub })).status, 404);
    const other = mkAct("של ב", b.id);
    assert.equal((await call("POST", `/api/c83/collections/${cid}/items`, c.token, { activityId: other })).status, 201);
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND kind = 'use'").get(b.id));
    const priv2 = mkAct("פרטית", d.id, { status: "PENDING" });
    assert.equal((await call("POST", `/api/c83/collections/${cid}/items`, c.token, { activityId: priv2 })).status, 404);
  });
  it("שותף לא רואה את רשימת השותפים, ויכול לעזוב", async () => {
    assert.deepEqual((await call("GET", `/api/c83/collections/${cid}`, b.token)).body.members, []);
    assert.equal((await call("DELETE", `/api/c83/collections/${cid}/members/${c.id}`, b.token)).status, 404);
    assert.equal((await call("DELETE", `/api/c83/collections/${cid}/members/${b.id}`, b.token)).status, 200);
    assert.equal((await call("GET", `/api/c83/collections/${cid}`, b.token)).status, 404);
  });
  it("ייצוא Word עם קרדיט", async () => {
    const r = await call("GET", `/api/c83/collections/${cid}/docx`, c.token);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /wordprocessingml/);
  });
});

describe("83ו. דירוג הוגן", () => {
  it("לא דירוג עצמי, אחד לכל מדריך", async () => {
    assert.equal((await call("PUT", `/api/c83/activities/${pub}/rating`, a.token, { stars: 5 })).status, 400);
    await call("PUT", `/api/c83/activities/${pub}/rating`, b.token, { stars: 5 });
    await call("PUT", `/api/c83/activities/${pub}/rating`, b.token, { stars: 3 });
    const r = await call("PUT", `/api/c83/activities/${pub}/rating`, c.token, { stars: 4 });
    assert.deepEqual(r.body, { avg: 3.5, n: 2 });
    const g = await call("GET", `/api/c83/activities/${pub}/rating`, b.token);
    assert.equal(g.body.mine, 3);
    assert.equal((await call("PUT", `/api/c83/activities/${pub}/rating`, b.token, { stars: 9 })).status, 400);
    assert.equal((await call("PUT", `/api/c83/activities/${pub}/rating`, null, { stars: 4 })).status, 401);
  });
});

describe("83ז. שרשרת גרסאות והתראת שימוש", () => {
  it("העתקה והתאמה שומרות מקור ומודיעות לבעלים", async () => {
    const dup = await call("POST", `/api/activities/${pub}/duplicate`, b.token, {});
    assert.equal(dup.status, 201);
    assert.equal(db.prepare("SELECT forked_from FROM activities WHERE id = ?").get(dup.body.id).forked_from, pub);
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND text LIKE '%התאים את הפעולה שלך%'").get(a.id));
    db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = ?").run(dup.body.id);
    const l = await call("GET", `/api/c83/activities/${dup.body.id}/lineage`, c.token);
    assert.equal(l.body.from[0].id, pub);
    assert.equal(l.body.from[0].by, "Guide_A");
    assert.ok((await call("GET", `/api/c83/activities/${pub}/lineage`, c.token)).body.adaptations.some((x) => x.id === dup.body.id));
  });
});

describe("83ח. הצעות איחוד", () => {
  it("מדריך מציע, אדמין מאשר, הכפולה מועברת לארכיון", async () => {
    const x = mkAct("כפולה 1", b.id);
    const y = mkAct("כפולה 2", c.id);
    assert.equal((await call("POST", "/api/c83/merge-suggestions", d.token, { fromId: x, intoId: x, reason: "אותה פעולה" })).status, 400);
    const r = await call("POST", "/api/c83/merge-suggestions", d.token, { fromId: x, intoId: y, reason: "אותה פעולה בדיוק" });
    assert.equal(r.status, 201);
    assert.equal((await call("POST", "/api/c83/merge-suggestions", d.token, { fromId: x, intoId: y, reason: "אותה פעולה בדיוק" })).status, 409);
    assert.equal((await call("POST", `/api/admin/c83/merge/${r.body.id}`, d.token, { approve: true })).status, 401);
    assert.equal((await call("POST", `/api/admin/c83/merge/${r.body.id}`, adminTok, { approve: true })).status, 200);
    assert.equal(db.prepare("SELECT status FROM activities WHERE id = ?").get(x).status, "ARCHIVED");
  });
});

describe("83ט. בקשות נושא: לקחתי על עצמי ונוצר", () => {
  it("מחזור מלא עם התראה למבקש", async () => {
    const rid = Number(db.prepare("INSERT INTO topic_requests (user_id, text, created_at) VALUES (?,?,?)").run(d.id, "פעולה על התנדבות", new Date().toISOString()).lastInsertRowid);
    assert.equal((await call("POST", `/api/c83/requests/${rid}/claim`, b.token)).body.status, "IN_PROGRESS");
    assert.equal((await call("POST", `/api/c83/requests/${rid}/claim`, c.token)).status, 404);
    assert.equal((await call("POST", `/api/c83/requests/${rid}/done`, c.token, { activityId: pub })).status, 404);
    assert.equal((await call("POST", `/api/c83/requests/${rid}/done`, b.token, { activityId: pub })).status, 400, "פעולה של מישהו אחר");
    const mine = mkAct("התנדבות", b.id);
    assert.equal((await call("POST", `/api/c83/requests/${rid}/done`, b.token, { activityId: mine })).body.status, "DONE");
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND text LIKE '%התנדבות%'").get(d.id));
    const me = await call("GET", "/api/c83/me", b.token);
    assert.equal(me.body.stats.requestsDone, 1);
    assert.ok(me.body.contribution.points >= 8);
  });
});

describe("83י. שיתוף בין שבטים", () => {
  let sid, token;
  it("בעלים מבקש, אדמין מאשר, החבילה ציבורית בלי מזהים", async () => {
    assert.equal((await call("POST", `/api/c83/activities/${pub}/share-out`, b.token)).status, 404);
    const r = await call("POST", `/api/c83/activities/${pub}/share-out`, a.token);
    assert.equal(r.body.status, "pending");
    sid = r.body.id;
    const dec = await call("POST", `/api/admin/c83/shares/${sid}`, adminTok, { approve: true });
    token = dec.body.token;
    assert.ok(token.length >= 20);
    const p = await call("GET", `/api/c83/package/${token}`);
    assert.equal(p.status, 200);
    assert.equal(p.body.kind, "maoz-activity");
    assert.equal(p.body.credit.nick, "Guide_A");
    assert.ok(!("id" in p.body) && !("ownerId" in p.body));
    assert.equal((await call("GET", "/api/c83/package/aaaaaaaaaaaaaaaaaaaaaaaa")).status, 404);
    assert.ok((await call("GET", "/api/c83/my-shares", a.token)).body.some((s) => s.token === token));
    assert.deepEqual((await call("GET", "/api/c83/my-shares", b.token)).body, []);
  });
  it("ייבוא חבילה יוצר פעולה עם קרדיט, וחבילה עם פרטים אישיים נדחית", async () => {
    const pkg = (await call("GET", `/api/c83/package/${token}`)).body;
    const r = await call("POST", "/api/c83/import", c.token, { package: pkg });
    assert.equal(r.status, 201);
    const row = db.prepare("SELECT author, owner_id, tags_json FROM activities WHERE id = ?").get(r.body.id);
    assert.equal(row.owner_id, c.id);
    assert.match(row.author, /Guide_A/);
    assert.ok(JSON.parse(row.tags_json).includes("משבט אחר"));
    const bad = { ...pkg, stages: [{ name: "x", minutes: 5, content: "טלפון 050-1234567" }] };
    assert.equal((await call("POST", "/api/c83/import", c.token, { package: bad })).status, 422);
    assert.equal((await call("POST", "/api/c83/import", c.token, { package: { kind: "x" } })).status, 400);
  });
  it("ביטול השיתוף סוגר את הקישור", async () => {
    assert.equal((await call("POST", `/api/admin/c83/shares/${sid}/revoke`, adminTok)).status, 200);
    assert.equal((await call("GET", `/api/c83/package/${token}`)).status, 404);
  });
});

describe("83יא. פעולת השבוע והוצע לך", () => {
  it("בחירה ידנית של אדמין גוברת, ורק לפעולה משותפת", async () => {
    const x = mkAct("לא משותפת", a.id);
    assert.equal((await call("PUT", "/api/admin/c83/settings", adminTok, { weekPick: { id: x } })).status, 400);
    assert.equal((await call("PUT", "/api/admin/c83/settings", adminTok, { weekPick: { id: pub, note: "מומלצת" } })).status, 200);
    const w = await call("GET", "/api/c83/week", b.token);
    assert.equal(w.body.pick.id, pub);
    assert.equal(w.body.pick.manual, true);
    await call("PUT", "/api/admin/c83/settings", adminTok, { weekPick: null });
    const auto = await call("GET", "/api/c83/week", b.token);
    assert.equal(auto.status, 200);
  });
  it("הוצע לך: לפי הרצות, בלי פעולות של עצמי ובלי מה שהורץ", async () => {
    const empty = await call("GET", "/api/c83/feed?tab=forYou", d.token);
    assert.deepEqual(empty.body.items, []);
    assert.ok(empty.body.empty);
    const mine = mkAct("שלי של ד", d.id);
    db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at, engagement) VALUES (?,?,?,?,?)").run(mine, d.id, "2026-11-01", new Date().toISOString(), 3);
    const r = await call("GET", "/api/c83/feed?tab=forYou", d.token);
    assert.ok(r.body.items.length > 0);
    assert.ok(r.body.items.every((x) => x.id !== mine));
    assert.match(r.body.items[0].why, /אחריות|משחק/);
  });
});

describe("83יב. מטריצת הרשאות לנתיבי אדמין", () => {
  const routes = [
    ["GET", "/api/admin/c83/queue"],
    ["PUT", "/api/admin/c83/settings", {}],
    ["POST", "/api/admin/c83/posts/1", { approve: true }],
    ["POST", "/api/admin/c83/comments/1", { hidden: true }],
    ["POST", "/api/admin/c83/merge/1", { approve: false }],
    ["POST", "/api/admin/c83/shares/1", { approve: false }],
  ];
  for (const [m, p, body] of routes)
    it(`${m} ${p}`, async () => {
      assert.equal((await call(m, p, null, body)).status, 401);
      assert.ok([401, 403].includes((await call(m, p, b.token, body)).status));
      assert.ok([200, 404].includes((await call(m, p, adminTok, body)).status));
    });
});
