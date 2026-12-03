// שלב 77 (עזרי הלקוח של ארון הציוד): אותו קובץ שהדפדפן טוען, בדיקה ישירה בלי דפדפן.
// כיסוי: קריאת קוד QR (כתובת מלאה, נתיב, מספר, וכתובת של אתר זר), פריסת דף תוויות, תור בדיקת השטח לא מקוון, גודל דחיסת תמונה, ומשפטי היסטוריה.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as L from "../../frontend/src/lib/cb77.ts";

const ORIGIN = "https://shevet.example";

describe("77יז. קוד QR של פריט", () => {
  it("itemUrl: כתובת שפותחת את הפריט, גם עם לוכסן בסוף המקור", () => {
    assert.equal(L.itemUrl(ORIGIN, 12), "https://shevet.example/cupboard?item=12");
    assert.equal(L.itemUrl(`${ORIGIN}//`, 7), "https://shevet.example/cupboard?item=7");
  });
  it("parseItemCode: כתובת מלאה, נתיב יחסי ומספר חשופים מחזירים את המזהה", () => {
    assert.equal(L.parseItemCode("https://shevet.example/cupboard?item=12", ORIGIN), 12);
    assert.equal(L.parseItemCode("/cupboard?item=34", ORIGIN), 34);
    assert.equal(L.parseItemCode("  56  ", ORIGIN), 56);
    assert.equal(L.parseItemCode("https://shevet.example/cupboard/?item=9", ORIGIN), 9);
  });
  it("parseItemCode: כתובת של אתר אחר, פרוטוקול זר, וקלט שגוי נדחים", () => {
    assert.equal(L.parseItemCode("https://evil.example/cupboard?item=12", ORIGIN), null);
    assert.equal(L.parseItemCode("javascript:alert(1)", ORIGIN), null);
    assert.equal(L.parseItemCode("https://shevet.example/other?item=12", ORIGIN), null);
    assert.equal(L.parseItemCode("https://shevet.example/cupboard?item=abc", ORIGIN), null);
    assert.equal(L.parseItemCode("https://shevet.example/cupboard?item=0", ORIGIN), null);
    assert.equal(L.parseItemCode("0", ORIGIN), null);
    assert.equal(L.parseItemCode("-5", ORIGIN), null);
    assert.equal(L.parseItemCode("", ORIGIN), null);
    assert.equal(L.parseItemCode("x".repeat(400), ORIGIN), null);
    assert.equal(L.parseItemCode(undefined, ORIGIN), null);
    assert.equal(L.parseItemCode("1234567890", ORIGIN), null);
  });
  it("הלוך ושוב: מה שמודפס בתווית נקרא בחזרה", () => {
    for (const id of [1, 99, 123456]) assert.equal(L.parseItemCode(L.itemUrl(ORIGIN, id), ORIGIN), id);
  });
});

describe("77יח. דף תוויות A4", () => {
  it("24 תוויות בדף (3 על 8) וחלוקה לדפים", () => {
    assert.equal(L.LABELS_PER_PAGE, 24);
    const items = Array.from({ length: 50 }, (_, i) => i);
    const pages = L.labelPages(items);
    assert.deepEqual(pages.map((p) => p.length), [24, 24, 2]);
    assert.deepEqual(L.labelPages([]), []);
    assert.deepEqual(L.labelPages([1, 2, 3], 2), [[1, 2], [3]]);
  });
  it("שם קובץ הייצוא לפי ארון ותאריך", () => {
    assert.equal(L.csvFileName("tribe", "2026-11-29"), "cupboard-tribe-2026-11-29.csv");
    assert.equal(L.csvFileName("mine", "2026-11-29"), "cupboard-mine-2026-11-29.csv");
  });
});

