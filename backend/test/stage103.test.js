// שלב 103: כרטיס ההקשחה קורא את הערך האפקטיבי של "חסימת סיסמאות נפוצות" (לא רק ערך שנשמר במפורש).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startEnv } from "./helpers/cal76-env.js";
import { writeSettings } from "../src/security.js";

test("הקשחה: strict משקף את ההגדרה האפקטיבית, גם בלי שורה במסד", async () => {
  const env = await startEnv();
  try {
    const strict = async () => (await env.call("GET", "/api/admin/security/hardening", env.adminTok)).body.checks.find((c) => c.key === "strict").ok;
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM settings WHERE key = 'sec.strictPasswords'").get().c, 0);
    writeSettings(env.db, { strictPasswords: 0 });
    assert.equal(await strict(), false);
    writeSettings(env.db, { strictPasswords: 1 });
    assert.equal(await strict(), true);
  } finally { env.close(); }
});
