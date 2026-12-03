// שלב 86: נגישות. Word נגיש (כותרות אמיתיות, שפה עברית, שורת כותרת בטבלה, מטא-נתונים),
// העדפות נוחות מורחבות (200%, דיסלקציה, עברית פשוטה, הודעות שנשארות), והארכת התחברות.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import JSZip from "jszip";
import { startEnv } from "./helpers/cal76-env.js";

let env;
before(async () => {
  env = await startEnv();
});
after(() => env.close());

describe("שלב 86: Word נגיש", () => {
  it("כותרות Heading1/Heading2, שפה he-IL, שורת כותרת בטבלה ומטא-נתונים", async () => {
    const { buildDocx } = await import("../src/docx.js");
    const { getActivity } = await import("../src/activities.js");
    const buf = await buildDocx(getActivity(env.db, 1));
    const z = await JSZip.loadAsync(buf);
    const doc = await z.file("word/document.xml").async("string");
    const styles = await z.file("word/styles.xml").async("string");
    const core = await z.file("docProps/core.xml").async("string");
    assert.ok(/w:pStyle w:val="Heading1"/.test(doc), "כותרת ראשית");
    assert.ok(/w:pStyle w:val="Heading2"/.test(doc), "כותרות סעיפים");
    assert.ok(/w:bidi="he-IL"/.test(styles), "שפת ברירת מחדל עברית");
    assert.ok(/w:styleId="Heading1"/.test(styles) && /w:styleId="Heading2"/.test(styles));
    if (doc.includes("<w:tbl>")) assert.ok(doc.includes("<w:tblHeader"), "שורת כותרת חוזרת");
    assert.ok(/<dc:title>[^<]+<\/dc:title>/.test(core), "כותרת המסמך במאפיינים");
  });

  it("חוברת: גם השער הוא כותרת", async () => {
    const { buildBookletDocx } = await import("../src/docx.js");
    const { getActivity } = await import("../src/activities.js");
    const buf = await buildBookletDocx([getActivity(env.db, 1)], "חוברת בדיקה");
    const doc = await (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");
    assert.ok(/w:pStyle w:val="Heading1"/.test(doc));
  });

  it("ייצוא מה-API מחזיר את אותו Word נגיש", async () => {
    const r = await fetch(env.base + "/api/activities/1/export/docx");
    assert.equal(r.status, 200);
    const doc = await (await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()))).file("word/document.xml").async("string");
    assert.ok(doc.includes("Heading2"));
  });
});

describe("שלב 86: העדפות נוחות מורחבות", () => {
  it("נשמרות 200%, דיסלקציה, עברית פשוטה והודעות שנשארות", async () => {
    const u = await env.reg("a86c");
    const put = await env.call("PUT", "/api/lux/comfort", u.token, { fs: "200", dyslexia: true, plain: true, toastHold: true });
    assert.equal(put.status, 200, put.raw);
    const g = await env.call("GET", "/api/lux/comfort", u.token);
    assert.equal(g.body.prefs.fs, "200");
    assert.equal(g.body.prefs.dyslexia, true);
    assert.equal(g.body.prefs.plain, true);
    assert.equal(g.body.prefs.toastHold, true);
  });
  it("ערך גודל לא מוכר ושדה זר נדחים", async () => {
    const u = await env.reg("a86d");
    assert.equal((await env.call("PUT", "/api/lux/comfort", u.token, { fs: "300" })).status, 400);
    assert.equal((await env.call("PUT", "/api/lux/comfort", u.token, { hack: true })).status, 400);
  });
});

describe("שלב 86: הארכת התחברות", () => {
  it("בלי התחברות: 401", async () => {
    assert.equal((await env.call("POST", "/api/auth/extend", null)).status, 401);
  });
  it("מחזיר אסימון חדש שעובד, עם אותו מכשיר (sid)", async () => {
    const u = await env.reg("a86s");
    const login = await env.call("POST", "/api/auth/login", null, { username: u.username, password: "Str0ng!Passw0rd" });
    const tok = login.body.token;
    const r = await env.call("POST", "/api/auth/extend", tok);
    assert.equal(r.status, 200, r.raw);
    assert.ok(r.body.token && r.body.expiresAt);
    assert.ok(new Date(r.body.expiresAt).getTime() > Date.now());
    assert.equal(jwt.decode(r.body.token).sid, jwt.decode(tok).sid);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal((await env.call("GET", "/api/auth/me", r.body.token)).status, 200);
  });
  it("מכשיר שנותק: גם האסימון המוארך לא עובד", async () => {
    const u = await env.reg("a86r");
    const login = await env.call("POST", "/api/auth/login", null, { username: u.username, password: "Str0ng!Passw0rd" });
    const tok = login.body.token;
    const sid = jwt.decode(tok).sid;
    const r = await env.call("POST", "/api/auth/extend", tok);
    assert.equal(r.status, 200);
    if (sid) {
      env.db.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE id = ?").run(new Date().toISOString(), sid);
      assert.equal((await env.call("GET", "/api/auth/me", r.body.token)).status, 401);
      assert.equal((await env.call("POST", "/api/auth/extend", r.body.token)).status, 401);
    }
  });
  it("חשבון מושעה לא מאריך", async () => {
    const u = await env.reg("a86x");
    env.db.prepare("UPDATE users SET suspended_until = ? WHERE id = ?").run(new Date(Date.now() + 86_400_000).toISOString(), u.id);
    const r = await env.call("POST", "/api/auth/extend", u.token);
    assert.ok([401, 403].includes(r.status), String(r.status));
  });
});
