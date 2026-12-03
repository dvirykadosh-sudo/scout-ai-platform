// שלב 77: ארון ציוד ולוגיסטיקה, הלוגיקה הטהורה (בלי שרת). זמינות, התאמת צרכים, קניות, תקציב, תחליפים, CSV, ספירת שטח, תפקידים
// ונעילת השיבוץ לפי כמות (כולל הוכחה שבלי מלאי ההתנהגות של שלב 71 לא השתנתה).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as K from "../src/cb77-core.js";
import { clashText, cleanGearQty, findClashes, parseGearQty, qtyJson } from "../src/resources.js";
import { parseCsv } from "../src/cal76-core.js";

const item = (o) => ({ id: 1, name: "כדורים", qty: 10, qty_damaged: 0, min_qty: 0, group_id: null, price: null, location: "", ...o });

describe("77א. זמינות ומצב מלאי", () => {
  it("זמינות = הכול פחות פגום פחות מושאל, ולעולם לא שלילית", () => {
    assert.equal(K.availability(item({ qty: 10, qty_damaged: 2 }), 3), 5);
    assert.equal(K.availability(item({ qty: 3, qty_damaged: 2 }), 5), 0);
    assert.equal(K.soundUnits(item({ qty: 4, qty_damaged: 1 })), 3);
  });
  it("מצב: אזל, נמוך, מושאל, תקין. ההתראה לפי יחידות תקינות ולא לפי מושאלות", () => {
    const T = "2026-12-01";
    assert.equal(K.itemState(item({ qty: 0 }), 0, T).stock, "out");
    assert.equal(K.itemState(item({ qty: 2, qty_damaged: 2 }), 0, T).stock, "out");
    assert.equal(K.itemState(item({ qty: 5, min_qty: 5 }), 0, T).stock, "low");
    assert.equal(K.itemState(item({ qty: 5, min_qty: 5 }), 0, T).alert, true);
    // הכול מושאל אבל מעל המינימום: לא התראה, רק "מושאל"
    const loaned = K.itemState(item({ qty: 6, min_qty: 2 }), 6, T);
    assert.equal(loaned.stock, "loaned");
    assert.equal(loaned.alert, false);
    assert.equal(K.itemState(item({ qty: 6, min_qty: 2 }), 1, T).stock, "ok");
  });
  it("תוקף: פג, בקרוב (30 יום), ותקין", () => {
    const T = "2026-12-01";
    assert.equal(K.itemState(item({ expires_at: "2026-11-30" }), 0, T).expiry, "expired");
    assert.equal(K.itemState(item({ expires_at: "2026-12-31" }), 0, T).expiry, "soon");
    assert.equal(K.itemState(item({ expires_at: "2027-02-01" }), 0, T).expiry, null);
    assert.equal(K.itemState(item({ expires_at: "2026-12-01" }), 0, T).expiry, "soon");
  });
  it("מצב פגום: חלקי או מלא", () => {
    assert.equal(K.itemState(item({ qty: 4, qty_damaged: 1 }), 0, "2026-12-01").condition, "partial");
    assert.equal(K.itemState(item({ qty: 4, qty_damaged: 4 }), 0, "2026-12-01").condition, "damaged");
    assert.equal(K.itemState(item({ qty: 4 }), 0, "2026-12-01").condition, "ok");
  });
});

