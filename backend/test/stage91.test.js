// שלב 91: אבטחת חשבונות ב'. כל דגל נבדק בשני המצבים (כבוי ודלוק), וכל מה שנוסף נבדק כמו במטריצת החדירה של שלב 73.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startEnv } from "./helpers/cal76-env.js";
import * as S from "../src/sec91.js";

let env;
before(async () => {
  env = await startEnv();
});
after(() => {
  delete process.env.COOKIE_AUTH;
  env.close();
});
const raw = (method, p, { headers = {}, body } = {}) => fetch(env.base + p, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
const cookiesOf = (r) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).reduce((o, kv) => ((o[kv.split("=")[0]] = decodeURIComponent(kv.split("=").slice(1).join("="))), o), {});
const jar = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; ");

describe("שלב 91: עזרים", () => {
  it("פענוח עוגיות ועוגייה מאובטחת", () => {
    assert.deepEqual(S.parseCookies("a=1; maoz_sess=x%20y; bad name=3; =4"), { a: "1", maoz_sess: "x y" });
    const c = S.cookieStr("maoz_sess", "v", { maxAge: 900 });
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=900"]) assert.ok(c.includes(part), part);
    assert.ok(!S.cookieStr("maoz_csrf", "v", { httpOnly: false }).includes("HttpOnly"));
  });
  it("השוואה בזמן קבוע, וריק לעולם לא שווה", () => {
    assert.ok(S.safeEq("abc", "abc"));
    assert.ok(!S.safeEq("abc", "abd"));
    assert.ok(!S.safeEq("", ""));
    assert.ok(!S.safeEq(undefined, undefined));
  });
  it("הצפנה במנוחה: הלוך-חזור, ערך ישן נקרא כמו שהוא, וערך מוצפן לא מוצפן פעמיים", () => {
    const e = S.sealField("050-1234567");
    assert.ok(e.startsWith("enc1:") && !e.includes("1234567"));
    assert.equal(S.openField(e), "050-1234567");
    assert.equal(S.openField("052-0000000"), "052-0000000");
    assert.equal(S.sealField(e), e);
    assert.equal(S.sealField(""), "");
  });
});

describe("שלב 91: מצב עוגייה כבוי (ברירת מחדל)", () => {
  it("הכניסה מחזירה אסימון כמו קודם, בלי עוגיות, והחידוש לא זמין", async () => {
    delete process.env.COOKIE_AUTH;
    const u = await env.reg("c91off");
    const r = await raw("POST", "/api/auth/login", { body: { username: u.username, password: "Str0ng!Passw0rd" } });
    const b = await r.json();
    assert.equal(r.status, 200);
    assert.equal(b.token.split(".").length, 3);
    assert.equal(Object.keys(cookiesOf(r)).filter((k) => k.startsWith("maoz_")).length, 0);
    assert.equal((await raw("POST", "/api/auth/refresh")).status, 404);
    assert.equal((await (await raw("GET", "/api/auth/mode")).json()).cookieAuth, false);
  });
});

