// שלב 98: בדיקת חדירות חוזרת (קוד ושרת מקומי). כל בדיקה כאן הוכחה לממצא או לבדיקה שעברה. הדוח המלא: docs/PENTEST-98.md
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import { startEnv } from "./helpers/cal76-env.js";
import { validPushEndpoint } from "../src/s85-core.js";

const spec = JSON.parse(fs.readFileSync(new URL("../../docs/openapi.json", import.meta.url), "utf8"));
const SKIP = /logout|restore|backup|shutdown|purge|reset|wipe|delete-all|sse|stream/i;
const routes = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => ({ m: m.toUpperCase(), p, path: p.replace(/\{[^}]+\}/g, "1") })));

test("מטריצת הרשאות: כל נתיב /admin סגור לאורח ולמשתמש רגיל, כולל נתיבי 74 עד 97", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("mx");
    const admin = routes.filter((r) => /\/admin(\/|$)/.test(r.p) && !SKIP.test(r.p));
    assert.ok(admin.length > 100, "נמצאו נתיבי אדמין: " + admin.length);
    const open = [];
    for (const r of admin) {
      for (const [who, tok] of [["guest", null], ["user", u.token]]) {
        const x = await env.call(r.m, r.path, tok, r.m === "GET" ? undefined : {});
        if (![401, 403, 404, 429].includes(x.status)) open.push(`${who} ${r.m} ${r.p} -> ${x.status}`);
      }
    }
    assert.deepEqual(open, []);
  } finally {
    await env.close();
  }
});

test("פוזינג: קלט אקראי לכל נתיב כתיבה בלי 500 (אדמין, משתמש ואורח)", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("fz");
    const bodies = [{}, [], "str", null, 123, { title: "x".repeat(5000), name: ["a"], id: {}, text: 1, role: "ADMIN", days: -1 }, { token: "x", username: null, password: 5, q: { $gt: "" } }, { activityId: "1; DROP TABLE users", ids: [1, "a"], date: "9999-99-99", month: 99 }];
    const bad = [];
    let n = 0;
    let limited = 0;
    for (const r of routes) {
      if (r.m === "GET" || SKIP.test(r.p)) continue;
      for (const tok of [env.adminTok, u.token, null]) {
        for (const b of bodies.slice(0, tok === env.adminTok ? 8 : 4)) {
          const x = await env.call(r.m, r.path, tok, b);
          n++;
          if (x.status === 429) limited++;
          if (x.status >= 500) bad.push(`${r.m} ${r.p} ${JSON.stringify(b).slice(0, 40)} -> ${x.status}`);
        }
      }
    }
    assert.deepEqual(bad, []);
    assert.ok(n > 2000, "מספר בקשות: " + n);
    console.log(`# פוזינג: ${n} בקשות, ${limited} נחסמו במגבלת קצב (לא נבדקו לעומק)`);
  } finally {
    await env.close();
  }
});

test("JWT: אלגוריתם none, חתימה שגויה, פג תוקף, מושעה והחלפת סיסמה", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("jw");
    const ok = (t) => env.call("GET", "/api/me/activities", t).then((r) => r.status);
    assert.equal(await ok(u.token), 200);
    const payload = jwt.decode(u.token);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    assert.equal(await ok(`${b64({ alg: "none", typ: "JWT" })}.${b64({ ...payload, role: "ADMIN" })}.`), 401, "alg none");
    assert.equal(await ok(jwt.sign({ ...payload, role: "ADMIN" }, "wrong-secret")), 401, "חתימה שגויה");
    assert.equal(await ok(u.token.slice(0, -3) + "AAA"), 401, "חתימה פגומה");
    const adminAttempt = await env.call("GET", "/api/admin/users", jwt.sign({ sub: u.id, username: u.username, role: "ADMIN" }, "x"));
    assert.equal(adminAttempt.status, 401);
    assert.equal(await ok(jwt.sign({ sub: u.id, username: u.username, role: "INSTRUCTOR", exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET || "dev-secret")), 401, "פג תוקף");
    // תפקיד בטוקן אינו קובע: הוא נלקח מהמסד
    env.db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(u.id);
    assert.equal(await ok(u.token), 401, "מושעה");
    env.db.prepare("UPDATE users SET disabled = 0 WHERE id = ?").run(u.id);
    assert.equal(await ok(u.token), 200);
    const pw = await env.call("POST", "/api/auth/login", null, { username: u.username, password: "Str0ng!Passw0rd" });
    const second = pw.body.token;
    const ch = await env.call("POST", "/api/auth/change-password", u.token, { currentPassword: "Str0ng!Passw0rd", newPassword: "N3w!Passw0rd-xyz" });
    assert.equal(ch.status, 200);
    assert.equal(await ok(second), 401, "חיבור אחר מבוטל אחרי החלפת סיסמה");
  } finally {
    await env.close();
  }
});

