// שלב 144: בריאות התוכן. לוח לאדמין שמפעיל על כל המאגר את ציון האיכות, הפרטיות, הכפילויות, החגים ומפת הכיסוי של סוג x שכבה.
// בודקים כל חלק לבד על המאגר האמיתי ועל פעולות שנבנו בדיוק לבדיקה, את הנתיב (הרשאות, זיכרון, ביטול אחרי שינוי) ואת החיבור למסך האדמין.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { rowToActivity } = await import("../src/activities.js");
const H = await import("../src/content-health.js");
const { coverage, gradeOf, GRADES } = await import("../src/content-coverage.js");
const tools = await import("../../tools/audit/coverage.mjs");
const { qualityReport, QUALITY_WEIGHTS } = await import("../src/lab74.js");
const { memoStats } = await import("../src/perf88-core.js");
const { KIND_IDS } = await import("../src/kinds.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const NOW = new Date("2026-12-04T10:00:00Z");

const db = openDb(":memory:");
ensureLibrary(db);
const LIB = db.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED' ORDER BY id").all().map(rowToActivity);
let nextId = 90000;
/** עותק של פעולה עם מזהה חדש ושינויים. */
const clone = (a, patch = {}) => ({ ...structuredClone(a), id: nextId++, ...patch });

describe("144א. מפת הכיסוי עברה לשרת והסריקה הישנה ממשיכה לעבוד", () => {
  it("החישוב בשרת והחישוב בכלי הסריקה זהים על אותה רשימה", () => {
    assert.deepEqual(coverage(LIB), tools.coverage(LIB));
    assert.deepEqual(tools.GRADES, GRADES);
    assert.equal(tools.gradeOf, gradeOf);
    assert.equal(tools.coverage().total, tools.ALL.length, "בלי רשימה הכלי סורק את כל המאגר המוכן");
  });

  it("הכיתה נקראת מתוך שכבת הגיל, וריק כשאין", () => {
    assert.equal(gradeOf({ ageGroup: "כיתה ז' - מעורב" }), "ז'");
    assert.equal(gradeOf({ ageGroup: "כיתה יב' - בנות" }), "יב'");
    assert.equal(gradeOf({ ageGroup: "כללי" }), "");
  });

  it("הפונקציה מחזירה סוג x שכבה לכל הסוגים והשכבות, גם כשהרשימה ריקה", () => {
    const c = coverage([]);
    assert.equal(c.total, 0);
    assert.deepEqual(Object.keys(c.grid), KIND_IDS);
    for (const k of KIND_IDS) assert.deepEqual(Object.keys(c.grid[k]), GRADES);
    assert.ok(Object.values(c.grid).every((row) => Object.values(row).every((n) => n === 0)));
  });
});

describe("144ב. ציון האיכות של כל המאגר", () => {
  const q = H.qualitySummary(LIB);

  it("ממוצע וחציון בין 0 ל-100, והתפלגות הדירוגים מסתכמת לכל הפעולות", () => {
    assert.ok(q.average >= 0 && q.average <= 100);
    assert.ok(q.median >= 0 && q.median <= 100);
    assert.equal(q.grades.reduce((s, g) => s + g.count, 0), LIB.length);
    assert.deepEqual(q.grades.map((g) => g.label), ["מצוינת", "טובה", "בסדר, כדאי לשפר", "דורשת עבודה"]);
  });

  it("הממוצע והחציון הם בדיוק מה שיוצא מהציונים של כל פעולה", () => {
    const scores = LIB.map((a) => qualityReport(a).overall).sort((x, y) => x - y);
    assert.equal(q.average, Math.round(scores.reduce((s, x) => s + x, 0) / scores.length));
    const n = scores.length;
    assert.equal(q.median, n % 2 ? scores[(n - 1) / 2] : Math.round((scores[n / 2 - 1] + scores[n / 2]) / 2));
  });

  it("שישה תחומים עם המשקלים של מחשבון האיכות, וממוצע שלם לכל תחום", () => {
    assert.deepEqual(q.dimensions.map((d) => d.key), Object.keys(QUALITY_WEIGHTS));
    assert.equal(q.dimensions.reduce((s, d) => s + d.weight, 0), 100);
    for (const d of q.dimensions) {
      assert.ok(Number.isInteger(d.average) && d.average >= 0 && d.average <= 100, d.key);
      assert.ok(d.low >= 0 && d.low <= LIB.length, d.key);
      assert.ok(d.label.length > 1);
    }
  });

  it("התחום החלש ביותר (focus) הוא התחום עם הממוצע הנמוך", () => {
    const min = Math.min(...q.dimensions.map((d) => d.average));
    assert.equal(q.focus.average, min);
    assert.equal(q.dimensions.find((d) => d.key === q.focus.key).average, min);
  });

  it("הפעולות החלשות: עד עשר, מהציון הנמוך לגבוה, עם הסיבה הראשונה", () => {
    assert.ok(q.weakest.length > 0 && q.weakest.length <= H.WEAK_LIMIT);
    const o = q.weakest.map((w) => w.overall);
    assert.deepEqual([...o].sort((x, y) => x - y), o);
    const first = q.weakest[0];
    const a = LIB.find((x) => x.id === first.id);
    assert.equal(first.overall, qualityReport(a).overall);
    assert.equal(first.title, a.title);
    assert.ok(first.tip && first.tip.text.length > 5 && first.tip.label.length > 1);
    // כל פעולה אחרת במאגר לא חלשה מהחלשה ביותר
    assert.ok(LIB.every((x) => qualityReport(x).overall >= first.overall));
  });

  it("לכל תחום רשימה משלו: עד שמונה פעולות, מהחלשה, רק כאלה שיש מה להגיד עליהן", () => {
    for (const d of q.dimensions) {
      const list = q.weakestBy[d.key];
      assert.ok(Array.isArray(list) && list.length <= H.WEAK_BY_DIMENSION, d.key);
      const s = list.map((x) => x.score);
      assert.deepEqual([...s].sort((x, y) => x - y), s, d.key);
      assert.ok(list.every((x) => x.score < H.GOOD_DIMENSION && x.tip.length > 3), d.key);
    }
    const safety = q.weakestBy.safety[0];
    const dim = qualityReport(LIB.find((x) => x.id === safety.id)).dimensions.find((x) => x.key === "safety");
    assert.equal(safety.score, dim.score);
    assert.equal(safety.tip, dim.tip);
  });

  it("מאגר ריק: אין ממוצע, אין פעולות חלשות ואין תחום חלש", () => {
    const e = H.qualitySummary([]);
    assert.equal(e.average, null);
    assert.equal(e.median, null);
    assert.equal(e.focus, null);
    assert.deepEqual(e.weakest, []);
    assert.ok(e.grades.every((g) => g.count === 0));
    assert.ok(e.dimensions.every((d) => d.average === null && d.low === 0));
    assert.ok(Object.values(e.weakestBy).every((l) => l.length === 0));
  });

  it("מגבלת הפעולות החלשות נקראת מהפרמטר", () => {
    assert.equal(H.qualitySummary(LIB, { weakLimit: 3 }).weakest.length, 3);
  });
});

describe("144ג. מפת חללים: סוג x שכבה", () => {
  const c = H.coverageSummary(LIB);

  it("הטבלה זהה לחישוב הכיסוי, וסך הסוגים והשכבות מסתכם לכל הפעולות", () => {
    assert.deepEqual(c.grid, coverage(LIB).grid);
    assert.deepEqual(c.grades, GRADES);
    assert.deepEqual(c.kinds.map((k) => k.id), KIND_IDS);
    assert.equal(Object.values(c.perKind).reduce((s, x) => s + x, 0) + c.unplaced, LIB.length);
    assert.equal(Object.values(c.perGrade).reduce((s, x) => s + x, 0), LIB.length);
    assert.ok(c.kinds.every((k) => k.label.startsWith("פעולת")));
  });

  it("רשימת התאים הדלילים היא בדיוק התאים עם עד פעולה אחת, מהריקים והחלשים", () => {
    let expected = 0;
    for (const k of KIND_IDS) for (const g of GRADES) if (c.grid[k][g] <= H.THIN_MAX) expected++;
    assert.equal(c.thin.length, expected);
    assert.ok(c.thin.every((t) => t.count <= H.THIN_MAX && t.count === c.grid[t.kind][t.grade] && t.kindLabel.length > 3));
    const counts = c.thin.map((t) => t.count);
    assert.deepEqual([...counts].sort((x, y) => x - y), counts);
    assert.equal(c.empty, c.thin.filter((t) => t.count === 0).length);
  });

  it("מאגר ריק: כל התאים ריקים", () => {
    const e = H.coverageSummary([]);
    assert.equal(e.thin.length, KIND_IDS.length * GRADES.length);
    assert.equal(e.empty, e.thin.length);
    assert.equal(e.unplaced, 0);
  });

  it("פעולה בלי סוג או בלי שכבה מוכרת לא נכנסת לטבלה ונספרת בנפרד", () => {
    const x = H.coverageSummary([...LIB, clone(LIB[0], { kind: null }), clone(LIB[1], { ageGroup: "כללי" })]);
    assert.equal(x.unplaced, 2);
    assert.deepEqual(x.grid, c.grid);
    assert.equal(Object.values(x.perGrade).reduce((s, n) => s + n, 0), LIB.length + 1, "פעולה בלי סוג עדיין נספרת בשכבה שלה");
  });

  it("מוסיפים פעולות לתא דליל והוא יוצא מהרשימה", () => {
    const cell = c.thin[0];
    const base = LIB.find((a) => a.kind === cell.kind) ?? LIB[0];
    const added = [clone(base, { kind: cell.kind, ageGroup: `כיתה ${cell.grade} - מעורב` }), clone(base, { kind: cell.kind, ageGroup: `כיתה ${cell.grade} - מעורב` })];
    const after = H.coverageSummary([...LIB, ...added]);
    assert.equal(after.grid[cell.kind][cell.grade], cell.count + 2);
    assert.ok(!after.thin.some((t) => t.kind === cell.kind && t.grade === cell.grade));
    assert.equal(after.thin.length, c.thin.length - 1);
  });
});

describe("144ד. כפילויות ופרטיות", () => {
  it("במאגר המוכן אין זוגות דומים מדי", () => {
    const d = H.duplicatePairs(LIB);
    assert.equal(d.scanned, LIB.length);
    assert.equal(d.of, LIB.length);
    assert.ok(d.pairs.every((p) => p.sameTitle || p.similarity >= H.DUPLICATE_MIN));
    assert.equal(d.total, 0);
  });

  it("אותו שם נתפס כפילות ועולה ראשון, גם כשהתוכן שונה", () => {
    const twin = clone(LIB[5], { stages: LIB[5].stages.map((s) => ({ ...s, content: "טקסט אחר לגמרי שאין בו שום דבר משותף" })), tags: [] });
    const d = H.duplicatePairs([...LIB, twin]);
    assert.ok(d.total >= 1);
    assert.equal(d.pairs[0].sameTitle, true);
    assert.deepEqual([d.pairs[0].a.id, d.pairs[0].b.id].sort((x, y) => x - y), [LIB[5].id, twin.id].sort((x, y) => x - y));
  });

  it("פעולה שרק שמה שונה אך כל השאר זהה נתפסת כקרובה מאוד", () => {
    const near = clone(LIB[20], { title: LIB[20].title + " ב" });
    const d = H.duplicatePairs([...LIB, near]);
    const p = d.pairs.find((x) => [x.a.id, x.b.id].includes(near.id));
    assert.ok(p, "נמצא הזוג");
    assert.ok(p.similarity >= H.DUPLICATE_MIN);
  });

  it("מספר הזוגות המוצגים וגודל הסריקה נשלטים", () => {
    const many = [...LIB.slice(0, 6), ...LIB.slice(0, 6).map((a) => clone(a))];
    const d = H.duplicatePairs(many, { limit: 2 });
    assert.equal(d.pairs.length, 2);
    assert.ok(d.total >= 6);
    assert.equal(H.duplicatePairs(LIB, { scanMax: 5 }).scanned, 5);
  });

  it("במאגר המוכן אין פרטים אישיים, ופעולה עם טלפון ומייל מסומנת", () => {
    assert.equal(H.privacyFlags(LIB).flagged, 0);
    const dirty = clone(LIB[7], { stages: LIB[7].stages.map((s, i) => (i === 0 ? { ...s, content: s.content + " לשאלות להתקשר 050-1234567 או dani.levi@example.com" } : s)) });
    const p = H.privacyFlags([...LIB, dirty]);
    assert.equal(p.flagged, 1);
    assert.equal(p.items[0].id, dirty.id);
    assert.ok(p.items[0].count >= 2 && p.items[0].high >= 2);
  });
});

describe("144ה. שימוש, תור וחגים", () => {
  const d2 = openDb(":memory:");
  ensureLibrary(d2);
  const L2 = d2.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED' ORDER BY id").all().map(rowToActivity);
  const rate = (id, stars, n) => {
    for (let i = 0; i < n; i++) d2.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(id, stars, new Date().toISOString());
  };

  it("בלי הפעלות כל הפעולות מעולם לא הופעלו, ובלי דירוגים אין דירוג נמוך", () => {
    const u = H.usageSummary(d2, L2);
    assert.equal(u.neverRun, L2.length);
    assert.equal(u.ranShare, 0);
    assert.deepEqual(u.lowRated, []);
  });

  it("הפעלה מורידה פעולה מ'מעולם לא הופעלו', ושתי הפעלות של אותה פעולה נספרות פעם אחת", () => {
    const run = (id, user, day) => d2.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at) VALUES (?,?,?,?)").run(id, user, day, new Date().toISOString());
    run(L2[0].id, 1, "2026-11-01");
    run(L2[0].id, 2, "2026-11-08");
    assert.equal(H.usageSummary(d2, L2).neverRun, L2.length - 1);
    for (let i = 1; i < 23; i++) run(L2[i].id, 1, "2026-11-15");
    const u = H.usageSummary(d2, L2);
    assert.equal(u.neverRun, L2.length - 23);
    assert.equal(u.ranShare, Math.round((23 / L2.length) * 100));
  });

  it("דירוג נמוך: לפחות שלושה דירוגים וממוצע מתחת ל-3, מהנמוך ביותר", () => {
    rate(L2[1].id, 2, 3); // ממוצע 2, שלושה דירוגים: נכנסת
    rate(L2[2].id, 1, 2); // שני דירוגים בלבד: לא
    rate(L2[3].id, 4, 5); // ממוצע גבוה: לא
    rate(L2[4].id, 1, 4); // ממוצע 1: ראשונה
    const u = H.usageSummary(d2, L2);
    assert.deepEqual(u.lowRated.map((x) => x.id), [L2[4].id, L2[1].id]);
    assert.deepEqual(u.lowRated.map((x) => x.average), [1, 2]);
    assert.deepEqual(u.lowRated.map((x) => x.ratings), [4, 3]);
    assert.equal(u.lowRated[0].title, L2[4].title);
  });

  it("פעולה שיצאה מהמאגר לא מופיעה בדירוג הנמוך", () => {
    d2.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(L2[4].id);
    const live = d2.prepare("SELECT * FROM activities WHERE status = 'PUBLISHED'").all().map(rowToActivity);
    assert.deepEqual(H.usageSummary(d2, live).lowRated.map((x) => x.id), [L2[1].id]);
  });

  it("תור הפעולות לפי מצב: במאגר, ממתינות, מחוץ למאגר ובארכיון", () => {
    d2.prepare("UPDATE activities SET status = 'PENDING' WHERE id IN (?, ?)").run(L2[10].id, L2[11].id);
    d2.prepare("UPDATE activities SET status = 'UNLISTED' WHERE id = ?").run(L2[12].id);
    const qs = H.queueSummary(d2);
    assert.deepEqual(qs, { published: L2.length - 4, pending: 2, unlisted: 1, archived: 1 });
  });

  it("חגים קרובים: מספר הפעולות של כל חג, ופער כשאין אף אחת", () => {
    const h = H.holidaySummary(db, NOW);
    assert.equal(h.days, H.HOLIDAY_DAYS);
    assert.ok(h.events.length >= 1 && h.events.length <= 8);
    const hanukkah = h.events.find((e) => e.name === "חנוכה");
    assert.ok(hanukkah && hanukkah.have > 0 && hanukkah.gap === false && hanukkah.inDays >= 0);
    assert.equal(h.gaps, 0);
    const empty = openDb(":memory:");
    const e = H.holidaySummary(empty, NOW);
    assert.ok(e.gaps >= 1);
    assert.ok(e.events.every((x) => x.have === 0 && x.gap === true));
  });
});

