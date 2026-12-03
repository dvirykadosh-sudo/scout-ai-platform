// שלב 82 (API): מטריצת הרשאות אוטומטית לכל תפקיד ונתיב חדש, רכזים לפי שכבה, בקשות הרשאה, השעיה זמנית וחזרה אוטומטית,
// העברת בעלות, פעולות קבוצתיות עם אישור כפול, ייבוא CSV עם תצוגה מקדימה, הזמנה עם תפקיד, הודעות לפי תפקיד ותזמון,
// תחזוקה מתוזמנת, הגדרות שבט, מכסות שנאכפות, סקירת הרשאות והתראה לאדמין על שינוי תפקיד.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg, adminTok } = env;
let guide, gl, tl, contentA, usersA, viewerA, other;
const admin = { token: adminTok, id: db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id };

const setRole = (u, role, grades = null) => db.prepare("UPDATE users SET tribe_role = ?, lead_grades_json = ? WHERE id = ?").run(role, grades ? JSON.stringify(grades) : null, u.id);
const mkAdmin = (u, staff) => db.prepare("UPDATE users SET role = 'ADMIN', staff_role = ? WHERE id = ?").run(staff, u.id);
const mkAct = (title, age, owner, status = "PENDING") =>
  Number(
    db
      .prepare("INSERT INTO activities (title, duration_min, age_group, leading_value, equipment, safety_notes, stages_json, owner_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(title, 45, age, "אחריות", "", "", "[]", owner, status, new Date().toISOString(), new Date().toISOString()).lastInsertRowid,
  );
const login = async (username) => (await call("POST", "/api/auth/login", null, { username, password: "Str0ng!Passw0rd" }));

before(async () => {
  guide = await reg("מדריך");
  gl = await reg("רכזשכבה");
  tl = await reg("רכזשבט");
  contentA = await reg("תוכן");
  usersA = await reg("משתמשים");
  viewerA = await reg("צופה");
  other = await reg("אחר");
  setRole(gl, "grade_lead", ["ז'"]);
  setRole(tl, "tribe_lead");
  mkAdmin(contentA, "CONTENT");
  mkAdmin(usersA, "USERS");
  mkAdmin(viewerA, "VIEWER");
});
after(() => env.close());

describe("82ו. מטריצת הרשאות אוטומטית (המשך לשלב 73)", () => {
  // [שיטה, נתיב, גוף, מי מורשה (קבוצה), סטטוס צפוי למורשה (או מערך סטטוסים)]
  const who = () => ({ guide, gl, tl, contentA, usersA, viewerA, admin });
  const M = [
    ["GET", "/api/t82/me", undefined, "all", 200],
    ["GET", "/api/t82/permissions", undefined, "all", 200],
    ["GET", "/api/t82/announcements", undefined, "all", 200],
    ["GET", "/api/t82/lead/activities", undefined, ["gl", "tl", "contentA", "viewerA", "admin"], 200],
    ["GET", "/api/t82/lead/requests", undefined, ["gl", "tl", "usersA", "admin"], 200],
    ["GET", "/api/t82/lead/report", undefined, ["tl", "usersA", "viewerA", "admin"], 200],
    ["GET", "/api/admin/users/review", undefined, ["usersA", "admin"], 200],
    ["GET", "/api/admin/audit/labels", undefined, ["usersA", "admin"], 200],
    ["POST", "/api/admin/users/bulk", { ids: [999999], action: "export" }, ["usersA", "admin"], 400],
    ["POST", "/api/admin/users/import", { csv: "שם\nבדיקה", mode: "preview" }, ["usersA", "admin"], 200],
    ["GET", "/api/admin/t82/settings", undefined, ["contentA", "viewerA", "admin"], 200],
    ["PUT", "/api/admin/t82/quotas", { quotas: {} }, ["admin"], 200],
    ["PUT", "/api/admin/t82/tribe", { name: "שבט מעוז" }, ["admin"], 200],
  ];
  for (const [m, p, body, allowed, okStatus] of M) {
    it(`${m} ${p}`, async () => {
      assert.equal((await call(m, p, null, body ?? (m === "GET" ? undefined : {}))).status, 401, "בלי התחברות");
      for (const [name, u] of Object.entries(who())) {
        const r = await call(m, p, u.token, body);
        const may = allowed === "all" || allowed.includes(name);
        if (may) assert.equal(r.status, okStatus, `${name} אמור לקבל ${okStatus}: ${r.raw.slice(0, 160)}`);
        else assert.ok([401, 403].includes(r.status), `${name} אמור להיחסם: ${r.status} ${r.raw.slice(0, 120)}`);
      }
    });
  }
});

describe("82ז. מה אני יכול לעשות וטבלת הרשאות", () => {
  it("מדריך: יכולות, מכסות ובקשות", async () => {
    const r = await call("GET", "/api/t82/me", guide.token);
    assert.equal(r.body.tribeRole, "guide");
    assert.equal(r.body.items.find((i) => i.key === "grade_view").allowed, false);
    assert.ok(r.body.quotas.ai.limit > 0);
  });
  it("רכז שכבה: השכבות שלו", async () => {
    const r = await call("GET", "/api/t82/me", gl.token);
    assert.deepEqual(r.body.grades, ["ז'"]);
  });
  it("טבלת ההרשאות לכל מחובר", async () => {
    const r = await call("GET", "/api/t82/permissions", guide.token);
    assert.equal(r.body.columns.length, 4);
    assert.ok(r.body.tribeRoles.length === 3);
  });
});

describe("82ח. אישור פעולות לפי שכבה", () => {
  let a7, a9;
  before(() => {
    a7 = mkAct("פעולת ז'", "כיתה ז' - מעורב", other.id);
    a9 = mkAct("פעולת ט'", "כיתה ט' - בנים", other.id);
  });
  it("רכז שכבה רואה רק את ז', רכז שבט רואה הכול", async () => {
    const g = await call("GET", "/api/t82/lead/activities", gl.token);
    assert.ok(g.body.items.some((x) => x.id === a7));
    assert.ok(!g.body.items.some((x) => x.id === a9));
    const t = await call("GET", "/api/t82/lead/activities", tl.token);
    assert.ok(t.body.items.some((x) => x.id === a9));
  });
  it("רכז שכבה לא מאשר מחוץ לשכבה; מאשר בתוכה; מדריך לא מאשר", async () => {
    assert.equal((await call("POST", `/api/t82/lead/activities/${a9}/decision`, gl.token, { approve: true })).status, 403);
    assert.equal((await call("POST", `/api/t82/lead/activities/${a7}/decision`, guide.token, { approve: true })).status, 403);
    const r = await call("POST", `/api/t82/lead/activities/${a7}/decision`, gl.token, { approve: true });
    assert.equal(r.status, 200);
    assert.equal(db.prepare("SELECT status FROM activities WHERE id = ?").get(a7).status, "PUBLISHED");
    assert.equal((await call("POST", `/api/t82/lead/activities/${a7}/decision`, gl.token, { approve: true })).status, 404, "כבר לא ממתינה");
    assert.ok(db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND text LIKE '%אושרה%'").get(other.id));
  });
  it("רכז שבט דוחה בשכבה אחרת, ומנהל משתמשים (אדמין) לא מאשר תוכן", async () => {
    assert.equal((await call("POST", `/api/t82/lead/activities/${a9}/decision`, usersA.token, { approve: true })).status, 403);
    assert.equal((await call("POST", `/api/t82/lead/activities/${a9}/decision`, tl.token, { approve: false, note: "חסר שלב סיכום" })).status, 200);
    assert.equal(db.prepare("SELECT status FROM activities WHERE id = ?").get(a9).status, "ARCHIVED");
  });
});

describe("82ט. בקשות הרשאה", () => {
  let rid;
  it("מדריך מבקש להיות רכז שכבה; בקשה כפולה נחסמת; אדמין לא מבקש", async () => {
    const r = await call("POST", "/api/t82/requests", guide.token, { kind: "role", tribeRole: "grade_lead", grades: ["ח'"], reason: "אני מרכז את שכבת ח' השנה" });
    assert.equal(r.status, 201, r.raw);
    rid = r.body.id;
    assert.equal((await call("POST", "/api/t82/requests", guide.token, { kind: "role", tribeRole: "grade_lead", grades: ["ח'"], reason: "שוב פעם" })).status, 409);
    assert.equal((await call("POST", "/api/t82/requests", adminTok, { kind: "quota", reason: "צריך יותר" })).status, 400);
    assert.equal((await call("POST", "/api/t82/requests", other.token, { kind: "role", tribeRole: "grade_lead", reason: "בלי שכבות" })).status, 400);
  });
  it("רכז שכבה רואה רק בקשות לשכבות שלו ולא מאשר; רכז שבט מאשר", async () => {
    const g = await call("GET", "/api/t82/lead/requests", gl.token);
    assert.equal(g.body.canDecide, false);
    assert.ok(!g.body.items.some((x) => x.id === rid), "ח' לא בשכבות של רכז ז'");
    assert.equal((await call("POST", `/api/t82/lead/requests/${rid}`, gl.token, { approve: true })).status, 403);
    const before = db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE kind = 'security'").get().c;
    assert.equal((await call("POST", `/api/t82/lead/requests/${rid}`, tl.token, { approve: true })).status, 200);
    const u = db.prepare("SELECT tribe_role, lead_grades_json FROM users WHERE id = ?").get(guide.id);
    assert.equal(u.tribe_role, "grade_lead");
    assert.deepEqual(JSON.parse(u.lead_grades_json), ["ח'"]);
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE kind = 'security'").get().c > before, "התראה לאדמינים על הענקת הרשאה");
    setRole(guide, null);
  });
  it("רכז שבט לא ממנה רכז שבט; רק אדמין", async () => {
    const r = await call("POST", "/api/t82/requests", other.token, { kind: "role", tribeRole: "tribe_lead", reason: "אני רכז השבט החדש" });
    assert.equal((await call("POST", `/api/t82/lead/requests/${r.body.id}`, tl.token, { approve: true })).status, 403);
    assert.equal((await call("POST", `/api/t82/lead/requests/${r.body.id}`, adminTok, { approve: false, note: "לא עכשיו" })).status, 200);
    assert.equal(db.prepare("SELECT tribe_role FROM users WHERE id = ?").get(other.id).tribe_role, null);
  });
  it("ביטול בקשה פתוחה של עצמי בלבד", async () => {
    const r = await call("POST", "/api/t82/requests", other.token, { kind: "quota", reason: "צריך יותר בקשות AI" });
    assert.equal((await call("DELETE", `/api/t82/requests/${r.body.id}`, guide.token)).status, 404);
    assert.equal((await call("DELETE", `/api/t82/requests/${r.body.id}`, other.token)).status, 200);
  });
});

describe("82י. השעיה זמנית", () => {
  let s;
  before(async () => {
    s = await reg("מושעה");
  });
  it("השעיה מנתקת, חוסמת כניסה עם הסבר (רק בסיסמה נכונה), ולא חלה על אדמין או על עצמי", async () => {
    const until = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    assert.equal((await call("POST", `/api/admin/users/${s.id}/suspend`, usersA.token, { until, reason: "חופשה" })).status, 200);
    assert.equal((await call("GET", "/api/t82/me", s.token)).status, 401, "החיבור נותק");
    const l = await login(s.username);
    assert.equal(l.status, 403);
    assert.equal(l.body.error.code, "SUSPENDED");
    assert.ok(l.body.error.message.includes("חופשה"));
    const wrong = await call("POST", "/api/auth/login", null, { username: s.username, password: "wrong-Passw0rd!" });
    assert.equal(wrong.status, 401, "בסיסמה שגויה לא מגלים שהחשבון מושעה");
    assert.equal((await call("POST", `/api/admin/users/${contentA.id}/suspend`, usersA.token, { until, reason: "בדיקה" })).status, 403);
    assert.equal((await call("POST", `/api/admin/users/${admin.id}/suspend`, adminTok, { until, reason: "בדיקה" })).status, 400);
    assert.equal((await call("POST", `/api/admin/users/${s.id}/suspend`, usersA.token, { until: "2020-01-01", reason: "עבר" })).status, 400);
  });
  it("כשתאריך החזרה עבר, הכניסה הבאה מחזירה את החשבון", async () => {
    db.prepare("UPDATE users SET suspended_until = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), s.id);
    const l = await login(s.username);
    assert.equal(l.status, 200, l.raw);
    assert.equal(db.prepare("SELECT disabled, suspended_until FROM users WHERE id = ?").get(s.id).disabled, 0);
  });
  it("סינון רשימת המשתמשים לפי מושעים ותפקיד בשבט", async () => {
    const until = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await call("POST", `/api/admin/users/${s.id}/suspend`, adminTok, { until, reason: "שוב" });
    const r = await call("GET", "/api/admin/users?status=suspended", adminTok);
    assert.ok(r.body.items.some((u) => u.id === s.id && u.suspendReason === "שוב"));
    const g = await call("GET", "/api/admin/users?tribeRole=grade_lead&grade=" + encodeURIComponent("ז'"), adminTok);
    assert.deepEqual(g.body.items.map((u) => u.id), [gl.id]);
    assert.equal((await call("POST", `/api/admin/users/${s.id}/unsuspend`, adminTok, {})).status, 200);
    assert.equal((await call("POST", `/api/admin/users/${s.id}/unsuspend`, adminTok, {})).status, 409);
  });
});

describe("82יא. העברת בעלות ופעולות קבוצתיות", () => {
  let leaver, heir;
  before(async () => {
    leaver = await reg("עוזב");
    heir = await reg("יורש");
    mkAct("פעולה של העוזב", "כיתה ו' - מעורב", leaver.id, "PUBLISHED");
    db.prepare("INSERT INTO write_docs (owner_id, title, meta_json, blocks_json, rev, words, created_at, updated_at) VALUES (?,?,?,?,1,0,?,?)").run(leaver.id, "טיוטה", "{}", "[]", new Date().toISOString(), new Date().toISOString());
  });
  it("העברה דורשת משפט אישור עם המספר", async () => {
    const own = await call("GET", `/api/admin/users/${leaver.id}/owned`, adminTok);
    assert.deepEqual(own.body, { activities: 1, docs: 1 });
    const r = await call("POST", `/api/admin/users/${leaver.id}/transfer`, adminTok, { toUserId: heir.id });
    assert.equal(r.status, 428);
    assert.deepEqual(r.body.error.fields.phrase, ["העברה 2"]);
    assert.equal((await call("POST", `/api/admin/users/${leaver.id}/transfer`, adminTok, { toUserId: leaver.id, confirm: "העברה 2" })).status, 400);
    const ok = await call("POST", `/api/admin/users/${leaver.id}/transfer`, adminTok, { toUserId: heir.id, confirm: "העברה 2" });
    assert.equal(ok.status, 200, ok.raw);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM activities WHERE owner_id = ?").get(heir.id).c, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM write_docs WHERE owner_id = ?").get(heir.id).c, 1);
  });
  it("פעולה קבוצתית: איפוס סיסמאות עם אישור, אדמינים ועצמי לא נכללים, וייצוא CSV", async () => {
    const ids = [leaver.id, heir.id, contentA.id, admin.id];
    const need = await call("POST", "/api/admin/users/bulk", adminTok, { ids, action: "reset" });
    assert.equal(need.status, 428);
    assert.deepEqual(need.body.error.fields.phrase, ["איפוס 2"], "רק שני מדריכים");
    const r = await call("POST", "/api/admin/users/bulk", adminTok, { ids, action: "reset", confirm: "איפוס 2" });
    assert.equal(r.body.count, 2);
    assert.equal(r.body.passwords.length, 2);
    assert.equal(db.prepare("SELECT must_change_pw FROM users WHERE id = ?").get(heir.id).must_change_pw, 1);
    const csv = await call("POST", "/api/admin/users/bulk", adminTok, { ids, action: "export" });
    assert.ok(csv.headers.get("content-type").includes("text/csv"));
    assert.ok(csv.raw.replace(/^\uFEFF/, "").startsWith('"שם"'));
    assert.ok(!csv.raw.includes(contentA.username), "אדמין לא נכלל בייצוא קבוצתי");
    const sus = await call("POST", "/api/admin/users/bulk", adminTok, { ids: [leaver.id], action: "suspend", until: new Date(Date.now() + 86_400_000 * 2).toISOString().slice(0, 10), reason: "סיום", confirm: "השעיה 1" });
    assert.equal(sus.body.count, 1);
  });
});

describe("82יב. ייבוא CSV והזמנה עם תפקיד", () => {
  it("תצוגה מקדימה לא יוצרת; החלה דורשת אישור ויוצרת רק שורות תקינות", async () => {
    const csv = "שם,מייל,תפקיד,שכבות\nשירה לוי,shira@example.com,רכזת שכבה,ט'\nתום,bad,מדריך,\n";
    const before = db.prepare("SELECT COUNT(*) AS c FROM users").get().c;
    const p = await call("POST", "/api/admin/users/import", adminTok, { csv, mode: "preview" });
    assert.equal(p.body.ok, 1);
    assert.equal(p.body.bad, 1);
    assert.equal(p.body.phrase, "ייבוא 1");
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM users").get().c, before);
    assert.equal((await call("POST", "/api/admin/users/import", adminTok, { csv, mode: "apply" })).status, 428);
    const a = await call("POST", "/api/admin/users/import", adminTok, { csv, mode: "apply", confirm: "ייבוא 1" });
    assert.equal(a.status, 201, a.raw);
    assert.equal(a.body.created.length, 1);
    assert.equal(a.body.skipped.length, 1);
    const u = db.prepare("SELECT tribe_role, lead_grades_json, must_change_pw FROM users WHERE id = ?").get(a.body.created[0].id);
    assert.equal(u.tribe_role, "grade_lead");
    assert.equal(u.must_change_pw, 1);
  });
  it("הזמנה לרכז שבט: רק מנהל משתמשים או ראשי; ההרשמה מקבלת את התפקיד", async () => {
    assert.equal((await call("POST", "/api/admin/security/invites", contentA.token, { label: "רכז", tribeRole: "tribe_lead" })).status, 403);
    const inv = await call("POST", "/api/admin/security/invites", adminTok, { label: "רכזת ז", tribeRole: "grade_lead", grades: ["ז'"] });
    assert.equal(inv.status, 201);
    const list = await call("GET", "/api/admin/security/invites", adminTok);
    assert.equal(list.body[0].tribeRole, "grade_lead");
    const r = await call("POST", "/api/auth/register", null, { username: "inv" + Date.now().toString(36), password: "Str0ng!Passw0rd", displayName: "מוזמנת", acceptTerms: true, inviteCode: inv.body.code });
    assert.equal(r.status, 201, r.raw);
    const u = db.prepare("SELECT tribe_role, lead_grades_json FROM users WHERE id = ?").get(r.body.user.id);
    assert.equal(u.tribe_role, "grade_lead");
  });
});

describe("82יג. הודעות, תחזוקה מתוזמנת והגדרות שבט", () => {
  it("הודעה לרכזים מתוזמנת: לא מופיעה לכולם ולא למדריך, מופיעה לרכז", async () => {
    const r = await call("POST", "/api/admin/announcements", adminTok, { text: "ישיבת רכזים ביום ראשון", target: "leads", startsAt: new Date(Date.now() - 60_000).toISOString() });
    assert.equal(r.status, 201, r.raw);
    await call("POST", "/api/admin/announcements", adminTok, { text: "הודעה עתידית לכולם", startsAt: new Date(Date.now() + 86_400_000).toISOString() });
    const pub = await call("GET", "/api/announcements", null);
    assert.ok(!pub.raw.includes("ישיבת רכזים") && !pub.raw.includes("עתידית"));
    assert.ok(!(await call("GET", "/api/t82/announcements", guide.token)).raw.includes("ישיבת רכזים"));
    assert.ok((await call("GET", "/api/t82/announcements", gl.token)).raw.includes("ישיבת רכזים"));
    assert.equal((await call("POST", "/api/admin/announcements", adminTok, { text: "טווח הפוך", startsAt: "2026-02-01T00:00:00Z", endsAt: "2026-01-01T00:00:00Z" })).status, 400);
  });
  it("תחזוקה מתוזמנת: הודעה מוקדמת, ואז חסימת כתיבה בחלון", async () => {
    const soon = await call("PUT", "/api/admin/t82/maintenance", adminTok, { startsAt: new Date(Date.now() + 3600_000).toISOString(), endsAt: new Date(Date.now() + 7200_000).toISOString(), message: "שדרוג שרת" });
    assert.equal(soon.body.state, "before");
    assert.equal((await call("GET", "/api/t82/maintenance-notice", null)).body.state, "before");
    assert.equal((await call("PUT", "/api/admin/t82/maintenance", contentA.token, { startsAt: null, endsAt: null })).status, 403);
    await call("PUT", "/api/admin/t82/maintenance", adminTok, { startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 600_000).toISOString(), message: "שדרוג שרת" });
    const w = await call("POST", "/api/ins81/goals", guide.token, { title: "יעד", target: 2 });
    assert.equal(w.status, 503);
    assert.equal(w.body.error.message, "שדרוג שרת");
    assert.equal((await call("GET", "/api/t82/me", guide.token)).status, 200, "קריאה עובדת");
    await call("PUT", "/api/admin/t82/maintenance", adminTok, { startsAt: null, endsAt: null });
    assert.equal((await call("POST", "/api/ins81/goals", guide.token, { title: "יעד", target: 2 })).status, 201);
    assert.equal((await call("PUT", "/api/admin/t82/maintenance", adminTok, { startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 30 * 3600_000).toISOString() })).status, 400, "עד 24 שעות");
  });
  it("הגדרות שבט: ציבורי בלי פרטי קשר, מחובר עם", async () => {
    const r = await call("PUT", "/api/admin/t82/tribe", adminTok, { name: "שבט מעוז", printColor: "#123456", contactName: "רכז", contactPhone: "050-1234567", contactEmail: "a@b.co" });
    assert.equal(r.status, 200, r.raw);
    const pub = await call("GET", "/api/t82/tribe", null);
    assert.equal(pub.body.printColor, "#123456");
    assert.equal(pub.body.contactPhone, undefined);
    assert.equal((await call("GET", "/api/t82/tribe", guide.token)).body.contactPhone, "050-1234567");
    assert.equal((await call("PUT", "/api/admin/t82/tribe", adminTok, { printColor: "pink" })).status, 400);
  });
});

