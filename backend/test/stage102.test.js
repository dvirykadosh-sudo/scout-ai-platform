// שלב 102: תיקונים קטנים אחרי בדיקת האתר החי עם חשבון: הודעת שגיאה בעברית בחיפוש במסמכים.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startEnv } from "./helpers/cal76-env.js";

test("חיפוש במסמכים: חסר פרמטר או קצר מדי מחזיר 400 בעברית (לא הודעת zod באנגלית)", async () => {
  const env = await startEnv();
  try {
    const u = await env.reg("חיפוש");
    for (const url of ["/api/write/search", "/api/write/search?q=", "/api/write/search?q=a"]) {
      const r = await env.call("GET", url, u.token);
      assert.equal(r.status, 400, url);
      assert.match(r.body.error.message, /[֐-׿]/, url);
      assert.ok(!/Invalid input|expected/.test(r.body.error.message), url);
    }
    assert.equal((await env.call("GET", "/api/write/search?q=שלום", u.token)).status, 200);
  } finally { env.close(); }
});
