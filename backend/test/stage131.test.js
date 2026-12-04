// שלב 131: פעולה מוכנה מהמאגר באותו נושא נשלחת למודל כבסיס (reference), כדי שדוגמאות כמו "טיסה ליפן" לא ילכו לאיבוד.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { ensureLibrary } = await import("../src/library/index.js");
const { openDb } = await import("../src/db.js");
const { findLibraryReference } = await import("../src/library-ref.js");

const db = openDb(":memory:");
ensureLibrary(db);

describe("131א. בסיס מהמאגר לפי נושא", () => {
  it("'טיסה ליפן' מחזיר את הפעולה המוכנה עם החלקים שהמדריך ביקש", () => {
    const ref = findLibraryReference(db, "טיסה ליפן");
    assert.ok(ref, "צריך למצוא פעולה");
    assert.equal(ref.title, "טיסה ליפן");
    for (const part of ["דרכונים", "שלושת הקופים", "כיסאות מוזיקליים", "ציור יפני", "מקלות אכילה"]) assert.ok(ref.parts.includes(part), `חסר: ${part}`);
    assert.ok(ref.parts.length <= 3500);
  });

  it("סימני פיסוק ורווחים לא משנים את ההתאמה", () => {
    assert.equal(findLibraryReference(db, "  טיסה   ליפן!! ")?.title, "טיסה ליפן");
  });

  it("נושא שונה, קצר מדי או ריק: בלי בסיס", () => {
    assert.equal(findLibraryReference(db, "אחריות אישית בקבוצה גדולה מאוד של חניכים"), null);
    assert.equal(findLibraryReference(db, "אב"), null);
    assert.equal(findLibraryReference(db, ""), null);
  });
});

const { startEnv } = await import("./helpers/cal76-env.js");
const env = await startEnv();
const { call } = env;
import { after } from "node:test";
after(() => env.close());

describe("131ב. נתיב היצירה עם בסיס מהמאגר", () => {
  it("יצירה בנושא 'טיסה ליפן' עובדת, והבסיס לא נשמר בפעולה", async () => {
    const body = { topic: "טיסה ליפן", ageGroup: "כיתה ז' - מעורב", participants: 20, instructor: "בודק", methods: [{ name: "משחק תחרות", minutes: 20 }, { name: "חשיבה משותפת", minutes: 15 }] };
    const r = await call("POST", "/api/activities/generate", null, body);
    assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
    assert.ok(!JSON.stringify(r.body).includes('"reference"'), "הבסיס לא אמור להישמר");
    assert.ok(Array.isArray(r.body.stages) && r.body.stages.length === 5);
  });
});