describe("144ו. הלוח כולו", () => {
  it("כל החלקים קיימים ויש התאמה בין הסכומים", () => {
    const h = H.contentHealth(db, { now: NOW });
    // שלב 145 הוסיף את "field" (מה השטח אומר), ולכן הוא ברשימה
    assert.deepEqual(Object.keys(h).sort(), ["coverage", "duplicates", "field", "generatedAt", "holidays", "privacy", "quality", "queue", "tookMs", "total", "usage"].sort());
    assert.equal(h.total, LIB.length);
    assert.equal(h.queue.published, LIB.length);
    assert.equal(h.generatedAt, NOW.toISOString());
    assert.equal(h.quality.grades.reduce((s, g) => s + g.count, 0), h.total);
    assert.equal(Object.values(h.coverage.perGrade).reduce((s, x) => s + x, 0), h.total);
    assert.ok(JSON.stringify(h).length < 40_000, "התשובה קטנה");
  });

  it("מסד בלי פעולות לא קורס", () => {
    const empty = openDb(":memory:");
    const h = H.contentHealth(empty, { now: NOW });
    assert.equal(h.total, 0);
    assert.equal(h.quality.average, null);
    assert.equal(h.usage.neverRun, 0);
    assert.equal(h.usage.ranShare, 0);
    assert.equal(h.duplicates.total, 0);
    assert.equal(h.privacy.flagged, 0);
  });

  it("חישוב אחד על המאגר המלא נמשך שניות בודדות לכל היותר", () => {
    const t = Date.now();
    H.contentHealth(db, { now: NOW });
    assert.ok(Date.now() - t < 3000);
  });
});