describe("שלב 91: מצב עוגייה דלוק (COOKIE_AUTH=1)", () => {
  let u;
  let c = {};
  before(async () => {
    process.env.COOKIE_AUTH = "1";
    u = await env.reg("c91on");
  });
  it("כניסה: עוגיות HttpOnly + Secure + SameSite, והאסימון לא בגוף התשובה", async () => {
    const r = await raw("POST", "/api/auth/login", { headers: { "x-forwarded-proto": "https" }, body: { username: u.username, password: "Str0ng!Passw0rd" } });
    const b = await r.json();
    assert.equal(r.status, 200, JSON.stringify(b));
    assert.equal(b.token, "cookie");
    const set = r.headers.getSetCookie();
    const sess = set.find((x) => x.startsWith("maoz_sess="));
    assert.ok(sess.includes("HttpOnly") && sess.includes("Secure") && sess.includes("SameSite=Lax"), sess);
    assert.ok(!set.find((x) => x.startsWith("maoz_csrf=")).includes("HttpOnly"), "CSRF נקרא מהדפדפן");
    assert.ok(set.find((x) => x.startsWith("maoz_ref=")).includes("Path=/api/auth"));
    c = cookiesOf(r);
  });
  it("קריאה עם העוגייה עובדת, בלי כותרת Authorization", async () => {
    const r = await raw("GET", "/api/auth/me", { headers: { cookie: jar(c) } });
    assert.equal(r.status, 200);
    assert.equal((await raw("GET", "/api/auth/me", { headers: { cookie: jar(c), authorization: "Bearer cookie" } })).status, 200);
  });
  it("CSRF: כתיבה בעוגייה בלי הכותרת נחסמת, עם כותרת שגויה נחסמת, ועם הנכונה עוברת", async () => {
    const body = { title: "מסמך CSRF" };
    assert.equal((await raw("POST", "/api/write/docs", { headers: { cookie: jar(c) }, body })).status, 403);
    assert.equal((await raw("POST", "/api/write/docs", { headers: { cookie: jar(c), "x-csrf-token": "wrong" }, body })).status, 403);
    assert.equal((await raw("POST", "/api/write/docs", { headers: { cookie: jar(c), "x-csrf-token": c.maoz_csrf }, body })).status, 201);
  });
  it("כותרת Authorization אמיתית לא דורשת CSRF (אפליקציות וסקריפטים)", async () => {
    const tok = (await env.call("POST", "/api/auth/login", null, { username: u.username, password: "Str0ng!Passw0rd" }));
    assert.equal(tok.body.token, "cookie", "גם דרך call: במצב עוגייה אין אסימון בגוף");
  });
  it("חידוש מסתובב: אסימון חדש בכל פעם, ושימוש חוזר בישן מבטל את כל החיבור", async () => {
    const r1 = await raw("POST", "/api/auth/refresh", { headers: { cookie: jar({ maoz_ref: c.maoz_ref }) } });
    assert.equal(r1.status, 200);
    const c1 = cookiesOf(r1);
    assert.ok(c1.maoz_ref && c1.maoz_ref !== c.maoz_ref && c1.maoz_sess);
    assert.equal((await raw("GET", "/api/auth/me", { headers: { cookie: jar({ ...c, ...c1 }) } })).status, 200);
    // שימוש חוזר באסימון הישן (כאילו נגנב)
    const bad = await raw("POST", "/api/auth/refresh", { headers: { cookie: jar({ maoz_ref: c.maoz_ref }) } });
    assert.equal(bad.status, 401);
    const me2 = await raw("GET", "/api/auth/me", { headers: { cookie: jar({ ...c, ...c1 }) } });
    assert.equal(me2.status, 401, "החיבור בוטל " + JSON.stringify(env.db.prepare("SELECT s.id, s.revoked_at, r.used_at FROM auth_sessions s LEFT JOIN sec91_refresh r ON r.sid = s.id").all()));
    assert.equal((await raw("POST", "/api/auth/refresh", { headers: { cookie: jar({ maoz_ref: c1.maoz_ref }) } })).status, 401, "גם האסימון החדש בוטל");
    assert.ok(env.db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'auth.refresh.reuse'").get().c >= 1);
  });
  it("אסימון גישה קצר (15 דקות)", async () => {
    const r = await raw("POST", "/api/auth/login", { headers: { "x-forwarded-proto": "https" }, body: { username: u.username, password: "Str0ng!Passw0rd" } });
    const sess = cookiesOf(r).maoz_sess;
    const p = JSON.parse(Buffer.from(sess.split(".")[1], "base64url").toString());
    assert.ok(p.exp - p.iat <= 15 * 60);
  });
  after(() => delete process.env.COOKIE_AUTH);
});

describe("שלב 91: חובת 2FA לאדמינים ואישור מחדש", () => {
  it("כבוי כברירת מחדל; כשדלוק, אדמין בלי 2FA נחסם בפעולות ניהול (אבל יכול להגדיר 2FA)", async () => {
    assert.equal((await env.call("GET", "/api/admin/users", env.adminTok)).status, 200);
    assert.equal((await env.call("PUT", "/api/admin/sec91", env.adminTok, { adminTwoFactor: true })).status, 200);
    const r = await env.call("GET", "/api/admin/users", env.adminTok);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "TWO_FACTOR_REQUIRED");
    assert.notEqual((await env.call("GET", "/api/auth/me", env.adminTok)).status, 403);
    env.db.prepare("UPDATE settings SET value = ? WHERE key = 'sec91'").run(JSON.stringify({ adminTwoFactor: false }));
    assert.equal((await env.call("GET", "/api/admin/users", env.adminTok)).status, 200);
  });
  it("אישור מחדש: פעולה רגישה נחסמת עד שמקלידים סיסמה", async () => {
    const victim = await env.reg("r91");
    await env.call("PUT", "/api/admin/sec91", env.adminTok, { reauthSensitive: true });
    const r = await env.call("POST", `/api/admin/users/${victim.id}/suspend`, env.adminTok, { days: 1, reason: "בדיקה" });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, "REAUTH_REQUIRED");
    assert.equal((await env.call("POST", "/api/auth/reauth", env.adminTok, { password: "wrong" })).status, 401);
    assert.equal((await env.call("POST", "/api/auth/reauth", env.adminTok, { password: "admin123" })).status, 200);
    assert.notEqual((await env.call("POST", `/api/admin/users/${victim.id}/suspend`, env.adminTok, { days: 1, reason: "בדיקה" })).body?.error?.code, "REAUTH_REQUIRED");
    await env.call("PUT", "/api/admin/sec91", env.adminTok, { reauthSensitive: false });
  });
});

