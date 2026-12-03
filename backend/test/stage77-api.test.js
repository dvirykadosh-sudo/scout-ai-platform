// שלב 77 (API): ארון ציוד מקצה לקצה. הרשאות, פריטים, התאמות ומצב, השאלות עם מרוץ בין שתי השאלות של היחידה האחרונה,
// התראות מלאי ותוקף, תמונות, שיבוץ ביומן לפי כמות זמינה, קניות ותקציב, אריזה, ערכות, תחליפים, דוח שימוש, סנכרון שטח, CSV ותפקידים.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { db, call, reg, adminTok, base } = env;
const C = await import("../src/cal76-core.js");
const O = await import("../src/organizer.js");
const { cupboardSweep } = await import("../src/cb77-db.js");

const T = O.israelToday();
const D = (n) => C.addDays(T, n);
let seq = 0;
const nm = (p = "פריט") => `${p} ${++seq}`;
let a, b, c, ed, vw;
const tribe = (o = {}, tok = adminTok) => call("POST", "/api/cupboard/items", tok, { scope: "tribe", name: nm(), qty: 5, ...o });
const mine = (u, o = {}) => call("POST", "/api/cupboard/items", u.token, { scope: "mine", name: nm("אישי"), qty: 3, ...o });
const item = async (id, tok = adminTok) => (await call("GET", `/api/cupboard/items/${id}`, tok)).body.item;
const notes = (uid) => db.prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'cupboard' ORDER BY id").all(uid);
const adminId = () => db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
const rawPut = (path, tok, buf, type = "application/octet-stream") => fetch(base + path, { method: "PUT", headers: { authorization: `Bearer ${tok}`, "content-type": type }, body: buf });

before(async () => {
  a = await reg("אלה");
  b = await reg("בן");
  c = await reg("גיל");
  ed = await reg("עורכת");
  vw = await reg("צופה");
  assert.equal((await call("PUT", `/api/cupboard/roles/${ed.id}`, adminTok, { role: "editor" })).status, 200);
  assert.equal((await call("PUT", `/api/cupboard/roles/${vw.id}`, adminTok, { role: "viewer" })).status, 200);
});
after(() => env.close());

describe("77ט. כל נתיב בארון דורש התחברות", () => {
  const paths = [
    ["GET", "/api/cupboard/me"], ["GET", "/api/cupboard/items"], ["POST", "/api/cupboard/items"], ["GET", "/api/cupboard/items/1"], ["PATCH", "/api/cupboard/items/1"],
    ["DELETE", "/api/cupboard/items/1"], ["POST", "/api/cupboard/items/1/adjust"], ["POST", "/api/cupboard/items/1/condition"], ["PUT", "/api/cupboard/items/1/photo"],
    ["GET", "/api/cupboard/items/1/photo"], ["DELETE", "/api/cupboard/items/1/photo"], ["GET", "/api/cupboard/loans"], ["POST", "/api/cupboard/loans"],
    ["POST", "/api/cupboard/loans/1/return"], ["PATCH", "/api/cupboard/loans/1"], ["GET", "/api/cupboard/capacity"], ["GET", "/api/cupboard/roles"], ["PUT", "/api/cupboard/roles/1"],
    ["GET", "/api/cupboard/export.csv"], ["POST", "/api/cupboard/import"], ["GET", "/api/cupboard/shopping"], ["GET", "/api/cupboard/budget"], ["GET", "/api/cupboard/packing"],
    ["GET", "/api/cupboard/checklists"], ["POST", "/api/cupboard/checklists"], ["PUT", "/api/cupboard/checklists/1"], ["DELETE", "/api/cupboard/checklists/1"],
    ["GET", "/api/cupboard/kits"], ["POST", "/api/cupboard/kits"], ["PUT", "/api/cupboard/kits/1"], ["DELETE", "/api/cupboard/kits/1"], ["POST", "/api/cupboard/kits/1/check"],
    ["GET", "/api/cupboard/substitutes?need=כדור"], ["GET", "/api/cupboard/usage"], ["GET", "/api/cupboard/field"], ["POST", "/api/cupboard/field-sync"],
  ];
  for (const [m, p] of paths) {
    it(`${m} ${p} בלי טוקן: 401`, async () => {
      assert.equal((await call(m, p, null, m === "GET" || m === "DELETE" ? undefined : {})).status, 401);
    });
  }
});

describe("77י. פריטים: יצירה, הרשאות, חיפוש ועריכה", () => {
  it("מי אני: תפקידים וברירות מחדל", async () => {
    assert.equal((await call("GET", "/api/cupboard/me", adminTok)).body.role, "editor");
    assert.equal((await call("GET", "/api/cupboard/me", a.token)).body.role, "member");
    assert.equal((await call("GET", "/api/cupboard/me", vw.token)).body.role, "viewer");
    const m = (await call("GET", "/api/cupboard/me", adminTok)).body;
    assert.equal(m.can.manageRoles, true);
    assert.equal((await call("GET", "/api/cupboard/me", ed.token)).body.can.manageRoles, false);
  });
  it("עורך יוצר פריט שבט (201), חבר וצופה לא (403), וההיסטוריה נפתחת ביצירה", async () => {
    const r = await tribe({ name: "כדורי גומי", qty: 6, min: 2, location: "ארון 2, מדף עליון", price: 12.5 });
    assert.equal(r.status, 201);
    assert.equal(r.body.groupId, "ball", "הקבוצה מנוחשת מהשם");
    assert.equal(r.body.available, 6);
    assert.equal(r.body.stock, "ok");
    assert.equal(r.body.can.edit, true);
    assert.equal((await tribe({}, a.token)).status, 403);
    assert.equal((await tribe({}, vw.token)).status, 403);
    assert.equal((await tribe({ name: nm("מעורכת") }, ed.token)).status, 201);
    const d = await call("GET", `/api/cupboard/items/${r.body.id}`, a.token);
    assert.equal(d.body.history[0].type, "create");
    assert.equal(d.body.item.can.edit, false);
    assert.equal(d.body.item.can.borrow, true);
  });
  it("ולידציה קשיחה: שדה לא מוכר, כמות שלילית או שבר, תאריך שגוי, שם קצר", async () => {
    for (const bad of [{ hack: 1 }, { qty: -1 }, { qty: 1.5 }, { qty: 1e9 }, { expiresAt: "2027-02-31" }, { name: "א" }, { groupId: "nope" }, { price: -2 }, { scope: "x" }]) {
      const r = await tribe(bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal(r.body.error.code, "VALIDATION");
    }
  });
  it("שם כפול (גם עם ניקוד, מירכאות ורישיות) נדחה, באותו ארון בלבד", async () => {
    await tribe({ name: 'חבל "ארוך"' });
    const r = await tribe({ name: "חבל ארוך" });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, "DUPLICATE");
    // אותו שם בארון אישי הוא פריט אחר
    assert.equal((await mine(a, { name: "חבל ארוך" })).status, 201);
  });
  it("ארון אישי: רק הבעלים רואה, שולף או משנה (אחרים מקבלים 404, לא 403)", async () => {
    const p = (await mine(a, { name: "הפריט הסודי של אלה" })).body;
    assert.equal((await call("GET", `/api/cupboard/items/${p.id}`, b.token)).status, 404);
    assert.equal((await call("PATCH", `/api/cupboard/items/${p.id}`, b.token, { qty: 1 })).status, 404);
    assert.equal((await call("POST", "/api/cupboard/loans", b.token, { itemId: p.id, qty: 1 })).status, 404);
    assert.equal((await call("GET", `/api/cupboard/items/${p.id}`, adminTok)).status, 404, "גם מנהל ראשי לא רואה פריט אישי");
    const seen = (tok, scope = "all") => call("GET", `/api/cupboard/items?scope=${scope}`, tok).then((r) => r.body.items.map((i) => i.id));
    assert.ok((await seen(a.token)).includes(p.id));
    assert.ok(!(await seen(b.token)).includes(p.id));
    assert.ok(!(await seen(adminTok)).includes(p.id));
    assert.ok(!(await seen(a.token, "tribe")).includes(p.id));
    assert.ok((await seen(a.token, "mine")).includes(p.id));
    assert.ok(!(await call("GET", "/api/cupboard/export.csv?scope=tribe", a.token)).raw.includes("הפריט הסודי"));
  });
  it("גם צופה מנהל ארון אישי משלו (התפקיד חל על ארון השבט)", async () => {
    assert.equal((await mine(vw)).status, 201);
  });
  it("חיפוש 'איפה זה': כל המילים, בלי ניקוד, בשם, במיקום, בהערה ובקבוצה", async () => {
    const r = (await tribe({ name: "פנס ראש", location: "ארגז כתום, מדף תחתון", note: "סוללות בצד" })).body;
    const q = async (s) => (await call("GET", `/api/cupboard/items?q=${encodeURIComponent(s)}`, a.token)).body.items.map((i) => i.id);
    assert.ok((await q("מדף תחתון")).includes(r.id));
    assert.ok((await q("כתום פנס")).includes(r.id));
    assert.ok((await q("סוללות")).includes(r.id));
    assert.ok(!(await q("מדף חלליות")).includes(r.id));
    assert.ok((await q("פנסים ונרות")).includes(r.id), "לפי שם קבוצת הציוד");
  });
  it("עריכה: גרסה ישנה (rev) נדחית, כמות מתחת לפגומים ולמושאלים נדחית, שדות נשמרים", async () => {
    const r = (await tribe({ qty: 5 })).body;
    const ok = await call("PATCH", `/api/cupboard/items/${r.id}`, adminTok, { location: "ארגז 9", min: 1, rev: r.rev });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.location, "ארגז 9");
    assert.equal(ok.body.rev, r.rev + 1);
    const stale = await call("PATCH", `/api/cupboard/items/${r.id}`, adminTok, { note: "x", rev: r.rev });
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error.code, "CONFLICT");
    await call("POST", "/api/cupboard/items/" + r.id + "/condition", adminTok, { action: "damaged", qty: 2 });
    assert.equal((await call("PATCH", `/api/cupboard/items/${r.id}`, adminTok, { qty: 1 })).body.error.code, "INSUFFICIENT");
    assert.equal((await call("PATCH", `/api/cupboard/items/${r.id}`, adminTok, { qty: 2 })).status, 200);
    assert.equal((await call("PATCH", `/api/cupboard/items/${r.id}`, a.token, { qty: 9 })).status, 403);
  });
  it("ארכיון: לא מופיע ברשימה, ואי אפשר לארכב פריט מושאל", async () => {
    const r = (await tribe({ qty: 2 })).body;
    await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 1 });
    assert.equal((await call("PATCH", `/api/cupboard/items/${r.id}`, adminTok, { archived: true })).body.error.code, "HAS_LOANS");
    const r2 = (await tribe({ qty: 2 })).body;
    assert.equal((await call("PATCH", `/api/cupboard/items/${r2.id}`, adminTok, { archived: true })).status, 200);
    assert.ok(!(await call("GET", "/api/cupboard/items", a.token)).body.items.some((i) => i.id === r2.id));
    assert.ok((await call("GET", "/api/cupboard/items?archived=1", a.token)).body.items.some((i) => i.id === r2.id));
  });
  it("מחיקה: חסומה כשיש השאלה פתוחה, מותרת לעורך בלבד, ומשאירה רישום ביומן הביקורת", async () => {
    const r = (await tribe({ qty: 2 })).body;
    await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 1 });
    assert.equal((await call("DELETE", `/api/cupboard/items/${r.id}`, adminTok)).body.error.code, "HAS_LOANS");
    const r2 = (await tribe({ qty: 2 })).body;
    assert.equal((await call("DELETE", `/api/cupboard/items/${r2.id}`, a.token)).status, 403);
    assert.equal((await call("DELETE", `/api/cupboard/items/${r2.id}`, adminTok)).status, 200);
    assert.equal((await call("GET", `/api/cupboard/items/${r2.id}`, adminTok)).status, 404);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'cupboard.item.delete'").get());
  });
  it("התאמת כמות: חיובית ושלילית, לא מתחת לפגום ולמושאל, ומתועדת בהיסטוריה עם הסיבה", async () => {
    const r = (await tribe({ qty: 4 })).body;
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: 3, reason: "bought" })).body.qty, 7);
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -2, reason: "used", note: "פעולה בשבת" })).body.qty, 5);
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: 0 })).status, 400);
    await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 3 });
    const bad = await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -3 });
    assert.equal(bad.status, 409);
    assert.match(bad.body.error.message, /3 מושאלים/);
    const h = (await call("GET", `/api/cupboard/items/${r.id}`, adminTok)).body.history.map((e) => e.type);
    assert.deepEqual(h.slice(0, 4), ["loan", "use", "buy", "create"]);
  });
});

