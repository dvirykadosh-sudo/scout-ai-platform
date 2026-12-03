import { test } from "node:test";
import assert from "node:assert/strict";
import { parseParts } from "../../frontend/src/lib/parts.ts";

test("parseParts מפרק חלקים ממוספרים עם זמן וציוד", () => {
  const r = parseParts("חלק 1: בידוק ועלייה למטוס (5 דק) - המדריך אומר: 'שלום'. ציוד: כרטיסי טיסה. חלק 2: נחיתה (15 דק') - משחקים. ציוד: כיסאות.");
  assert.equal(r.parts.length, 2);
  assert.equal(r.parts[0].title, "בידוק ועלייה למטוס");
  assert.equal(r.parts[0].minutes, 5);
  assert.equal(r.parts[0].equipment, "כרטיסי טיסה");
  assert.equal(r.parts[1].minutes, 15);
  assert.equal(r.parts[1].equipment, "כיסאות");
  assert.ok(r.parts[1].body.includes("משחקים"));
});

test("parseParts מחזיר null לתוכן רגיל ושומר פתיח", () => {
  assert.equal(parseParts("• השראה (10 דק'): טקסט רגיל"), null);
  const r = parseParts("פתיחה קצרה. חלק 1: שם (3 דק) - עושים.");
  assert.equal(r.intro, "פתיחה קצרה.");
  assert.equal(r.parts[0].equipment, "");
});
