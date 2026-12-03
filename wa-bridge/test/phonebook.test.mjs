// שלב 79: ספר הטלפונים המקומי של הגשר. המספרים האמיתיים של ההורים נשארים בקובץ על המחשב, והאתר מכיר רק כינוי אקראי.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ALIAS, createPhonebook, isAlias, mergeBooks, parseBook } from "../src/phonebook.js";
import { checkJob } from "../src/loops/outbound.js";

const A1 = "local:k3m9x2ab7q";
const A2 = "local:zz00yy11xx22";
const P1 = "972521234567@c.us";
const P2 = "972501112222@c.us";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wab-pb-"));
const write = (file, data, mtimeSec) => {
  fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  if (mtimeSec) fs.utimesSync(file, mtimeSec, mtimeSec); // בלי זה שתי כתיבות באותה אלפית שנייה נראות כקובץ שלא השתנה
};

describe("ספר הטלפונים: פענוח", () => {
  it("מזהה כינוי תקין בלבד", () => {
    assert.ok(isAlias(A1) && isAlias(A2));
    for (const bad of ["", "local:", "local:short", "local:UPPERCASE1", "local:abc def123", "972521234567@c.us", "x local:k3m9x2ab7q", null, undefined]) assert.equal(isAlias(bad), false, String(bad));
    assert.ok(ALIAS.test("local:" + "a".repeat(24)) && !ALIAS.test("local:" + "a".repeat(25)));
  });
  it("קורא את הפורמט המלא ואת מפה חשופה, ומדלג על שורות לא תקינות", () => {
    const full = parseBook(JSON.stringify({ version: 1, entries: { [A1]: P1, [A2]: P2, "local:BAD": P1, "local:okokokok1": "123", [`local:okokokok2`]: "972501112222@g.us" } }));
    assert.deepEqual([...full], [[A1, P1], [A2, P2]]);
    assert.deepEqual([...parseBook(JSON.stringify({ [A1]: P1 }))], [[A1, P1]]);
  });
  it("קובץ שבור או לא מתאים מחזיר null ולא זורק", () => {
    for (const bad of ["", "{", "לא JSON", "[]", "42", "null", JSON.stringify({ entries: 5 })]) assert.equal(parseBook(bad), null, bad);
  });
  it("מגביל ל-2000 רשומות", () => {
    const entries = {};
    for (let i = 0; i < 2100; i++) entries[`local:n${String(i).padStart(9, "0")}`] = `97250${String(1000000 + i)}@c.us`;
    assert.equal(parseBook(JSON.stringify({ entries })).size, 2000);
  });
});