describe("77יא. מצב פריט: פגום, תוקן, אבד, נזרק", () => {
  it("פגום וחוזר: רק מיחידות פנויות, ומשנה את הזמינות", async () => {
    const r = (await tribe({ qty: 5 })).body;
    const d = (await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "damaged", qty: 2, note: "נקרע" })).body;
    assert.equal(d.damaged, 2);
    assert.equal(d.available, 3);
    assert.equal(d.condition, "partial");
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "damaged", qty: 4 })).body.error.code, "INSUFFICIENT");
    const f = (await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "fixed", qty: 1 })).body;
    assert.equal(f.damaged, 1);
    assert.equal(f.available, 4);
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "fixed", qty: 5 })).status, 409);
  });
  it("אבד מוריד את הכמות הכוללת; נזרק מוריד פגום וכמות; יחידה מושאלת לא יכולה 'לאבד' בלי החזרה", async () => {
    const r = (await tribe({ qty: 6 })).body;
    await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "damaged", qty: 2 });
    const lost = (await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "lost", qty: 1 })).body;
    assert.deepEqual([lost.qty, lost.damaged, lost.available], [5, 2, 3]);
    const thrown = (await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "discard", qty: 2 })).body;
    assert.deepEqual([thrown.qty, thrown.damaged, thrown.available], [3, 0, 3]);
    await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 3 });
    const bad = await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: "lost", qty: 1 });
    assert.equal(bad.status, 409);
    assert.match(bad.body.error.message, /בהחזרה/);
  });
  it("היסטוריית המצב נשמרת עם מי ומתי", async () => {
    const r = (await tribe({ qty: 3 })).body;
    await call("POST", `/api/cupboard/items/${r.id}/condition`, ed.token, { action: "damaged", qty: 1, note: "סדק" });
    const h = (await call("GET", `/api/cupboard/items/${r.id}`, a.token)).body.history[0];
    assert.equal(h.type, "damaged");
    assert.equal(h.note, "סדק");
    assert.equal(h.by, ed.name);
    assert.equal(h.damagedAfter, 1);
  });
  it("חבר לא משנה מצב של פריט שבט, ובעלים משנה בארון האישי", async () => {
    const r = (await tribe({ qty: 3 })).body;
    assert.equal((await call("POST", `/api/cupboard/items/${r.id}/condition`, a.token, { action: "damaged", qty: 1 })).status, 403);
    const p = (await mine(a, { qty: 3 })).body;
    assert.equal((await call("POST", `/api/cupboard/items/${p.id}/condition`, a.token, { action: "damaged", qty: 1 })).status, 200);
  });
});

