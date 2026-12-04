// שלב 141: ערכות מוכנות. סדרות קצרות של פעולות קיימות במאגר, שנשמרות כאוסף או משובצות ביומן שבוע אחרי שבוע.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { KITS } = await import("../src/library/kits.js");
const { MAX_COLLECTIONS, MAX_SHIFT_TRIES, gradeOf, kitDates, loadKit, loadKits } = await import("../src/kits.js");
const { GRADES } = await import("../src/shared/constants.js");
const { addDays } = await import("../src/cal76-core.js");
const { israelToday } = await import("../src/organizer.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const db = openDb(":memory:");
ensureLibrary(db);
const resolved = loadKits(db);
const bySlug = Object.fromEntries(resolved.map((k) => [k.slug, k]));
const gi = (g) => GRADES.indexOf(g);

describe("141א. תקינות הערכות", () => {
  it("12 ערכות עם שמות ייחודיים, ושכולן נפתרות מול המאגר בלי פעולה חסרה", () => {
    assert.equal(KITS.length, 12);
    assert.equal(resolved.length, KITS.length);
    assert.equal(new Set(KITS.map((k) => k.slug)).size, KITS.length);
    assert.equal(new Set(KITS.map((k) => k.title)).size, KITS.length);
    for (const k of KITS) assert.match(k.slug, /^[a-z]+(-[a-z]+)*$/, k.slug);
    for (const k of resolved) {
      assert.equal(k.missing, 0, `${k.slug}: חסרות ${k.missing}`);
      assert.equal(k.count, KITS.find((x) => x.slug === k.slug).items.length);
    }
  });

  it("בכל ערכה 5 עד 6 פעולות, בלי כפילות, ושם כל ערכה קצר מספיק לשם אוסף", () => {
    for (const k of KITS) {
      assert.ok(k.items.length >= 5 && k.items.length <= 6, `${k.slug}: ${k.items.length}`);
      assert.equal(new Set(k.items.map((i) => i.title)).size, k.items.length, `${k.slug}: כפילות`);
      assert.ok(k.title.length <= 74, `${k.slug}: שם ארוך`);
      assert.ok(k.summary.length >= 30 && k.summary.length <= 220, `${k.slug}: תקציר ${k.summary.length}`);
    }
  });

  it("כל פעולה מקבלת משפט תפקיד (10 עד 70 תווים), בלי רווחים כפולים ובלי אותיות לטיניות", () => {
    for (const k of KITS) {
      for (const text of [k.title, k.summary, ...k.items.flatMap((i) => [i.title, i.why])]) {
        assert.ok(!/[A-Za-z]{2,}/.test(text), `${k.slug}: אותיות לטיניות ב"${text}"`);
        assert.ok(!/ {2}/.test(text) && text === text.trim(), `${k.slug}: רווחים ב"${text}"`);
      }
      for (const i of k.items) assert.ok(i.why.length >= 10 && i.why.length <= 70, `${k.slug} / ${i.title}: ${i.why.length}`);
    }
  });

  it("אותה פעולה מופיעה בלא יותר משתי ערכות", () => {
    const count = new Map();
    for (const k of KITS) for (const i of k.items) count.set(i.title, (count.get(i.title) ?? 0) + 1);
    for (const [t, n] of count) assert.ok(n <= 2, `${t}: ${n} ערכות`);
  });

  it("ערכת סדרה: טווח של עד שלוש שכבות, כל מפגש לפחות 40 דקות, וסך הכול בין 200 ל-340 דקות", () => {
    for (const k of resolved.filter((x) => !x.pocket)) {
      assert.ok(gi(k.gradeTo) - gi(k.gradeFrom) <= 2, `${k.slug}: ${k.grades}`);
      for (const i of k.items) assert.ok(i.durationMin >= 40, `${k.slug} / ${i.title}: ${i.durationMin} דקות`);
      assert.ok(k.totalMin >= 200 && k.totalMin <= 340, `${k.slug}: ${k.totalMin}`);
    }
  });

  it("ערכת כיס: משחקים של עד חצי שעה, וכל הגיל מ-ד' עד ח'", () => {
    const pockets = resolved.filter((k) => k.pocket);
    assert.deepEqual(pockets.map((k) => k.slug), ["quarter-hour"]);
    for (const i of pockets[0].items) assert.ok(i.durationMin <= 30, `${i.title}: ${i.durationMin}`);
    assert.equal(pockets[0].grades, "כיתות ד'–ח'");
  });

  it("לכל כיתה מג' עד יב' יש לפחות ערכה אחת", () => {
    for (const g of GRADES) assert.ok(loadKits(db, { grade: g }).length >= 1, `כיתה ${g}`);
  });

  it("ערכות החגים והזיכרון: הפעולות באותה שכבה שנבחרה להן, וערכת האביב מזכירה את הערות המדריך", () => {
    assert.equal(bySlug.tishrei.grades, "כיתות ז'–ט'");
    assert.equal(bySlug.hanukkah.grades, "כיתות ד'–ו'");
    assert.equal(bySlug.spring.grades, "כיתות ז'–ט'");
    assert.match(bySlug.spring.summary, /הערות המדריך/);
    for (const i of bySlug.spring.items.filter((x) => x.title.startsWith("יום הזיכרון"))) assert.ok(gi(i.grade) >= gi("ח'"), i.title);
  });
});

describe("141ב. טעינה ושליפה", () => {
  it("הפעולות מופיעות בסדר שנקבע, עם מזהה, סוג, שכבה ומשך", () => {
    const k = bySlug["opening-year"];
    assert.deepEqual(k.items.map((i) => i.title), KITS[0].items.map((i) => i.title));
    for (const i of k.items) {
      assert.ok(Number.isInteger(i.id) && i.id > 0);
      assert.ok(i.kind && i.kindLabel);
      assert.equal(i.grade, gradeOf(i.ageGroup));
      assert.ok(i.durationMin >= 15);
      assert.ok(i.why);
    }
    assert.equal(k.totalMin, k.items.reduce((s, i) => s + i.durationMin, 0));
    assert.ok(k.kinds.length >= 2);
  });

  it("סינון לפי כיתה, ושם לא קיים מחזיר null", () => {
    assert.deepEqual(loadKits(db, { grade: "ג'" }).map((k) => k.slug), ["young-adventures"]);
    assert.ok(loadKits(db, { grade: "ז'" }).every((k) => gi(k.gradeFrom) <= gi("ז'") && gi("ז'") <= gi(k.gradeTo)));
    assert.equal(loadKits(db, { grade: "לא כיתה" }).length, KITS.length, "כיתה לא מוכרת לא מסננת");
    assert.equal(loadKit(db, "nope"), null);
    assert.equal(loadKit(db, "camp").slug, "camp");
  });

  it("פעולה שהועברה לארכיון נספרת כחסרה, וערכה שנשארו בה פחות משתי פעולות נעלמת", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    const titles = KITS.find((k) => k.slug === "quarter-hour").items.map((i) => i.title);
    d.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE title = ?").run(titles[0]);
    const k = loadKit(d, "quarter-hour");
    assert.equal(k.missing, 1);
    assert.equal(k.count, 4);
    for (const t of titles.slice(1, 4)) d.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE title = ?").run(t);
    assert.equal(loadKit(d, "quarter-hour"), null);
    assert.ok(!loadKits(d).some((x) => x.slug === "quarter-hour"));
  });

  it("פעולה של מדריך באותו שם לא מחליפה את פעולת הזרע", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    const t = KITS[1].items[0].title;
    const seed = d.prepare("SELECT * FROM activities WHERE title = ? AND is_seed = 1").get(t);
    d.prepare("INSERT INTO activities (title, duration_min, age_group, group_size, leading_value, equipment, safety_notes, is_seed, status, tags_json, methods_json, stages_json, created_at, updated_at, tribe) VALUES (?,?,?,?,?,?,?,0,'PUBLISHED','[]','[]','[]',?,?,?)").run(t, 99, seed.age_group, 20, "x", "x", "x", "2026-01-01", "2026-01-01", "שבט מעוז");
    const first = loadKit(d, "values-month").items[0];
    assert.equal(first.id, seed.id);
    assert.equal(first.durationMin, seed.duration_min);
  });
});