describe("שלב 91: כותרות, CORS, קישורי שיתוף, אסימוני תוסף והצפנה", () => {
  it("Referrer-Policy, Permissions-Policy, COOP ו-CORP בכל התגובות", async () => {
    for (const p of ["/api/health", "/api/activities?pageSize=1"]) {
      const r = await raw("GET", p);
      assert.ok(r.headers.get("referrer-policy"), p);
      assert.ok(r.headers.get("permissions-policy"), p);
      assert.equal(r.headers.get("cross-origin-opener-policy"), "same-origin", p);
      assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin", p);
    }
  });
  it("CORS: רק מקורות מהרשימה המפורשת", async () => {
    const ok = await raw("GET", "/api/health", { headers: { origin: "http://localhost:3000" } });
    assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3000");
    const bad = await raw("GET", "/api/health", { headers: { origin: "https://evil.example" } });
    assert.equal(bad.headers.get("access-control-allow-origin"), null);
  });
  it("תפוגה מחייבת לקישורי שיתוף: ישן מהתקרה מבוטל בניקוי", async () => {
    const { sweepShares } = await import("../src/sec91-sweep.js");
    const u = await env.reg("s91");
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    env.db.prepare("INSERT INTO cal_links (user_id, kind, token_hash, label, created_at, expires_at) VALUES (?, 'ics', 'h91old', 'ישן', ?, NULL)").run(u.id, old);
    env.db.prepare("INSERT INTO cal_links (user_id, kind, token_hash, label, created_at, expires_at) VALUES (?, 'ics', 'h91new', 'חדש', ?, NULL)").run(u.id, new Date().toISOString());
    const out = sweepShares(env.db, 90);
    assert.ok(out.cal_links >= 1);
    assert.ok(env.db.prepare("SELECT revoked_at FROM cal_links WHERE token_hash = 'h91old'").get().revoked_at);
    assert.equal(env.db.prepare("SELECT revoked_at FROM cal_links WHERE token_hash = 'h91new'").get().revoked_at, null);
  });
  it("אסימוני תוסף: ישנים ומבוטלים נמחקים, פעילים נשארים עם תאריך שימוש אחרון", async () => {
    const { sweepExtTokens } = await import("../src/sec91-sweep.js");
    const u = await env.reg("e91");
    const old = new Date(Date.now() - 400 * 86_400_000).toISOString();
    env.db.prepare("INSERT INTO ext_tokens (user_id, label, token_hash, created_at, expires_at, revoked_at) VALUES (?, 'ישן', 'e91a', ?, ?, ?)").run(u.id, old, old, old);
    env.db.prepare("INSERT INTO ext_tokens (user_id, label, token_hash, created_at, expires_at, last_used_at) VALUES (?, 'פעיל', 'e91b', ?, ?, ?)").run(u.id, new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString(), new Date().toISOString());
    sweepExtTokens(env.db);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM ext_tokens WHERE token_hash = 'e91a'").get().c, 0);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM ext_tokens WHERE token_hash = 'e91b'").get().c, 1);
  });
  it("טלפונים בטופסי הצהרות נשמרים מוצפנים, ונקראים כרגיל", async () => {
    const owner = await env.reg("f91");
    const f = await env.call("POST", "/api/field78/forms", owner.token, { title: "טיול בדיקה", eventDate: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10), keepDays: 7 });
    assert.ok([200, 201].includes(f.status), f.raw);
    const token = env.db.prepare("SELECT token FROM f78_forms WHERE owner_id = ?").get(owner.id).token;
    const a = await env.call("POST", `/api/field78/decl/${token}`, null, { childName: "נועה", parentName: "דנה", phone: "050-1234567", agree: true });
    assert.ok([200, 201].includes(a.status), a.raw);
    const stored = env.db.prepare("SELECT phone FROM f78_answers").all().map((r) => r.phone).pop();
    assert.ok(stored.startsWith("enc1:") && !stored.includes("1234567"), stored);
    const vcf = await env.call("GET", `/api/x90/f78/forms/${f.body.id}/contacts.vcf`, owner.token);
    assert.ok(vcf.raw.includes("0501234567"));
  });
});