describe("ספר הטלפונים: שימוש בגשר", () => {
  it("ממיר כינוי למספר אמיתי, ומספר אמיתי לכינוי", () => {
    const dir = tmp();
    const file = path.join(dir, "phonebook.json");
    write(file, { version: 1, entries: { [A1]: P1 } });
    const book = createPhonebook(file);
    assert.equal(book.size(), 1);
    assert.equal(book.resolve(A1), P1);
    assert.equal(book.resolve(A2), null);
    assert.equal(book.toWire(P1), A1, "הודעה נכנסת ממספר מוכר מגיעה לאתר ככינוי");
    assert.equal(book.toWire(P2), P2, "בלי localOnly מספר לא מוכר עובר כמו קודם");
    assert.equal(book.toWire("120363012345678901@g.us"), "120363012345678901@g.us");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("קובץ חסר: ספר ריק ולא קריסה", () => {
    const dir = tmp();
    const book = createPhonebook(path.join(dir, "אין-כזה.json"));
    assert.equal(book.size(), 0);
    assert.equal(book.resolve(A1), null);
    assert.equal(book.toWire(P1), P1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("טוען מחדש כשהקובץ משתנה, ושומר את הספר הקודם אם הקובץ החדש פגום", () => {
    const dir = tmp();
    const file = path.join(dir, "phonebook.json");
    write(file, { entries: { [A1]: P1 } }, 1_700_000_000);
    const book = createPhonebook(file);
    assert.equal(book.resolve(A1), P1);
    write(file, { entries: { [A1]: P1, [A2]: P2 } }, 1_700_000_100);
    assert.equal(book.resolve(A2), P2, "רשומה חדשה נקלטת בלי להפעיל מחדש את הגשר");
    assert.equal(book.size(), 2);
    write(file, "{ זה לא JSON", 1_700_000_200);
    assert.equal(book.resolve(A2), P2, "קובץ פגום לא מוחק את מה שכבר נטען");
    write(file, { entries: { [A2]: P1 } }, 1_700_000_300);
    assert.equal(book.resolve(A1), null);
    assert.equal(book.resolve(A2), P1);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("מצב LOCAL_NUMBERS_ONLY: מספר לא מוכר נשלח כקיצור קבוע שאי אפשר לשחזר, וקבוצות עוברות", () => {
    const dir = tmp();
    const file = path.join(dir, "phonebook.json");
    write(file, { entries: { [A1]: P1 } });
    const book = createPhonebook(file, { localOnly: true });
    const w1 = book.toWire(P2);
    assert.match(w1, /^unknown:[0-9a-f]{16}$/);
    assert.ok(!w1.includes("501112222"));
    assert.equal(book.toWire(P2), w1, "אותו מספר: אותו קיצור, כדי שהאתר יזהה שיחה רציפה");
    assert.notEqual(book.toWire("972503334444@c.us"), w1);
    assert.equal(book.toWire(P1), A1, "מספר מוכר עדיין חוזר ככינוי");
    assert.equal(book.toWire("120363012345678901@g.us"), "120363012345678901@g.us");
    // המלח נשמר ליד הספר: התקנה אחרת תיתן קיצור אחר, וריצה חוזרת באותה התקנה תיתן את אותו קיצור
    const salt = fs.readFileSync(path.join(dir, "phonebook.salt"), "utf8").trim();
    assert.match(salt, /^[0-9a-f]{32}$/);
    assert.equal(createPhonebook(file, { localOnly: true }).toWire(P2), w1);
    const other = tmp();
    write(path.join(other, "phonebook.json"), { entries: {} });
    assert.notEqual(createPhonebook(path.join(other, "phonebook.json"), { localOnly: true }).toWire(P2), w1);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(other, { recursive: true, force: true });
  });
});

describe("ספר הטלפונים: מיזוג", () => {
  it("מוסיף ומעדכן בלי למחוק, וסופר רק מה שהשתנה", () => {
    const dir = tmp();
    const target = path.join(dir, "phonebook.json");
    const source = path.join(dir, "download.json");
    write(target, { version: 1, entries: { [A1]: P1 } });
    write(source, { version: 1, entries: { [A1]: P1, [A2]: P2 } });
    assert.deepEqual(mergeBooks(target, source), { total: 2, added: 1 });
    assert.deepEqual(mergeBooks(target, source), { total: 2, added: 0 });
    write(source, { entries: { [A1]: P2 } }); // אותו כינוי, מספר מעודכן
    assert.deepEqual(mergeBooks(target, source), { total: 2, added: 1 });
    assert.equal(parseBook(fs.readFileSync(target, "utf8")).get(A1), P2);
    assert.equal(parseBook(fs.readFileSync(target, "utf8")).get(A2), P2, "רשומה שלא הופיעה במקור נשארת");
    fs.rmSync(dir, { recursive: true, force: true });
  });
  it("יוצר ספר חדש אם אין, ודוחה קובץ שאינו ספר", () => {
    const dir = tmp();
    const source = path.join(dir, "download.json");
    write(source, { entries: { [A1]: P1 } });
    const target = path.join(dir, "sub", "phonebook.json");
    assert.deepEqual(mergeBooks(target, source), { total: 1, added: 1 });
    assert.ok(fs.existsSync(target));
    write(source, "זה לא ספר");
    assert.throws(() => mergeBooks(target, source), /לא נראה כמו ספר טלפונים/);
    assert.equal(parseBook(fs.readFileSync(target, "utf8")).size, 1, "הספר הקיים לא נפגע");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("בדיקת משימה לפני שליחה (checkJob) עם כינויים", () => {
  const book = { resolve: (a) => (a === A1 ? P1 : null) };
  it("כינוי שבספר עובר, וכינוי שלא בספר נכשל סופית עם הסבר", () => {
    assert.equal(checkJob({ id: 1, to: A1, text: "שלום" }, book), null);
    assert.equal(checkJob({ id: 1, to: A2, text: "שלום" }, book), "המספר המקומי לא נמצא בספר הטלפונים של הגשר (phonebook.json)");
    assert.equal(checkJob({ id: 1, to: A1, text: "שלום" }, null), "המספר המקומי לא נמצא בספר הטלפונים של הגשר (phonebook.json)");
  });
  it("יעדים רגילים ללא שינוי, ויעד זר נדחה", () => {
    assert.equal(checkJob({ id: 2, to: P1, text: "שלום" }, book), null);
    assert.equal(checkJob({ id: 2, to: "120363012345678901@g.us", text: "שלום" }, book), null);
    for (const bad of ["", "0521234567", "unknown:0123456789abcdef", "local:UPPER", "972521234567@s.whatsapp.net"]) assert.equal(checkJob({ id: 3, to: bad, text: "שלום" }, book), "יעד לא תקין", bad);
    assert.equal(checkJob({ id: 4, to: P1, text: "   " }, book), "נוסח ריק או ארוך מדי");
    assert.equal(checkJob({ id: 4, to: P1, text: "x".repeat(4097) }, book), "נוסח ריק או ארוך מדי");
    assert.equal(checkJob({ to: P1, text: "שלום" }, book), "משימה לא תקינה");
  });
});