/* ───────────── API ───────────── */

const env = await startEnv();
after(() => env.close());
ensureLibrary(env.db);
const total = (b) => b.body.total;

describe("144ז. הנתיב: הרשאות, זיכרון וביטול אחרי שינוי", () => {
  it("בלי התחברות ועם מדריך רגיל 401, אדמין 200 בלי מטמון בדפדפן", async () => {
    assert.equal((await env.call("GET", "/api/admin/content-health")).status, 401);
    const u = await env.reg("ch144");
    assert.equal((await env.call("GET", "/api/admin/content-health", u.token)).status, 401);
    const r = await env.call("GET", "/api/admin/content-health", env.adminTok);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") || "", /no-store/);
    assert.ok(r.body.total >= LIB.length);
    assert.equal(r.body.queue.published, r.body.total);
    assert.equal(r.body.quality.dimensions.length, 6);
    assert.equal(r.body.coverage.kinds.length, KIND_IDS.length);
  });

  it("תפקידי צוות: מנהל תוכן וצופה רואים, מנהל משתמשים לא", async () => {
    const mk = async (u, staffRole) => {
      const c = await env.call("POST", "/api/admin/users", env.adminTok, { username: u, displayName: u + " צוות", role: "ADMIN", staffRole, password: "staff-pass-1234" });
      assert.equal(c.status, 201);
      const l = await env.call("POST", "/api/auth/login", null, { username: u, password: "staff-pass-1234" });
      const ch = await env.call("POST", "/api/auth/change-password", l.body.token, { currentPassword: "staff-pass-1234", newPassword: "staff-pass-5678" });
      return ch.body.token;
    };
    const status = async (tok) => (await env.call("GET", "/api/admin/content-health", tok)).status;
    assert.equal(await status(await mk("content144", "CONTENT")), 200);
    assert.equal(await status(await mk("viewer144", "VIEWER")), 200);
    assert.equal(await status(await mk("users144", "USERS")), 403);
  });

  it("קריאה שנייה מגיעה מהזיכרון, וארכוב פעולה מעדכן את הלוח מיד", async () => {
    const first = await env.call("GET", "/api/admin/content-health", env.adminTok);
    const hits = memoStats.hit;
    const second = await env.call("GET", "/api/admin/content-health", env.adminTok);
    assert.ok(memoStats.hit > hits, "זו הייתה קריאה מהזיכרון");
    assert.deepEqual(second.body, first.body);
    const id = env.db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' ORDER BY id DESC LIMIT 1").get().id;
    env.db.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(id);
    const third = await env.call("GET", "/api/admin/content-health", env.adminTok);
    assert.equal(total(third), total(first) - 1);
    assert.equal(third.body.queue.archived, first.body.queue.archived + 1);
  });

  it("דירוג נמוך חדש מופיע בלוח אחרי שנשמר", async () => {
    const before = await env.call("GET", "/api/admin/content-health", env.adminTok);
    assert.equal(before.body.usage.lowRated.length, 0);
    const id = env.db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' ORDER BY id LIMIT 1").get().id;
    for (let i = 0; i < 3; i++) env.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(id, 1, new Date().toISOString());
    const after = await env.call("GET", "/api/admin/content-health", env.adminTok);
    assert.deepEqual(after.body.usage.lowRated.map((x) => x.id), [id]);
  });
});

