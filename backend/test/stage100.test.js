// שלב 100: תיעוד. קישורים שלמים, מסמכים שנוצרו מהקוד מעודכנים, ואין סיסמה/סוד במסמכים.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const root = path.resolve(import.meta.dirname, "../..");
const md = [path.join(root, "README.md")];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory() && f.name !== "bench") walk(p); else if (f.name.endsWith(".md")) md.push(p); } };
walk(path.join(root, "docs"));

test("כל הקישורים היחסיים במסמכים מובילים לקובץ קיים", () => {
  const bad = [];
  for (const f of md) {
    const t = fs.readFileSync(f, "utf8");
    for (const m of t.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      const l = m[1];
      if (/^(https?:|mailto:|\/)/.test(l)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(f), l))) bad.push(`${path.relative(root, f)} → ${l}`);
    }
  }
  assert.deepEqual(bad, []);
});

for (const [name, args] of [["env-table", ["tools/docs/env-table.mjs", "--check"]], ["data-model", ["tools/docs/data-model.mjs", "--check"]], ["stages", ["tools/docs/stages.mjs", "--check"]]]) {
  test(`docs: ${name} מעודכן (הרצה ללא --check מתקנת)`, () => {
    execFileSync("node", args, { cwd: root, stdio: "pipe" });
  });
}

test("המדריך לא מבטיח סיסמה ארוכה מהנאכף בקוד, ו-README מקשר לכל המסמכים החדשים", () => {
  const guide = fs.readFileSync(path.join(root, "docs/USER-GUIDE.md"), "utf8");
  assert.ok(!/12 תווים/.test(guide));
  const idx = fs.readFileSync(path.join(root, "docs/README.md"), "utf8") + fs.readFileSync(path.join(root, "README.md"), "utf8");
  for (const n of ["OPERATIONS", "EMERGENCY", "RELEASE-CHECKLIST", "CODE-MAP", "TECH-DEBT", "ROADMAP-NEXT", "BEFORE-AFTER", "PRIVACY-GUIDE", "STAGES"]) assert.ok(idx.includes(n), n);
});

test("המסמכים לא מכילים סוד אמיתי", () => {
  const r = execFileSync("node", ["tools/secret-scan/scan.mjs"], { cwd: root, encoding: "utf8", stdio: "pipe" });
  assert.ok(!/found|נמצא סוד/i.test(r) || /0|לא נמצאו/.test(r));
});
