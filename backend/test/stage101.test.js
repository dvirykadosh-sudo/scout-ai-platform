// שלב 101: 404 אמיתי לנושא שלא קיים, ורשימת הנושאים בשרת זהה לזו שבלקוח.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hasBadEncoding, isUnknownTopicUrl, TOPIC_SLUGS } from "../src/topics-guard.js";
const root = path.resolve(import.meta.dirname, "../..");

test("isUnknownTopicUrl: נושאים קיימים לא נחסמים, לא קיימים כן", () => {
  for (const ok of ["/topics", "/topics/", "/topics/rainy", "/topics/rainy/", "/topics/grade-3", "/topics/grade-4?x=1", "/topics/grade-12", "/library/1", "/"]) assert.equal(isUnknownTopicUrl(ok), false, ok);
  for (const bad of ["/topics/nonexistent-zzz", "/topics/grade-2", "/topics/grade-13", "/topics/%E0%A4%A", "/topics/RAINY", "/topics/rainy%00"]) assert.equal(isUnknownTopicUrl(bad), true, bad);
});

test("הרשימה בשרת זהה ל-THEMES בלקוח (מונע סטייה)", () => {
  const src = fs.readFileSync(path.join(root, "frontend/src/lib/topics95.ts"), "utf8");
  const literal = [...src.matchAll(/slug: "([a-z-]+)"/g)].map((m) => m[1]);
  const grades = (fs.readFileSync(path.join(root, "frontend/src/lib/constants.ts"), "utf8").match(/export const GRADES = \[([^\]]+)\]/)[1].match(/"/g).length) / 2;
  const expected = new Set([...literal, ...Array.from({ length: grades }, (_, i) => `grade-${i + 3}`)]);
  assert.deepEqual([...TOPIC_SLUGS].sort(), [...expected].sort());
});

test("hasBadEncoding: קידוד פגום נתפס, תקין ועברית לא", () => {
  assert.equal(hasBadEncoding("/topics/%E0%A4%A"), true);
  assert.equal(hasBadEncoding("/library/%D7%A9%D7%9C%D7%95%D7%9D?q=%E0"), false);
  assert.equal(hasBadEncoding("/library/שלום"), false);
});

test("openapi: הדוגמאות תואמות את מה שהשרת מחזיר היום (מונע דוגמאות שהתיישנו)", async () => {
  const { capture } = await import("../scripts/capture-openapi-examples.mjs");
  const now = await capture();
  const saved = JSON.parse(fs.readFileSync(path.join(root, "backend/scripts/openapi-examples.json"), "utf8"));
  assert.deepEqual(now, saved, "להריץ: node backend/scripts/capture-openapi-examples.mjs ואז node backend/scripts/gen-openapi.mjs");
  const doc = JSON.parse(fs.readFileSync(path.join(root, "docs/openapi.json"), "utf8"));
  for (const e of saved) {
    const [m, p] = e.key.split(" ");
    const op = doc.paths[p.replace(/:([A-Za-z0-9_]+)/g, "{$1}")]?.[m.toLowerCase()];
    assert.ok(op?.responses?.[e.status]?.content, `חסרה דוגמה ב-openapi: ${e.key} ${e.status}`);
  }
});