describe("82יד. מכסות לפי תפקיד", () => {
  it("מכסת פעולות חדשות נאכפת, ואיפוס דורש אישור", async () => {
    const q = (await call("GET", "/api/admin/t82/settings", adminTok)).body.quotas;
    q.guide.create = 2;
    await call("PUT", "/api/admin/t82/quotas", adminTok, { quotas: q });
    const src = db.prepare("SELECT id FROM activities WHERE is_seed = 1 LIMIT 1").get().id;
    const dup = () => call("POST", `/api/activities/${src}/duplicate`, other.token, {});
    assert.ok([200, 201].includes((await dup()).status));
    assert.ok([200, 201].includes((await dup()).status));
    const third = await dup();
    assert.equal(third.status, 429, third.raw);
    assert.equal(third.body.error.code, "QUOTA");
    const me = await call("GET", "/api/t82/me", other.token);
    assert.deepEqual(me.body.quotas.create, { limit: 2, used: 2 });
    assert.equal((await call("POST", "/api/admin/t82/quotas/reset", adminTok, { userId: other.id })).status, 428);
    assert.equal((await call("POST", "/api/admin/t82/quotas/reset", adminTok, { userId: other.id, confirm: "איפוס 1" })).status, 200);
    assert.ok([200, 201].includes((await dup()).status));
    q.guide.create = 60;
    await call("PUT", "/api/admin/t82/quotas", adminTok, { quotas: q });
  });
  it("מכסה של רכז שבט שונה משל מדריך", async () => {
    const me = await call("GET", "/api/t82/me", tl.token);
    assert.equal(me.body.quotas.create.limit, 100);
  });
});

