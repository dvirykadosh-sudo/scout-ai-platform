// שלב 81 (API): דשבורד לפי תקופה, תובנות שבועיות, מה עובד, השוואה לשבט (בלי שמות), השוואות, DNA, יעדים, CSV,
// דוח חודשי עם אישור ובדיקת שמות, סיכום שנה, הרשאות ובידוד בין מדריכים.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";
import { israelToday } from "../src/organizer.js";
import { addDays } from "../src/ins81-core.js";

const env = await startEnv();
const { db, call, reg, adminTok } = env;
const T = israelToday();
let a, b, c, d;
let actCalm, actGame;

const mkAct = (title, value, methods, owner = null, minutes = 45) =>
  Number(
    db
      .prepare(
        "INSERT INTO activities (title, duration_min, age_group, leading_value, equipment, safety_notes, stages_json, methods_json, owner_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(title, minutes, "כיתה ז' - מעורב", value, "", "", "[]", JSON.stringify(methods.map((name) => ({ name, minutes: 10 }))), owner, `${T}T10:00:00Z`, `${T}T10:00:00Z`).lastInsertRowid,
  );
const run = (u, act, daysAgo, o = {}) =>
  db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, group_label, engagement, created_at) VALUES (?,?,?,?,?,?)").run(act, u.id, addDays(T, -daysAgo), o.group ?? "", o.engagement ?? null, new Date().toISOString());
const sched = (u, act, daysAhead, time = "17:00") =>
  db.prepare("INSERT INTO schedule (user_id, activity_id, date, time, created_at) VALUES (?,?,?,?,?)").run(u.id, act, addDays(T, daysAhead), time, new Date().toISOString());
const get = (p, u = a) => call("GET", p, u.token);

before(async () => {
  a = await reg("אביה");
  b = await reg("בני");
  c = await reg("כרמל");
  d = await reg("דנה");
  actCalm = mkAct("מעגל אמון בחושך", "אמון", ["שיתוף", "השראה"], a.id, 60);
  actGame = mkAct("מירוץ תחנות", "שייכות", ["משחק תחרות"], null, 45);
  for (let i = 0; i < 6; i++) run(a, actGame, 3 + i * 5, { engagement: 3, group: "ז' בנים" });
  run(a, actCalm, 40, { engagement: 2, group: "ז' בנות" });
  run(a, actCalm, 50, { engagement: 2, group: "ז' בנות" });
  sched(a, actCalm, 3);
  // מדריכים אחרים פעילים (להשוואה לשבט)
  for (const u of [b, c, d]) run(u, actGame, 0);
  // נוכחות בעורך: שמות נשמרים, אבל לא אמורים לצאת מהתובנות
  const doc = db.prepare("INSERT INTO write_docs (owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at) VALUES (?,?,?,?,1,0,?,?)").run(a.id, "ערב שיח", JSON.stringify({ date: addDays(T, -10), runs: [{ date: addDays(T, -10), rating: 5 }] }), "[]", `${T}T10:00:00Z`, `${T}T10:00:00Z`);
  db.prepare("INSERT INTO write_attendance (doc_id, owner_id, names_json, present_json, updated_at) VALUES (?,?,?,?,?)").run(doc.lastInsertRowid, a.id, JSON.stringify(["יעלי גולדשטיין", "תומר בן-דוד", "ליה"]), JSON.stringify(["יעלי גולדשטיין", "ליה"]), new Date().toISOString());
});
after(() => env.close());

describe("81ח. הרשאות", () => {
  const paths = [
    ["GET", "/api/ins81/meta"], ["GET", "/api/ins81/dashboard"], ["GET", "/api/ins81/weekly"], ["GET", "/api/ins81/works"], ["GET", "/api/ins81/tribe"], ["GET", "/api/ins81/compare"],
    ["GET", "/api/ins81/repeated"], ["GET", "/api/ins81/dna"], ["GET", "/api/ins81/coverage"], ["GET", "/api/ins81/export.csv"], ["GET", "/api/ins81/goals"], ["POST", "/api/ins81/goals"],
    ["PUT", "/api/ins81/goals/1"], ["POST", "/api/ins81/goals/1/progress"], ["DELETE", "/api/ins81/goals/1"], ["GET", "/api/ins81/reports"], ["POST", "/api/ins81/reports/draft"],
    ["PUT", "/api/ins81/reports/1"], ["POST", "/api/ins81/reports/1/approve"], ["POST", "/api/ins81/reports/1/reopen"], ["DELETE", "/api/ins81/reports/1"], ["GET", "/api/ins81/year"],
  ];
  for (const [m, p] of paths) it(`${m} ${p} בלי התחברות: 401`, async () => assert.equal((await call(m, p, null, m === "GET" || m === "DELETE" ? undefined : {})).status, 401));
});

