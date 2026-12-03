// שלב 90: אינטגרציות וייצוא. כל פורמט נבדק לבד, ובדיקות הלוך-חזור: ייצוא ואחריו ייבוא נותנים אותו תוכן.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { startEnv } from "./helpers/cal76-env.js";
import * as X from "../src/x90.js";

let env;
before(async () => {
  env = await startEnv();
});
after(() => env.close());

const sample = {
  id: 7,
  title: "אחריות [בקבוצה] *ממש*",
  ageGroup: "כיתה ז' - מעורב",
  durationMin: 45,
  groupSize: 20,
  leadingValue: "אחריות",
  equipment: "חבל, 3 כדורים",
  safetyNotes: "שטח פתוח",
  conclusionNote: "מה לקחנו מהפעולה",
  stages: [
    { name: "פתיחה", minutes: 10, layer: "חוויה", content: "מתכנסים במעגל\n- כל אחד אומר שם\n3 סבבים" },
    { name: "משחק #1", minutes: 20, layer: "עיבוד", content: "Hot potato בעברית" },
    { name: "סיכום", minutes: 15, layer: "", content: "שיחה" },
  ],
};

describe("שלב 90: Markdown וטקסט", () => {
  it("Markdown: כותרות, רשימה, תווים מיוחדים מוגנים, ו-RTL לשורות שמתחילות במספר או באנגלית", () => {
    const md = X.activityMarkdown(sample, { origin: "https://x.test" });
    assert.match(md, /^# אחריות \\\[בקבוצה\\\] \\\*ממש\\\*$/m);
    assert.match(md, /^### פתיחה \(10 דקות\)$/m);
    assert.match(md, /^### משחק \\#1 \(20 דקות\)$/m);
    assert.ok(md.includes("‏3 סבבים"));
    assert.ok(md.includes("‏Hot potato"));
    assert.ok(md.includes("https://x.test/library/7"));
  });
  it("הלוך-חזור: Markdown → פעולה נותן את אותם שלבים, זמנים ותוכן", () => {
    const back = X.markdownToActivity(X.activityMarkdown(sample));
    assert.equal(back.title, sample.title);
    assert.deepEqual(back.stages.map((s) => [s.name, s.minutes, s.layer]), sample.stages.map((s) => [s.name, s.minutes, s.layer]));
    assert.deepEqual(back.stages.map((s) => s.content), sample.stages.map((s) => s.content));
    assert.equal(back.meta["ציוד"], sample.equipment);
    assert.equal(back.conclusion, sample.conclusionNote);
  });
  it("טקסט פשוט: מספור שלבים, בלי סימני Markdown", () => {
    const t = X.activityText(sample);
    assert.ok(t.includes("‏1. פתיחה (10 דקות)"));
    assert.ok(!/[#*]{2}/.test(t));
  });
  it("טלגרם: כל תו מיוחד מוגן; מייל: נושא וגוף", () => {
    const tg = X.shareText(sample, "telegram", { origin: "https://x.test" });
    assert.ok(tg.startsWith("*אחריות \\[בקבוצה\\] \\*ממש\\**"));
    assert.ok(tg.includes("https://x\\.test/library/7"));
    const m = X.shareText(sample, "email");
    assert.equal(m.subject, `פעולה: ${sample.title}`);
    assert.ok(m.body.includes("‏2. משחק #1 (20 דקות)"));
  });
});

describe("שלב 90: ייבוא הדבקה מ-Google Docs", () => {
  const gdoc = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-x"><h1 dir="rtl"><span>פעולה על חברות</span></h1>
<p dir="rtl"><span>מטרה: שהחניכים יבינו מה זה חבר טוב.</span></p>
<h2 dir="rtl"><span>פתיחה (10 דק')</span></h2><ul><li dir="rtl"><p><span>משחק שמות</span></p></li><li><p><span>סבב &quot;מה שלומי&quot; &amp; תחושות</span></p></li></ul>
<p dir="rtl"><span style="font-weight:700">גוף הפעולה</span></p><ol><li><p>שלב 1</p></li><li><p>שלב 2</p></li></ol>
<script>alert(1)</script><style>p{color:red}</style></b>`;
  it("כותרות (גם מודגשת), פריטי רשימה, ישויות HTML, ובלי סקריפט", () => {
    const b = X.parsePastedHtml(gdoc);
    assert.deepEqual(b.filter((x) => x.type === "heading").map((x) => x.text), ["פעולה על חברות", "פתיחה (10 דק')", "גוף הפעולה"]);
    assert.ok(b.some((x) => x.type === "item" && x.text === 'סבב "מה שלומי" & תחושות'));
    assert.ok(b.some((x) => x.type === "item" && x.ordered && x.text === "שלב 1"));
    assert.ok(!JSON.stringify(b).includes("alert"));
    const a = X.blocksToActivity(b);
    assert.equal(a.title, "פעולה על חברות");
    assert.deepEqual(a.stages.map((s) => [s.name, s.minutes]), [["פתיחה", 10], ["גוף הפעולה", 10]]);
    assert.ok(a.stages[0].content.includes("- משחק שמות"));
    assert.ok(a.intro.startsWith("מטרה"));
  });
  it("טקסט בלי תגיות: שורות ופריטים", () => {
    const b = X.parsePastedHtml("שורה אחת\n- פריט\n• עוד פריט");
    assert.deepEqual(b.map((x) => x.type), ["para", "item", "item"]);
  });
  it("דרך ה-API (מחובר בלבד)", async () => {
    const u = await env.reg("x90i");
    assert.equal((await env.call("POST", "/api/x90/import/parse", null, { html: gdoc })).status, 401);
    const r = await env.call("POST", "/api/x90/import/parse", u.token, { html: gdoc });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.title, "פעולה על חברות");
    const m = await env.call("POST", "/api/x90/import/parse", u.token, { markdown: X.activityMarkdown(sample) });
    assert.equal(m.body.stages.length, 3);
  });
});

describe("שלב 90: ייצוא דרך ה-API", () => {
  it("md, txt, svg ועמוד הדפסה לפעולה שפורסמה; 404 לפורמט לא מוכר", async () => {
    const md = await fetch(env.base + "/api/x90/activities/1/export.md");
    assert.equal(md.status, 200);
    assert.match(md.headers.get("content-type"), /text\/markdown/);
    assert.ok((await md.text()).startsWith("# "));
    const txt = await fetch(env.base + "/api/x90/activities/1/export.txt");
    assert.match(txt.headers.get("content-type"), /text\/plain/);
    const svg = await fetch(env.base + "/api/x90/activities/1/export.svg");
    assert.match(svg.headers.get("content-type"), /image\/svg\+xml/);
    assert.ok((await svg.text()).includes("<svg"));
    const html = await fetch(env.base + "/api/x90/activities/1/export.html");
    assert.match(html.headers.get("content-security-policy"), /default-src 'none'/);
    assert.ok(!(await html.text()).includes("<script"));
    assert.equal((await fetch(env.base + "/api/x90/activities/1/export.exe")).status, 404);
  });
  it("פעולה שלא פורסמה: רק הבעלים", async () => {
    const u = await env.reg("x90p");
    const other = await env.reg("x90q");
    const id = env.db.prepare("INSERT INTO activities (title, duration_min, age_group, leading_value, equipment, safety_notes, conclusion_note, stages_json, tags_json, methods_json, status, owner_id, created_at, updated_at, is_seed) SELECT title || ' פרטי', duration_min, age_group, leading_value, equipment, safety_notes, conclusion_note, stages_json, tags_json, methods_json, 'PENDING', ?, created_at, updated_at, 0 FROM activities WHERE id = 1").run(u.id).lastInsertRowid;
    assert.equal((await env.call("GET", `/api/x90/activities/${id}/export.md`)).status, 404);
    assert.equal((await env.call("GET", `/api/x90/activities/${id}/export.md`, other.token)).status, 404);
    assert.equal((await env.call("GET", `/api/x90/activities/${id}/export.md`, u.token)).status, 200);
  });
  it("שיתוף למייל ולטלגרם", async () => {
    const e = await env.call("GET", "/api/x90/activities/1/share?fmt=email");
    assert.ok(e.body.mailto.startsWith("mailto:?subject="));
    const t = await env.call("GET", "/api/x90/activities/1/share?fmt=telegram");
    assert.ok(t.body.url.startsWith("https://t.me/share/url?"));
  });
});

describe("שלב 90: יומן", () => {
  it("קישור Google עם שעון ישראל, ו-ICS לפי RFC 5545 (CRLF, קיפול שורות, VTIMEZONE)", async () => {
    const g = new URL(X.googleCalendarUrl({ title: "פעולה", date: "2026-12-10", time: "17:30", durationMin: 90 }));
    assert.equal(g.searchParams.get("dates"), "20261210T173000/20261210T190000");
    assert.equal(g.searchParams.get("ctz"), "Asia/Jerusalem");
    const allDay = new URL(X.googleCalendarUrl({ title: "x", date: "2026-12-31", time: "" }));
    assert.equal(allDay.searchParams.get("dates"), "20261231/20270101");
    const late = new URL(X.googleCalendarUrl({ title: "x", date: "2026-12-10", time: "23:30", durationMin: 60 }));
    assert.equal(late.searchParams.get("dates"), "20261210T233000/20261211T003000");
    const u = await env.reg("x90c");
    const s = env.db.prepare("INSERT INTO schedule (user_id, activity_id, title, date, time, duration_min, created_at) VALUES (?, 1, 'פעולה ארוכה מאוד מאוד עם שם ארוך שיחייב קיפול שורה בקובץ היומן', '2026-12-10', '17:30', 60, ?)").run(u.id, new Date().toISOString()).lastInsertRowid;
    const c = await env.call("GET", `/api/x90/schedule/${s}/calendar`, u.token);
    assert.ok(c.body.google.startsWith("https://calendar.google.com/calendar/render?"));
    const r = await fetch(env.base + c.body.ics, { headers: { authorization: `Bearer ${u.token}` } });
    const ics = await r.text();
    assert.match(r.headers.get("content-type"), /text\/calendar/);
    assert.ok(ics.includes("\r\n") && !/[^\r]\n/.test(ics), "CRLF בלבד");
    assert.ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "קיפול שורות ל-75 בתים");
    assert.ok(ics.includes("BEGIN:VTIMEZONE") && ics.includes("DTSTART;TZID=Asia/Jerusalem:20261210T173000"));
    assert.ok(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:/.test(ics));
    const other = await env.reg("x90d");
    assert.equal((await env.call("GET", `/api/x90/schedule/${s}/calendar`, other.token)).status, 404);
  });
});

describe("שלב 90: API ציבורי עם אסימון אישי", () => {
  it("יצירה, שימוש, עימוד בסמן, מגבלת קצב וביטול", async () => {
    const u = await env.reg("x90t");
    const t = await env.call("POST", "/api/x90/tokens", u.token, { label: "גוגל שיטס" });
    assert.equal(t.status, 201);
    assert.match(t.body.token, /^smz_[A-Za-z0-9_-]{32}$/);
    const list = await env.call("GET", "/api/x90/tokens", u.token);
    assert.equal(list.body.length, 1);
    assert.ok(!JSON.stringify(list.body).includes(t.body.token), "האסימון המלא לא מוחזר שוב");
    const api = (p, tok = t.body.token) => fetch(env.base + p, { headers: { authorization: `Token ${tok}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), headers: r.headers }));
    assert.equal((await api("/api/v1/activities", "smz_" + "x".repeat(32))).status, 401);
    const p1 = await api("/api/v1/activities?limit=2");
    assert.equal(p1.status, 200);
    assert.equal(p1.body.items.length, 2);
    assert.ok(!("ownerId" in p1.body.items[0]) && !("status" in p1.body.items[0]));
    const p2 = await api(`/api/v1/activities?limit=2&after=${p1.body.next}`);
    assert.ok(p2.body.items[0].id > p1.body.items[1].id);
    assert.equal((await api("/api/v1/activities/1")).status, 200);
    assert.equal((await api("/api/v1/me/schedule")).status, 200);
    let last;
    for (let i = 0; i < 62; i++) last = await api("/api/v1/activities/1");
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get("retry-after")) > 0);
    await env.call("DELETE", `/api/x90/tokens/${t.body.id}`, u.token);
    assert.equal((await api("/api/v1/activities/1")).status, 401);
  });
  it("מתועד ב-OpenAPI", async () => {
    const spec = JSON.parse((await import("node:fs")).readFileSync(new URL("../../docs/openapi.json", import.meta.url), "utf8"));
    for (const p of ["/api/v1/activities", "/api/v1/activities/{id}", "/api/v1/me/schedule"]) assert.ok(spec.paths[p], p);
  });
});

