// שלב 132: שער שמבטיח שכל דף חדש באתר נכנס לסריקה הקבועה (tools/audit/routes.txt).
// דף שנוסף בלי להופיע ברשימה – הבדיקה נכשלת, ולכן לא יכול "לברוח" מבדיקת הנגישות.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const appDir = path.join(root, "frontend", "src", "app");
const listed = fs.readFileSync(path.join(root, "tools", "audit", "routes.txt"), "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#")).map((s) => s.split(/\s+/)[0]);

function pages(dir, rel = []) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...pages(path.join(dir, e.name), [...rel, e.name]));
    else if (e.name === "page.tsx") out.push(rel.filter((s) => !/^\(.*\)$/.test(s)));
  }
  return out;
}
const all = pages(appDir);
const staticRoutes = all.filter((s) => !s.some((x) => x.startsWith("["))).map((s) => "/" + s.join("/"));
const dynamic = all.filter((s) => s.some((x) => x.startsWith("[")));

test("כל דף סטטי באתר נמצא ב-routes.txt", () => {
  const missing = staticRoutes.filter((r) => !listed.includes(r));
  assert.deepEqual(missing, [], "דפים שחסרים בסריקה: " + missing.join(", "));
});

test("לכל תבנית דינמית יש לפחות דוגמה אחת ברשימה", () => {
  const uncovered = dynamic.filter((segs) => {
    const re = new RegExp("^/" + segs.map((x) => (x.startsWith("[") ? "[^/]+" : x.replace(/[.*+?^${}()|\\]/g, "\\$&"))).join("/") + "$");
    return !listed.some((r) => re.test(r));
  }).map((s) => "/" + s.join("/"));
  assert.deepEqual(uncovered, [], "תבניות בלי דוגמה: " + uncovered.join(", "));
});

test("אין כפילויות ואין נתיבים שלא מתחילים ב-/", () => {
  assert.equal(new Set(listed).size, listed.length);
  assert.ok(listed.every((r) => r.startsWith("/")));
});