describe("82טו. דוח מדריכים, סקירה ויומן קריא", () => {
  it("דוח: מונים בלבד, בלי שמות פעולות", async () => {
    const r = await call("GET", "/api/t82/lead/report", tl.token);
    assert.equal(r.status, 200);
    assert.ok(r.body.rows.length >= 3);
    assert.ok(!r.raw.includes("פעולה של העוזב"));
    assert.ok(r.body.rows.every((x) => typeof x.logins === "number"));
    assert.equal((await call("GET", "/api/t82/lead/report?from=2026-05-01&to=2026-01-01", tl.token)).status, 400);
  });
  it("סקירת הרשאות: רשימת בעלי הרשאה מוגברת, וסימון שנבדק", async () => {
    const r = await call("GET", "/api/admin/users/review", adminTok);
    assert.ok(r.body.items.some((x) => x.id === gl.id && x.due));
    await call("POST", `/api/admin/users/${gl.id}/reviewed`, adminTok, {});
    const r2 = await call("GET", "/api/admin/users/review", adminTok);
    assert.equal(r2.body.items.find((x) => x.id === gl.id).due, false);
  });
  it("תוויות יומן בעברית", async () => {
    const r = await call("GET", "/api/admin/audit/labels", adminTok);
    assert.equal(r.body.labels["t82.role"], "שינוי תפקיד בשבט");
    assert.ok(r.body.used.some((x) => x.action === "t82.suspend" && x.label === "השעיית חשבון"));
  });
  it("שינוי תפקיד ישיר: התראה לאדמינים והודעה למשתמש; לאדמין אין תפקיד בשבט", async () => {
    const before = db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE kind = 'security'").get().c;
    const r = await call("POST", `/api/admin/users/${other.id}/tribe-role`, usersA.token, { tribeRole: "grade_lead", grades: ["ו'", "xx"] });
    assert.deepEqual(r.body.grades, ["ו'"]);
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE kind = 'security'").get().c > before);
    assert.equal((await call("POST", `/api/admin/users/${contentA.id}/tribe-role`, adminTok, { tribeRole: "guide" })).status, 400);
    assert.equal((await call("POST", `/api/admin/users/${other.id}/tribe-role`, contentA.token, { tribeRole: "guide" })).status, 403);
  });
});
