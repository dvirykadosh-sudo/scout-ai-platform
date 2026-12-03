// שלב 105: כשאף ספק AI לא נוסה, ההודעה אומרת למה (מצב כל ספק והאם השליחה החוצה פתוחה).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createAiRouter } from "../src/ai-router.js";

describe("שלב 105: סיבה מפורשת כשאין ספק AI", () => {
  it("שליחה חוצה סגורה מופיעה בהודעה", async () => {
    const r = createAiRouter({ keys: { gemini: "k" }, external: false, fetchImpl: async () => { throw new Error("should not be called"); } });
    await assert.rejects(() => r.chat({ system: "a", user: "b" }), (e) => e.code === "NO_PROVIDER" && /external=off/.test(e.message) && /gemini:off/.test(e.message));
  });
  it("ספק בהפסקה מופיע בהודעה", async () => {
    let n = 0;
    const r = createAiRouter({ keys: { gemini: "k" }, retries: 0, fetchImpl: async () => { n++; return { status: 401, ok: false, headers: new Headers(), text: async () => "" }; } });
    await assert.rejects(() => r.chat({ system: "a", user: "b" }));
    await assert.rejects(() => r.chat({ system: "a", user: "b" }), (e) => /gemini:auth|HTTP 401|no AI provider available \(external=on; gemini:auth/.test(e.message));
    assert.ok(n >= 1);
  });
});
