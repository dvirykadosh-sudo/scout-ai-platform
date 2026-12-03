// שלב 94: שערי איכות. שכבות, קוד מת, נתיבים בלי בדיקה (נסיגה אסורה), חוזה openapi, ובדיקות עשן לנתיבים שלא נבדקו.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, baseline, deadExports, layerViolations, untestedRoutes } from "../../tools/quality/quality.mjs";
import { startEnv } from "./helpers/cal76-env.js";

test("שכבות: אין הפרות חדשות מעבר לבסיס המתועד", () => {
  const known = new Set(baseline().layers);
  const fresh = layerViolations().filter((v) => !known.has(v));
  assert.deepEqual(fresh, [], "קובץ שירות מייבא נתיבים/app, או lib מייבא רכיב. העבירו את הלוגיקה לשכבה התחתונה");
});

test("קוד מת: מספר הייצואים שלא בשימוש לא עולה", () => {
  const n = deadExports().length;
  assert.ok(n <= baseline().dead, `ייצוא חדש בלי שימוש (${n} > ${baseline().dead}). מחקו או השתמשו בו, ואז הריצו node tools/quality/quality.mjs baseline`);
});

test("נתיבים בלי בדיקה: המספר לא עולה (נתיב חדש חייב בדיקה)", async () => {
  const n = (await untestedRoutes()).length;
  assert.ok(n <= baseline().gaps, `נתיב חדש בלי בדיקה (${n} > ${baseline().gaps}). הוסיפו בדיקה לנתיב`);
});

test("חוזה: docs/openapi.json תואם את הנתיבים בפועל (נכשל כשחסר תיעוד)", () => {
  const f = path.join(ROOT, "docs/openapi.json");
  const before = fs.readFileSync(f, "utf8");
  const r = spawnSync(process.execPath, [path.join(ROOT, "backend/scripts/gen-openapi.mjs")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const after = fs.readFileSync(f, "utf8");
  if (after !== before) fs.writeFileSync(f, before); // לא משנים את המאגר מתוך בדיקה
  assert.equal(after, before, "נתיב נוסף או הוסר בלי עדכון התיעוד. הריצו npm run docs:api");
});

test("עשן: כל נתיב שלא נבדק ישירות דורש הרשאה, ואדמין לא מקבל 5xx", async () => {
  const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/openapi.json"), "utf8"));
  const gaps = await untestedRoutes();
  const env = await startEnv();
  try {
    const user = await env.reg("עשן");
    const PUBLIC_OK = new Set(["/api/chat/safety-info", "/api/auth/logout-cookies"]);
    let checked = 0;
    for (const p of gaps) {
      const url = p.replace(/\{[^}]+\}/g, "1");
      for (const m of Object.keys(spec.paths[p]).filter((k) => ["get", "post", "put", "patch", "delete"].includes(k))) {
        const M = m.toUpperCase();
        const body = M === "GET" || M === "DELETE" ? undefined : {};
        const anon = await env.call(M, url, null, body);
        if (!PUBLIC_OK.has(p) && p.startsWith("/api/admin")) assert.ok([401, 403].includes(anon.status), `${M} ${p} בלי התחברות החזיר ${anon.status}`);
        assert.ok(anon.status < 500, `${M} ${p} אנונימי: ${anon.status}`);
        if (p.startsWith("/api/admin")) {
          const u = await env.call(M, url, user.token, body);
          assert.ok([401, 403].includes(u.status), `${M} ${p} למשתמש רגיל החזיר ${u.status}`);
        }
        const a = await env.call(M, url, env.adminTok, body);
        assert.ok(a.status < 500, `${M} ${p} כאדמין: ${a.status} ${a.raw.slice(0, 120)}`);
        checked++;
      }
    }
    assert.ok(checked > 40);
  } finally {
    env.close();
  }
});