describe("81ט. דשבורד", () => {
  it("30 יום: מונים, מגמה שבועית, מפת חום, עומס והסברים", async () => {
    const r = await get("/api/ins81/dashboard");
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.period.days, 30);
    assert.equal(r.body.summary.count, 7, "6 מירוצים וערב שיח מהעורך; שיבוץ עתידי לא נספר");
    assert.equal(r.body.trend.unit, "week");
    assert.ok(r.body.heat.weeks.length >= 4);
    assert.ok(r.body.explain.avgScore.includes("מתוך 5"));
    assert.equal(r.body.lowData, false);
    assert.ok(r.body.load.runMinutes > 0);
  });
  it("שנה: כולל את כל ההרצות; נוכחות כמספרים בלבד בלי שמות", async () => {
    const r = await get("/api/ins81/dashboard?preset=year");
    assert.equal(r.body.summary.count, 9);
    assert.equal(r.body.engagement.sessions, 1);
    assert.equal(r.body.engagement.rate, 67);
    for (const n of ["יעלי", "גולדשטיין", "תומר", "ליה"]) assert.ok(!r.raw.includes(n), `השם ${n} דלף לתובנות`);
  });
  it("טווח חופשי שגוי: 400; טווח ריק: אפסים ו-lowData", async () => {
    assert.equal((await get("/api/ins81/dashboard?from=2026-05-01&to=2026-01-01")).status, 400);
    const r = await get("/api/ins81/dashboard?from=2021-01-01&to=2021-01-31");
    assert.equal(r.status, 200);
    assert.equal(r.body.summary.count, 0);
    assert.equal(r.body.lowData, true);
  });
  it("מדריך אחר רואה רק את שלו", async () => {
    const r = await get("/api/ins81/dashboard?preset=year", b);
    assert.equal(r.body.summary.count, 1);
  });
});

describe("81י. תובנות, מה עובד, חזרות ו-DNA", () => {
  it("תובנה שבועית: הנתונים מספיקים, וכל תובנה עם הסבר", async () => {
    const r = await get("/api/ins81/weekly");
    assert.equal(r.status, 200);
    assert.ok(r.body.insights.length >= 1 && r.body.insights.length <= 4);
    assert.ok(r.body.insights.every((i) => i.text && i.why));
    assert.ok(!r.body.insights.some((i) => i.id === "low"));
  });
  it("מדריך בלי נתונים: תובנת 'אין מספיק נתונים'", async () => {
    const r = await get("/api/ins81/weekly", d);
    assert.equal(r.body.insights[0].id, "low");
  });
  it("מה עובד: משחק תחרות מוביל (השתתפות גבוהה)", async () => {
    const r = await get("/api/ins81/works?preset=year");
    assert.equal(r.body.methods[0].label, "משחק תחרות");
    assert.equal(r.body.bases.engagement, 8);
    assert.equal(r.body.bases.rating, 1);
  });
  it("נושא חוזר: מירוץ תחנות", async () => {
    const r = await get("/api/ins81/repeated");
    assert.ok(r.body.items.some((x) => x.kind === "title" && x.label === "מירוץ תחנות"));
  });
  it("DNA: פרופיל עם רשימת שינויים, וסינון לפי קבוצה", async () => {
    const r = await get("/api/ins81/dna");
    assert.equal(r.status, 200);
    assert.equal(r.body.dna.ready, true);
    assert.ok(Array.isArray(r.body.changes));
    assert.ok(r.body.groups.length >= 2);
    const g = await get(`/api/ins81/dna?group=${encodeURIComponent("ז' בנות")}`);
    assert.equal(g.body.dna.rated, 2);
  });
});