describe("77יב. השאלות והחזרות", () => {
  it("חבר שואל על שמו; הזמינות יורדת; אי אפשר לשאול יותר ממה שפנוי; מועד החזרה בעבר נדחה", async () => {
    const r = (await tribe({ qty: 5 })).body;
    const l = await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 2, dueAt: D(7), note: "לפעולה" });
    assert.equal(l.status, 201);
    assert.equal(l.body.borrower, a.name);
    assert.equal(l.body.outstanding, 2);
    assert.equal(l.body.overdue, false);
    const it = await item(r.id);
    assert.deepEqual([it.available, it.onLoan], [3, 2]);
    const over = await call("POST", "/api/cupboard/loans", b.token, { itemId: r.id, qty: 4 });
    assert.equal(over.status, 409);
    assert.equal(over.body.error.code, "INSUFFICIENT");
    assert.match(over.body.error.message, /3 יחידות/);
    assert.equal((await call("POST", "/api/cupboard/loans", b.token, { itemId: r.id, qty: 1, dueAt: D(-1) })).status, 400);
    assert.equal((await call("POST", "/api/cupboard/loans", b.token, { itemId: r.id, qty: 0 })).status, 400);
  });
  it("צופה לא שואל; חבר לא רושם על שם אחר; עורך רושם על שם שישייה", async () => {
    const r = (await tribe({ qty: 5 })).body;
    assert.equal((await call("POST", "/api/cupboard/loans", vw.token, { itemId: r.id, qty: 1 })).status, 403);
    assert.equal((await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 1, borrower: "מישהו אחר" })).status, 403);
    const l = await call("POST", "/api/cupboard/loans", ed.token, { itemId: r.id, qty: 1, borrower: "שישיית הנמרים" });
    assert.equal(l.status, 201);
    assert.equal(l.body.borrower, "שישיית הנמרים");
    // בלי שם = על שם עצמו, וגם כתיבת השם של עצמו מותרת
    assert.equal((await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 1, borrower: a.name })).status, 201);
  });
  it("החזרה חלקית, מלאה, וכפולה (409); רק מי שרשם או עורך מחזירים", async () => {
    const r = (await tribe({ qty: 5 })).body;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 3 })).body;
    assert.equal((await call("POST", `/api/cupboard/loans/${l.id}/return`, b.token, {})).status, 403);
    const half = (await call("POST", `/api/cupboard/loans/${l.id}/return`, a.token, { ok: 1 })).body;
    assert.deepEqual([half.outstanding, half.returnedAt], [2, null]);
    assert.equal((await item(r.id)).available, 3);
    assert.equal((await call("POST", `/api/cupboard/loans/${l.id}/return`, a.token, { ok: 5 })).body.error.code, "INSUFFICIENT");
    const rest = (await call("POST", `/api/cupboard/loans/${l.id}/return`, ed.token, {})).body;
    assert.equal(rest.outstanding, 0);
    assert.ok(rest.returnedAt);
    assert.equal((await call("POST", `/api/cupboard/loans/${l.id}/return`, a.token, {})).body.error.code, "ALREADY_RETURNED");
    assert.equal((await item(r.id)).available, 5);
  });
  it("החזרה עם פגומים ואבודים: הכמות הפנויה לא עולה על היחידות הפגומות או האבודות", async () => {
    const r = (await tribe({ qty: 6, min: 1 })).body;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 4 })).body;
    const done = (await call("POST", `/api/cupboard/loans/${l.id}/return`, a.token, { ok: 1, damaged: 1, lost: 2, note: "נשבר בטיול" })).body;
    assert.deepEqual([done.damaged, done.lost, done.outstanding], [1, 2, 0]);
    assert.ok(done.returnedAt);
    const it = await item(r.id);
    assert.deepEqual([it.qty, it.damaged, it.onLoan, it.available], [4, 1, 0, 3]);
    const h = (await call("GET", `/api/cupboard/items/${r.id}`, a.token)).body.history.map((e) => `${e.type}:${e.delta}`);
    assert.ok(h.includes("return:1") && h.includes("damaged:1") && h.includes("lost:2"));
  });
  it("שינוי מועד החזרה, ורשימת השאלות: מאחרות קודם, והארון האישי לא נחשף", async () => {
    const r = (await tribe({ qty: 5 })).body;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 1, dueAt: D(3) })).body;
    assert.equal((await call("PATCH", `/api/cupboard/loans/${l.id}`, a.token, { dueAt: D(10) })).body.dueAt, D(10));
    assert.equal((await call("PATCH", `/api/cupboard/loans/${l.id}`, b.token, { dueAt: D(11) })).status, 403);
    const p = (await mine(a, { qty: 2 })).body;
    await call("POST", "/api/cupboard/loans", a.token, { itemId: p.id, qty: 1, borrower: "חבר" });
    const forB = (await call("GET", "/api/cupboard/loans", b.token)).body.loans;
    assert.ok(forB.some((x) => x.id === l.id), "השאלות של ארון השבט גלויות לכולם");
    assert.ok(!forB.some((x) => x.itemId === p.id), "השאלה של פריט אישי לא נחשפת");
    assert.ok((await call("GET", "/api/cupboard/loans", a.token)).body.loans.some((x) => x.itemId === p.id));
    // איחור: מסמנים השאלה ישנה ידנית
    db.prepare("UPDATE cb_loans SET due_at = ? WHERE id = ?").run(D(-2), l.id);
    const rows = (await call("GET", "/api/cupboard/loans", a.token)).body.loans;
    assert.equal(rows[0].id, l.id, "השאלה באיחור קודמת לשאר");
    assert.equal(rows[0].overdue, true);
  });
  it("מרוץ: שתי השאלות מקבילות של היחידה האחרונה, בדיוק אחת מצליחה", async () => {
    for (let round = 0; round < 5; round++) {
      const r = (await tribe({ qty: 1 })).body;
      const res = await Promise.all([a, b, c, ed].map((u) => call("POST", "/api/cupboard/loans", u.token, { itemId: r.id, qty: 1 })));
      const codes = res.map((x) => x.status).sort();
      assert.deepEqual(codes, [201, 409, 409, 409], `סיבוב ${round}`);
      const it = await item(r.id);
      assert.deepEqual([it.onLoan, it.available], [1, 0]);
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_loans WHERE item_id = ?").get(r.id).n, 1);
    }
  });
  it("מרוץ רחב: 12 בקשות על 3 יחידות, בדיוק 3 מצליחות ושום מצב לא יוצא שלילי", async () => {
    const r = (await tribe({ qty: 3 })).body;
    const users = [a, b, c, ed];
    const res = await Promise.all(Array.from({ length: 12 }, (_, i) => call("POST", "/api/cupboard/loans", users[i % 4].token, { itemId: r.id, qty: 1 })));
    assert.equal(res.filter((x) => x.status === 201).length, 3);
    assert.equal(res.filter((x) => x.status === 409).length, 9);
    assert.equal((await item(r.id)).available, 0);
  });
  it("מרוץ בין השאלה להתאמת כמות: לעולם לא יורדים מתחת למושאל", async () => {
    const r = (await tribe({ qty: 4 })).body;
    await Promise.all([
      call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 3 }),
      call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -3 }),
    ]);
    const row = db.prepare("SELECT qty, qty_damaged FROM cb_items WHERE id = ?").get(r.id);
    const open = db.prepare("SELECT COALESCE(SUM(qty - returned_qty), 0) AS n FROM cb_loans WHERE item_id = ? AND returned_at IS NULL").get(r.id).n;
    assert.ok(row.qty - row.qty_damaged - open >= 0, `qty=${row.qty} open=${open}`);
  });
  it("תכונה: 150 פעולות אקראיות (השאלה, החזרה חלקית, פגום, אבד, תיקון, התאמה) והזמינות תמיד תואמת", async () => {
    const r = (await tribe({ qty: 12 })).body;
    let s = 12345;
    const rnd = (n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) % n);
    const who = [a, b, c];
    for (let i = 0; i < 150; i++) {
      const op = rnd(6);
      const open = db.prepare("SELECT id, qty - returned_qty AS out FROM cb_loans WHERE item_id = ? AND returned_at IS NULL").all(r.id);
      if (op === 0) await call("POST", "/api/cupboard/loans", who[rnd(3)].token, { itemId: r.id, qty: 1 + rnd(3) });
      else if (op === 1 && open.length) await call("POST", `/api/cupboard/loans/${open[rnd(open.length)].id}/return`, adminTok, { ok: 1 });
      else if (op === 2 && open.length) await call("POST", `/api/cupboard/loans/${open[rnd(open.length)].id}/return`, adminTok, rnd(2) ? { damaged: 1 } : { lost: 1 });
      else if (op === 3) await call("POST", `/api/cupboard/items/${r.id}/condition`, adminTok, { action: ["damaged", "fixed", "lost", "discard"][rnd(4)], qty: 1 });
      else if (op === 4) await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: rnd(2) ? 2 : -2 });
      const row = db.prepare("SELECT qty, qty_damaged FROM cb_items WHERE id = ?").get(r.id);
      const out = db.prepare("SELECT COALESCE(SUM(qty - returned_qty), 0) AS n FROM cb_loans WHERE item_id = ? AND returned_at IS NULL").get(r.id).n;
      assert.ok(row.qty >= 0 && row.qty_damaged >= 0 && out >= 0, `סיבוב ${i}`);
      assert.ok(row.qty - row.qty_damaged - out >= 0, `סיבוב ${i}: qty=${row.qty} damaged=${row.qty_damaged} out=${out}`);
      assert.ok(row.qty_damaged <= row.qty, `סיבוב ${i}`);
    }
    const it = await item(r.id);
    assert.equal(it.available, it.qty - it.damaged - it.onLoan);
  });
});

describe("77יג. התראות מלאי, תוקף ואיחור", () => {
  it("התראה אחת בכניסה למצב נמוך, לעורכים בלבד; חוזרת רק אחרי שהמלאי התאושש", async () => {
    const r = (await tribe({ qty: 5, min: 3, name: nm("אלכוג'ל") })).body;
    const before = notes(adminId()).length;
    await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -1 });
    assert.equal(notes(adminId()).length, before, "4 מעל המינימום 3");
    await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -1 });
    assert.equal(notes(adminId()).length, before + 1);
    assert.match(notes(adminId()).at(-1).text, /נמוך/);
    await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -1 });
    assert.equal(notes(adminId()).length, before + 1, "לא מציפים בכל שינוי");
    assert.ok(notes(ed.id).length >= 1, "גם עורך מפורש מקבל");
    assert.equal(notes(a.id).length, 0, "חבר רגיל לא מקבל");
    await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: 10 });
    await call("POST", `/api/cupboard/items/${r.id}/adjust`, adminTok, { delta: -12 });
    assert.equal(notes(adminId()).length, before + 2);
    assert.match(notes(adminId()).at(-1).text, /אזל/);
  });
  it("השאלה לא מפעילה התראה (הפריט עדיין בארון), אבל אבדון בהחזרה כן", async () => {
    const r = (await tribe({ qty: 4, min: 2, name: nm("מצפן") })).body;
    const before = notes(adminId()).length;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 4 })).body;
    assert.equal(notes(adminId()).length, before);
    await call("POST", `/api/cupboard/loans/${l.id}/return`, a.token, { ok: 1, lost: 3 });
    assert.equal(notes(adminId()).length, before + 1);
  });
  it("פריט אישי לא שולח התראות לאף אחד", async () => {
    const p = (await mine(a, { qty: 2, min: 5 })).body;
    assert.equal(notes(a.id).length, 0);
    assert.equal(p.stock, "low");
  });
  it("סריקה יומית: תוקף ואיחור, כל התראה פעם אחת גם אם מריצים שוב ושוב", async () => {
    const e = (await tribe({ qty: 2, name: nm("קרם הגנה"), expiresAt: D(-3) })).body;
    const soon = (await tribe({ qty: 2, name: nm("תחבושות"), expiresAt: D(5) })).body;
    const far = (await tribe({ qty: 2, name: nm("מים"), expiresAt: D(200) })).body;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: far.id, qty: 1, dueAt: D(1) })).body;
    db.prepare("UPDATE cb_loans SET due_at = ? WHERE id = ?").run(D(-1), l.id);
    const n0 = notes(adminId()).length;
    const a0 = notes(a.id).length;
    cupboardSweep(db, T);
    cupboardSweep(db, T);
    const fresh = notes(adminId()).slice(n0).map((n) => n.text);
    assert.ok(fresh.some((t) => t.includes(`"${e.name}"`) && /פג תוקפו/.test(t)));
    assert.ok(fresh.some((t) => t.includes(`"${soon.name}"`) && /יפוג/.test(t)));
    assert.ok(!fresh.some((t) => t.includes(`"${far.name}"`)), "תוקף רחוק לא מתריע");
    assert.equal(fresh.filter((t) => t.includes(`"${e.name}"`)).length, 1, "פעם אחת");
    const mineNotes = notes(a.id).slice(a0).filter((n) => n.text.includes(`"${far.name}"`));
    assert.equal(mineNotes.length, 1, "מי שרשם את ההשאלה באיחור מקבל התראה אחת");
    assert.match(mineNotes[0].text, /צריך היה לחזור/);
  });
  it("פריט עם כמות 0 שפג תוקפו לא מתריע (אין מה לזרוק)", async () => {
    const z = (await tribe({ qty: 0, name: nm("יבש"), expiresAt: D(-10) })).body;
    const n0 = notes(adminId()).length;
    cupboardSweep(db, T);
    assert.ok(!notes(adminId()).slice(n0).some((n) => n.text.includes(`"${z.name}"`) && /פג תוקפו/.test(n.text)));
  });
});