describe("77ב. התאמת צורך לפריט ורשימת קניות", () => {
  const items = [item({ id: 1, name: "כדורי גומי", group_id: "ball", price: 12 }), item({ id: 2, name: "חבל קשירה", group_id: "rope" }), item({ id: 3, name: "טושים", group_id: "markers" })];
  it("קודם לפי שם (גם בריבוי ובאות שימוש), ואם אין, לפי קבוצת הציוד", () => {
    assert.equal(K.matchItems("כדור", items).items[0].id, 1);
    assert.equal(K.matchItems("הכדורים", items).how, "name");
    const byGroup = K.matchItems("פריסבי", items);
    assert.equal(byGroup.how, "group");
    assert.equal(byGroup.items[0].id, 1);
    assert.deepEqual(K.matchItems("מקרן", items).items, []);
  });
  it("צרכים: בלי 'חופשי' (מקום, נעליים) ובלי 'רשות'", () => {
    const needs = K.needsOf("דפים ועט לכל חניך, נעליים נוחות, אפשר רמקול", 10, {});
    const texts = needs.map((n) => n.text).join("|");
    assert.ok(/דפים/.test(texts));
    assert.ok(!/נעליים/.test(texts), "נעליים הן 'חופשי'");
    assert.ok(!/רמקול/.test(texts), "רמקול כתוב כרשות");
    assert.equal(needs.find((n) => /דפים/.test(n.text)).qty, 10);
  });
  it("איחוד אותו צורך מכמה פעולות וסכימת כמויות", () => {
    const ev = [
      { title: "א", needs: [{ text: "כדורים", qty: 3, unitPrice: 25 }] },
      { title: "ב", needs: [{ text: "הכדורים", qty: 2, unitPrice: null }, { text: "חבל", qty: 1, unitPrice: 15 }] },
    ];
    const agg = K.aggregateNeeds(ev);
    assert.equal(agg.length, 2);
    assert.equal(agg[0].qty, 5);
    assert.deepEqual(agg[0].activities, ["א", "ב"]);
  });
  it("קניות: כל יחידה בארון נספרת פעם אחת בין כמה צרכים, מחיר מהפריט גובר על ברירת מחדל", () => {
    const needs = [
      { text: "כדורים", qty: 6, unitPrice: 25, activities: ["א"] },
      { text: "כדור גומי", qty: 6, unitPrice: 25, activities: ["ב"] },
      { text: "טוש", qty: 2, unitPrice: 6, activities: ["ג"] },
    ];
    const pool = new Map([[1, 8], [2, 0], [3, 0]]);
    const r = K.shoppingList(needs, items, pool);
    assert.equal(r.lines[0].have, 6);
    assert.equal(r.lines[0].toBuy, 0);
    assert.equal(r.lines[1].have, 2, "נשארו רק 2 מתוך 8 אחרי הצורך הראשון");
    assert.equal(r.lines[1].toBuy, 4);
    assert.equal(r.lines[1].unitPrice, 12, "מחיר הפריט בארון");
    assert.equal(r.lines[1].total, 48);
    assert.equal(r.lines[2].toBuy, 2);
    assert.equal(r.total, 60);
    assert.equal(r.toBuy, 2);
  });
  it("מחיר לא ידוע לא נספר כאפס אלא מדווח", () => {
    const r = K.shoppingList([{ text: "דבר מוזר", qty: 1, unitPrice: null, activities: [] }], [], new Map());
    assert.equal(r.lines[0].total, null);
    assert.deepEqual(r.unknown, ["דבר מוזר"]);
  });
});

describe("77ג. תקציב לפי פעולה וחודש", () => {
  it("סוכם לפי חודש ומתעלם מפעולות בלי ציוד", () => {
    const b = K.budgetOf(
      [
        { id: 1, date: "2026-12-03", title: "א", equipment: "5 עטים" },
        { id: 2, date: "2026-12-20", title: "ב", equipment: "" },
        { id: 3, date: "2027-01-02", title: "ג", equipment: "חבל" },
      ],
      20,
      {},
    );
    assert.equal(b.months.length, 2);
    assert.equal(b.months[0].month, "2026-12");
    assert.equal(b.months[0].events, 2);
    assert.equal(b.events[1].total, 0);
    assert.equal(b.events[1].hasEquipment, false);
    assert.ok(b.total > 0);
  });
  it("מחירים אישיים גוברים על ברירת המחדל", () => {
    const def = K.budgetOf([{ id: 1, date: "2026-12-03", title: "א", equipment: "3 עט" }], 20, {});
    const mine = K.budgetOf([{ id: 1, date: "2026-12-03", title: "א", equipment: "3 עט" }], 20, { עט: 100 });
    assert.ok(mine.total > def.total);
  });
});