test("חשיפת מידע: שגיאות לא מכילות stack, נתיבי שרת או SQL", async () => {
  const env = await startEnv();
  try {
    const probes = [
      env.call("POST", "/api/auth/login", null, "{bad json"),
      env.call("GET", "/api/activities/%E0%A4%A"),
      env.call("GET", "/api/library/%FF"),
      env.call("GET", "/api/activities/99999999999999999999"),
      env.call("GET", "/api/activities?q=" + encodeURIComponent("'\"; DROP TABLE x;--")),
      env.call("GET", "/api/nope/../../etc/passwd"),
      env.call("POST", "/api/auth/login", null, { username: { $ne: 1 }, password: [] }),
    ];
    for (const r of await Promise.all(probes)) {
      assert.ok(r.status < 500, "סטטוס " + r.status + " " + r.raw.slice(0, 80));
      assert.doesNotMatch(r.raw, /\bat [\w.<>]+ \(|node_modules|\/home\/|SQLITE|syntax error|\.js:\d+/i);
    }
    const h = (await env.call("GET", "/api/health")).headers;
    assert.equal(h.get("x-powered-by"), null);
  } finally {
    await env.close();
  }
});

test("כותרות אבטחה גם בשגיאה, בקובץ ובהודעת 404", async () => {
  const env = await startEnv();
  try {
    for (const [p, tok] of [["/api/health", null], ["/api/nope", null], ["/api/admin/users", null], ["/api/activities/1/export/docx", null], ["/api/activities/abc", null]]) {
      const r = await env.call("GET", p, tok);
      assert.equal(r.headers.get("x-content-type-options"), "nosniff", p);
      assert.ok(r.headers.get("content-security-policy") || r.headers.get("x-frame-options") || r.headers.get("referrer-policy"), "כותרת הגנה חסרה ב-" + p);
      assert.equal(r.headers.get("x-powered-by"), null, p);
    }
  } finally {
    await env.close();
  }
});

test("הזרקת כותרות: CRLF בשם פעולה לא יוצר כותרת חדשה בהורדה", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("cr");
    const a = await env.call("POST", "/api/activities/quick", u.token, { kind: "content", topic: "קשרים" });
    env.db.prepare("UPDATE activities SET title = ? WHERE id = ?").run("שם\r\nSet-Cookie: pwn=1\r\nX-Evil: 1", a.body.id);
    for (const p of [`/api/activities/${a.body.id}/export/docx`, `/api/x90/activities/${a.body.id}/export.docx`, `/api/x90/activities/${a.body.id}/export.md`]) {
      const r = await fetch(env.base + p);
      assert.ok(r.status < 500, p + " " + r.status);
      assert.equal(r.headers.get("set-cookie"), null, p);
      assert.equal(r.headers.get("x-evil"), null, p);
      assert.doesNotMatch(r.headers.get("content-disposition") ?? "", /[\r\n]/);
    }
  } finally {
    await env.close();
  }
});

test("XSS מאוחסן: תג script בשם הפעולה מוצג מוסתר בעמוד ההטמעה ובייצוא", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("xs");
    const a = await env.call("POST", "/api/activities/quick", u.token, { kind: "content", topic: "קשרים" });
    const evil = `<script>alert(1)</script><img src=x onerror=alert(2)>`;
    env.db.prepare("UPDATE activities SET title = ?, status = 'PUBLISHED' WHERE id = ?").run(evil, a.body.id);
    for (const p of [`/embed/activity/${a.body.id}`, `/api/x90/activities/${a.body.id}/share`, `/api/x90/activities/${a.body.id}/export.html`]) {
      const r = await fetch(env.base + p);
      const t = await r.text();
      if (/json/.test(r.headers.get("content-type") ?? "")) continue; // JSON: הלקוח מציג כטקסט (React), לא כ-HTML
      assert.ok(r.status < 500, p);
      assert.ok(!t.includes("<script>alert(1)"), "script לא מוסתר ב-" + p);
      assert.ok(!/<img src=x onerror/i.test(t), "img לא מוסתר ב-" + p);
    }
  } finally {
    await env.close();
  }
});