describe("77יד. תמונות: דחוסות בדפדפן, נבדקות לפי בתים, פרטיות לפי פריט", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 7)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(100, 2)]);
  it("העלאה, הורדה, כותרות אבטחה, וגרסת תמונה בפריט", async () => {
    const r = (await tribe({})).body;
    assert.equal(r.photoV, null);
    const up = await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, png, "image/png");
    assert.equal(up.status, 200);
    const got = await fetch(`${base}/api/cupboard/items/${r.id}/photo`, { headers: { authorization: `Bearer ${adminTok}` } });
    assert.equal(got.status, 200);
    assert.equal(got.headers.get("content-type"), "image/png");
    assert.equal(got.headers.get("x-content-type-options"), "nosniff");
    assert.match(got.headers.get("content-security-policy"), /sandbox/);
    assert.ok(Buffer.from(await got.arrayBuffer()).equals(png));
    assert.ok((await item(r.id)).photoV);
    assert.equal((await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, webp)).status, 200, "WebP");
    assert.equal((await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, jpg)).status, 200, "JPEG");
    assert.equal((await fetch(`${base}/api/cupboard/items/${r.id}/photo`, { headers: { authorization: `Bearer ${a.token}` } })).headers.get("content-type"), "image/jpeg", "כל חבר רואה תמונה של פריט שבט");
  });
  it("מדחה SVG, HTML, טקסט וקובץ ריק גם אם הכותרת טוענת שהוא תמונה", async () => {
    const r = (await tribe({})).body;
    for (const bad of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), Buffer.from("<html></html>"), Buffer.from("GIF89a....."), Buffer.alloc(0), Buffer.from("hello")]) {
      const res = await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, bad, "image/png");
      assert.equal(res.status, 415, bad.toString().slice(0, 20));
    }
    assert.equal((await call("GET", `/api/cupboard/items/${r.id}/photo`, adminTok)).status, 404);
  });
  it("גודל: מעל 80KB נדחה, מעל 120KB נדחה כבר בקריאת הגוף", async () => {
    const r = (await tribe({})).body;
    const big = Buffer.concat([jpg, Buffer.alloc(90 * 1024, 3)]);
    assert.equal((await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, big)).status, 413);
    const huge = Buffer.concat([jpg, Buffer.alloc(130 * 1024, 3)]);
    assert.equal((await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, huge)).status, 413);
  });
  it("הרשאות: חבר לא מעלה לפריט שבט, תמונה של פריט אישי נסתרת מאחרים, ומחיקה עובדת", async () => {
    const r = (await tribe({})).body;
    assert.equal((await rawPut(`/api/cupboard/items/${r.id}/photo`, a.token, png)).status, 403);
    const p = (await mine(a)).body;
    assert.equal((await rawPut(`/api/cupboard/items/${p.id}/photo`, a.token, png)).status, 200);
    assert.equal((await fetch(`${base}/api/cupboard/items/${p.id}/photo`, { headers: { authorization: `Bearer ${b.token}` } })).status, 404);
    assert.equal((await rawPut(`/api/cupboard/items/${p.id}/photo`, b.token, png)).status, 404);
    assert.equal((await call("DELETE", `/api/cupboard/items/${p.id}/photo`, a.token)).status, 200);
    assert.equal((await call("GET", `/api/cupboard/items/${p.id}/photo`, a.token)).status, 404);
  });
  it("מחיקת הפריט מוחקת גם את התמונה", async () => {
    const r = (await tribe({})).body;
    await rawPut(`/api/cupboard/items/${r.id}/photo`, adminTok, png);
    await call("DELETE", `/api/cupboard/items/${r.id}`, adminTok);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_photos WHERE item_id = ?").get(r.id).n, 0);
  });
});