describe("77ד. תחליפים כשחסר ציוד", () => {
  const items = [item({ id: 1, name: "כדורי טניס", group_id: "ball", location: "מדף 2" }), item({ id: 2, name: "נייר דבק", group_id: "tape" })];
  it("רעיונות לפי קבוצה, ופריטים בארון מאותה קבוצה או מקבוצה קרובה", () => {
    const s = K.substitutesFor("כדור גדול", items, new Map([[1, 3], [2, 1]]));
    assert.ok(s.ideas.length > 0);
    assert.equal(s.inStock[0].name, "כדורי טניס");
    assert.equal(s.inStock[0].location, "מדף 2");
    const rope = K.substitutesFor("חבל", items, new Map([[2, 1]]));
    assert.equal(rope.inStock[0].via, "related", "נייר דבק קרוב לחבלים");
  });
  it("לעזרה ראשונה אין תחליף מאולתר", () => {
    const s = K.substitutesFor("ערכת עזרה ראשונה", [], new Map());
    assert.equal(s.noSubstitute, true);
    assert.ok(!s.ideas.some((i) => /תחבושת מאולתרת|מגבת/.test(i)));
  });
  it("פריט שאין ממנו כלום (זמינות 0) לא מוצע", () => {
    assert.deepEqual(K.substitutesFor("כדור", items, new Map([[1, 0]])).inStock, []);
  });
});

describe("77ה. CSV: ייצוא, ייבוא והגנה מהזרקת נוסחאות", () => {
  it("ייצוא עם BOM, ציטוט נכון וגרש לפני = + - @", () => {
    const csv = K.itemsToCsv([item({ name: "=SUM(A1)", note: 'עם "מירכאות", ופסיק', unit: "+1", location: "-x" })]);
    assert.ok(csv.startsWith("﻿"));
    assert.ok(csv.includes("'=SUM(A1)"));
    assert.ok(csv.includes('"עם ""מירכאות"", ופסיק"'));
    assert.ok(csv.includes("'+1") && csv.includes("'-x"));
  });
  it("מחזור: ייצוא ואז ייבוא מחזיר את אותם פריטים (בלי הגרש)", () => {
    const src = [item({ name: "=אקסל", qty: 7, qty_damaged: 1, min_qty: 2, unit: "יח", price: 3.5, location: "ארגז 4", expires_at: "2027-03-01", group_id: "ball", consumable: 1, note: "הערה" })];
    const back = K.mapItemsCsv(parseCsv(K.itemsToCsv(src)));
    assert.deepEqual(back.errors, []);
    const r = back.items[0];
    assert.equal(r.name, "=אקסל");
    assert.equal(r.qty, 7);
    assert.equal(r.damaged, 1);
    assert.equal(r.min, 2);
    assert.equal(r.price, 3.5);
    assert.equal(r.expires, "2027-03-01");
    assert.equal(r.group, "ball");
    assert.equal(r.consumable, true);
  });
  it("שורות פגומות מדווחות עם מספר שורה, והתקינות נשמרות", () => {
    const csv = "שם,כמות,תוקף,מחיר\nכדור,5,10/3/2027,2,5\nחבל,abc,,\nטוש,3,,\nצבע,2,31/02/2027,\n";
    const r = K.mapItemsCsv(parseCsv(csv));
    assert.equal(r.items.length, 2, "כדור (שורה עם עמודה עודפת) וטוש");
    assert.deepEqual(r.errors.map((e) => e.row).sort(), [3, 5]);
    assert.ok(r.errors.every((e) => e.message.length > 5));
  });
  it("חייבת להיות עמודת שם; שם כפול בקובץ מדווח; פגומים לא יותר מהכמות", () => {
    assert.match(K.mapItemsCsv(parseCsv("כמות\n5\n")).errors[0].message, /שם/);
    const dup = K.mapItemsCsv(parseCsv("שם,כמות\nכדור,1\nכדור,2\n"));
    assert.equal(dup.items.length, 1);
    assert.equal(dup.errors.length, 1);
    assert.equal(K.mapItemsCsv(parseCsv("שם,כמות,פגום\nכדור,2,3\n")).errors.length, 1);
  });
  it("קבוצה לפי שם בעברית או לפי מזהה; קבוצה לא מוכרת היא שגיאה", () => {
    assert.equal(K.mapItemsCsv(parseCsv("שם,קבוצה\nא1,כדורים\nב2,rope\n")).items.map((i) => i.group).join(), "ball,rope");
    assert.equal(K.mapItemsCsv(parseCsv("שם,קבוצה\nאבג,חלליות\n")).errors.length, 1);
  });
  it("תוקף וכמות בפורמטים ישראליים, וגם מחיר עם פסיק ו-₪", () => {
    const r = K.mapItemsCsv(parseCsv("שם;כמות;מחיר;תוקף\nדבר;1,000;₪2,5;1.2.27\n"));
    assert.deepEqual(r.errors, []);
    assert.equal(r.items[0].qty, 1000);
    assert.equal(r.items[0].price, 2.5);
    assert.equal(r.items[0].expires, "2027-02-01");
  });
});

