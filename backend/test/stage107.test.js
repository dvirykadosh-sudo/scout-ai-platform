// שלב 107: כש-Gemini מחזיר 404 לדגמים שהוגדרו, האתר מגלה דגם זמין ועובר אליו.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createAiRouter } from "../src/ai-router.js";

const json = (status, body) => ({ status, ok: status < 300, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) });

function fakeGoogle({ available }) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (/\/models\?pageSize/.test(url)) {
      return json(200, { models: [...available, "gemini-2.5-pro", "gemini-3-flash-lite", "embedding-001"].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: n.startsWith("embedding") ? ["embedContent"] : ["generateContent"] })) });
    }
    const m = String(url).match(/models\/([^:?]+):generateContent/)?.[1];
    if (available.includes(m)) return json(200, { candidates: [{ content: { parts: [{ text: `תשובה מ-${m}` }] } }] });
    return json(404, { error: { message: "not found" } });
  };
  return { fetchImpl, calls };
}

describe("שלב 107: גילוי דגם Gemini זמין", () => {
  it("עובר לדגם flash החדש ביותר ומשתמש בו גם בבקשה הבאה", async () => {
    const g = fakeGoogle({ available: ["gemini-3-flash", "gemini-2.9-flash"] });
    const r = createAiRouter({ keys: { gemini: "k" }, fetchImpl: g.fetchImpl, retries: 0 });
    const out = await r.chat({ system: "a", user: "b" });
    assert.equal(out.model, "gemini-3-flash");
    const before = g.calls.length;
    const out2 = await r.chat({ system: "a", user: "b" });
    assert.equal(out2.model, "gemini-3-flash");
    assert.equal(g.calls.length, before + 1, "בלי 404 חוזר ובלי גילוי נוסף");
  });
  it("כשאין שום דגם זמין: שגיאה ברורה והפסקה קצרה במקום 404 בכל בקשה", async () => {
    const g = fakeGoogle({ available: [] });
    const r = createAiRouter({ keys: { gemini: "k" }, fetchImpl: g.fetchImpl, retries: 0 });
    await assert.rejects(() => r.chat({ system: "a", user: "b" }), /404/);
    const n = g.calls.length;
    await assert.rejects(() => r.chat({ system: "a", user: "b" }));
    assert.equal(g.calls.length, n, "ספק בהפסקה לא נקרא שוב");
  });
  it("דגם שהוגדר ועובד נשאר בשימוש בלי גילוי", async () => {
    const g = fakeGoogle({ available: ["gemini-3.5-flash-lite"] });
    const r = createAiRouter({ keys: { gemini: "k" }, fetchImpl: g.fetchImpl, retries: 0 });
    const out = await r.chat({ system: "a", user: "b" });
    assert.equal(out.model, "gemini-3.5-flash-lite");
    assert.ok(!g.calls.some((u) => /pageSize/.test(u)));
  });
});

describe("שלב 107: דגם עמוס עובר לדגם הבא", () => {
  it("503 מדגם אחד לא מוותר על הספק כשיש דגם נוסף", async () => {
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(String(url));
      const m = String(url).match(/models\/([^:?]+):generateContent/)?.[1];
      if (m === "busy-model") return json(503, {});
      return json(200, { candidates: [{ content: { parts: [{ text: "בסדר" }] } }] });
    };
    const r = createAiRouter({ keys: { gemini: "k" }, models: { gemini: "busy-model,ok-model" }, fetchImpl, retries: 0 });
    const out = await r.chat({ system: "a", user: "b" });
    assert.equal(out.model, "ok-model");
    assert.equal(r.status()[0].state, "ready");
  });
});

describe("שלב 109: גוף השגיאה נרשם בצורה בטוחה", () => {
  it("הודעת 429 של הספק מופיעה בהודעת השגיאה בלי מפתחות", async () => {
    const fetchImpl = async () => ({ status: 429, ok: false, headers: new Headers(), text: async () => JSON.stringify({ error: { message: "Quota exceeded for AIzaSyABCDEFGHIJKLMNOP limit: 0" } }), json: async () => ({}) });
    const r = createAiRouter({ keys: { gemini: "k" }, models: { gemini: "m1" }, fetchImpl, retries: 0 });
    await assert.rejects(() => r.chat({ system: "a", user: "b" }), (e) => /Quota exceeded/.test(e.message) && !/AIzaSy/.test(e.message) && /\[key\]/.test(e.message));
  });
});