describe("77טו. שיבוץ ביומן לפי כמות זמינה", () => {
  const ev = (u, body) => call("POST", "/api/me/schedule", u.token, { title: "פעולה", date: D(20), time: "10:00", durationMin: 60, ...body });
  let ball;
  before(async () => {
    // כדורים: 3 יחידות תקינות בארון השבט (4 פגומה ולכן לא נספרת)
    ball = (await tribe({ name: "קונוסים כתומים", groupId: "cones", qty: 4 })).body;
    await call("POST", `/api/cupboard/items/${ball.id}/condition`, adminTok, { action: "damaged", qty: 1 });
  });
  it("קיבולת: סכום היחידות התקינות לכל קבוצה, בלי קבוצות שאין להן מלאי", async () => {
    const r = (await call("GET", "/api/cupboard/capacity", a.token)).body.groups;
    const g = r.find((x) => x.id === "cones");
    assert.equal(g.have, 3);
    assert.ok(g.items >= 1);
    assert.ok(!r.some((x) => x.id === "music"), "לרמקול אין מלאי: נשארים בכלל הישן");
  });
  it("עד הכמות בארון מותר, ומעבר לה נחסם עם הסבר; 'לשבץ בכל זאת' עוקף", async () => {
    assert.equal((await ev(a, { gear: ["cones"], gearQty: { cones: 2 } })).status, 201);
    assert.equal((await ev(b, { gear: ["cones"], gearQty: { cones: 1 } })).status, 201, "2+1 = 3 מתוך 3");
    const over = await ev(c, { gear: ["cones"] });
    assert.equal(over.status, 409);
    assert.equal(over.body.error.code, "RESOURCE_CLASH");
    assert.match(over.body.error.message, /בארון יש 3/);
    assert.equal(over.body.clashes[0].have, 3);
    assert.equal(over.body.clashes[0].used, 3);
    assert.equal((await ev(c, { gear: ["cones"], force: true })).status, 201);
  });
  it("שעה אחרת באותו יום לא חופפת, וגם יום אחר", async () => {
    assert.equal((await ev(c, { gear: ["cones"], gearQty: { cones: 3 }, time: "12:00" })).status, 201);
    assert.equal((await ev(c, { gear: ["cones"], gearQty: { cones: 3 }, date: D(21) })).status, 201);
  });
  it("יותר ממה שיש בארון בכלל: stock, גם בלי אף אירוע אחר, והמדריכים האחרים לא מקבלים הודעה", async () => {
    const before = notes(a.id).length;
    const r = await ev(c, { gear: ["cones"], gearQty: { cones: 9 }, date: D(30) });
    assert.equal(r.status, 409);
    assert.equal(r.body.clashes[0].kind, "stock");
    assert.equal(r.body.clashes[0].id, null);
    assert.match(r.body.error.message, /בארון יש רק 3/);
    assert.equal((await ev(c, { gear: ["cones"], gearQty: { cones: 9 }, date: D(30), force: true })).status, 201, "כפייה עובדת גם על stock ולא קורסת בהודעה");
    assert.equal(notes(a.id).length, before);
  });
  it("בדיקה חיה (check) מחזירה את אותן כמויות והסבר", async () => {
    const r = await call("POST", "/api/me/schedule/check", a.token, { date: D(20), time: "10:30", durationMin: 30, gear: ["cones"], gearQty: { cones: 1 } });
    assert.equal(r.status, 200);
    assert.ok(r.body.clashes.length >= 1);
    assert.match(r.body.messages[0], /בארון יש 3/);
    const ok = await call("POST", "/api/me/schedule/check", a.token, { date: D(20), time: "15:00", durationMin: 30, gear: ["cones"], gearQty: { cones: 3 } });
    assert.deepEqual(ok.body.clashes, []);
    assert.equal((await call("POST", "/api/me/schedule/check", a.token, { date: D(20), time: "15:00", gear: ["cones"], gearQty: { cones: 0 } })).status, 400);
  });
  it("קבוצה בלי מלאי: הכלל של שלב 71, אותה קבוצה באותה שעה נחסמת בלי קשר לכמות", async () => {
    assert.equal((await ev(a, { gear: ["music"], date: D(25) })).status, 201);
    const r = await ev(b, { gear: ["music"], gearQty: { music: 1 }, date: D(25) });
    assert.equal(r.status, 409);
    assert.equal(r.body.clashes[0].kind, "gear");
    assert.equal(r.body.clashes[0].have, undefined);
  });
  it("כמויות נשמרות באירוע ובתצוגה, רק לקבוצות שנבחרו וכשהן מעל 1; עריכת הציוד מנקה כמות של קבוצה שהוסרה", async () => {
    const e = (await ev(a, { gear: ["cones", "games"], gearQty: { cones: 1, games: 2, map: 4 }, date: D(40), time: "08:00" })).body;
    assert.deepEqual(e.gearQty, { games: 2 });
    const e2 = await call("PATCH", `/api/me/schedule/${e.id}`, a.token, { gear: ["cones"] });
    assert.deepEqual(e2.body.gearQty, {});
    const e3 = await call("PATCH", `/api/me/schedule/${e.id}`, a.token, { gear: ["cones"], gearQty: { cones: 2 } });
    assert.deepEqual(e3.body.gearQty, { cones: 2 });
    const list = (await call("GET", `/api/me/schedule?from=${D(40)}&to=${D(40)}`, a.token)).body;
    assert.deepEqual(list[0].gearQty, { cones: 2 });
  });
  it("עריכת אירוע קיים: הגדלת כמות שגולשת מעל הארון נחסמת, והארון משתחרר כשמורידים", async () => {
    const e = (await ev(a, { gear: ["cones"], gearQty: { cones: 1 }, date: D(45) })).body;
    await ev(b, { gear: ["cones"], gearQty: { cones: 2 }, date: D(45) });
    const up = await call("PATCH", `/api/me/schedule/${e.id}`, a.token, { gearQty: { cones: 2 } });
    assert.equal(up.status, 409);
    assert.equal((await call("PATCH", `/api/me/schedule/${e.id}`, a.token, { gearQty: { cones: 1 } })).status, 200);
    // עריכת הערה בלבד לא נבדקת מחדש
    assert.equal((await call("PATCH", `/api/me/schedule/${e.id}`, a.token, { note: "עדכון" })).status, 200);
  });
  it("תצוגת העומס (reservations) מראה כמות לכל קבוצה", async () => {
    const r = (await call("GET", `/api/me/reservations?from=${D(20)}&to=${D(20)}`, b.token)).body;
    const withBall = r.find((x) => x.gear.some((g) => g.id === "cones" && g.qty === 2));
    assert.ok(withBall);
  });
  it("סדרה שבועית ושיבוץ מרוכז משתמשים באותה כמות, ונעצרים על חריגה", async () => {
    const sr = await call("POST", "/api/me/series", b.token, { title: "סדרה", startDate: D(50), untilDate: D(57), time: "09:00", durationMin: 30, gear: ["cones"], gearQty: { cones: 3 }, onClash: "block" });
    assert.equal(sr.status, 201);
    assert.equal(db.prepare("SELECT gear_qty_json FROM schedule WHERE series_id = ? LIMIT 1").get(sr.body.seriesId).gear_qty_json, '{"cones":3}');
    const clash = await call("POST", "/api/me/series", a.token, { title: "מתנגשת", startDate: D(50), untilDate: D(50), time: "09:00", durationMin: 30, gear: ["cones"], onClash: "block" });
    assert.equal(clash.status, 409);
    const batch = await call("POST", "/api/me/schedule/batch", c.token, { items: [{ title: "אירוע א", date: D(60), time: "09:00", gear: ["cones"], gearQty: { cones: 3 } }, { title: "אירוע ב", date: D(60), time: "09:30", durationMin: 15, gear: ["cones"], gearQty: { cones: 1 } }], onClash: "block", onBlocked: "block" });
    assert.equal(batch.status, 409, "האירוע השני חופף לראשון (09:00 עד 10:00) וחורג");
  });
  it("העתקת שבוע שומרת כמויות", async () => {
    const src = (await ev(b, { gear: ["games"], gearQty: { games: 4 }, date: D(70), time: "11:00" })).body;
    const cp = await call("POST", "/api/me/schedule/copy", b.token, { from: D(70), to: D(70), shiftDays: 7, onClash: "block", onBlocked: "block" });
    assert.equal(cp.status, 201, JSON.stringify(cp.body));
    const copied = (await call("GET", `/api/me/schedule?from=${D(77)}&to=${D(77)}`, b.token)).body;
    assert.deepEqual(copied[0].gearQty, { games: 4 });
    assert.ok(src.id);
  });
  it("אין התראה על 'מדריך אחר' כשההתנגשות היא מול המלאי, ויש כשהיא מול אירוע של מדריך אחר", async () => {
    const x = (await ev(a, { gear: ["cones"], gearQty: { cones: 3 }, date: D(80) })).body;
    const before = notes(a.id).length + db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind = 'clash'").get(a.id).n;
    await ev(b, { gear: ["cones"], date: D(80), force: true });
    const after2 = notes(a.id).length + db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND kind = 'clash'").get(a.id).n;
    assert.equal(after2, before + 1);
    assert.ok(x.id);
  });
});

describe("77טז. קניות, תקציב, אריזה ורשימות שמורות", () => {
  let actId;
  before(async () => {
    actId = db.prepare("SELECT id FROM activities WHERE equipment = 'דפי עמדות, דף סיכום' LIMIT 1").get().id;
    await call("POST", "/api/me/schedule", c.token, { activityId: actId, date: D(2), time: "17:00" });
  });
  it("קניות: מה שחסר מול הארון, ומה שמכוסה לא נקנה", async () => {
    const r1 = (await call("GET", `/api/cupboard/shopping?from=${T}&to=${D(6)}&groupSize=20`, c.token)).body;
    assert.equal(r1.events, 1);
    assert.equal(r1.withEquipment, 1);
    const line = r1.lines.find((l) => l.text.includes("דפי עמדות"));
    assert.ok(line, JSON.stringify(r1.lines));
    assert.equal(line.toBuy, line.qty);
    assert.deepEqual(line.activities.length, 1);
    await tribe({ name: "דפי עמדות", groupId: "paper", qty: 3, price: 0.5 });
    const r2 = (await call("GET", `/api/cupboard/shopping?from=${T}&to=${D(6)}`, c.token)).body;
    const l2 = r2.lines.find((l) => l.text.includes("דפי עמדות"));
    assert.equal(l2.toBuy, 0);
    assert.equal(l2.have, l2.qty);
    assert.ok(r2.toBuy < r1.toBuy);
  });
  it("קניות: גודל קבוצה משפיע על כמות 'לכל חניך', וטווח לא תקין נדחה", async () => {
    const small = (await call("GET", `/api/cupboard/shopping?from=${T}&to=${D(6)}&groupSize=5`, c.token)).status;
    assert.equal(small, 200);
    assert.equal((await call("GET", `/api/cupboard/shopping?from=${D(6)}&to=${T}`, c.token)).status, 400);
    assert.equal((await call("GET", `/api/cupboard/shopping?from=${T}&to=${D(900)}`, c.token)).status, 400);
    assert.equal((await call("GET", `/api/cupboard/shopping?groupSize=0`, c.token)).status, 400);
  });
  it("קניות: רק היומן של המדריך עצמו", async () => {
    const r = (await call("GET", `/api/cupboard/shopping?from=${T}&to=${D(6)}`, b.token)).body;
    assert.equal(r.withEquipment, 0);
  });
  it("תקציב: עלות לפעולה ולחודש, ממחירים שמורים; מחיר אישי גובר", async () => {
    const r = (await call("GET", `/api/cupboard/budget?from=${T}&to=${D(60)}`, c.token)).body;
    assert.ok(r.events.length >= 1);
    assert.ok(r.months.length >= 1);
    assert.equal(r.months.reduce((s, m) => s + m.total, 0).toFixed(2), r.total.toFixed(2));
    const noEq = await call("GET", `/api/cupboard/budget?from=${T}&to=${D(60)}`, b.token);
    assert.equal(noEq.body.total >= 0, true);
  });
  it("אריזה: שורות מהפעולות בטווח, עם מיקום ומה שחסר, ועם ערכות שנבחרו", async () => {
    const k1 = (await tribe({ name: nm("פלסטר"), qty: 10, location: "ארגז עזרה ראשונה" })).body;
    const kit = (await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: "ערכת טיול", lines: [{ itemId: k1.id, qty: 4 }] })).body;
    const r = (await call("GET", `/api/cupboard/packing?from=${T}&to=${D(6)}&kits=${kit.id}`, c.token)).body;
    assert.ok(r.lines.some((l) => l.source === "activity"));
    const kl = r.lines.find((l) => l.source === "kit");
    assert.equal(kl.qty, 4);
    assert.equal(kl.location, "ארגז עזרה ראשונה");
    assert.match(kl.activities[0], /ערכת טיול/);
  });
  it("רשימות שמורות: יצירה, סימון, מחיקה, בידוד בין משתמשים וגבול כמות", async () => {
    const items = [{ id: "i1", text: "אוהל", qty: 2 }, { id: "i2", text: "פנס", done: true }];
    const r = await call("POST", "/api/cupboard/checklists", c.token, { name: "מחנה חורף", from: D(10), to: D(12), items });
    assert.equal(r.status, 201);
    assert.deepEqual([r.body.done, r.body.total], [1, 2]);
    const up = await call("PUT", `/api/cupboard/checklists/${r.body.id}`, c.token, { items: items.map((i) => ({ ...i, done: true })) });
    assert.equal(up.body.done, 2);
    assert.equal((await call("PUT", `/api/cupboard/checklists/${r.body.id}`, b.token, { name: "גנוב" })).status, 404);
    assert.equal((await call("GET", "/api/cupboard/checklists", b.token)).body.checklists.length, 0);
    assert.equal((await call("POST", "/api/cupboard/checklists", c.token, { name: "x", items: [] })).status, 400, "שם קצר");
    assert.equal((await call("POST", "/api/cupboard/checklists", c.token, { name: "רשימה", items: Array.from({ length: 151 }, (_, i) => ({ id: `i${i}`, text: "x" })) })).status, 400);
    assert.equal((await call("DELETE", `/api/cupboard/checklists/${r.body.id}`, c.token)).status, 200);
    assert.equal((await call("DELETE", `/api/cupboard/checklists/${r.body.id}`, c.token)).status, 404);
  });
});