describe("77ו. ספירת שטח", () => {
  it("הספירה היא יחידות תקינות בארון: הכמות החדשה = ספירה + פגומות + מושאלות", () => {
    const it1 = item({ qty: 10, qty_damaged: 2 });
    assert.deepEqual(K.planCount(it1, 3, 5), { expected: 5, counted: 5, newQty: 10, delta: 0 });
    assert.equal(K.planCount(it1, 3, 2).delta, -3, "חסרות 3");
    assert.equal(K.planCount(it1, 3, 9).delta, 4, "נמצאו 4 יותר");
    assert.equal(K.planCount(it1, 0, 0).newQty, 2, "הכול חסר, נשארות רק הפגומות");
  });
});

describe("77ז. תפקידים והרשאות", () => {
  const SUPER = { role: "ADMIN", staff: "SUPER" };
  it("מנהל ראשי הוא תמיד עורך, גם אם יש לו שורת תפקיד של צופה", () => {
    assert.equal(K.cupboardRole(SUPER, "viewer"), "editor");
    assert.equal(K.cupboardRole({ role: "ADMIN" }, null), "editor");
  });
  it("חבר רגיל: חבר. שורת תפקיד גוברת. צוות VIEWER הוא צופה כברירת מחדל", () => {
    assert.equal(K.cupboardRole({ role: "INSTRUCTOR", staff: null }, null), "member");
    assert.equal(K.cupboardRole({ role: "INSTRUCTOR" }, "editor"), "editor");
    assert.equal(K.cupboardRole({ role: "INSTRUCTOR" }, "viewer"), "viewer");
    assert.equal(K.cupboardRole({ role: "ADMIN", staff: "VIEWER" }, null), "viewer");
    assert.equal(K.cupboardRole({ role: "ADMIN", staff: "CONTENT" }, null), "member");
  });
  it("פריט אישי רק לבעלים; פריט שבט לפי תפקיד", () => {
    const mine = { scope: "mine", owner_id: 5 };
    assert.deepEqual(K.itemPerms("member", mine, 5), { view: true, edit: true, borrow: true });
    assert.deepEqual(K.itemPerms("editor", mine, 6), { view: false, edit: false, borrow: false });
    const tribe = { scope: "tribe", owner_id: null };
    assert.deepEqual(K.itemPerms("viewer", tribe, 1), { view: true, edit: false, borrow: false });
    assert.deepEqual(K.itemPerms("member", tribe, 1), { view: true, edit: false, borrow: true });
    assert.deepEqual(K.itemPerms("editor", tribe, 1), { view: true, edit: true, borrow: true });
  });
});