describe("141ג. תאריכי המפגשים", () => {
  const d = openDb(":memory:");
  ensureLibrary(d);
  const uid = (name) => Number(d.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES (?,?,?,?)").run(name, "x", "INSTRUCTOR", "2026-01-01").lastInsertRowid);
  const block = (user, from, to, label = "חופשה") => d.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(user, from, to, label, "other", "test", "2026-01-01");

  it("אחת לשבוע ואחת לשבועיים, באותו יום בשבוע", () => {
    const u = uid("dates-a");
    assert.deepEqual(kitDates(d, u, "2099-03-04", 4, 7).map((x) => x.date), ["2099-03-04", "2099-03-11", "2099-03-18", "2099-03-25"]);
    assert.deepEqual(kitDates(d, u, "2099-03-04", 3, 14).map((x) => x.date), ["2099-03-04", "2099-03-18", "2099-04-01"]);
    assert.ok(kitDates(d, u, "2099-03-04", 4, 7).every((x) => x.shiftedDays === 0));
  });

  it("תאריך חסום מוזז קדימה, והמפגשים שאחריו ממשיכים משם", () => {
    const u = uid("dates-b");
    block(u, "2099-03-11", "2099-03-14");
    const out = kitDates(d, u, "2099-03-04", 4, 7);
    assert.deepEqual(out.map((x) => x.date), ["2099-03-04", "2099-03-18", "2099-03-25", "2099-04-01"]);
    assert.deepEqual(out.map((x) => x.shiftedDays), [0, 7, 0, 0]);
  });

  it("חסימה של כל השבט חלה על כולם, וחסימה אישית רק על בעליה", () => {
    const a = uid("dates-c");
    const b = uid("dates-d");
    block(null, "2099-05-06", "2099-05-06", "חג");
    block(a, "2099-05-13", "2099-05-13");
    assert.deepEqual(kitDates(d, a, "2099-05-06", 3, 7).map((x) => x.date), ["2099-05-20", "2099-05-27", "2099-06-03"]);
    assert.deepEqual(kitDates(d, b, "2099-05-06", 3, 7).map((x) => x.date), ["2099-05-13", "2099-05-20", "2099-05-27"]);
  });

  it("חסימה ארוכה מאוד לא נכנסת ללולאה אינסופית", () => {
    const u = uid("dates-e");
    block(u, "2099-06-01", "2100-12-31");
    const out = kitDates(d, u, "2099-06-03", 2, 7);
    assert.equal(out.length, 2);
    assert.equal(out[0].shiftedDays, MAX_SHIFT_TRIES * 7);
  });
});

// ───────────── הנתיבים ─────────────
const env = await startEnv();
ensureLibrary(env.db);
const { call, reg } = env;
after(() => env.close());
const today = israelToday();
const future = (n) => addDays(today, n);
const sched = (uid) => env.db.prepare("SELECT date, time, activity_id AS activityId, group_label AS groupLabel, note FROM schedule WHERE user_id = ? ORDER BY date, id").all(uid);

describe("141ד. נתיבי הקריאה", () => {
  it("GET /api/kits פתוח לאורחים ומחזיר את כל הערכות עם הפעולות שלהן", async () => {
    const r = await call("GET", "/api/kits");
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, KITS.length);
    for (const k of r.body.items) {
      assert.ok(k.items.length >= 5 && k.items.every((i) => i.id && i.title && i.why));
      assert.ok(k.totalMin > 0 && k.grades);
    }
    assert.deepEqual(r.body.items.map((k) => k.slug), KITS.map((k) => k.slug));
  });

  it("סינון לפי כיתה בכתובת", async () => {
    const r = await call("GET", `/api/kits?grade=${encodeURIComponent("ג'")}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items.map((k) => k.slug), ["young-adventures"]);
  });

  it("GET /api/kits/:slug: ערכה אחת, ו-404 בעברית לשם לא מוכר", async () => {
    const r = await call("GET", "/api/kits/tishrei");
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 6);
    const miss = await call("GET", "/api/kits/nope");
    assert.equal(miss.status, 404);
    assert.match(miss.body.error.message, /הערכה לא נמצאה/);
  });
});

describe("141ה. שמירה כאוסף", () => {
  it("אורח לא יכול לשמור", async () => {
    const r = await call("POST", "/api/kits/camp/collection", null, {});
    assert.equal(r.status, 401);
  });

  it("מחובר מקבל אוסף חדש עם כל הפעולות, בשם הערכה", async () => {
    const u = await reg("col");
    const r = await call("POST", "/api/kits/camp/collection", u.token, {});
    assert.equal(r.status, 201, r.raw);
    assert.equal(r.body.name, KITS.find((k) => k.slug === "camp").title);
    assert.equal(r.body.count, 6);
    const mine = await call("GET", "/api/me/collections", u.token);
    const c = mine.body.find((x) => x.id === r.body.id);
    assert.equal(c.items.length, 6);
    assert.deepEqual(c.items.map((i) => i.title).sort(), KITS.find((k) => k.slug === "camp").items.map((i) => i.title).sort());
  });

  it("שמירה חוזרת יוצרת אוסף נוסף עם (2) ו-(3) בשם", async () => {
    const u = await reg("col2");
    const a = await call("POST", "/api/kits/spring/collection", u.token, {});
    const b = await call("POST", "/api/kits/spring/collection", u.token, {});
    const c = await call("POST", "/api/kits/spring/collection", u.token, {});
    assert.equal(a.status, 201);
    assert.ok(b.body.name.endsWith(" (2)"), b.body.name);
    assert.ok(c.body.name.endsWith(" (3)"), c.body.name);
    assert.equal(new Set([a.body.name, b.body.name, c.body.name]).size, 3);
  });

  it("ערכה שלא קיימת: 404, ובתקרת 50 אוספים: 409 בלי ליצור אוסף", async () => {
    const u = await reg("col3");
    assert.equal((await call("POST", "/api/kits/nope/collection", u.token, {})).status, 404);
    const ins = env.db.prepare("INSERT INTO collections (owner_id, name, created_at) VALUES (?,?,?)");
    for (let i = 0; i < MAX_COLLECTIONS - 1; i++) ins.run(u.id, `אוסף ${i}`, "2026-01-01");
    assert.equal((await call("POST", "/api/kits/camp/collection", u.token, {})).status, 201);
    const full = await call("POST", "/api/kits/camp/collection", u.token, {});
    assert.equal(full.status, 409);
    assert.equal(full.body.error.code, "LIMIT");
    assert.equal(env.db.prepare("SELECT COUNT(*) AS c FROM collections WHERE owner_id = ?").get(u.id).c, MAX_COLLECTIONS);
  });
});

describe("141ו. שיבוץ ביומן", () => {
  const body = (over = {}) => ({ startDate: future(10), ...over });

  it("אורח לא יכול לשבץ", async () => {
    assert.equal((await call("POST", "/api/kits/camp/schedule", null, body())).status, 401);
  });

  it("תצוגה מקדימה מראה את התאריכים ולא שומרת כלום", async () => {
    const u = await reg("pre");
    const r = await call("POST", "/api/kits/opening-year/schedule", u.token, body({ preview: true }));
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.preview, true);
    assert.equal(r.body.created, 0);
    assert.equal(r.body.planned.length, 5);
    assert.deepEqual(r.body.dates, [10, 17, 24, 31, 38].map(future));
    assert.deepEqual(r.body.planned.map((p) => p.title), KITS[0].items.map((i) => i.title));
    assert.equal(sched(u.id).length, 0);
  });

  it("שיבוץ אמיתי: מפגש לכל פעולה, שבוע אחרי שבוע, עם שעה, קבוצה והערה", async () => {
    const u = await reg("real");
    const r = await call("POST", "/api/kits/values-month/schedule", u.token, body({ time: "18:30", groupLabel: "שכבת ז'" }));
    assert.equal(r.status, 201, r.raw);
    assert.equal(r.body.created, 5);
    assert.equal(r.body.skipped.length, 0);
    const rows = sched(u.id);
    assert.deepEqual(rows.map((x) => x.date), [10, 17, 24, 31, 38].map(future));
    assert.deepEqual(rows.map((x) => x.activityId), loadKit(env.db, "values-month").items.map((i) => i.id));
    for (const [i, row] of rows.entries()) {
      assert.equal(row.time, "18:30");
      assert.equal(row.groupLabel, "שכבת ז'");
      assert.match(row.note, new RegExp(`מפגש ${i + 1} מתוך 5`));
      assert.ok(row.note.includes(KITS[1].title));
    }
    const cal = await call("GET", `/api/me/calendar?from=${future(9)}&to=${future(40)}`, u.token);
    assert.equal(cal.status, 200);
    assert.equal(cal.body.events.filter((e) => e.activityId != null || e.title).length >= 5, true);
  });

  it("אחת לשבועיים", async () => {
    const u = await reg("biw");
    const r = await call("POST", "/api/kits/scout-skills/schedule", u.token, body({ everyDays: 14 }));
    assert.equal(r.status, 201, r.raw);
    assert.deepEqual(sched(u.id).map((x) => x.date), [10, 24, 38, 52, 66, 80].map(future));
  });

  it("תאריך חסום ביומן מוזז לשבוע הבא, ושאר המפגשים ממשיכים משם", async () => {
    const u = await reg("blk");
    env.db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(u.id, future(17), future(17), "מבחנים", "other", "test", "2026-01-01");
    const r = await call("POST", "/api/kits/hanukkah/schedule", u.token, body());
    assert.equal(r.status, 201, r.raw);
    assert.deepEqual(sched(u.id).map((x) => x.date), [10, 24, 31, 38, 45].map(future));
    assert.equal(r.body.planned[1].shiftedDays, 7);
    assert.equal(r.body.skipped.length, 0);
  });

  it("חסימה אישית של מדריך אחר לא משפיעה", async () => {
    const a = await reg("own");
    const b = await reg("other");
    env.db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(b.id, future(10), future(10), "חופשה", "other", "test", "2026-01-01");
    const r = await call("POST", "/api/kits/camp/schedule", a.token, body());
    assert.equal(r.status, 201);
    assert.equal(sched(a.id)[0].date, future(10));
  });

  it("ברירת מחדל: אחת לשבוע, בלי שעה ובלי קבוצה", async () => {
    const u = await reg("def");
    const r = await call("POST", "/api/kits/year-end/schedule", u.token, { startDate: future(3) });
    assert.equal(r.status, 201, r.raw);
    const rows = sched(u.id);
    assert.deepEqual(rows.map((x) => x.date), [3, 10, 17, 24, 31].map(future));
    assert.ok(rows.every((x) => !x.time && !x.groupLabel));
  });

  it("אפשר גם להתחיל היום", async () => {
    const u = await reg("tod");
    const r = await call("POST", "/api/kits/year-end/schedule", u.token, { startDate: today });
    assert.equal(r.status, 201, r.raw);
    assert.equal(sched(u.id)[0].date, today);
  });

  it("קלט לא תקין נדחה בעברית: תאריך, עבר, רחוק מדי, רווח, שעה ושדה לא מוכר", async () => {
    const u = await reg("bad");
    const post = (b) => call("POST", "/api/kits/camp/schedule", u.token, b);
    assert.equal((await post({})).status, 400);
    assert.equal((await post({ startDate: "2026-13-45" })).status, 400);
    const past = await post({ startDate: addDays(today, -1) });
    assert.equal(past.status, 400);
    assert.match(past.body.error.message, /כבר עבר/);
    const far = await post({ startDate: addDays(today, 800) });
    assert.equal(far.status, 400);
    assert.match(far.body.error.message, /שנתיים/);
    assert.equal((await post(body({ everyDays: 10 }))).status, 400);
    assert.equal((await post(body({ time: "25:99" }))).status, 400);
    assert.equal((await post(body({ activityId: 1 }))).status, 400);
    assert.equal(sched(u.id).length, 0, "קלט לא תקין לא שומר כלום");
  });

  it("ערכת כיס לא משובצת, וערכה לא מוכרת נותנת 404", async () => {
    const u = await reg("pocket");
    const p = await call("POST", "/api/kits/quarter-hour/schedule", u.token, body());
    assert.equal(p.status, 400);
    assert.equal(p.body.error.code, "POCKET");
    assert.equal((await call("POST", "/api/kits/nope/schedule", u.token, body())).status, 404);
    assert.equal(sched(u.id).length, 0);
  });

  it("חסימה ארוכה מדלגת על הפעולות שלא ניתן לשבץ ומדווחת עליהן, בלי לבטל את השאר", async () => {
    const u = await reg("long");
    env.db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(u.id, future(10), future(500), "מילואים", "other", "test", "2026-01-01");
    const r = await call("POST", "/api/kits/year-end/schedule", u.token, body());
    assert.equal(r.status, 201, r.raw);
    assert.equal(r.body.created, 0);
    assert.equal(r.body.skipped.length, 5);
    assert.ok(r.body.skipped.every((s) => s.reason === "blocked" && /מילואים/.test(s.detail)));
    assert.equal(sched(u.id).length, 0);
  });

  it("משבצים את אותה ערכה פעמיים בלי לדרוס: מתווספים מפגשים", async () => {
    const u = await reg("twice");
    await call("POST", "/api/kits/year-end/schedule", u.token, body());
    const r = await call("POST", "/api/kits/year-end/schedule", u.token, body({ startDate: future(100) }));
    assert.equal(r.status, 201);
    assert.equal(sched(u.id).length, 10);
  });
});

describe("141ז. אתר: עמוד, ניווט ומפת אתר", () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

  it("עמוד /kits קיים ומציג את רכיב הערכות", () => {
    assert.match(read("frontend/src/app/(site)/kits/page.tsx"), /KitsPage/);
    assert.match(read("frontend/src/components/KitsPage.tsx"), /\/api\/kits/);
  });

  it("הערכות מופיעות בסרגל, במפת האתר, בסריקת הנגישות ובמאגר", () => {
    assert.match(read("frontend/src/components/shell/nav-config.ts"), /href: "\/kits"/);
    assert.match(read("frontend/src/app/sitemap.ts"), /\["\/kits"/);
    assert.match(read("tools/audit/routes.txt"), /^\/kits$/m);
    assert.match(read("frontend/src/components/Library.tsx"), /href="\/kits"/);
  });
});