describe("77יז. ערכות: בדיקת שלמות בלחיצה", () => {
  it("ערכה של השבט: רק עורך יוצר; בדיקה מראה מה חסר, ושומרת מי בדק ומתי", async () => {
    const bandage = (await tribe({ name: nm("תחבושת"), qty: 3 })).body;
    const gloves = (await tribe({ name: nm("כפפות"), qty: 10 })).body;
    const body = { scope: "tribe", name: nm("עזרה ראשונה"), lines: [{ itemId: bandage.id, qty: 5 }, { itemId: gloves.id, qty: 4 }] };
    assert.equal((await call("POST", "/api/cupboard/kits", a.token, body)).status, 403);
    const k = (await call("POST", "/api/cupboard/kits", ed.token, body)).body;
    assert.equal(k.complete, false);
    assert.equal(k.lines[0].short, 2);
    assert.equal(k.lines[1].ok, true);
    assert.equal(k.lastCheckedAt, null);
    const chk = (await call("POST", `/api/cupboard/kits/${k.id}/check`, a.token, {})).body;
    assert.equal(chk.lastOk, false);
    assert.equal(chk.lastCheckedBy, a.name);
    await call("POST", `/api/cupboard/items/${bandage.id}/adjust`, adminTok, { delta: 2 });
    const again = (await call("POST", `/api/cupboard/kits/${k.id}/check`, b.token, {})).body;
    assert.equal(again.complete, true);
    assert.equal(again.lastOk, true);
  });
  it("יחידה מושאלת, פגומה או שפג תוקפה לא נספרת בערכה", async () => {
    const x = (await tribe({ name: nm("סרט"), qty: 3 })).body;
    const k = (await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: nm("ערכה"), lines: [{ itemId: x.id, qty: 3 }] })).body;
    assert.equal(k.complete, true);
    await call("POST", "/api/cupboard/loans", a.token, { itemId: x.id, qty: 1 });
    assert.equal((await call("GET", "/api/cupboard/kits", a.token)).body.kits.find((q) => q.id === k.id).complete, false);
    await call("POST", `/api/cupboard/loans/${db.prepare("SELECT id FROM cb_loans WHERE item_id = ?").get(x.id).id}/return`, a.token, {});
    assert.equal((await call("GET", "/api/cupboard/kits", a.token)).body.kits.find((q) => q.id === k.id).complete, true);
    await call("PATCH", `/api/cupboard/items/${x.id}`, adminTok, { expiresAt: D(-1) });
    const exp = (await call("GET", "/api/cupboard/kits", a.token)).body.kits.find((q) => q.id === k.id);
    assert.equal(exp.complete, false);
    assert.equal(exp.lines[0].expiry, "expired");
  });
  it("ערכה אישית רק לבעלים, ופריט אישי לא נכנס לערכת שבט", async () => {
    const p = (await mine(a, { qty: 2 })).body;
    const t = (await tribe({ qty: 2 })).body;
    assert.equal((await call("POST", "/api/cupboard/kits", a.token, { scope: "tribe", name: "ערכה", lines: [{ itemId: t.id, qty: 1 }] })).status, 403);
    const mk = await call("POST", "/api/cupboard/kits", a.token, { scope: "mine", name: nm("שלי"), lines: [{ itemId: p.id, qty: 1 }, { itemId: t.id, qty: 1 }] });
    assert.equal(mk.status, 201, "ערכה אישית יכולה לכלול פריטי שבט");
    assert.ok(!(await call("GET", "/api/cupboard/kits", b.token)).body.kits.some((k) => k.id === mk.body.id));
    assert.equal((await call("PUT", `/api/cupboard/kits/${mk.body.id}`, b.token, { name: "גנוב", lines: [{ itemId: t.id, qty: 1 }] })).status, 404);
    const bad = await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: "ערכה לשבט", lines: [{ itemId: p.id, qty: 1 }] });
    assert.equal(bad.status, 404, "פריט אישי של אחר נראה כלא קיים");
    assert.equal((await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: "כפילות", lines: [{ itemId: t.id, qty: 1 }, { itemId: t.id, qty: 2 }] })).status, 400);
    assert.equal((await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: "ריקה", lines: [] })).status, 400);
  });
  it("עריכה ומחיקה של ערכה; מחיקת פריט מסירה אותו מהערכה", async () => {
    const x = (await tribe({ qty: 2 })).body;
    const y = (await tribe({ qty: 2 })).body;
    const k = (await call("POST", "/api/cupboard/kits", adminTok, { scope: "tribe", name: nm("ערכה"), lines: [{ itemId: x.id, qty: 1 }, { itemId: y.id, qty: 1 }] })).body;
    await call("DELETE", `/api/cupboard/items/${y.id}`, adminTok);
    assert.equal((await call("GET", "/api/cupboard/kits", a.token)).body.kits.find((q) => q.id === k.id).lines.length, 1);
    const up = await call("PUT", `/api/cupboard/kits/${k.id}`, adminTok, { name: "שם חדש", lines: [{ itemId: x.id, qty: 2 }] });
    assert.equal(up.body.name, "שם חדש");
    assert.equal((await call("DELETE", `/api/cupboard/kits/${k.id}`, a.token)).status, 403);
    assert.equal((await call("DELETE", `/api/cupboard/kits/${k.id}`, adminTok)).status, 200);
  });
});

describe("77יח. תחליפים ודוח שימוש", () => {
  it("תחליפים לפי טקסט: רעיונות ופריטים בארון; לעזרה ראשונה אין תחליף", async () => {
    await tribe({ name: "בלון גדול", groupId: "ball", qty: 5, location: "ארגז 3" });
    const r = (await call("GET", `/api/cupboard/substitutes?need=${encodeURIComponent("כדור גדול")}`, a.token)).body.suggestions[0];
    assert.ok(r.ideas.length);
    assert.ok(r.inStock.some((i) => i.location === "ארגז 3"));
    const fa = (await call("GET", `/api/cupboard/substitutes?need=${encodeURIComponent("ערכת עזרה ראשונה")}`, a.token)).body.suggestions[0];
    assert.equal(fa.noSubstitute, true);
    assert.equal((await call("GET", "/api/cupboard/substitutes", a.token)).status, 400);
  });
  it("תחליפים לפי אירוע ביומן: רק אירוע של המדריך עצמו", async () => {
    const actId = db.prepare("SELECT id FROM activities WHERE equipment = 'דפי עמדות, דף סיכום' LIMIT 1").get().id;
    const e = (await call("POST", "/api/me/schedule", b.token, { activityId: actId, date: D(3) })).body;
    const r = await call("GET", `/api/cupboard/substitutes?scheduleId=${e.id}`, b.token);
    assert.equal(r.status, 200);
    assert.ok(r.body.title);
    assert.equal((await call("GET", `/api/cupboard/substitutes?scheduleId=${e.id}`, c.token)).status, 404);
  });
  it("דוח שימוש: הכי בשימוש (השאלות וצריכה), ומה לא נגעו בו (רק פריטים בני 30 יום ומעלה)", async () => {
    const hot = (await tribe({ name: nm("חם"), qty: 10 })).body;
    const cold = (await tribe({ name: nm("קר"), qty: 10 })).body;
    const fresh = (await tribe({ name: nm("חדש"), qty: 10 })).body;
    const used = (await tribe({ name: nm("מתכלה"), qty: 10 })).body;
    for (const u of [a, b, c]) await call("POST", "/api/cupboard/loans", u.token, { itemId: hot.id, qty: 1 });
    await call("POST", `/api/cupboard/items/${used.id}/adjust`, adminTok, { delta: -2, reason: "used" });
    db.prepare("UPDATE cb_items SET created_at = ? WHERE id IN (?, ?, ?)").run(new Date(Date.now() - 100 * 86_400_000).toISOString(), hot.id, cold.id, used.id);
    const r = (await call("GET", "/api/cupboard/usage?days=90", a.token)).body;
    assert.equal(r.top[0].id, hot.id);
    assert.equal(r.top[0].loans, 3);
    assert.ok(r.top.some((x) => x.id === used.id && x.usedUnits === 2));
    assert.ok(r.idle.some((x) => x.id === cold.id && x.never));
    assert.ok(!r.idle.some((x) => x.id === hot.id || x.id === used.id));
    assert.ok(!r.idle.some((x) => x.id === fresh.id), "פריט חדש לא נחשב 'לא נגעו'");
    assert.equal((await call("GET", "/api/cupboard/usage?days=5", a.token)).body.days, 30, "מינימום 30 יום");
  });
  it("דוח שימוש לא חושף פריטים אישיים של אחרים", async () => {
    const p = (await mine(a, { name: "אישי של אלה לדוח" })).body;
    const r = (await call("GET", "/api/cupboard/usage", b.token)).body;
    assert.ok(![...r.top, ...r.idle].some((x) => x.id === p.id));
  });
});

