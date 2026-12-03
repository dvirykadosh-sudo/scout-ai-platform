import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emergencyGuide } from "../src/tools.js";

describe("שלב 112: פעולת חירום נכתבת ב-AI כשהוא זמין", () => {
  it("הנחיית החירום כוללת את הנושא או מבקשת מה-AI לבחור נושא", () => {
    assert.match(emergencyGuide("גבולות"), /הנושא: גבולות/);
    assert.match(emergencyGuide("פעולת חירום"), /בחר נושא/);
    assert.match(emergencyGuide(""), /בחר נושא/);
    assert.match(emergencyGuide("גבולות"), /10 דקות/);
  });
});