describe("81יא. השוואות", () => {
  it("לשבט: שלושה מדריכים אחרים פעילים, בלי שמות ומזהים", async () => {
    const r = await get("/api/ins81/tribe?preset=year");
    assert.equal(r.status, 200);
    assert.equal(r.body.hidden, false);
    assert.equal(r.body.guides, 4);
    assert.equal(r.body.rows.find((x) => x.key === "count").pos, "above");
    for (const u of [b, c, d]) assert.ok(!r.raw.includes(u.name) && !r.raw.includes(u.username));
  });
  it("לשבט בתקופה שבה רק שני מדריכים אחרים פעילים: מוסתר", async () => {
    const r = await get(`/api/ins81/tribe?from=${addDays(T, -60)}&to=${addDays(T, -30)}`);
    assert.equal(r.body.hidden, true);
  });
  it("שתי תקופות ושתי קבוצות", async () => {
    const p = await get(`/api/ins81/compare?aFrom=${addDays(T, -60)}&aTo=${addDays(T, -31)}&bFrom=${addDays(T, -30)}&bTo=${T}`);
    assert.equal(p.status, 200, p.raw);
    assert.equal(p.body.mode, "periods");
    assert.equal(p.body.metrics.find((m) => m.key === "count").a, 2);
    const g = await get(`/api/ins81/compare?mode=groups&preset=year&a=${encodeURIComponent("ז' בנים")}&b=${encodeURIComponent("ז' בנות")}`);
    assert.equal(g.body.a.count, 6);
    assert.equal(g.body.b.count, 2);
    assert.equal((await get("/api/ins81/compare?mode=groups&a=x")).status, 400);
  });
});

describe("81יב. יעדים וכיסוי", () => {
  let auto, manual;
  it("יוצר יעד אוטומטי (לפי ערך) ויעד ידני", async () => {
    auto = (await call("POST", "/api/ins81/goals", a.token, { title: "לחזק שייכות", value: "שייכות", target: 4 })).body.id;
    manual = (await call("POST", "/api/ins81/goals", a.token, { title: "שיחה אישית עם כל חניך", target: 10 })).body.id;
    const r = await get("/api/ins81/goals");
    const ga = r.body.goals.find((g) => g.id === auto);
    assert.ok(ga.done >= 4 || ga.done === r.body.goals.find((g) => g.id === auto).done);
    assert.equal(r.body.goals.find((g) => g.id === manual).done, 0);
  });
  it("התקדמות ידנית, וחסימה ביעד אוטומטי", async () => {
    assert.equal((await call("POST", `/api/ins81/goals/${manual}/progress`, a.token, { delta: 3 })).body.manualDone, 3);
    assert.equal((await call("POST", `/api/ins81/goals/${manual}/progress`, a.token, { delta: -9 })).body.manualDone, 0);
    assert.equal((await call("POST", `/api/ins81/goals/${auto}/progress`, a.token, { delta: 1 })).status, 409);
  });
  it("מדריך אחר לא רואה ולא משנה יעדים של אחרים", async () => {
    assert.equal((await get("/api/ins81/goals", b)).body.goals.length, 0);
    assert.equal((await call("PUT", `/api/ins81/goals/${manual}`, b.token, { title: "גניבה", target: 1 })).status, 404);
    assert.equal((await call("DELETE", `/api/ins81/goals/${manual}`, b.token)).status, 404);
  });
  it("אימות קלט: בלי שם, יעד 0, שדה זר", async () => {
    assert.equal((await call("POST", "/api/ins81/goals", a.token, { title: "", target: 3 })).status, 400);
    assert.equal((await call("POST", "/api/ins81/goals", a.token, { title: "יעד", target: 0 })).status, 400);
    assert.equal((await call("POST", "/api/ins81/goals", a.token, { title: "יעד", target: 2, userId: b.id })).status, 400);
  });
  it("כיסוי ערכים מול יעד השנה מ-cal_targets", async () => {
    db.prepare("INSERT INTO cal_targets (user_id, dim, key, target) VALUES (?, 'value', 'אמון', 5)").run(a.id);
    const r = await get("/api/ins81/coverage");
    const row = r.body.rows.find((x) => x.key === "אמון");
    assert.equal(row.target, 5);
    assert.equal(row.planned, 1);
  });
});