describe("77יט. תור בדיקת שטח (בלי קליטה)", () => {
  const ids = (...xs) => {
    let i = 0;
    return () => xs[Math.min(i++, xs.length - 1)];
  };
  it("newBatchId: מזהה תקין לשרת, וכל קריאה שונה", () => {
    const a = L.newBatchId();
    const b = L.newBatchId();
    assert.match(a, /^[A-Za-z0-9_-]{8,64}$/);
    assert.notEqual(a, b);
  });
  it("parseFieldState: אחסון ריק, שבור או זר לא שובר את המסך ומתחיל תור חדש", () => {
    for (const raw of [null, undefined, "", "{", "null", "[]", '"x"', "123"]) {
      const s = L.parseFieldState(raw, () => "batch-fresh-0001");
      assert.equal(s.batchId, "batch-fresh-0001");
      assert.deepEqual(s.queue, {});
    }
  });
  it("parseFieldState: משאיר רק ספירות תקינות ומסנן זבל (מפתח, ערך שלילי, שבר, מעל התקרה, גרסה 0)", () => {
    const raw = JSON.stringify({
      batchId: "keep-this-batch1",
      queue: {
        "5": { counted: 3, baseRev: 2 },
        "6": { counted: 0, baseRev: 1, force: true },
        "x": { counted: 1, baseRev: 1 },
        "7": { counted: -1, baseRev: 1 },
        "8": { counted: 1.5, baseRev: 1 },
        "9": { counted: 100001, baseRev: 1 },
        "10": { counted: 1, baseRev: 0 },
        "11": "nope",
        "12": null,
      },
    });
    const s = L.parseFieldState(raw);
    assert.equal(s.batchId, "keep-this-batch1");
    assert.deepEqual(s.queue, { "5": { counted: 3, baseRev: 2 }, "6": { counted: 0, baseRev: 1, force: true } });
  });
  it("parseFieldState: מזהה אצווה לא תקין מוחלף, והתור נשמר", () => {
    const s = L.parseFieldState(JSON.stringify({ batchId: "a b!", queue: { "1": { counted: 2, baseRev: 1 } } }), () => "batch-fresh-0002");
    assert.equal(s.batchId, "batch-fresh-0002");
    assert.deepEqual(s.queue, { "1": { counted: 2, baseRev: 1 } });
  });
  it("setCount: ספירה חדשה מחליפה את הקודמת אבל שומרת את גרסת הפריט מרגע תמונת המצב", () => {
    let s = L.parseFieldState(null, () => "batch-fresh-0003");
    s = L.setCount(s, 4, 10, 3);
    s = L.setCount(s, 4, 8, 9); // גרסה 9 מתמונה חדשה יותר לא דורסת את 3 המקורית
    assert.deepEqual(s.queue["4"], { counted: 8, baseRev: 3 });
    assert.equal(Object.keys(s.queue).length, 1);
  });
  it("dropCount ו-forceCount", () => {
    let s = L.parseFieldState(null, () => "batch-fresh-0004");
    s = L.setCount(s, 1, 5, 1);
    s = L.setCount(s, 2, 6, 1);
    s = L.forceCount(s, 2);
    assert.equal(s.queue["2"].force, true);
    assert.equal(s.queue["1"].force, undefined);
    assert.equal(L.forceCount(s, 99), s, "פריט שלא בתור לא משנה דבר");
    s = L.dropCount(s, 1);
    assert.deepEqual(Object.keys(s.queue), ["2"]);
    // ספירה חוזרת אחרי force נשארת עם force
    s = L.setCount(s, 2, 7, 5);
    assert.deepEqual(s.queue["2"], { counted: 7, baseRev: 1, force: true });
  });
  it("syncBody: אותה אצווה, רק שדות שהשרת מקבל, עד 300 ספירות", () => {
    let s = L.parseFieldState(null, () => "batch-fresh-0005");
    s = L.setCount(s, 3, 2, 4);
    s = L.forceCount(s, 3);
    s = L.setCount(s, 8, 0, 1);
    const b = L.syncBody(s);
    assert.equal(b.batchId, "batch-fresh-0005");
    assert.deepEqual(b.counts, [
      { itemId: 3, counted: 2, baseRev: 4, force: true },
      { itemId: 8, counted: 0, baseRev: 1 },
    ]);
    let big = L.parseFieldState(null, () => "batch-fresh-0006");
    for (let i = 1; i <= 350; i++) big = L.setCount(big, i, 1, 1);
    assert.equal(L.syncBody(big).counts.length, 300);
  });
  it("afterSync: מסיר מה שטופל, משאיר קונפליקט להחלטה, ופותח אצווה חדשה", () => {
    let s = L.parseFieldState(null, () => "batch-fresh-0007");
    for (const id of [1, 2, 3, 4, 5]) s = L.setCount(s, id, 1, 1);
    const next = L.afterSync(
      s,
      [
        { itemId: 1, status: "applied" },
        { itemId: 2, status: "same" },
        { itemId: 3, status: "conflict" },
        { itemId: 4, status: "forbidden" },
        { itemId: 5, status: "missing" },
      ],
      ids("batch-fresh-0008"),
    );
    assert.equal(next.batchId, "batch-fresh-0008", "אצווה חדשה, כדי שהספירה הבאה לא תיחשב שחזור של הקודמת");
    assert.deepEqual(Object.keys(next.queue), ["3"]);
  });
  it("מחזור מלא: ספירה, שליחה שנכשלה (אותה אצווה), ושליחה חוזרת", () => {
    let s = L.parseFieldState(null, () => "batch-fresh-0009");
    s = L.setCount(s, 1, 4, 2);
    const first = L.syncBody(s);
    // בלי קליטה: המצב לא משתנה, ולכן הניסיון הבא שולח בדיוק אותה אצווה
    const retry = L.syncBody(s);
    assert.deepEqual(retry, first);
    // אחרי תשובה מהשרת התור מתרוקן
    const done = L.afterSync(s, [{ itemId: 1, status: "applied" }], () => "batch-fresh-0010");
    assert.deepEqual(done.queue, {});
  });
});

