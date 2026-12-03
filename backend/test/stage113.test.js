import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aiQuestions } from "../src/ai-first.js";

const fake = (text) => ({ chat: async () => ({ text }) });

describe("שלב 113: AI קודם, תבנית כגיבוי", () => {
  it("מחזיר שאלות מתשובת AI תקינה", async () => {
    const qs = await aiQuestions({ text: "שיחקנו מחבואים בחושך", n: 3, router: fake(JSON.stringify({ questions: ["מה הרגשת כשנשארת לבד בחושך?", "איך הקבוצה עזרה למי שפחד?", "מתי היית רוצה שיעזרו לך כך?"] })) });
    assert.equal(qs.length, 3);
  });
  it("תשובה לא תקינה או שגיאה מחזירות null ולא זורקות", async () => {
    assert.equal(await aiQuestions({ text: "x", router: fake("לא JSON") }), null);
    assert.equal(await aiQuestions({ text: "x", router: fake(JSON.stringify({ questions: ["קצר"] })) }), null);
    assert.equal(await aiQuestions({ text: "x", router: { chat: async () => { throw new Error("boom"); } } }), null);
  });
  it("בלי טקסט ובלי ערך לא קוראים ל-AI", async () => {
    let called = false;
    const r = { chat: async () => { called = true; return { text: "{}" }; } };
    assert.equal(await aiQuestions({ router: r }), null);
    assert.equal(called, false);
  });
  it("בלי ספק AI מוגדר מחזיר null", async () => {
    assert.equal(await aiQuestions({ text: "משהו" }), null);
  });
});