describe("77יט. בדיקת שטח: סנכרון אידמפוטנטי, קונפליקטים וספירה", () => {
  it("תמונת מצב: רק פריטים שמותר לי לספור (עורך: שבט ואישי; חבר: אישי)", async () => {
    const t = (await tribe({ name: nm("שטח") })).body;
    const p = (await mine(a, { name: nm("אישי שטח") })).body;
    const forEd = (await call("GET", "/api/cupboard/field", adminTok)).body.items.map((i) => i.id);
    assert.ok(forEd.includes(t.id) && !forEd.includes(p.id));
    const forA = (await call("GET", "/api/cupboard/field", a.token)).body.items.map((i) => i.id);
    assert.ok(forA.includes(p.id) && !forA.includes(t.id));
  });
  it("ספירה חסרה נרשמת כהפרש, ספירה זהה לא משנה, ועדכון משנה גרסה", async () => {
    const r = (await tribe({ qty: 10, name: nm("ספירה") })).body;
    const l = (await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 2 })).body;
    const snap = (await call("GET", "/api/cupboard/field", adminTok)).body.items.find((i) => i.id === r.id);
    assert.deepEqual([snap.expected, snap.onLoan], [8, 2]);
    const s1 = (await call("POST", "/api/cupboard/field-sync", adminTok, { batchId: "batch-same-0001", counts: [{ itemId: r.id, counted: 8, baseRev: snap.rev }] })).body;
    assert.equal(s1.same, 1);
    assert.equal((await item(r.id)).qty, 10);
    const s2 = (await call("POST", "/api/cupboard/field-sync", adminTok, { batchId: "batch-miss-0002", counts: [{ itemId: r.id, counted: 5, baseRev: snap.rev + 0 }] })).body;
    assert.equal(s2.applied, 1);
    assert.equal(s2.results[0].delta, -3);
    const it = await item(r.id);
    assert.deepEqual([it.qty, it.available, it.onLoan], [7, 5, 2]);
    const h = (await call("GET", `/api/cupboard/items/${r.id}`, adminTok)).body.history[0];
    assert.equal(h.type, "field");
    assert.match(h.note, /ציפינו ל-8, נמצאו 5/);
    assert.ok(l.id);
  });
  it("אידמפוטנטיות: שליחה חוזרת של אותה אצווה לא מחילה פעמיים (גם אחרי ניתוק באמצע)", async () => {
    const r = (await tribe({ qty: 6, name: nm("אצווה") })).body;
    const body = { batchId: "batch-idem-0003", counts: [{ itemId: r.id, counted: 4, baseRev: r.rev }] };
    const first = (await call("POST", "/api/cupboard/field-sync", adminTok, body)).body;
    assert.equal(first.replay, false);
    const second = (await call("POST", "/api/cupboard/field-sync", adminTok, body)).body;
    assert.equal(second.replay, true);
    assert.deepEqual(second.results, first.results);
    assert.equal((await item(r.id)).qty, 4, "ירד פעם אחת בלבד");
    const stolen = await call("POST", "/api/cupboard/field-sync", ed.token, body);
    assert.equal(stolen.status, 409, "מזהה אצווה של מישהו אחר");
    // שליחה מקבילית של אותה אצווה: בלי כפילות
    const r2 = (await tribe({ qty: 6, name: nm("מקביל") })).body;
    const body2 = { batchId: "batch-par-0004", counts: [{ itemId: r2.id, counted: 3, baseRev: r2.rev }] };
    await Promise.all([call("POST", "/api/cupboard/field-sync", adminTok, body2), call("POST", "/api/cupboard/field-sync", adminTok, body2)]);
    assert.equal((await item(r2.id)).qty, 3);
  });
  it("קונפליקט: מישהו שינה את הפריט אחרי תמונת המצב. לא מחילים, אלא אם מאשרים במפורש (force)", async () => {
    const r = (await tribe({ qty: 6, name: nm("קונפליקט") })).body;
    await call("POST", "/api/cupboard/loans", a.token, { itemId: r.id, qty: 2 });
    const res = (await call("POST", "/api/cupboard/field-sync", adminTok, { batchId: "batch-conf-0005", counts: [{ itemId: r.id, counted: 1, baseRev: r.rev }] })).body;
    assert.equal(res.conflicts, 1);
    assert.equal(res.results[0].status, "conflict");
    assert.equal(res.results[0].expected, 4, "ההצעה מראה את המצב הנוכחי");
    assert.equal((await item(r.id)).qty, 6, "לא שונה");
    const forced = (await call("POST", "/api/cupboard/field-sync", adminTok, { batchId: "batch-conf-0006", counts: [{ itemId: r.id, counted: 1, baseRev: r.rev, force: true }] })).body;
    assert.equal(forced.applied, 1);
    assert.equal((await item(r.id)).qty, 3);
  });
  it("הרשאות באצווה: חבר לא סופר פריט שבט (מדווח, לא קורס), ופריט שלא קיים מדווח כחסר", async () => {
    const t = (await tribe({ qty: 3, name: nm("אסור") })).body;
    const p = (await mine(a, { qty: 3 })).body;
    const r = (await call("POST", "/api/cupboard/field-sync", a.token, { batchId: "batch-perm-0007", counts: [{ itemId: t.id, counted: 0, baseRev: 1 }, { itemId: p.id, counted: 2, baseRev: p.rev }, { itemId: 999999, counted: 1, baseRev: 1 }] })).body;
    assert.deepEqual(r.results.map((x) => x.status), ["forbidden", "applied", "missing"]);
    assert.equal((await item(t.id)).qty, 3);
    assert.equal(r.results[0].name, t.name, "השם גלוי כי פריט שבט נראה לכולם");
  });
  it("ולידציה: מזהה אצווה לא תקין, ספירה שלילית, רשימה ריקה או ארוכה מדי", async () => {
    for (const bad of [{ batchId: "x", counts: [{ itemId: 1, counted: 1, baseRev: 1 }] }, { batchId: "batch-val-00001", counts: [] }, { batchId: "batch-val-00002", counts: [{ itemId: 1, counted: -1, baseRev: 1 }] }, { batchId: "batch-val-00003", counts: Array.from({ length: 301 }, () => ({ itemId: 1, counted: 1, baseRev: 1 })) }]) {
      assert.equal((await call("POST", "/api/cupboard/field-sync", adminTok, bad)).status, 400);
    }
  });
  it("ספירה שמורידה לאפס מפעילה התראת 'אזל'", async () => {
    const r = (await tribe({ qty: 2, name: nm("יירד") })).body;
    const n0 = notes(adminId()).length;
    await call("POST", "/api/cupboard/field-sync", adminTok, { batchId: "batch-zero-0008", counts: [{ itemId: r.id, counted: 0, baseRev: r.rev }] });
    assert.equal(notes(adminId()).length, n0 + 1);
  });
});