describe("77כ. דחיסת תמונה: גודל יעד", () => {
  it("fitSize: צד ארוך עד 320, יחס נשמר, בלי הגדלה", () => {
    assert.deepEqual(L.fitSize(4000, 3000), { w: 320, h: 240 });
    assert.deepEqual(L.fitSize(3000, 4000), { w: 240, h: 320 });
    assert.deepEqual(L.fitSize(200, 100), { w: 200, h: 100 });
    assert.deepEqual(L.fitSize(640, 640, 320), { w: 320, h: 320 });
  });
  it("fitSize: צלעות קיצוניות לא נהיות 0, וקלט שגוי נותן ריבוע ברירת מחדל", () => {
    assert.deepEqual(L.fitSize(10000, 1), { w: 320, h: 1 });
    assert.deepEqual(L.fitSize(0, 50), { w: 320, h: 320 });
    assert.deepEqual(L.fitSize(Number.NaN, 50), { w: 320, h: 320 });
    assert.deepEqual(L.fitSize(-5, -5), { w: 320, h: 320 });
  });
});

describe("77כא. משפטים בעברית", () => {
  it("eventText: יחיד, רבים וסוגי אירוע", () => {
    assert.equal(L.eventText({ type: "buy", delta: 1, qtyAfter: 5, note: null }), "נקנו יחידה אחת");
    assert.equal(L.eventText({ type: "use", delta: -3, qtyAfter: 2, note: null }), "נצרכו 3 יחידות");
    assert.equal(L.eventText({ type: "create", delta: 8, qtyAfter: 8, note: null }), "נוסף לארון (8)");
    assert.equal(L.eventText({ type: "adjust", delta: -2, qtyAfter: 1, note: null }), "הופחתו 2 יחידות");
    assert.equal(L.eventText({ type: "adjust", delta: 4, qtyAfter: 9, note: null }), "נוספו 4 יחידות");
    assert.equal(L.eventText({ type: "field", delta: 0, qtyAfter: 9, note: null }), "בדיקת שטח: הכול תואם");
    assert.equal(L.eventText({ type: "field", delta: -2, qtyAfter: 7, note: null }), "בדיקת שטח: חסרות 2 יחידות");
    assert.equal(L.eventText({ type: "field", delta: 1, qtyAfter: 7, note: null }), "בדיקת שטח: נמצאו יחידה אחת נוספות");
    assert.equal(L.eventText({ type: "weird", delta: 0, qtyAfter: 0, note: null }), "weird");
  });
  it("expiryText: אתמול, היום, מחר ומספר ימים", () => {
    assert.equal(L.expiryText({ expiry: null, daysLeft: null, expiresAt: null }), "");
    assert.equal(L.expiryText({ expiry: "expired", daysLeft: -1, expiresAt: "x" }), "פג תוקפו אתמול");
    assert.equal(L.expiryText({ expiry: "expired", daysLeft: -10, expiresAt: "x" }), "פג תוקפו לפני 10 ימים");
    assert.equal(L.expiryText({ expiry: "soon", daysLeft: 0, expiresAt: "x" }), "פג תוקפו היום");
    assert.equal(L.expiryText({ expiry: "soon", daysLeft: 1, expiresAt: "x" }), "יפוג מחר");
    assert.equal(L.expiryText({ expiry: "soon", daysLeft: 12, expiresAt: "x" }), "יפוג בעוד 12 ימים");
  });
  it("fmtMoney וכל תוויות המצב והתפקיד קיימות", () => {
    assert.equal(L.fmtMoney(null), "לא ידוע");
    assert.equal(L.fmtMoney(undefined), "לא ידוע");
    assert.match(L.fmtMoney(12.5), /12\.5.*₪|₪.*12\.5/);
    for (const k of ["ok", "low", "out", "loaned"]) assert.ok(L.STOCK_LABEL[k]);
    for (const k of ["ok", "partial", "damaged"]) assert.ok(L.CONDITION_LABEL[k]);
    for (const k of ["editor", "member", "viewer"]) assert.ok(L.ROLE_LABEL[k] && L.ROLE_HINT[k]);
  });
});