describe("שלב 90: Webhooks", () => {
  it("חתימת HMAC: נכונה, זמן ישן נדחה, גוף משונה נדחה", () => {
    const s = X.signWebhook("sec", '{"a":1}', 1_000_000);
    assert.ok(X.verifyWebhook("sec", '{"a":1}', s.header, { now: 1_000_010 }));
    assert.ok(!X.verifyWebhook("sec", '{"a":1}', s.header, { now: 1_000_900 }));
    assert.ok(!X.verifyWebhook("sec", '{"a":2}', s.header, { now: 1_000_010 }));
    assert.ok(!X.verifyWebhook("other", '{"a":1}', s.header, { now: 1_000_010 }));
  });
  it("כתובות פנימיות נחסמות (SSRF)", () => {
    for (const u of ["http://example.com/h", "https://localhost/h", "https://127.0.0.1/h", "https://10.0.0.5/h", "https://192.168.1.1/x", "https://169.254.169.254/latest", "https://[::1]/x", "https://example.com:8443/h", "https://user:pw@example.com/h", "https://intranet/h", "https://db.internal/h"]) assert.equal(X.webhookUrlOk(u), false, u);
    assert.ok(X.webhookUrlOk("https://hooks.example.com/maoz"));
  });
  it("אירוע 'פעולה נוצרה' נשלח עם חתימה; שם שמצביע לכתובת פרטית נחסם; כישלונות נרשמים", async () => {
    const u = await env.reg("x90h");
    const calls = [];
    const app = env.server ?? null;
    void app;
    const { deliver, emitX90 } = await import("../src/routes-x90.js");
    const h = await env.call("POST", "/api/x90/hooks", u.token, { url: "https://hooks.example.com/maoz", events: ["activity.created"] });
    assert.equal(h.status, 201, h.raw);
    assert.equal((await env.call("POST", "/api/x90/hooks", u.token, { url: "https://10.1.2.3/x", events: ["activity.created"] })).status, 400);
    const row = env.db.prepare("SELECT * FROM x90_hooks WHERE id = ?").get(h.body.id);
    const fetchImpl = async (url, o) => {
      calls.push({ url, o });
      return { ok: true, status: 200 };
    };
    assert.equal(await deliver(env.db, row, "activity.created", { id: 1 }, { fetchImpl, resolve: async () => ({ address: "93.184.216.34" }) }), true);
    assert.equal(calls.length, 1);
    assert.ok(X.verifyWebhook(h.body.secret, calls[0].o.body, calls[0].o.headers["x-maoz-signature"]));
    assert.equal(calls[0].o.redirect, "manual");
    // DNS rebinding: השם נראה ציבורי, אבל מצביע לכתובת פרטית
    assert.equal(await deliver(env.db, row, "activity.created", { id: 1 }, { fetchImpl, resolve: async () => ({ address: "127.0.0.1" }), attempts: 1 }), false);
    assert.equal(calls.length, 1);
    // שרת שמחזיר 500: שלושה ניסיונות
    let n = 0;
    const bad = async () => ({ ok: false, status: 500, n: ++n });
    assert.equal(await deliver(env.db, row, "activity.created", {}, { fetchImpl: bad, resolve: async () => ({ address: "93.184.216.34" }), backoffMs: 1 }), false);
    assert.equal(n, 3);
    const log = await env.call("GET", "/api/x90/hooks", u.token);
    assert.ok(log.body.hooks[0].recent.length >= 3);
    assert.ok(!JSON.stringify(log.body).includes(h.body.secret), "הסוד לא מוחזר ברשימה");
    assert.equal(typeof emitX90, "function");
  });
  it("יצירת פעולה מפעילה את האירוע", async () => {
    const u = await env.reg("x90e");
    env.db.prepare("INSERT INTO x90_hooks (user_id, url, events, secret, created_at) VALUES (?, 'https://hooks.example.com/e', 'activity.created', 's', ?)").run(u.id, new Date().toISOString());
    const seen = [];
    const { setX90Transport } = await import("../src/x90-events.js");
    setX90Transport((userId, event, data) => seen.push([userId, event, data.id]));
    const r = await env.call("POST", "/api/activities/emergency", u.token, { ageGroup: "כיתה ז' - מעורב", instructor: "מדריך", topic: "פעולה לבדיקת אירוע" });
    assert.ok([200, 201].includes(r.status), r.raw);
    setX90Transport(null);
    assert.ok(seen.some(([uid, ev]) => uid === u.id && ev === "activity.created"));
  });
});