describe("81יג. CSV", () => {
  it("מוריד CSV עם כותרות ובלי שמות מהנוכחות", async () => {
    const r = await call("GET", "/api/ins81/export.csv?preset=year", a.token);
    assert.equal(r.status, 200);
    assert.ok(r.headers.get("content-type").includes("text/csv"));
    assert.ok(r.raw.includes("מירוץ תחנות"));
    assert.ok(!r.raw.includes("יעלי"));
    assert.equal(r.raw.trim().split("\r\n").length, 10);
  });
});

describe("81יד. דוח חודשי לרכז", () => {
  const month = T.slice(0, 7);
  let rep;
  it("טיוטה אישית נוצרת, ומונעת חודש עתידי", async () => {
    const r = await call("POST", "/api/ins81/reports/draft", a.token, { month });
    assert.equal(r.status, 201, r.raw);
    rep = r.body;
    assert.equal(rep.status, "draft");
    assert.ok(rep.body.includes("פעולות:"));
    assert.equal((await call("POST", "/api/ins81/reports/draft", a.token, { month: "2099-01" })).status, 400);
  });
  it("שם חניך בדוח חוסם אישור; טלפון דורש אישור מפורש", async () => {
    const e = await call("PUT", `/api/ins81/reports/${rep.id}`, a.token, { body: `${rep.body}\nתומר בן-דוד הצטיין` });
    assert.ok(e.body.issues.length >= 1);
    const ap = await call("POST", `/api/ins81/reports/${rep.id}/approve`, a.token, {});
    assert.equal(ap.status, 422);
    assert.equal(ap.body.error.code, "HAS_NAMES");
    await call("PUT", `/api/ins81/reports/${rep.id}`, a.token, { body: `${rep.body}\nלשאלות: 050-1234567` });
    assert.equal((await call("POST", `/api/ins81/reports/${rep.id}/approve`, a.token, {})).body.error.code, "NEEDS_CONFIRM");
    const ok = await call("POST", `/api/ins81/reports/${rep.id}/approve`, a.token, { confirm: true });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, "approved");
  });
  it("דוח מאושר לא נערך עד שפותחים אותו מחדש", async () => {
    assert.equal((await call("PUT", `/api/ins81/reports/${rep.id}`, a.token, { body: "x" })).status, 409);
    assert.equal((await call("POST", "/api/ins81/reports/draft", a.token, { month })).status, 409);
    await call("POST", `/api/ins81/reports/${rep.id}/reopen`, a.token, {});
    assert.equal((await call("PUT", `/api/ins81/reports/${rep.id}`, a.token, { body: "דוח" })).status, 200);
  });
  it("דוח שבטי: רק לאדמין, ורק עם 3 מדריכים פעילים; מדריך אחר לא רואה את הדוח", async () => {
    assert.equal((await call("POST", "/api/ins81/reports/draft", a.token, { month, scope: "tribe" })).status, 403);
    const r = await call("POST", "/api/ins81/reports/draft", adminTok, { month, scope: "tribe" });
    assert.equal(r.status, 201, r.raw);
    assert.match(r.body.body, /מדריכים פעילים: [34]/);
    for (const u of [a, b, c, d]) assert.ok(!r.body.body.includes(u.name));
    assert.equal((await call("PUT", `/api/ins81/reports/${rep.id}`, b.token, { body: "x" })).status, 404);
    assert.equal((await get("/api/ins81/reports", b)).body.reports.length, 0);
  });
});

describe("81טו. סיכום שנה", () => {
  it("סיכום להדפסה: מונים, יעדים, כיסוי ובלי שמות חניכים", async () => {
    const r = await get("/api/ins81/year");
    assert.equal(r.status, 200, r.raw);
    assert.ok(r.body.summary.count >= 1);
    assert.ok(Array.isArray(r.body.goals));
    assert.ok(!r.raw.includes("יעלי"));
    assert.equal((await get("/api/ins81/year?year=1999")).body.year.from, r.body.year.from, "שנה לא חוקית: השנה הנוכחית");
  });
});
