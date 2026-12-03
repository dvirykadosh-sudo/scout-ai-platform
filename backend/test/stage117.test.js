import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLead } from "../src/research.js";

test("cleanLead מסיר סוגריים ארוכים וכתיב יפני", () => {
  const t = "יפן (בכתיב יפני: 日本, ובתעתיק: ניפון או ניהון) היא מדינת אי במזרח אסיה (קטן).";
  const out = cleanLead(t);
  assert.ok(!/日本/.test(out));
  assert.ok(out.includes("יפן"));
  assert.ok(out.includes("(קטן)"));
});
