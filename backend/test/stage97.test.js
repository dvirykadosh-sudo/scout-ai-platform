// שלב 97: עבודת צוות בשבט (שרת): תפקידים, בידוד בין צוותים, הזמנות חד-פעמיות, אישור, הערות, נעילה, העברת מקל.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startEnv } from "./helpers/cal76-env.js";
import { can, expandYear, touchLock } from "../src/team97.js";

test("can ו-expandYear: יחידות", () => {
  assert.ok(can("manager", "editor") && can("editor", "editor") && !can("viewer", "editor") && !can(null, "viewer"));
  const y = expandYear([{ title: "ב", month: 12, day: 1 }, { title: "א", month: 3, day: 5 }], 2027);
  assert.deepEqual(y.map((i) => i.date), ["2027-03-05", "2027-12-01"]);
});

test("API: תפקידים, בידוד, הזמנה חד-פעמית וזרימת אישור", async () => {
  const env = await startEnv();
  try {
    const { call, reg, db } = env;
    const mgr = await reg("מנהלת");
    const ed = await reg("עורך");
    const vw = await reg("צופה");
    const out = await reg("זר");
    const T = "/api/team97";

    assert.equal((await call("GET", `${T}/teams`)).status, 401);
    assert.equal((await call("POST", `${T}/teams`, mgr.token, { name: "x" })).status, 400);
    const tid = (await call("POST", `${T}/teams`, mgr.token, { name: "צוות כיתה ח", kind: "grade" })).body.id;
    assert.ok(tid);

    // הזמנה: רק מנהל יוצר, חד-פעמית, ולא נשמר אסימון גלוי
    assert.equal((await call("POST", `${T}/teams/${tid}/invites`, out.token, { role: "editor" })).status, 404);
    const inv = (await call("POST", `${T}/teams/${tid}/invites`, mgr.token, { role: "editor" })).body;
    assert.ok(inv.token && inv.expiresAt);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM t97_invites WHERE token_hash = ?").get(inv.token).c, 0);
    assert.equal((await call("POST", `${T}/join`, ed.token, { token: inv.token })).body.role, "editor");
    assert.equal((await call("POST", `${T}/join`, out.token, { token: inv.token })).status, 400, "חד-פעמית");
    assert.equal((await call("POST", `${T}/join`, out.token, { token: "x".repeat(20) })).status, 400);
    const inv2 = (await call("POST", `${T}/teams/${tid}/invites`, mgr.token, { role: "viewer" })).body;
    await call("POST", `${T}/join`, vw.token, { token: inv2.token });
    const expired = (await call("POST", `${T}/teams/${tid}/invites`, mgr.token, { role: "editor" })).body;
    db.prepare("UPDATE t97_invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE used_at IS NULL").run();
    assert.equal((await call("POST", `${T}/join`, out.token, { token: expired.token })).status, 400, "פג תוקף");

    // בידוד: זר מקבל 404 בכל נתיב צוות
    for (const p of [`teams/${tid}`, `teams/${tid}/activities`, `teams/${tid}/tasks`, `teams/${tid}/schedule`, `teams/${tid}/log`, `teams/${tid}/summary`]) assert.equal((await call("GET", `${T}/${p}`, out.token)).status, 404, p);
    assert.equal((await call("GET", `${T}/teams`, out.token)).body.length, 0);

    // שיתוף פעולה: רק בעלים, צופה לא יכול
    const act = (await call("POST", "/api/activities/quick", ed.token, { kind: "content", topic: "קשרים" })).body;
    const actM = (await call("POST", "/api/activities/quick", mgr.token, { kind: "content", topic: "ניווט" })).body;
    assert.equal((await call("POST", `${T}/teams/${tid}/activities`, vw.token, { activityId: act.id })).status, 403);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities`, mgr.token, { activityId: act.id })).status, 403, "לא הבעלים");
    assert.equal((await call("POST", `${T}/teams/${tid}/activities`, ed.token, { activityId: act.id, tags: ["שנה"] })).status, 201);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities`, ed.token, { activityId: act.id })).status, 409);

    // טיוטה גלויה רק לבעלים ולמנהל
    assert.equal((await call("GET", `${T}/teams/${tid}/activities`, vw.token)).body.length, 0);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities/${act.id}`, vw.token)).status, 404);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities`, mgr.token)).body.length, 1);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities/${act.id}`, ed.token)).status, 200);

    // אישור: שליחה, עורך לא מאשר, החזרה דורשת הערה, אישור
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/review`, mgr.token, { decision: "approve" })).status, 409, "לא נשלחה");
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/submit`, mgr.token)).status, 404, "לא בעל הפעולה");
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/submit`, ed.token)).status, 200);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/review`, ed.token, { decision: "approve" })).status, 403);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/review`, mgr.token, { decision: "return" })).status, 400);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/review`, mgr.token, { decision: "return", note: "חסר ציוד" })).body.status, "returned");
    assert.equal((await call("GET", `${T}/teams/${tid}/activities`, ed.token)).body[0].reviewNote, "חסר ציוד");
    await call("POST", `${T}/teams/${tid}/activities/${act.id}/submit`, ed.token);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/review`, mgr.token, { decision: "approve" })).body.status, "approved");
    assert.equal((await call("GET", `${T}/teams/${tid}/activities`, vw.token)).body.length, 1, "מאושרת גלויה לצופה");

    // הערות ואזכורים: צופה לא כותב, אזכור רק לחבר צוות
    const cm = (await call("POST", `${T}/teams/${tid}/activities/${act.id}/comments`, mgr.token, { text: `@${ed.username} @${out.username} שימו לב` })).body;
    assert.deepEqual(cm.mentioned, [ed.username]);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/comments`, vw.token, { text: "היי" })).status, 403);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/comments`, ed.token, { text: "תשובה", parentId: cm.id })).status, 201);
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/comments`, ed.token, { text: "x", parentId: 99999 })).status, 400);
    assert.equal((await call("PUT", `${T}/teams/${tid}/comments/${cm.id}/resolve`, ed.token, { resolved: true })).status, 200);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities/${act.id}/comments`, vw.token)).body.length, 2);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities/${act.id}/comments`, out.token)).status, 404);

    // IDOR: פעולה של צוות אחר לא נגישה דרך צוות שלי
    const tid2 = (await call("POST", `${T}/teams`, out.token, { name: "צוות זר" })).body.id;
    assert.equal((await call("GET", `${T}/teams/${tid2}/activities/${act.id}`, out.token)).status, 404);
    assert.equal((await call("GET", `${T}/teams/${tid}/activities/${act.id}`, out.token)).status, 404);
    assert.equal((await call("POST", `${T}/teams/${tid2}/activities`, out.token, { activityId: act.id })).status, 403);

    // משימות ויומן: אחראי חייב להיות חבר
    assert.equal((await call("POST", `${T}/teams/${tid}/tasks`, ed.token, { title: "להדפיס", assigneeId: out.id })).status, 400);
    const task = (await call("POST", `${T}/teams/${tid}/tasks`, ed.token, { title: "להדפיס", assigneeId: mgr.id, due: "2027-01-05" })).body.id;
    assert.equal((await call("POST", `${T}/teams/${tid}/tasks`, vw.token, { title: "x" })).status, 403);
    assert.equal((await call("PUT", `${T}/teams/${tid}/tasks/${task}`, mgr.token, { status: "doing" })).status, 200);
    assert.equal((await call("DELETE", `${T}/teams/${tid}/tasks/${task}`, vw.token)).status, 403);
    assert.equal((await call("POST", `${T}/teams/${tid}/schedule`, ed.token, { title: "פעולת שבט", date: "2027-01-10", userId: ed.id, activityId: act.id })).status, 201);
    assert.equal((await call("GET", `${T}/teams/${tid}/schedule?month=2027-01`, vw.token)).body.length, 1);
    assert.equal((await call("PUT", `${T}/teams/${tid}/attendance`, ed.token, { date: "2027-01-10", userIds: [ed.id, out.id] })).status, 400);
    assert.equal((await call("PUT", `${T}/teams/${tid}/attendance`, ed.token, { date: "2027-01-10", userIds: [ed.id, mgr.id] })).status, 200);

    // תבנית שנה: רק מנהל כותב
    assert.equal((await call("PUT", `${T}/teams/${tid}/year`, ed.token, { items: [] })).status, 403);
    assert.equal((await call("PUT", `${T}/teams/${tid}/year`, mgr.token, { items: [{ title: "מחנה", month: 7, day: 1 }] })).status, 200);
    assert.equal((await call("GET", `${T}/teams/${tid}/year?year=2028`, vw.token)).body.expanded[0].date, "2028-07-01");

    // יומן וסיכום: מנהל בלבד, בלי תוכן הערות
    assert.equal((await call("GET", `${T}/teams/${tid}/log`, ed.token)).status, 403);
    const log = (await call("GET", `${T}/teams/${tid}/log`, mgr.token)).body;
    assert.ok(log.length >= 5 && !JSON.stringify(log).includes("שימו לב"));
    assert.equal((await call("GET", `${T}/teams/${tid}/summary`, ed.token)).status, 403);
    assert.ok((await call("GET", `${T}/teams/${tid}/summary`, mgr.token)).body.members.length === 3);

    // ייצוא Word של מאושרות
    assert.equal((await call("GET", `${T}/teams/${tid2}/export/word`, mgr.token)).status, 404);

    // נעילה רכה
    assert.equal((await call("POST", `${T}/teams/${tid}/activities/${act.id}/lock`, ed.token)).body.mine, true);
    const l2 = (await call("POST", `${T}/teams/${tid}/activities/${act.id}/lock`, mgr.token)).body;
    assert.equal(l2.mine, false);
    assert.ok(l2.holder);
    assert.equal(touchLock(db, tid, act.id, mgr.id, Date.now() + 120_000).mine, true, "נעילה פגה");

    // תפקידים: מנהל אחרון לא יורד, שינוי תפקיד
    assert.equal((await call("PUT", `${T}/teams/${tid}/members/${mgr.id}`, mgr.token, { role: "editor" })).status, 409);
    assert.equal((await call("PUT", `${T}/teams/${tid}/members/${vw.id}`, ed.token, { role: "editor" })).status, 403);
    assert.equal((await call("PUT", `${T}/teams/${tid}/members/${vw.id}`, mgr.token, { role: "editor" })).status, 200);
    assert.equal((await call("DELETE", `${T}/teams/${tid}/members/${mgr.id}`, mgr.token)).status, 409);

    // העברת מקל ועזיבה: הפעולה, המשימות והשיבוצים עוברים
    assert.equal((await call("POST", `${T}/teams/${tid}/handoff`, ed.token, { toUserId: out.id })).status, 400, "נמען לא בצוות");
    const h = (await call("POST", `${T}/teams/${tid}/handoff`, ed.token, { toUserId: vw.id })).body;
    assert.equal(h.activities, 1);
    assert.equal(db.prepare("SELECT owner_id FROM activities WHERE id = ?").get(act.id).owner_id, vw.id);
    assert.equal((await call("POST", `${T}/teams/${tid}/leave`, ed.token, { action: "take" })).status, 200);
    assert.equal((await call("GET", `${T}/teams/${tid}`, ed.token)).status, 404, "אחרי עזיבה אין גישה");
    assert.equal((await call("GET", `${T}/teams/${tid}/activities`, vw.token)).body.length, 1, "הפעולה נשארה בצוות אחרי העברה");
    assert.equal((await call("POST", `${T}/teams/${tid}/activities`, mgr.token, { activityId: actM.id })).status, 201);
  } finally {
    await env.close();
  }
});

test("Word של תוכנית הצוות רק אחרי שיש פעולה מאושרת", async () => {
  const env = await startEnv();
  try {
    const { call, reg } = env;
    const m = await reg("מנהל2");
    const tid = (await call("POST", "/api/team97/teams", m.token, { name: "צוות ג" })).body.id;
    assert.equal((await call("GET", `/api/team97/teams/${tid}/export/word`, m.token)).status, 409);
    const a = (await call("POST", "/api/activities/quick", m.token, { kind: "content", topic: "קשרים" })).body;
    await call("POST", `/api/team97/teams/${tid}/activities`, m.token, { activityId: a.id });
    await call("POST", `/api/team97/teams/${tid}/activities/${a.id}/submit`, m.token);
    assert.equal((await call("POST", `/api/team97/teams/${tid}/activities/${a.id}/review`, m.token, { decision: "approve" })).status, 200);
    const r = await fetch(`${env.base}/api/team97/teams/${tid}/export/word`, { headers: { Authorization: `Bearer ${m.token}` } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /wordprocessingml/);
  } finally {
    await env.close();
  }
});

test("מחיקת חשבון לא נכשלת בגלל נתוני צוות", async () => {
  const env = await startEnv();
  try {
    const { call, reg, db } = env;
    const m = await reg("למחיקה");
    const tid = (await call("POST", "/api/team97/teams", m.token, { name: "צוות מחיקה" })).body.id;
    const a = (await call("POST", "/api/activities/quick", m.token, { kind: "content", topic: "קשרים" })).body;
    await call("POST", `/api/team97/teams/${tid}/activities`, m.token, { activityId: a.id });
    await call("POST", `/api/team97/teams/${tid}/tasks`, m.token, { title: "משימה", assigneeId: m.id });
    db.prepare("DELETE FROM users WHERE id = ?").run(m.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM t97_members WHERE user_id = ?").get(m.id).c, 0);
  } finally {
    await env.close();
  }
});