describe("77ח. נעילת שיבוץ לפי כמות זמינה", () => {
  const base = { userId: 1, date: "2027-03-10", time: "10:00", durationMin: 60 };
  const row = (id, user, time, dur, gear, qty) => ({ id, user_id: user, date: "2027-03-10", time, dur, room: null, gear_json: JSON.stringify(gear), gear_qty_json: qty ? JSON.stringify(qty) : null, by_name: "דנה" });

  it("בלי מלאי לקבוצה: הכלל של שלב 71 בלי שינוי (אותה קבוצה בחפיפה היא התנגשות, בלי קשר לכמות)", () => {
    const rows = [row(7, 2, "10:30", 60, ["ball"], { ball: 5 })];
    const legacy = findClashes({ ...base, gear: ["ball"] }, rows);
    assert.equal(legacy.length, 1);
    assert.equal(legacy[0].kind, "gear");
    assert.equal(legacy[0].have, undefined);
    assert.deepEqual(findClashes({ ...base, gear: ["ball"], capacity: { rope: 9 } }, rows).map((c) => c.id), [7], "מלאי של קבוצה אחרת לא משנה");
    assert.deepEqual(findClashes({ ...base, gear: ["ball"], capacity: {} }, rows).map((c) => c.id), [7]);
  });
  it("עם מלאי: מותר כל עוד הסכום בחפיפה לא עובר את מה שיש", () => {
    const cap = { ball: 3 };
    const rows = [row(7, 2, "10:00", 60, ["ball"], { ball: 2 })];
    assert.deepEqual(findClashes({ ...base, gear: ["ball"], gearQty: { ball: 1 }, capacity: cap }, rows), [], "2 + 1 = 3 מתוך 3");
    const bad = findClashes({ ...base, gear: ["ball"], gearQty: { ball: 2 }, capacity: cap }, rows);
    assert.equal(bad.length, 1);
    assert.deepEqual([bad[0].need, bad[0].have, bad[0].used], [2, 3, 2]);
    assert.match(clashText(bad[0]), /בארון יש 3, 2 כבר משובצים/);
  });
  it("ברירת מחדל של כמות היא 1, גם באירוע ישן בלי כמות", () => {
    const cap = { ball: 2 };
    const rows = [row(7, 2, "10:00", 60, ["ball"]), row(8, 3, "10:00", 60, ["ball"])];
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: cap }, rows).length, 2, "כבר 2 מתוך 2");
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: { ball: 3 } }, rows).length, 0);
  });
  it("שיא בו-זמני ולא סכום: שני אירועים שלא חופפים זה לזה לא נספרים יחד", () => {
    const cap = { ball: 2 };
    const rows = [row(7, 2, "10:00", 30, ["ball"], { ball: 2 }), row(8, 3, "10:30", 30, ["ball"], { ball: 2 })];
    assert.equal(findClashes({ ...base, gear: ["ball"], gearQty: { ball: 1 }, capacity: { ball: 3 } }, rows).length, 0, "בכל רגע 2 בשימוש, והמועמד צריך 1");
    assert.equal(findClashes({ ...base, gear: ["ball"], gearQty: { ball: 1 }, capacity: cap }, rows).length, 2, "2+1 > 2 בכל חצי שעה");
  });
  it("חסר מלאי גם בלי אירוע אחר: התנגשות מסוג stock בלי מזהה", () => {
    const r = findClashes({ ...base, gear: ["ball"], gearQty: { ball: 5 }, capacity: { ball: 3 } }, []);
    assert.equal(r.length, 1);
    assert.equal(r[0].kind, "stock");
    assert.equal(r[0].id, null);
    assert.equal(r[0].mine, true);
    assert.equal(clashText(r[0]), 'בארון יש רק 3 מ"כדורים" ואתם צריכים 5');
  });
  it("אירוע שלא חופף בזמן, או ביום אחר, או האירוע עצמו (excludeId), לא נספר", () => {
    const cap = { ball: 1 };
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: cap }, [row(7, 2, "11:00", 60, ["ball"])]).length, 0);
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: cap, excludeId: 7 }, [row(7, 2, "10:00", 60, ["ball"])]).length, 0);
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: cap }, [{ ...row(7, 2, "10:00", 60, ["ball"]), date: "2027-03-11" }]).length, 0);
  });
  it("מלאי 0 (הכול פגום או אבד): כל שיבוץ של הקבוצה הוא stock", () => {
    assert.equal(findClashes({ ...base, gear: ["ball"], capacity: { ball: 0 } }, [])[0].kind, "stock");
  });
  it("חדר ממשיך לעבוד כמו קודם לצד כמויות", () => {
    const rows = [{ ...row(7, 2, "10:00", 60, []), room: "חדר א׳" }];
    assert.equal(findClashes({ ...base, room: "חדר א'", gear: [], capacity: {} }, rows)[0].kind, "room");
  });
  it("ניקוי כמויות: קבוצות לא מוכרות, שברים ושליליים נזרקים; ב-JSON נשמרות רק כמויות מעל 1 של קבוצות שנבחרו", () => {
    assert.deepEqual(cleanGearQty({ ball: 3, rope: 0, nope: 2, tape: 1.5, map: -1, water: 10000 }), { ball: 3 });
    assert.deepEqual(cleanGearQty([1, 2]), {});
    assert.equal(qtyJson(["ball", "rope"], { ball: 3, rope: 1, map: 4 }), '{"ball":3}');
    assert.equal(qtyJson(["ball"], { ball: 1 }), null);
    assert.deepEqual(parseGearQty("לא JSON"), {});
    assert.deepEqual(parseGearQty('{"ball":2}'), { ball: 2 });
  });
});