describe("144ח. חיבור למסך האדמין ויומן השלבים", () => {
  it("הכרטיס נטען במסך האדמין רק למי שרשאי לראות תוכן", () => {
    const panel = read("frontend/src/components/AdminPanel.tsx");
    assert.match(panel, /import \{ AdminContentHealth \} from "\.\/h144\/AdminContentHealth"/);
    assert.match(panel, /canSee\(staff, "content"\) && <AdminContentHealth \/>/);
  });

  it("הכרטיס קורא לנתיב החדש, ומציג את כל החלקים", () => {
    const src = read("frontend/src/components/h144/AdminContentHealth.tsx");
    assert.match(src, /\/api\/admin\/content-health/);
    for (const part of ["ציון איכות", "מפת חללים", "כפילויות", "חגים", "פרטיות"]) assert.ok(src.includes(part), part);
  });

  it("כותרת טבלה בהירה נקראת: .table-wrap th קובע צבע טקסט יחד עם הרקע החיוור (היה לבן על חיוור, ניגודיות 1.14)", () => {
    const css = read("frontend/src/styles/upgrade127.css");
    const rule = /^\.table-wrap th \{([^}]*)\}/m.exec(css);
    assert.ok(rule, "כלל .table-wrap th נעלם");
    assert.match(rule[1], /background:\s*color-mix\(/);
    assert.match(rule[1], /color:\s*var\(--text\)/, "הרקע הוחלף בגוון חיוור, אז צבע הטקסט של thead th (הלבן) חייב להיות מוחלף גם הוא");
    // הסיבה לבעיה: thead th בסיסי קובע טקסט בצבע on-accent. אם זה משתנה, אפשר להקל על הכלל
    assert.match(read("frontend/src/app/globals.css"), /thead th \{[^}]*color:\s*var\(--on-accent\)/);
  });

  it("שורות החגים והכפילויות בנויות משני צדדים (ל-.plain-list li יש flex עם space-between), ולא מטקסט שמתפצל", () => {
    const src = read("frontend/src/components/h144/AdminContentHealth.tsx");
    assert.match(src, /<li key=\{e\.name\}>\s*<span>\s*<strong>\{e\.name\}<\/strong>/);
    assert.match(src, /<li key=\{`\$\{p\.a\.id\}-\$\{p\.b\.id\}`\}>\s*<span>\s*<Link/);
    assert.match(read("frontend/src/app/globals.css"), /\.plain-list li \{[^}]*justify-content:\s*space-between/);
  });

  it("הנתיב מופיע במפרט ה-API", () => {
    const spec = JSON.parse(read("docs/openapi.json"));
    assert.ok(spec.paths["/api/admin/content-health"], "הריצו npm run docs:api");
  });

  it("יומן השלבים כולל את שלב 144", () => {
    assert.match(read("docs/STAGES-LOG.md"), /^## 144 - /m);
  });
});