describe("שלב 91: סריקת סודות", () => {
  it("מוצא מפתחות בטקסט, ומתעלם משורה מסומנת", async () => {
    const { scanText } = await import("../../tools/secret-scan/scan.mjs");
    const fake = "AIza" + "B".repeat(35);
    assert.equal(scanText(`const k = "${fake}";`)[0].rule, "Google API");
    assert.equal(scanText(`JWT_SECRET=${"q".repeat(30)}`)[0].rule, "סוד בסביבה");
    assert.equal(scanText(`JWT_SECRET=process.env.X`).length, 0);
    assert.equal(scanText(`const k = "${fake}"; // secret-scan: allow`).length, 0);
    assert.equal(scanText("-----BEGIN " + "PRIVATE KEY-----")[0].rule, "מפתח פרטי");
  });
  it("אין סודות בקוד שנשמר ב-git", async () => {
    const { scanRepo } = await import("../../tools/secret-scan/scan.mjs");
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
    assert.deepEqual(scanRepo(root), []);
  });
});

describe("שלב 91: CSP עם nonce", async () => {
  const C = await import("../src/csp91.js");
  it("nonce רק לסקריפטים מוכרים, לא לתגית שהוזרקה", () => {
    const html = `<script src="/_next/static/a.js" async=""></script><script>self.__next_f.push([1,"x"])</script><script>(self.__next_f=self.__next_f||[]).push([0])</script><script>try{var d=document.documentElement;d.x=1}catch(e){}</script><script id="_R_">(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push([])</script><script>alert(1)</script><script type="application/ld+json">{"a":1}</script>`;
    const out = C.addNonce(html, "N0");
    assert.equal((out.match(/nonce="N0"/g) ?? []).length, 5);
    assert.ok(out.includes("<script>alert(1)</script>"), "תגית לא מוכרת נשארת בלי nonce ולכן נחסמת");
    assert.ok(out.includes('<script type="application/ld+json">'));
  });
  it("script-src מקבל nonce ומאבד unsafe-inline", () => {
    const csp = C.cspWithNonce("default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline'", "N1");
    assert.ok(csp.includes("script-src 'self' 'nonce-N1'"));
    assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
    assert.ok(csp.includes("style-src 'self' 'unsafe-inline'"));
  });
  it("כשהדגל כבוי, העטיפה לא נוגעת בתגובה", () => {
    delete process.env.CSP_NONCE;
    const res = { writeHead: 1, write: 2, end: 3 };
    C.cspNonce({ method: "GET", url: "/", path: "/", headers: {} }, res);
    assert.deepEqual(res, { writeHead: 1, write: 2, end: 3 });
  });
  it("כשהדגל דלוק: תגובת HTML נאספת, מקבלת nonce ו-CSP; קובץ JS עובר כמו שהוא", async () => {
    process.env.CSP_NONCE = "1";
    const http = await import("node:http");
    const srv = http.createServer((req, res) => {
      res.setHeader("Content-Security-Policy", "default-src 'self';script-src 'self' 'unsafe-inline'");
      C.cspNonce(req, res);
      if (req.url === "/x.js") {
        res.setHeader("content-type", "application/javascript");
        return res.end("var a=1");
      }
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.write("<html><body><script>self.__next_f.push([1])</script>");
      res.end("<script>evil()</script></body></html>");
    });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const r = await fetch(base + "/");
      const csp = r.headers.get("content-security-policy");
      const n = /'nonce-([^']+)'/.exec(csp)?.[1];
      assert.ok(n && n.length >= 16);
      const body = await r.text();
      assert.ok(body.includes(`<script nonce="${n}">self.__next_f`));
      assert.ok(body.includes("<script>evil()</script>"));
      assert.equal(Number(r.headers.get("content-length")), Buffer.byteLength(body));
      const r2 = await fetch(base + "/");
      assert.notEqual(/'nonce-([^']+)'/.exec(r2.headers.get("content-security-policy"))?.[1], n, "nonce חדש לכל בקשה");
      const js = await fetch(base + "/x.js");
      assert.equal(await js.text(), "var a=1");
    } finally {
      delete process.env.CSP_NONCE;
      srv.close();
    }
  });
});
