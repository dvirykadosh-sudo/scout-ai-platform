// שלב 96: למידה ועזרה בהקשר (שרת): משוב, מצב סיור, שאלות בלי תשובה, ופרטיות.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startEnv } from "./helpers/cal76-env.js";
import { normQuery, scrubFree, validKey } from "../src/learn96.js";

test("scrubFree מסיר מייל וטלפון; normQuery דוחה פרטים מזהים", () => {
  assert.equal(scrubFree("כתבו ל-a.b@x.co או 054-123 4567 תודה"), "כתבו ל[הוסר] או [הוסר] תודה");
  assert.equal(normQuery("איך מורידים  PDF?!"), "איך מורידים PDF");
  assert.equal(normQuery("a@b.com"), "");
  assert.equal(normQuery("x"), "");
  assert.ok(validKey("library/id") && !validKey("Bad Key") && !validKey("a".repeat(61)));
});

test("API: משוב אנונימי, שאלות בלי תשובה, ומצב משתמש", async () => {
  const env = await startEnv();
  try {
    const { call, adminTok, reg } = env;
    assert.equal((await call("POST", "/api/learn96/helpful", null, { key: "library", helpful: false, note: "לא הבנתי, פנו אלי a@b.co" })).status, 201);
    for (let i = 0; i < 3; i++) await call("POST", "/api/learn96/helpful", null, { key: "library", helpful: i === 0 });
    assert.equal((await call("POST", "/api/learn96/helpful", null, { key: "Bad Key", helpful: true })).status, 400);
    assert.equal((await call("POST", "/api/learn96/helpful", null, { helpful: true })).status, 400);
    for (let i = 0; i < 3; i++) await call("POST", "/api/learn96/unanswered", null, { q: "איך מדפיסים כרזה" });
    assert.equal((await call("POST", "/api/learn96/unanswered", null, { q: "a@b.com" })).body.recorded, false);

    const u = await reg("סיור");
    assert.equal((await call("GET", "/api/learn96/state")).status, 401);
    assert.deepEqual((await call("GET", "/api/learn96/state", u.token)).body, {});
    assert.equal((await call("PUT", "/api/learn96/state", u.token, { key: "tour", value: "done" })).body.tour, "done");
    assert.equal((await call("PUT", "/api/learn96/state", u.token, { key: "tour", value: "hack" })).status, 400);
    assert.equal((await call("PUT", "/api/learn96/state", u.token, { key: "evil", value: "1" })).status, 400);
    assert.equal((await call("PUT", "/api/learn96/state", u.token, { key: "whatsnew", value: "12" })).body.whatsnew, "12");
    const other = await reg("אחר");
    assert.deepEqual((await call("GET", "/api/learn96/state", other.token)).body, {}, "המצב פרטי לכל משתמש");

    assert.equal((await call("GET", "/api/admin/learn96")).status, 401);
    assert.ok([401, 403].includes((await call("GET", "/api/admin/learn96", u.token)).status));
    const a = (await call("GET", "/api/admin/learn96", adminTok)).body;
    const lib = a.helpful.find((x) => x.key === "library");
    assert.equal(lib.n, 4);
    assert.equal(lib.yes, 1);
    assert.ok(lib.notes.every((n) => !n.includes("a@b.co")), "המייל הוסר מההערה");
    assert.equal(a.unanswered[0].q, "איך מדפיסים כרזה");
    assert.equal(a.unanswered[0].n, 3);
  } finally {
    env.close();
  }
});

test("מסד: ההערה והשאילתות לא כוללות מזהים, וגלישה בגודל נחתכת", async () => {
  const env = await startEnv();
  try {
    for (let i = 0; i < 520; i++) env.db.prepare("INSERT OR IGNORE INTO learn96_unanswered (q, n, first_at, last_at) VALUES (?,1,'2026-01-01','2026-01-01')").run("שאלה " + i);
    await env.call("POST", "/api/learn96/unanswered", null, { q: "שאלה חדשה לגמרי" });
    assert.ok(env.db.prepare("SELECT COUNT(*) AS c FROM learn96_unanswered").get().c <= 500);
  } finally {
    env.close();
  }
});
