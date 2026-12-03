// שלב 128: רגרסיה, מסך השימוש של האדמין חייב לספור את "היום" לפי שעון ישראל, גם בין חצות ישראל לחצות UTC.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { startEnv } from "./helpers/cal76-env.js";

const env = await startEnv();
const { call, adminTok } = env;
after(() => env.close());

describe("128א. יום ישראלי במסך השימוש", () => {
  it("23:30 UTC (01:30 בישראל): שאלה שנרשמה עכשיו נספרת ב'היום'", async () => {
    // 2026-12-03T22:30Z = 2026-12-04 00:30 בישראל (חורף, UTC+2)
    const real = Date.now;
    const fixed = Date.parse("2026-12-03T22:30:00Z");
    Date.now = () => fixed;
    const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...a) { super(...(a.length ? a : [fixed])); }
      static now() { return fixed; }
    };
    try {
      const r = await call("POST", "/api/lux/eagle/ask", null, { q: "מה זה מצב במה" });
      assert.equal(r.status, 200);
      const o = await call("GET", "/api/admin/n84/overview", adminTok);
      assert.equal(o.status, 200);
      assert.ok(o.body.usage.today.local >= 1, `today.local=${o.body.usage.today.local}`);
    } finally {
      globalThis.Date = RealDate;
      Date.now = real;
    }
  });
});