describe("שלב 90: גיבוי אישי", () => {
  it("הלוך-חזור: ייצוא ואז ייבוא לחשבון אחר נותן אותו תוכן, וייבוא חוזר לא מכפיל", async () => {
    const a = await env.reg("x90b");
    const b = await env.reg("x90c2");
    await env.call("POST", "/api/activities/emergency", a.token, { ageGroup: "כיתה ז' - מעורב", instructor: "א", topic: "פעולה לגיבוי" });
    await env.call("POST", "/api/write/docs", a.token, { title: "מסמך לגיבוי" });
    const r = await fetch(env.base + "/api/x90/backup", { headers: { authorization: `Bearer ${a.token}` } });
    const backup = await r.json();
    assert.equal(backup.format, "shevet-maoz-backup");
    assert.ok(backup.activities.length >= 1 && backup.docs.length >= 1);
    const dry = await env.call("POST", "/api/x90/backup/import?dry=1", b.token, backup);
    assert.equal(dry.body.dry, true);
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM activities WHERE owner_id = ?").get(b.id).c, 0);
    const imp = await env.call("POST", "/api/x90/backup/import", b.token, backup);
    assert.equal(imp.status, 200, imp.raw);
    assert.equal(imp.body.activities.added, backup.activities.length);
    const mine = env.db.prepare("SELECT title, stages_json FROM activities WHERE owner_id = ? ORDER BY id").all(b.id);
    assert.deepEqual(mine.map((x) => [x.title, JSON.parse(x.stages_json)]), backup.activities.map((x) => [x.title, x.stages]));
    const again = await env.call("POST", "/api/x90/backup/import", b.token, backup);
    assert.equal(again.body.activities.added, 0);
    assert.equal(again.body.activities.skipped, backup.activities.length);
    assert.equal(again.body.docs.added, 0);
    assert.equal((await env.call("POST", "/api/x90/backup/import", b.token, { format: "other" })).status, 400);
  });
});

