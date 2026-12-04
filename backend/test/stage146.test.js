// שלב 146: ביצועים, מדידה ותיקון. הנתיבים והעמודים שנוספו בשלבים 135 עד 145 נמדדו על הספרייה המלאה עם נתונים מוגדלים (docs/PERF-146.md),
// ובדיקות אלה שומרות על התיקונים ועל התקציבים: חתימות הפעולות הדומות נשמרות במטמון ומתבטלות בשינוי, אינדקס לחיפוש לפי שם,
// מספר שאילתות לבקשה (חשד ל-N+1), זמני תגובה על מאגר מוגדל, טעינה אחת משותפת לעמודי הנושאים, ובקשות GET כפולות בלקוח.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, before, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { startEnv } = await import("./helpers/cal76-env.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { instrumentDb } = await import("../src/perf88.js");
const { PERF_INDEXES } = await import("../src/perf88-core.js");
const { similarActivities, sig, jaccard } = await import("../src/care.js");
const { getActivity, rowToActivity } = await import("../src/activities.js");
const { grow } = await import("../scripts/bench-data.mjs");

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const enc = encodeURIComponent;

const env = await startEnv();
ensureLibrary(env.db);
grow(env.db, 0.1); // כ-380 פעולות, 600 דירוגים, 400 הפעלות, 60 משתמשים
const perf = instrumentDb(env.db);
after(() => env.close());

const ids = env.db.prepare("SELECT id FROM activities WHERE is_seed = 1 AND status = 'PUBLISHED' ORDER BY id").all().map((r) => r.id);
const libId = ids[20];

/** כמה הצהרות מסד רצו בבקשה אחת, וכמה זמן היא נמשכה. */
async function measure(path, tok = env.adminTok) {
  perf.reset();
  const t = performance.now();
  const r = await env.call("GET", path, tok);
  return { status: r.status, statements: perf.count(), ms: performance.now() - t, body: r.body };
}
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(0.95 * xs.length))];

describe("146א. פעולות דומות: חתימות במטמון", () => {
  /** החישוב לפני שלב 146: טעינת כל הטבלה ובניית חתימה לכל שורה, בכל בקשה. */
  const reference = (db, a, n = 5) => {
    const mine = sig(a);
    const out = [];
    for (const r of db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED' AND id != ?").all(a.id)) {
      const b = rowToActivity(r);
      const score = jaccard(mine, sig(b));
      if (score >= 0.08) out.push({ id: b.id, title: b.title, ageGroup: b.ageGroup, durationMin: b.durationMin, leadingValue: b.leadingValue, score: Math.round(score * 100) / 100, nearDuplicate: score >= 0.6 });
    }
    return out.sort((p, q) => q.score - p.score || p.id - q.id).slice(0, n);
  };

  it("אותן תוצאות בדיוק כמו החישוב הישן, לדגימה של פעולות מכל חלקי הספרייה", () => {
    const sample = ids.filter((_, i) => i % 12 === 0);
    assert.ok(sample.length >= 15, `דגימה של ${sample.length} פעולות`);
    for (const id of sample) {
      const a = getActivity(env.db, id);
      assert.deepEqual(similarActivities(env.db, a), reference(env.db, a), `פעולה ${id}`);
    }
  });

  it("הקריאה השנייה לא נוגעת במסד בכלל", () => {
    const a = getActivity(env.db, libId);
    similarActivities(env.db, a);
    perf.reset();
    similarActivities(env.db, a);
    assert.equal(perf.count(), 0, "החתימות נשמרות עד שהטבלה משתנה");
    const b = getActivity(env.db, ids[40]);
    perf.reset();
    similarActivities(env.db, b);
    assert.equal(perf.count(), 0, "גם לפעולה אחרת, כי החתימות הן של כל המאגר");
  });

  it("פעולה חדשה מופיעה מיד, ופעולה שהועברה לארכיון נעלמת", () => {
    const a = getActivity(env.db, libId);
    // 50 במקום 5: בנתונים המוגדלים יש כבר העתקים זהים (אותה חתימה), והעתק חדש מתיישב ביניהם לפי המזהה
    const before = similarActivities(env.db, a, 50);
    const cols = env.db.prepare("PRAGMA table_info(activities)").all().map((c) => c.name).filter((c) => c !== "id");
    const copy = Number(env.db.prepare(`INSERT INTO activities (${cols.join(", ")}) SELECT ${cols.join(", ")} FROM activities WHERE id = ?`).run(libId).lastInsertRowid);
    assert.ok(!before.some((x) => x.id === copy));
    const hit = similarActivities(env.db, a, 50).find((x) => x.id === copy);
    assert.ok(hit, "ההעתק החדש מופיע מיד, בלי לחכות לתפוגה");
    assert.equal(hit.nearDuplicate, true);
    assert.equal(hit.score, 1);
    env.db.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(copy);
    assert.ok(!similarActivities(env.db, a, 50).some((x) => x.id === copy), "פעולה בארכיון לא מוצעת");
    env.db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = ?").run(copy);
    assert.ok(similarActivities(env.db, a, 50).some((x) => x.id === copy), "וכשחוזרת לפרסום היא חוזרת");
    env.db.prepare("DELETE FROM activities WHERE id = ?").run(copy);
    assert.ok(!similarActivities(env.db, a, 50).some((x) => x.id === copy), "ופעולה שנמחקה לא מופיעה");
  });

  it("פעולה לא מציעה את עצמה, והתשובה בנתיב זהה לחישוב", async () => {
    const r = await env.call("GET", `/api/activities/${libId}/similar`, env.adminTok);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body) && r.body.length <= 5);
    assert.ok(!r.body.some((x) => x.id === libId));
    assert.deepEqual(r.body, reference(env.db, getActivity(env.db, libId)));
  });
});

