import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../src/ai.js", import.meta.url), "utf8");

describe("שלב 111: הבנת נושא חופשי", () => {
  it("הנחיית המערכת כוללת כללי הבנת נושא ועובדות נכונות", () => {
    assert.match(src, /const TOPIC_RULES/);
    assert.match(src, /\$\{TOPIC_RULES\}/);
    assert.match(src, /עובדות נכונות בלבד/);
  });
});