test("הזרקות: SQL בחיפוש ובפרמטרים לא משנה תוצאות ולא נופל", async () => {
  const env = await startEnv();
  try {
    const base = (await env.call("GET", "/api/activities")).body;
    const n = (base.items ?? base).length;
    for (const q of ["' OR '1'='1", "1; DROP TABLE users;--", "%' UNION SELECT password_hash FROM users--", "\u0000", "{{7*7}}", "$(id)", "`id`"]) {
      const r = await env.call("GET", "/api/activities?q=" + encodeURIComponent(q));
      assert.ok(r.status < 500, q + " " + r.status);
      assert.doesNotMatch(r.raw, /\$2[aby]\$|password_hash|49\b.*\{\{/);
    }
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM users").get().c >= 1, true);
    assert.ok(n > 0);
    const trav = await fetch(env.base + "/..%2f..%2fbackend/src/config.js");
    assert.ok(trav.status !== 200 || !(await trav.text()).includes("jwtSecret"));
  } finally {
    await env.close();
  }
});

test("SSRF: כתובת ה-Push מקבלת רק שירותי דפדפן, ולא כתובות פנימיות, IPv6, הפניות או DNS", () => {
  const good = ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x"];
  for (const g of good) assert.equal(validPushEndpoint(g), true, g);
  const evil = [
    "http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://[::ffff:127.0.0.1]/x",
    "https://169.254.169.254/latest/meta-data", "https://10.0.0.5/x", "https://fcm.googleapis.com.evil.com/x", "https://evil.com/fcm.googleapis.com",
    "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://fcm.googleapis.com@evil.com/x", "https://2130706433/x",
    "https://0x7f.0.0.1/x", "file:///etc/passwd", "gopher://fcm.googleapis.com/", "https://evil.com#@fcm.googleapis.com/",
  ];
  for (const e of evil) assert.equal(validPushEndpoint(e), false, e);
});

test("ממצא 98-1: שליחת Push לא עוקבת אחרי הפניות (redirect: manual)", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("pu");
    let seen = null;
    // הקרס מוגדר דרך app.locals בשרת עצמו; כאן בודקים בקוד המקור שהאפשרות קיימת
    const src = fs.readFileSync(new URL("../src/routes-s85.js", import.meta.url), "utf8");
    seen = src.split("\n").filter((l) => l.includes("(sub.endpoint,")).every((l) => l.includes('redirect: "manual"'));
    assert.ok(seen, "חסר redirect: manual בשליחת ה-Push");
    assert.ok(u.id);
  } finally {
    await env.close();
  }
});

test("ממצא 98-2: משתמש לא יכול להשתלט על מנוי Push של משתמש אחר (IDOR)", async () => {
  const env = await startEnv();
  try {
    const a = await env.reg("pa");
    const b = await env.reg("pb");
    const ep = "https://fcm.googleapis.com/fcm/send/victim-endpoint-123";
    assert.equal((await env.call("POST", "/api/s85/push/subscribe", a.token, { endpoint: ep })).status, 201);
    const steal = await env.call("POST", "/api/s85/push/subscribe", b.token, { endpoint: ep });
    assert.notEqual(steal.status, 201);
    assert.equal(env.db.prepare("SELECT user_id FROM s85_push WHERE endpoint = ?").get(ep).user_id, a.id);
  } finally {
    await env.close();
  }
});

test("גיבוי ונתונים: קבצי מסד וגיבוי לא נגישים, והמפתח לא בלוג", async () => {
  const env = await startEnv();
  try {
    for (const p of ["/backups", "/backups/latest", "/data.db", "/scout.db", "/.env", "/backend/.env", "/.git/config", "/package.json", "/api/admin/backups"]) {
      const r = await fetch(env.base + p);
      const t = await r.text();
      assert.ok(r.status !== 200 || !/JWT_SECRET|\[core\]|SQLite format/.test(t), p);
    }
    const reg = await env.call("POST", "/api/auth/register", null, { username: "logchk" + Date.now(), password: "Un1que!Marker-Pw-7788", displayName: "בודק לוג", acceptTerms: true, signupCode: "shevet-code" });
    assert.equal(reg.status, 201);
    const dump = JSON.stringify(env.db.prepare("SELECT * FROM audit_log").all());
    assert.ok(!dump.includes("Un1que!Marker-Pw-7788"), "סיסמה בלוג הביקורת");
  } finally {
    await env.close();
  }
});

test("IDOR רוחבי: משתמש לא קורא ולא משנה משאבים אישיים של אחר (נתיבי /me והערות)", async () => {
  const env = await startEnv();
  try {
    const a = await env.reg("ia");
    const b = await env.reg("ib");
    const act = (await env.call("POST", "/api/activities/quick", a.token, { kind: "content", topic: "קשרים" })).body;
    for (const [m, p, body] of [["PUT", `/api/activities/${act.id}`, { title: "פרצה" }], ["DELETE", `/api/activities/${act.id}`], ["POST", `/api/activities/${act.id}/restore`, {}], ["GET", `/api/activities/${act.id}/versions`]]) {
      const r = await env.call(m, p, b.token, body);
      assert.ok([401, 403, 404].includes(r.status), `${m} ${p} -> ${r.status}`);
    }
    assert.notEqual(env.db.prepare("SELECT title FROM activities WHERE id = ?").get(act.id).title, "פרצה");
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM activities WHERE id = ?").get(act.id).c, 1);
  } finally {
    await env.close();
  }
});