describe("146ב. אינדקס לחיפוש פעולה לפי שם", () => {
  const KITS_SQL = "SELECT id, title, kind, age_group, duration_min, leading_value FROM activities WHERE title = ? AND is_seed = 1 AND status = 'PUBLISHED' ORDER BY id LIMIT 1";
  const plan = (sql, ...a) => env.db.prepare("EXPLAIN QUERY PLAN " + sql).all(...a).map((r) => r.detail).join(" | ");

  it("האינדקס ברשימת האינדקסים של שלב 88 ונוצר במסד", () => {
    const sql = PERF_INDEXES.find((s) => s.includes("idx_activities_title"));
    assert.ok(sql, "idx_activities_title ב-PERF_INDEXES");
    assert.ok(env.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_activities_title'").get());
  });

  it("שאילתת הערכות ובדיקת הספרייה בעלייה משתמשות באינדקס ולא סורקות את הטבלה", () => {
    assert.match(plan(KITS_SQL, "x"), /idx_activities_title/);
    assert.match(plan("SELECT 1 FROM activities WHERE title = ? AND is_seed = 1", "x"), /idx_activities_title/);
    assert.doesNotMatch(plan(KITS_SQL, "x"), /SCAN activities(?! USING)/);
  });

  it("הרצה חוזרת של ensureLibrary לא מוסיפה כלום", () => {
    assert.equal(ensureLibrary(env.db), 0);
  });
});

describe("146ג. מספר שאילתות לבקשה (חשד ל-N+1)", () => {
  // התקציבים הם מה שנמדד (docs/PERF-146.md) ועוד מרווח של כמה הצהרות, כדי שתוספת לגיטימית לא תכשיל. הם עדיין נמוכים מספיק כדי לתפוס שאילתה לכל שורה:
  // ברשימה של 12 פעולות היא הייתה מוסיפה 12 הצהרות ומעלה. "ערכות" (68 הצהרות, אחת לכל פעולה בכל ערכה) הוא N+1 מוכר: אינדקס השם מוזיל כל אחת, והתקציב מונע החמרה.
  const BUDGETS = [
    ["ספרייה: עמוד", "/api/activities?page=2&pageSize=12", 13],
    ["ספרייה: חיפוש", `/api/activities?q=${enc("משחקי אחריות")}&page=1`, 13],
    ["ספרייה: מיון נבדקו בשטח", "/api/activities?sort=field&page=1", 14],
    ["ספרייה: סינון משך וציוד קל", "/api/activities?maxDuration=30&lightGear=1&page=1", 12],
    ["פעולה: פתיחה", `/api/activities/${libId}`, 11],
    ["פעולה: דירוגים", `/api/activities/${libId}/ratings`, 10],
    ["פעולה: דומות", `/api/activities/${ids[25]}/similar`, 8],
    ["ערכות", "/api/kits", 80],
    ["התראות", "/api/me/notifications", 9],
    ["תזכורות", "/api/me/reminders", 10],
    ["יומן החודש", "/api/me/calendar?from=2026-12-01&to=2026-12-31", 15],
    ["אדמין: בריאות התוכן", "/api/admin/content-health", 15],
    ["אדמין: פיילוט (4 לכל אחד מ-60 המשתמשים האחרונים, חסום)", "/api/admin/pilot", 270],
  ];
  for (const [name, path, max] of BUDGETS) {
    it(`${name}: עד ${max} הצהרות`, async () => {
      const r = await measure(path);
      assert.equal(r.status, 200, path);
      assert.ok(r.statements <= max, `${name}: ${r.statements} הצהרות, התקציב ${max}`);
    });
  }

  it("רשימה ארוכה לא מוסיפה שאילתות: עמוד של 6 ועמוד של 50 באותו מספר", async () => {
    await measure("/api/activities?page=1&pageSize=6"); // חימום
    const small = await measure("/api/activities?page=3&pageSize=6");
    const big = await measure("/api/activities?page=2&pageSize=50");
    assert.equal(small.body.items.length, 6);
    assert.equal(big.body.items.length, 50);
    assert.equal(big.statements, small.statements, "אותו מספר שאילתות בלי קשר למספר השורות");
  });
});

describe("146ד. זמני תגובה על מאגר מוגדל", () => {
  // תקרות של פי 10 ויותר ממה שנמדד, כדי לא להיכשל על מכונה איטית. הן תופסות נסיגה של סדר גודל (מטמון שנשבר, שאילתה לכל שורה, חישוב כבד בכל בקשה)
  const warm = async (path, n = 20) => {
    await measure(path);
    const ms = [];
    for (let i = 0; i < n; i++) ms.push((await measure(path)).ms);
    return p95(ms);
  };

  it("נתיבים חמים: p95 מתחת ל-60 מילישניות", async () => {
    const over = [];
    for (const path of [`/api/activities?page=1&pageSize=12`, `/api/activities?q=${enc("מדורה")}&page=1`, `/api/activities/${libId}`, `/api/activities/${libId}/similar`, "/api/meta", "/api/kinds", "/api/me/notifications", "/api/activities?sort=field&page=1"]) {
      const v = await warm(path);
      if (v > 60) over.push(`${path}: ${v.toFixed(1)}ms`);
    }
    assert.deepEqual(over, []);
  });

  it("חיפושים שונים שלא נראו קודם: כל אחד מתחת ל-250 מילישניות (אחרי בניית האינדקס)", async () => {
    await measure(`/api/activities?q=${enc("חימום")}`); // בונה את אינדקס החיפוש
    const ms = [];
    for (const w of ["אחריות", "הכרות", "כיתה ז", "פעולה על שיתוף פעולה לכיתה ח", "ניווט", "גשם", "ערבי שבט", "קבוצה", "סיכום", "מדורת שבט"]) ms.push((await measure(`/api/activities?q=${enc(w)}&page=1`)).ms);
    assert.ok(Math.max(...ms) < 250, `החיפוש האיטי ביותר ${Math.max(...ms).toFixed(0)}ms`);
  });

  it("בניית אינדקס החיפוש אחרי שינוי: מתחת לשנייה", async () => {
    env.db.prepare("UPDATE activities SET updated_at = updated_at WHERE id = ?").run(libId); // מבטל את האינדקס
    const t = await measure(`/api/activities?q=${enc("טבעת")}&page=1`);
    assert.equal(t.status, 200);
    assert.ok(t.ms < 1000, `${t.ms.toFixed(0)}ms`);
  });

  it("לוח בריאות התוכן: קרה מתחת ל-3 שניות, וחם מתחת ל-60 מילישניות", async () => {
    env.db.prepare("UPDATE activities SET updated_at = updated_at WHERE id = ?").run(libId); // מבטל את המטמון
    const cold = await measure("/api/admin/content-health");
    assert.equal(cold.status, 200);
    assert.ok(cold.ms < 3000, `${cold.ms.toFixed(0)}ms`);
    const hot = await warm("/api/admin/content-health", 10);
    assert.ok(hot < 60, `${hot.toFixed(1)}ms`);
  });
});

describe("146ה. עמודי הנושאים: טעינה אחת משותפת", () => {
  const topics = read("frontend/src/lib/topics95.ts");

  it("קריאות שמגיעות יחד חולקות הבטחה אחת, ומנקים אותה בסיום", () => {
    assert.match(topics, /let inflight: Promise<Activity\[\]> \| null = null/);
    assert.match(topics, /inflight \?\?= fetchPublished\(\)/);
    assert.match(topics, /\.finally\(\(\) => \{\s*inflight = null;/);
  });

  it("המטמון נבדק לפני הטעינה, ורשימה ריקה או חלקית לא נשמרת", () => {
    assert.match(topics, /if \(cache && Date\.now\(\) - cache\.at < 10 \* 60_000\) return Promise\.resolve\(cache\.items\)/);
    assert.match(topics, /if \(items\.length && complete\) cache = /);
    assert.match(topics, /complete: rest\.every\(\(r\) => r\.data\)/);
  });

  it("מגבלת הפעולות עלתה מ-300 ל-1,000, ושאר העמודים נטענים במקביל", () => {
    assert.match(topics, /const MAX_PAGES = 20/);
    assert.match(topics, /const PAGE_SIZE = 50/);
    assert.doesNotMatch(topics, /page <= 6/);
    assert.match(topics, /Promise\.all\(Array\.from\(\{ length: Math\.max\(0, pages - 1\) \}/);
  });

  it("עמוד הנושאים מבקש את הרשימה לכל נושא, ולכן הטעינה חייבת להיות משותפת", () => {
    const page = read("frontend/src/app/(site)/topics/page.tsx");
    assert.match(page, /Promise\.all\(THEMES\.map/);
    assert.match(page, /topicItems\(t\)/);
  });
});

describe("146ו. קריאות GET כפולות בלקוח", () => {
  const apiSrc = read("frontend/src/lib/api.ts");

  it("המבנה: api משתף בקשות זהות, ו-send שולח", () => {
    assert.match(apiSrc, /export function api<T>\(path: string, opts: Options = \{\}, retried = false\): Promise<T>/);
    assert.match(apiSrc, /async function send<T>\(/);
    assert.match(apiSrc, /const STATIC_TTL_MS: Record<string, number> = \{ "\/api\/meta": 30_000, "\/api\/kinds": 60_000 \}/);
    assert.equal((apiSrc.match(/return send<T>\(path, opts, true\)/g) ?? []).length, 2, "שני הניסיונות החוזרים עוברים ל-send ולא חוזרים דרך השיתוף");
    assert.doesNotMatch(apiSrc, /return api<T>\(path, opts, true\)/);
  });

  it("לא משתפים כשיש signal, cache או כותרות, ולא בכתיבה", () => {
    assert.match(apiSrc, /const shareable = \(opts\.method \?\? "GET"\) === "GET" && !opts\.signal && !opts\.cache && !opts\.headers && !retried/);
  });

  // התנהגות אמיתית: מקמפלים את api.ts (בלי תלויות) ומריצים אותו מול fetch מזויף
  let ts = null;
  try {
    ts = createRequire(new URL("frontend/package.json", root))("typescript");
  } catch {
    /* אין TypeScript מותקן בסביבה הזו: נשארות הבדיקות הסטטיות */
  }
  const skip = ts ? false : "TypeScript לא מותקן";
  let mod;
  let calls;
  let reply;
  let file;
  let instance = 0;
  before(async () => {
    if (!ts) return;
    const out = ts.transpileModule(apiSrc, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    file = join(mkdtempSync(join(tmpdir(), "api146-")), "api.mjs");
    writeFileSync(file, out);
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", auth: init?.headers?.Authorization });
      await new Promise((r) => setTimeout(r, 15));
      return reply(String(url));
    };
  });
  const ok = (value) => ({ ok: true, status: 200, headers: new Headers(), json: async () => value });
  const bad = (status) => ({ ok: false, status, headers: new Headers(), json: async () => ({ error: { code: "X", message: "נכשל" } }) });
  // כל בדיקה מקבלת עותק חדש של המודול (עם מפות ההבטחות והמטמון שלו ריקות), כדי שמה שנשמר בבדיקה אחת לא ישפיע על האחרת
  const fresh = async () => {
    calls = [];
    reply = (u) => ok({ url: u, list: [1, 2, 3], nested: { a: 1 } });
    mod = await import(`${pathToFileURL(file).href}?v=${++instance}`);
  };

  it("שתי בקשות זהות במקביל: שליחה אחת, וכל אחת מקבלת עותק משלה", { skip }, async () => {
    await fresh();
    const [a, b] = await Promise.all([mod.api("/api/me/notifications", { token: "t1" }), mod.api("/api/me/notifications", { token: "t1" })]);
    assert.equal(calls.length, 1);
    assert.deepEqual(a, b);
    assert.notEqual(a, b, "לא אותו אובייקט");
    a.list.push(99);
    assert.deepEqual(b.list, [1, 2, 3], "שינוי אצל אחד לא מגיע לאחר");
  });

  it("אחרי שהבקשה הסתיימה, בקשה חדשה נשלחת שוב (חוץ מקבועי האתר)", { skip }, async () => {
    await fresh();
    await mod.api("/api/me/notifications", { token: "t1" });
    await mod.api("/api/me/notifications", { token: "t1" });
    assert.equal(calls.length, 2, "התראות משתנות: אין שימוש בעותק ישן");
  });

  it("אסימון אחר או נתיב אחר או פרמטר אחר הם בקשות נפרדות", { skip }, async () => {
    await fresh();
    await Promise.all([mod.api("/api/x", { token: "t1" }), mod.api("/api/x", { token: "t2" }), mod.api("/api/y", { token: "t1" }), mod.api("/api/x?a=1", { token: "t1" }), mod.api("/api/x", { token: null })]);
    assert.equal(calls.length, 5);
  });

  it("signal, cache וכותרות מיוחדות לא משותפים", { skip }, async () => {
    await fresh();
    const ac = new AbortController();
    await Promise.all([mod.api("/api/z"), mod.api("/api/z", { signal: ac.signal }), mod.api("/api/z", { cache: "no-store" }), mod.api("/api/z", { headers: { "X-Player": "p" } })]);
    assert.equal(calls.length, 4);
  });

  it("כתיבה לא משותפת אף פעם", { skip }, async () => {
    await fresh();
    await Promise.all([mod.api("/api/w", { method: "POST", body: { a: 1 } }), mod.api("/api/w", { method: "POST", body: { a: 1 } })]);
    assert.equal(calls.length, 2);
  });

  it("קבועי האתר (meta, kinds) נשמרים כמה שניות, גם בין בקשות עוקבות", { skip }, async () => {
    await fresh();
    const a = await mod.api("/api/meta");
    const b = await mod.api("/api/meta");
    const c = await mod.api("/api/kinds");
    const d = await mod.api("/api/kinds");
    assert.equal(calls.length, 2, "אחת ל-meta ואחת ל-kinds");
    assert.deepEqual(a, b);
    assert.notEqual(a, b);
    a.list.push(1);
    assert.deepEqual((await mod.api("/api/meta")).list, [1, 2, 3], "העותק השמור לא הושפע משינוי אצל הקורא");
    assert.deepEqual(c, d);
    await mod.api("/api/meta?x=1");
    assert.equal(calls.length, 3, "נתיב עם פרמטרים הוא בקשה אחרת ולא נשמר");
    await mod.api("/api/meta", { cache: "no-store" });
    assert.equal(calls.length, 4, "מי שמבקש נתון טרי מקבל אותו");
  });

  it("שגיאה משותפת לכולם, ואחריה בקשה חדשה נשלחת", { skip }, async () => {
    await fresh();
    reply = () => bad(500);
    const rs = await Promise.allSettled([mod.api("/api/e", { token: "t" }), mod.api("/api/e", { token: "t" })]);
    assert.equal(calls.length, 1);
    assert.deepEqual(rs.map((r) => r.status), ["rejected", "rejected"]);
    assert.equal(rs[0].reason.status, 500);
    assert.equal(rs[1].reason.status, 500);
    reply = () => ok({ fine: true });
    assert.deepEqual(await mod.api("/api/e", { token: "t" }), { fine: true });
    assert.equal(calls.length, 2, "כישלון לא נשמר");
  });

  it("שגיאה בקבועי האתר לא נשמרת", { skip }, async () => {
    await fresh();
    reply = () => bad(503);
    await assert.rejects(mod.api("/api/kinds"));
    reply = () => ok({ kinds: [] });
    assert.deepEqual(await mod.api("/api/kinds"), { kinds: [] });
    assert.equal(calls.length, 2);
  });

  it("מי ששאל את אותו דבר בנפרד (בריאות, קבועי האתר לפוסטרים ולערכת הצבעים) עובר דרך api", () => {
    const wake = read("frontend/src/components/p89/ServerWake.tsx");
    assert.match(wake, /import \{ api \} from "@\/lib\/api"/);
    assert.match(wake, /api\("\/api\/health"\)/);
    assert.doesNotMatch(wake, /\bfetch\(/, "בדיקת הבריאות לא נשלחת בנפרד מפס המצב");
    assert.match(read("frontend/src/components/p89/StatusBanners.tsx"), /api<[^>]*>\("\/api\/health"\)/);
    for (const f of ["frontend/src/lib/lux/poster.ts", "frontend/src/lib/lux/tribe.ts"]) {
      const src = read(f);
      assert.match(src, /api<\{ logoVersion\?: string \| number \| null \}>\("\/api\/meta"\)/, f);
      assert.doesNotMatch(src, /fetch\("\/api\/meta"\)/, `${f}: בלי fetch ישיר ל-meta`);
    }
    // tribe.ts נטען גם ב-Node (stage87), ולכן הייבוא שלו דינמי ולא בראש הקובץ
    assert.doesNotMatch(read("frontend/src/lib/lux/tribe.ts"), /^import /m);
    assert.match(read("frontend/src/lib/lux/tribe.ts"), /await import\("\.\.\/api"\)/);
  });
});

describe("146ז. כלי המדידה והתקציבים", () => {
  const weight = read("tools/load/weight.mjs");

  it("כלי המשקל סופר קריאות API וחוזרות, ויש לו מצב מחובר", () => {
    assert.match(weight, /API_BUDGET/);
    assert.match(weight, /WEIGHT_LOGIN/);
    assert.match(weight, /WEIGHT_PAGES/);
    assert.match(weight, /apiRepeats/);
    assert.match(weight, /"\/admin": 60/);
  });

  it("כלי הפרופיל וכלי הנתונים המוגדלים קיימים, ו-bench משתמש בנתונים המשותפים", () => {
    assert.match(read("backend/scripts/profile146.mjs"), /instrumentDb/);
    assert.match(read("backend/scripts/profile146.mjs"), /ensureLibrary/);
    assert.match(read("backend/scripts/bench-data.mjs"), /export function grow/);
    assert.match(read("backend/scripts/bench.mjs"), /import \{ grow \} from "\.\/bench-data\.mjs"/);
    assert.match(read("backend/scripts/bench.mjs"), /ensureLibrary\(db\)/);
  });

  it("הדוח מתעד לפני ואחרי, ומה לא נמדד", () => {
    const doc = read("docs/PERF-146.md");
    for (const must of ["לפני", "אחרי", "נושאים", "פעולות דומות", "מה לא נמדד", "profile146", "weight.mjs"]) assert.ok(doc.includes(must), `חסר בדוח: ${must}`);
  });
});