describe("שלב 90: CSV, vCard, הטמעה, קישורים קצרים ותור ייצוא", () => {
  it("CSV לאדמין בלבד, עם הגנה מנוסחאות ורישום ביומן", async () => {
    const u = await env.reg("x90csv");
    assert.ok([401, 403].includes((await env.call("GET", "/api/x90/tribe/activities.csv", u.token)).status));
    env.db.prepare("UPDATE activities SET title = '=HYPERLINK(\"x\")' WHERE id = (SELECT MAX(id) FROM activities WHERE is_seed = 0)").run();
    const r = await env.call("GET", "/api/x90/tribe/activities.csv", env.adminTok);
    assert.equal(r.status, 200);
    assert.ok(r.raw.startsWith("﻿") || r.raw.startsWith("מזהה"));
    assert.ok(!/(^|,)=HYPERLINK/m.test(r.raw));
    assert.ok(env.db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'tribe.export.csv'").get().c >= 1);
  });
  it("vCard: רק לבעלי הטופס, עם טלפון ובלי שדות נוספים", async () => {
    const u = await env.reg("x90v");
    const other = await env.reg("x90w");
    const f = env.db.prepare("INSERT INTO f78_forms (owner_id, token, title, event_date, keep_days, delete_on, created_at) VALUES (?, 'tok90', 'טיול שנתי', '2026-12-20', 7, '2026-12-27T00:00:00Z', ?)").run(u.id, new Date().toISOString()).lastInsertRowid;
    env.db.prepare("INSERT INTO f78_answers (form_id, child_name, parent_name, phone, created_at) VALUES (?, 'נועה', 'דנה כהן', '050-1234567', ?)").run(f, new Date().toISOString());
    assert.equal((await env.call("GET", `/api/x90/f78/forms/${f}/contacts.vcf`, other.token)).status, 404);
    const r = await env.call("GET", `/api/x90/f78/forms/${f}/contacts.vcf`, u.token);
    assert.equal(r.status, 200);
    assert.ok(r.raw.includes("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:דנה כהן (נועה)") && r.raw.includes("TEL;TYPE=CELL:0501234567"));
    assert.equal(r.headers.get("cache-control"), "private, no-store");
  });
  it("הטמעה: פעולה שפורסמה בלבד, בלי סקריפטים, ומותרת ב-iframe", async () => {
    const r = await fetch(env.base + "/embed/activity/1");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy"), /frame-ancestors \*/);
    assert.equal(r.headers.get("x-frame-options"), null);
    assert.ok(!(await r.text()).includes("<script"));
    env.db.prepare("UPDATE activities SET status = 'PENDING' WHERE id = 2").run();
    assert.equal((await fetch(env.base + "/embed/activity/2")).status, 404);
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = 2").run();
  });
  it("קישור קצר: רק נתיב פנימי, אותו נתיב מקבל אותו קוד, והפניה", async () => {
    const u = await env.reg("x90s");
    assert.equal((await env.call("POST", "/api/x90/links", u.token, { path: "https://evil.example/x" })).status, 400);
    assert.equal((await env.call("POST", "/api/x90/links", u.token, { path: "//evil.example" })).status, 400);
    const a = await env.call("POST", "/api/x90/links", u.token, { path: "/library/1" });
    const b = await env.call("POST", "/api/x90/links", u.token, { path: "/library/1" });
    assert.equal(a.body.code, b.body.code);
    const r = await fetch(env.base + `/s/${a.body.code}`, { redirect: "manual" });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/library/1");
    assert.equal((await fetch(env.base + "/s/zzzzzzz", { redirect: "manual" })).headers.get("location"), "/");
  });
  it("תור ייצוא: חוברת נבנית ברקע, הודעה כשמוכנה, והקובץ רק לבעלים", async () => {
    const u = await env.reg("x90j");
    const other = await env.reg("x90k");
    const j = await env.call("POST", "/api/x90/jobs", u.token, { kind: "booklet", ids: [1, 2, 3] });
    assert.equal(j.status, 202, j.raw);
    let st;
    for (let i = 0; i < 50; i++) {
      st = await env.call("GET", `/api/x90/jobs/${j.body.id}`, u.token);
      if (st.body.state !== "running") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(st.body.state, "done");
    assert.equal((await env.call("GET", `/api/x90/jobs/${j.body.id}`, other.token)).status, 404);
    const f = await fetch(env.base + st.body.fileUrl, { headers: { authorization: `Bearer ${u.token}` } });
    const buf = Buffer.from(await f.arrayBuffer());
    const zip = await JSZip.loadAsync(buf);
    assert.ok(zip.file("word/document.xml"), "קובץ Word תקין");
    assert.ok(env.db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND text LIKE '%החוברת%מוכנה%'").get(u.id).c === 1);
    const ready = await env.call("GET", "/api/x90/jobs", u.token);
    assert.equal(ready.body.length, 1);
    assert.equal((await env.call("GET", "/api/x90/jobs", other.token)).body.length, 0);
  });
});

describe("שלב 90: ייבוא למסמך בעורך", () => {
  it("הדבקה מ-Google Docs יוצרת מסמך עם שלבים, ונפתחת בעורך", async () => {
    const u = await env.reg("x90doc");
    const html = "<h1>פעולה מיובאת</h1><p>הקדמה קצרה</p><h2>פתיחה (5 דקות)</h2><ul><li>שלום</li></ul><h2>משחק</h2><p>רצים</p>";
    const r = await env.call("POST", "/api/x90/import/doc", u.token, { html });
    assert.equal(r.status, 201, r.raw);
    const d = await env.call("GET", `/api/write/docs/${r.body.id}`, u.token);
    assert.equal(d.status, 200, d.raw);
    assert.equal(d.body.title, "פעולה מיובאת");
    assert.deepEqual(d.body.blocks.map((b) => [b.title, b.minutes]), [["פתיחה", null], ["פתיחה", 5], ["משחק", 10]]);
    assert.equal((await env.call("POST", "/api/x90/import/doc", u.token, { html: "<p></p>" })).status, 400);
  });
  it("גיבוי עם שלבים זדוניים: נשמרים רק השדות המוכרים", async () => {
    const u = await env.reg("x90mal");
    const backup = { format: "shevet-maoz-backup", version: 1, activities: [], docs: [{ title: "מסמך", blocks: [{ title: "x".repeat(500), text: "ok", evil: "<script>", kind: "hack", minutes: 9999 }] }] };
    const r = await env.call("POST", "/api/x90/backup/import", u.token, backup);
    assert.equal(r.body.docs.added, 1);
    const b = JSON.parse(env.db.prepare("SELECT blocks_json FROM write_docs WHERE owner_id = ?").get(u.id).blocks_json)[0];
    assert.equal(b.title.length, 120);
    assert.equal(b.kind, "free");
    assert.equal(b.minutes, null);
    assert.ok(!("evil" in b));
    const d = await env.call("GET", "/api/write/docs", u.token);
    assert.equal(d.status, 200);
  });
});

describe("שלב 90: Word אחיד לכל סוגי המסמכים", () => {
  it("מסמך מהעורך ודף מדריך: Heading1 לשם, Heading2 לשלבים, שפה עברית ותיאור", async () => {
    const { buildWriteDocx, buildSheetDocx } = await import("../src/routes-write-export.js");
    const doc = { title: "מסמך בדיקה", meta: {}, blocks: [{ id: "a", kind: "open", title: "פתיחה", minutes: 10, text: "שלום", note: "" }] };
    for (const build of [buildWriteDocx, buildSheetDocx]) {
      const z = await JSZip.loadAsync(await build(doc, {}));
      const xml = await z.file("word/document.xml").async("string");
      const styles = await z.file("word/styles.xml").async("string");
      assert.match(xml, /w:pStyle w:val="Heading1"/);
      assert.match(styles, /w:bidi="he-IL"/);
    }
    const z = await JSZip.loadAsync(await buildWriteDocx(doc, {}));
    assert.match(await z.file("word/document.xml").async("string"), /w:pStyle w:val="Heading2"/);
  });
});