describe("77כ. CSV: ייצוא וייבוא עם תצוגה מקדימה", () => {
  it("ייצוא: BOM, כותרת בעברית, הזרקת נוסחאות נחסמת, ורק מה שמותר לראות", async () => {
    await tribe({ name: "=HYPERLINK(\"http://evil\")", qty: 2 });
    const res = await fetch(`${base}/api/cupboard/export.csv?scope=tribe`, { headers: { authorization: `Bearer ${a.token}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/csv/);
    assert.match(res.headers.get("content-disposition"), /attachment/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "BOM כדי שאקסל יקרא עברית");
    const raw = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    assert.ok(raw.startsWith("\uFEFFשם,כמות,"));
    assert.ok(raw.includes("'=HYPERLINK"));
    assert.ok(!/(^|\n)=HYPERLINK/.test(raw));
  });
  it("תצוגה מקדימה לא כותבת: סופרת חדשים, עדכונים ודילוגים", async () => {
    const ex = (await tribe({ name: "פריט קיים לייבוא", qty: 4 })).body;
    const before = db.prepare("SELECT COUNT(*) AS n FROM cb_items").get().n;
    const csv = `שם,כמות,מינימום,מיקום\nפריט קיים לייבוא,9,2,מדף 5\nחדש לגמרי א,3,1,מדף 6\nחדש לגמרי ב,7,0,\n`;
    const pv = (await call("POST", "/api/cupboard/import", adminTok, { csv, scope: "tribe", mode: "preview", onExisting: "update" })).body;
    assert.deepEqual(pv.counts, { create: 2, update: 1, skip: 0 });
    assert.equal(pv.applied, false);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_items").get().n, before);
    const skip = (await call("POST", "/api/cupboard/import", adminTok, { csv, scope: "tribe", mode: "preview", onExisting: "skip" })).body;
    assert.deepEqual(skip.counts, { create: 2, update: 0, skip: 1 });
    assert.ok(ex.id);
  });
  it("אישור: יוצר ומעדכן רק עמודות שבקובץ (עמודת מחיר חסרה לא מוחקת מחיר קיים)", async () => {
    const ex = (await tribe({ name: "קיים עם מחיר", qty: 4, price: 9, location: "ישן" })).body;
    const r = (await call("POST", "/api/cupboard/import", adminTok, { csv: "שם,כמות\nקיים עם מחיר,12\nמחדש ייבוא,3\n", scope: "tribe", mode: "apply", onExisting: "update" })).body;
    assert.equal(r.applied, true);
    const it = await item(ex.id);
    assert.deepEqual([it.qty, it.price, it.location], [12, 9, "ישן"]);
    const created = db.prepare("SELECT * FROM cb_items WHERE name = 'מחדש ייבוא'").get();
    assert.equal(created.qty, 3);
    assert.equal(created.scope, "tribe");
    assert.equal(db.prepare("SELECT type FROM cb_events WHERE item_id = ? ORDER BY id DESC").get(ex.id).type, "import");
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'cupboard.import'").get());
  });
  it("שורות פגומות חוסמות את האישור, אלא אם ביקשו partial; השורות התקינות נשמרות אז", async () => {
    const csv = "שם,כמות\nתקין ראשון,2\nשבור,abc\nתקין שני,4\n";
    const blocked = (await call("POST", "/api/cupboard/import", adminTok, { csv, scope: "tribe", mode: "apply" })).body;
    assert.equal(blocked.applied, false);
    assert.equal(blocked.blocked, true);
    assert.equal(blocked.errors[0].row, 3);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_items WHERE name = 'תקין ראשון'").get().n, 0);
    const part = (await call("POST", "/api/cupboard/import", adminTok, { csv, scope: "tribe", mode: "apply", partial: true })).body;
    assert.equal(part.applied, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_items WHERE name IN ('תקין ראשון','תקין שני')").get().n, 2);
  });
  it("עדכון כמות שמתחת למושאל או לפגום נדחה כשורה בעייתית ולא מתיישם", async () => {
    const ex = (await tribe({ name: "מושאל לייבוא", qty: 5 })).body;
    await call("POST", "/api/cupboard/loans", a.token, { itemId: ex.id, qty: 4 });
    const r = (await call("POST", "/api/cupboard/import", adminTok, { csv: "שם,כמות\nמושאל לייבוא,2\n", scope: "tribe", mode: "preview", onExisting: "update" })).body;
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0].message, /מושאל/);
  });
  it("הרשאות: חבר לא מייבא לשבט, אבל מייבא לארון האישי; ייבוא אישי נשאר פרטי", async () => {
    assert.equal((await call("POST", "/api/cupboard/import", a.token, { csv: "שם,כמות\nאישי מייבוא,2\n", scope: "tribe", mode: "apply" })).status, 403);
    const r = (await call("POST", "/api/cupboard/import", a.token, { csv: "שם,כמות\nאישי מייבוא,2\n", scope: "mine", mode: "apply" })).body;
    assert.equal(r.applied, true);
    const row = db.prepare("SELECT * FROM cb_items WHERE name = 'אישי מייבוא'").get();
    assert.deepEqual([row.scope, row.owner_id], ["mine", a.id]);
  });
  it("תקרות: מעל 300 שורות, מעל 60,000 תווים, וקובץ בלי עמודת שם", async () => {
    const many = "שם,כמות\n" + Array.from({ length: 301 }, (_, i) => `פריט גדול ${i},1`).join("\n");
    const r = (await call("POST", "/api/cupboard/import", adminTok, { csv: many, scope: "tribe", mode: "preview" })).body;
    assert.ok(r.errors.some((e) => /300/.test(e.message)));
    assert.equal((await call("POST", "/api/cupboard/import", adminTok, { csv: "x".repeat(60_001), scope: "tribe", mode: "preview" })).status, 400);
    const nohead = (await call("POST", "/api/cupboard/import", adminTok, { csv: "כמות\n5\n", scope: "tribe", mode: "preview" })).body;
    assert.match(nohead.errors[0].message, /שם/);
  });
  it("מחזור: ייצוא של הארון האישי ואז ייבוא לארון אחר מחזיר את אותם פריטים", async () => {
    await call("POST", "/api/cupboard/items", c.token, { scope: "mine", name: "מחזור א", qty: 4, min: 1, unit: "יח", price: 2.5, location: "קופסה", expiresAt: D(90), consumable: true, groupId: "ball" });
    const csv = (await call("GET", "/api/cupboard/export.csv?scope=mine", c.token)).raw;
    const into = (await call("POST", "/api/cupboard/import", b.token, { csv, scope: "mine", mode: "apply" })).body;
    assert.equal(into.applied, true, JSON.stringify(into.errors));
    const row = db.prepare("SELECT * FROM cb_items WHERE name = 'מחזור א' AND owner_id = ?").get(b.id);
    assert.deepEqual([row.qty, row.min_qty, row.unit, row.price, row.location, row.expires_at, row.consumable, row.group_id], [4, 1, "יח", 2.5, "קופסה", D(90), 1, "ball"]);
  });
});

describe("77כא. תפקידים: רק מנהל ראשי מנהל, ומנהל ראשי לא ננעל החוצה", () => {
  it("רשימת משתמשים עם תפקיד אפקטיבי; חבר רגיל ועורך מפורש לא רואים אותה", async () => {
    const r = (await call("GET", "/api/cupboard/roles", adminTok)).body.users;
    assert.equal(r.find((u) => u.id === ed.id).role, "editor");
    assert.equal(r.find((u) => u.id === vw.id).role, "viewer");
    assert.equal(r.find((u) => u.id === a.id).role, "member");
    assert.equal(r.find((u) => u.username === "admin").locked, true);
    assert.equal((await call("GET", "/api/cupboard/roles", a.token)).status, 403);
    assert.equal((await call("GET", "/api/cupboard/roles", ed.token)).status, 403);
    assert.equal((await call("PUT", `/api/cupboard/roles/${a.id}`, ed.token, { role: "editor" })).status, 403);
  });
  it("שינוי תפקיד נכנס לתוקף מיד: חבר שהופך לצופה לא שואל, ועורך שחוזר לחבר לא עורך", async () => {
    const x = await reg("מתחלף");
    const t = (await tribe({ qty: 3 })).body;
    assert.equal((await call("POST", "/api/cupboard/loans", x.token, { itemId: t.id, qty: 1 })).status, 201);
    await call("PUT", `/api/cupboard/roles/${x.id}`, adminTok, { role: "viewer" });
    assert.equal((await call("POST", "/api/cupboard/loans", x.token, { itemId: t.id, qty: 1 })).status, 403);
    await call("PUT", `/api/cupboard/roles/${x.id}`, adminTok, { role: "editor" });
    assert.equal((await tribe({}, x.token)).status, 201);
    await call("PUT", `/api/cupboard/roles/${x.id}`, adminTok, { role: "member" });
    assert.equal((await tribe({}, x.token)).status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM cb_roles WHERE user_id = ?").get(x.id).n, 0);
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'cupboard.role'").get());
  });
  it("אי אפשר לשנות מנהל ראשי, ערך תפקיד לא מוכר נדחה, משתמש לא קיים 404", async () => {
    const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
    assert.equal((await call("PUT", `/api/cupboard/roles/${admin}`, adminTok, { role: "viewer" })).body.error.code, "LOCKED");
    assert.equal((await call("PUT", `/api/cupboard/roles/${a.id}`, adminTok, { role: "owner" })).status, 400);
    assert.equal((await call("PUT", "/api/cupboard/roles/999999", adminTok, { role: "editor" })).status, 404);
  });
  it("משתמש מושבת לא נכלל ברשימה", async () => {
    const x = await reg("מושבת");
    db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(x.id);
    assert.ok(!(await call("GET", "/api/cupboard/roles", adminTok)).body.users.some((u) => u.id === x.id));
  });
});

describe("77כב. אבטחה: הזרקה, מזהים לא תקינים וטוקנים", () => {
  it("מזהי נתיב לא תקינים נותנים 404 ולא 500", async () => {
    for (const p of ["abc", "0", "-3", "1.5", "99999999999999"]) {
      for (const [m, path] of [["GET", `/api/cupboard/items/${p}`], ["POST", `/api/cupboard/items/${p}/adjust`], ["POST", `/api/cupboard/loans/${p}/return`], ["DELETE", `/api/cupboard/kits/${p}`]]) {
        const r = await call(m, path, adminTok, m === "GET" || m === "DELETE" ? undefined : { delta: 1 });
        assert.ok([404, 400].includes(r.status), `${m} ${path} → ${r.status}`);
      }
    }
  });
  it("טקסט עם HTML או SQL נשמר כטקסט ולא נשבר", async () => {
    const r = await tribe({ name: `<img src=x onerror=alert(1)> ' OR 1=1 --`, note: "'; DROP TABLE cb_items; --" });
    assert.equal(r.status, 201);
    assert.equal(r.body.name, `<img src=x onerror=alert(1)> ' OR 1=1 --`);
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM cb_items").get().n > 5);
  });
  it("חיפוש עם תווים מיוחדים לא שובר דבר", async () => {
    for (const q of ["%", "_", "'", '"', "\\", "<>", "💥"]) assert.equal((await call("GET", `/api/cupboard/items?q=${encodeURIComponent(q)}`, a.token)).status, 200);
  });
  it("כל תשובת JSON של הארון היא no-store (לא נשמרת במטמון משותף)", async () => {
    for (const p of ["/api/cupboard/items", "/api/cupboard/loans", "/api/cupboard/capacity", "/api/cupboard/kits", "/api/cupboard/me"]) {
      assert.equal((await call("GET", p, a.token)).headers.get("cache-control"), "no-store", p);
    }
  });
});
