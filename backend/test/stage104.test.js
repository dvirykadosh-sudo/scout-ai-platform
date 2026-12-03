// שלב 104: טקסט המחולל (בלי מפתח AI) כתוב כמו מדריך מדבר ולא כתיאור של שיטה.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildFallback } from "../src/ai.js";
import { METHOD_NAMES } from "../src/shared/constants.js";

const base = { topic: "לעזור בלי שיבקשו", value: "נתינה", energeticMode: true, activeScouting: false, style: {} };

describe("שלב 104: ניסוח אנושי במחולל", () => {
  it("אין ניסוחי תבנית ישנים", () => {
    const all = buildFallback({ ...base, methods: METHOD_NAMES.map((name) => ({ name, minutes: 5 })) });
    const text = all.stages.map((s) => s.content).join("\n");
    for (const bad of ["בלי להטיף", "סיפור קצר או דמות אמיתית", "במצב תנועתי:", "מדגימים"]) assert.ok(!text.includes(bad), bad);
  });
  it("השראה אומרת מה לעשות בפועל", () => {
    const r = buildFallback({ ...base, methods: [{ name: "השראה", minutes: 8 }, { name: "משחק תחרות", minutes: 25 }] });
    assert.match(r.stages[0].content, /ספרו להם רגע אמיתי/);
    assert.match(r.stages[0].content, /בגרסה התנועתית/);
  });
});
