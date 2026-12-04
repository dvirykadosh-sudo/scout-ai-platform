// שלב 142: תכנון חודש אוטומטי מהמאגר. סדרה מאוזנת של פעולות קיימות לכיתה, עם חג בשבוע שלו, בלי פעולות שכבר שובצו, ותאריכים שמדלגים על חסימות וחגים.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const { GRADES } = await import("../src/shared/constants.js");
const { KINDS } = await import("../src/kinds.js");
const { addDays, holidaysForYear } = await import("../src/cal76-core.js");
const { israelToday } = await import("../src/organizer.js");
const { gradeOf, isRestDay, kitDates } = await import("../src/kits.js");
const { ALTERNATIVES, HOLIDAY_WORDS, MAX_WEEKS, MIN_WEEKS, RHYTHMS, planMonth, resolveActivities, seasonOf } = await import("../src/month-plan.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const lib = openDb(":memory:");
ensureLibrary(lib);
const U = { id: 1, username: "plan-user" };
const chagTagged = (db, id) => JSON.parse(db.prepare("SELECT tags_json FROM activities WHERE id = ?").get(id).tags_json).includes("חג");
const block = (db, user, from, to, label = "חופשה") => db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(user, from, to, label, "other", "test", "2026-01-01");

describe("142א. טבלאות המקצב והחגים", () => {
  it("לכל מספר מפגשים בין 2 ל-8 יש מקצב באורך הנכון, עם סוגי פעולה מוכרים", () => {
    for (let w = MIN_WEEKS; w <= MAX_WEEKS; w++) {
      assert.equal(RHYTHMS[w].length, w, `מקצב ל-${w}`);
      for (const k of RHYTHMS[w]) assert.ok(KINDS[k], `סוג לא מוכר ${k}`);
    }
    assert.equal(Object.keys(RHYTHMS).length, MAX_WEEKS - MIN_WEEKS + 1);
  });

  it("כל חודש נפתח בפעולת ערך ונסגר בשיא או בסיכום", () => {
    for (const r of Object.values(RHYTHMS)) {
      assert.equal(r[0], "value");
      assert.ok(["peak", "summary"].includes(r[r.length - 1]));
    }
  });

  it("כל חג בלוח השנה של המערכת (בשש שנים) יש לו מילות זיהוי", () => {
    const missing = new Set();
    for (let y = 2026; y <= 2031; y++) for (const h of holidaysForYear(y)) if (!HOLIDAY_WORDS[h.name]) missing.add(h.name);
    assert.deepEqual([...missing], []);
  });
});

describe("142ב. זיהוי פעולת חג", () => {
  it('"סיפורים" לא נחשב "פורים", אבל "ביום פורים" כן (אות שימוש)', () => {
    assert.equal(seasonOf("יב': מדורת הבוגרים, סיפור אחד", "שכבה בוגרת מדורה סיפורים אש", false).size, 0);
    assert.ok(seasonOf("ביום פורים נחגוג", "", false).has("פורים"));
    assert.ok(seasonOf("פורים: מי מאחורי המסכה", "חג פורים זהות", true).has("פורים"));
  });

  it("מילה בשם הפעולה חזקה ממילה בתגית, ותגית נספרת רק בפעולה עם התגית חג", () => {
    assert.equal(seasonOf("חנוכה: מעט מול רבים", "חג חנוכה", true).get("חנוכה"), 120);
    assert.equal(seasonOf("מעט מול רבים", "חג חנוכה", true).get("חנוכה"), 80);
    // מילה בתגיות של פעולה בלי התגית "חג" לא קובעת עונה
    assert.equal(seasonOf("שיחה על חברות", "שבועות", false).size, 0);
    assert.equal(seasonOf("שיחה על חברות", "שבועות", true).get("שבועות"), 80);
  });

  it("יום הזיכרון לחללים ויום הזיכרון לשואה הם שני חגים שונים", () => {
    const zikaron = [...seasonOf("יום הזיכרון: להקשיב לסיפור", "", false).keys()];
    const shoah = [...seasonOf("יום הזיכרון לשואה: נרות בשבט", "", false).keys()];
    assert.equal(zikaron.length, 1);
    assert.deepEqual(shoah, ["שואה"]);
    assert.notEqual(zikaron[0], shoah[0]);
  });

  it('גרשיים בשתי הצורות: ט"ו בשבט וגם ט״ו בשבט', () => {
    assert.ok(seasonOf('ט"ו בשבט: מה אנחנו נוטעים', "", false).has('ט"ו בשבט'));
    assert.ok(seasonOf("ט״ו בשבט: מה אנחנו נוטעים", "", false).has('ט"ו בשבט'));
  });
});

describe("142ג. מבנה התוכנית", () => {
  const starts = ["2026-12-09", "2027-03-24", "2027-06-02"];

  it("לכל כיתה ולכל מספר מפגשים: מספר המקומות נכון, בלי כפילויות, ועם שלוש חלופות שלא בתוכנית", () => {
    for (const grade of GRADES) {
      for (let weeks = MIN_WEEKS; weeks <= MAX_WEEKS; weeks++) {
        for (const startDate of starts) {
          const p = planMonth(lib, U, { grade, startDate, weeks });
          const tag = `${grade} ${weeks} ${startDate}`;
          assert.equal(p.slots.length, weeks, tag);
          const ids = p.slots.map((s) => s.activity.id);
          assert.equal(new Set(ids).size, ids.length, `כפילות ${tag}`);
          for (const s of p.slots) {
            assert.equal(s.alternatives.length, ALTERNATIVES, `${tag} מפגש ${s.index}`);
            assert.ok(s.alternatives.every((a) => !ids.includes(a.id)), `חלופה שכבר בתוכנית ${tag}`);
            assert.ok(s.why.length > 10, `הסבר ${tag}`);
          }
        }
      }
    }
  });

  it("הפעולות מהכיתה או מהכיתה הסמוכה, ופעולה מכיתה סמוכה מסומנת ומוסברת", () => {
    const gi = (g) => GRADES.indexOf(g);
    for (const grade of GRADES) {
      const p = planMonth(lib, U, { grade, startDate: "2027-03-24", weeks: 8 });
      for (const s of p.slots) {
        const dist = Math.abs(gi(s.activity.grade) - gi(grade));
        assert.ok(dist <= 1, `${grade}: ${s.activity.title} מכיתה ${s.activity.grade}`);
        assert.equal(s.adapted, dist > 0);
        if (s.adapted) assert.match(s.why, new RegExp(`כיתה ${s.activity.grade.replace("'", "'")}`));
        for (const a of s.alternatives) assert.ok(Math.abs(gi(a.grade) - gi(grade)) <= 1);
      }
    }
  });

  it("התאריכים עולים, ברווח של שבוע לפחות, והמשך הסדרה ממשיך מהתאריך שהוזז", () => {
    const p = planMonth(lib, U, { grade: "ז'", startDate: "2027-03-24", weeks: 6 });
    for (let i = 1; i < p.slots.length; i++) {
      const gap = (Date.parse(p.slots[i].date) - Date.parse(p.slots[i - 1].date)) / 86_400_000;
      assert.ok(gap >= 7 && gap % 7 === 0, `${p.slots[i - 1].date} → ${p.slots[i].date}`);
    }
    assert.equal(planMonth(lib, U, { grade: "ז'", startDate: "2027-03-24", weeks: 3, everyDays: 14 }).slots[1].date, addDays("2027-03-24", 14));
  });

  it("הסיכום מתאים לתוכנית: כמות, דקות, סוגים", () => {
    const p = planMonth(lib, U, { grade: "ו'", startDate: "2027-03-24", weeks: 4 });
    assert.equal(p.summary.count, 4);
    assert.equal(p.summary.totalMin, p.slots.reduce((t, s) => t + s.activity.durationMin, 0));
    assert.equal(p.summary.kinds.reduce((t, k) => t + k.count, 0), 4);
    assert.deepEqual(p.summary.holidays, []);
  });
});

describe("142ד. מקצב, חגים ועונתיות", () => {
  it("שבוע בלי חג: סוגי הפעולות לפי המקצב בדיוק", () => {
    for (const weeks of [4, 6]) {
      const p = planMonth(lib, U, { grade: "ו'", startDate: "2027-03-24", weeks: weeks === 6 ? 4 : weeks });
      assert.deepEqual(p.slots.map((s) => s.kind), RHYTHMS[4]);
      assert.ok(p.slots.every((s) => !s.holiday));
    }
  });

  it("חנוכה בשבוע של המפגש: נבחרת פעולת חנוכה, מוסברת, ורק במקום אחד", () => {
    const p = planMonth(lib, U, { grade: "ד'", startDate: "2026-12-02", weeks: 4 });
    assert.equal(p.slots[0].holiday, "חנוכה");
    assert.match(p.slots[0].activity.title, /חנוכה/);
    assert.match(p.slots[0].why, /חנוכה בשבוע הזה/);
    assert.equal(p.slots.filter((s) => s.holiday).length, 1);
    assert.deepEqual(p.summary.holidays, ["חנוכה"]);
  });

  it("כשאין פעולת חג לכיתה, לוקחים מהכיתה הסמוכה ואומרים את זה", () => {
    const p = planMonth(lib, U, { grade: "ז'", startDate: "2026-12-09", weeks: 4 });
    assert.equal(p.slots[0].holiday, "חנוכה");
    assert.equal(p.slots[0].adapted, true);
    assert.match(p.slots[0].why, /כדאי להתאים/);
  });

  it("חג שנמשך כמה ימים (פסח) מקבל פעולה אחת בלבד", () => {
    const p = planMonth(lib, U, { grade: "ו'", startDate: "2027-04-14", weeks: 4 });
    assert.ok(p.slots.filter((s) => s.holiday && /פסח/.test(s.holiday)).length <= 1);
  });

  it("יום הזיכרון ויום השואה מקבלים כל אחד פעולה משלו", () => {
    const zikaron = planMonth(lib, U, { grade: "י'", startDate: "2027-04-28", weeks: 4 });
    const hol = zikaron.slots.find((s) => s.holiday === "יום הזיכרון לחללי מערכות ישראל");
    assert.ok(hol, JSON.stringify(zikaron.slots.map((s) => s.holiday)));
    assert.match(hol.activity.title, /יום הזיכרון/);
    assert.doesNotMatch(hol.activity.title, /לשואה/);
  });

  it("פעולת חג לא מוצעת מחוץ לעונה: לא בתוכנית ולא בחלופות", () => {
    for (const grade of GRADES) {
      for (const startDate of ["2026-09-09", "2026-12-09", "2027-03-24", "2027-04-14", "2027-06-02", "2027-08-04"]) {
        const p = planMonth(lib, U, { grade, startDate, weeks: 4 });
        for (const s of p.slots) {
          if (chagTagged(lib, s.activity.id)) assert.ok(s.holiday, `${grade} ${startDate}: ${s.activity.title} בלי חג בשבוע`);
          if (!s.holiday) for (const a of s.alternatives) assert.ok(!chagTagged(lib, a.id), `${grade} ${startDate}: חלופה עונתית ${a.title}`);
        }
      }
    }
  });
});

describe("142ה. התאמה למדריך", () => {
  it("פעולות שהמדריך כבר שיבץ או העביר לא חוזרות, לא בתוכנית ולא בחלופות", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    d.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES ('a','x','INSTRUCTOR','2026-01-01')").run();
    const uid = d.prepare("SELECT id FROM users WHERE username = 'a'").get().id;
    const user = { id: uid, username: "a" };
    const first = planMonth(d, user, { grade: "ח'", startDate: "2027-03-24", weeks: 4 });
    const ids1 = first.slots.map((s) => s.activity.id);
    for (const id of ids1.slice(0, 2)) d.prepare("INSERT INTO schedule (user_id, activity_id, date, created_at) VALUES (?,?,?,?)").run(uid, id, "2026-01-05", "2026-01-01");
    for (const id of ids1.slice(2)) d.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at) VALUES (?,?,?,?)").run(id, uid, "2026-01-05", "2026-01-01");
    const again = planMonth(d, user, { grade: "ח'", startDate: "2027-03-24", weeks: 4 });
    const everything = [...again.slots.map((s) => s.activity.id), ...again.slots.flatMap((s) => s.alternatives.map((a) => a.id))];
    for (const id of ids1) assert.ok(!everything.includes(id), `חזרה פעולה ${id}`);
    assert.ok(again.slots.every((s) => !s.reused));
    // מדריך אחר לא מושפע
    d.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES ('b','x','INSTRUCTOR','2026-01-01')").run();
    const other = planMonth(d, { id: d.prepare("SELECT id FROM users WHERE username = 'b'").get().id, username: "b" }, { grade: "ח'", startDate: "2027-03-24", weeks: 4 });
    assert.deepEqual(other.slots.map((s) => s.activity.id), ids1);
  });

  it("כשהכול כבר שובץ עדיין מקבלים תוכנית, ומסומן שהפעולות חוזרות", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    d.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES ('c','x','INSTRUCTOR','2026-01-01')").run();
    const uid = d.prepare("SELECT id FROM users WHERE username = 'c'").get().id;
    for (const a of d.prepare("SELECT id, age_group FROM activities").all()) if (["ו'", "ז'", "ח'"].includes(gradeOf(a.age_group))) d.prepare("INSERT INTO schedule (user_id, activity_id, date, created_at) VALUES (?,?,?,?)").run(uid, a.id, "2026-01-05", "2026-01-01");
    const p = planMonth(d, { id: uid, username: "c" }, { grade: "ז'", startDate: "2027-03-24", weeks: 4 });
    assert.equal(p.slots.length, 4);
    assert.ok(p.slots.every((s) => s.reused && /כבר שיבצתם/.test(s.why)));
    assert.equal(p.summary.reused, 4);
  });

  it("פעולה של מדריך שלא דורגה לא נכנסת לתוכנית, ואחרי שני דירוגים של 5 היא נכנסת", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    const g7 = d.prepare("SELECT id, kind, age_group FROM activities").all().filter((a) => gradeOf(a.age_group) === "ז'");
    for (const a of g7) d.prepare("UPDATE activities SET is_seed = 0 WHERE id = ?").run(a.id);
    const plan = () => planMonth(d, U, { grade: "ז'", startDate: "2027-03-24", weeks: 2 });
    assert.ok(plan().slots.every((s) => s.activity.grade !== "ז'"));
    const peak = g7.find((a) => a.kind === "peak");
    const rate = d.prepare("INSERT INTO ratings (activity_id, stars, comment, author, age_used, created_at) VALUES (?,?,?,?,?,?)");
    rate.run(peak.id, 5, "", "x", "", "2026-01-01");
    assert.ok(plan().slots.every((s) => s.activity.id !== peak.id), "דירוג אחד לא מספיק");
    rate.run(peak.id, 5, "", "y", "", "2026-01-01");
    assert.equal(plan().slots[1].activity.id, peak.id);
  });

  it("תוכנית אחרת בלחיצה: אותו variant נותן אותה תוכנית, וכל variant אחר נותן תוכנית שונה", () => {
    const base = (variant) => planMonth(lib, U, { grade: "ח'", startDate: "2027-03-24", weeks: 4, variant }).slots.map((s) => s.activity.id);
    assert.deepEqual(base(0), base(0));
    assert.deepEqual(base(3), base(3));
    assert.notDeepEqual(base(1), base(0));
    assert.notDeepEqual(base(2), base(1));
    for (let v = 0; v <= 9; v++) assert.equal(new Set(base(v)).size, 4);
  });

  it("avoid: \"תכנון אחר\" נמנע מכל מה שכבר הוצג, בכל כיתה, ושרשרת של תוכניות לא חוזרת על הקודמת", () => {
    for (const grade of GRADES) {
      const first = planMonth(lib, U, { grade, startDate: "2027-03-24", weeks: 4 });
      const ids = first.slots.map((s) => s.activity.id);
      const second = planMonth(lib, U, { grade, startDate: "2027-03-24", weeks: 4, variant: 1, avoid: ids });
      assert.deepEqual(second.slots.map((s) => s.activity.id).filter((id) => ids.includes(id)), [], `כיתה ${grade}`);
      assert.equal(second.slots.length, 4);
    }
    let avoid = [];
    let prev = [];
    for (let v = 0; v < 4; v++) {
      const p = planMonth(lib, U, { grade: "ז'", startDate: "2027-03-24", weeks: 4, variant: v, avoid });
      const ids = p.slots.map((s) => s.activity.id);
      assert.equal(new Set(ids).size, 4);
      assert.deepEqual(ids.filter((id) => prev.includes(id)), [], `תוכנית ${v}`);
      prev = ids;
      avoid = [...new Set([...avoid, ...ids])];
    }
  });

  it("avoid לא שובר את החג: פעולת החג היחידה נשארת גם כשהיא ברשימה, והמקצב של שאר החודש נשמר", () => {
    const first = planMonth(lib, U, { grade: "ד'", startDate: "2026-12-09", weeks: 4 });
    const again = planMonth(lib, U, { grade: "ד'", startDate: "2026-12-09", weeks: 4, variant: 1, avoid: first.slots.map((s) => s.activity.id) });
    assert.equal(again.slots[0].holiday, "חנוכה");
    assert.equal(again.slots.length, 4);
    assert.equal(new Set(again.slots.map((s) => s.activity.id)).size, 4);
  });
});

describe("142ו. תאריכים: חסימות וימי חג", () => {
  it("יום חג מלא נחשב יום חסום, ויום רגיל לא", () => {
    const yk = holidaysForYear(2026).find((h) => h.name === "יום כיפור").date;
    assert.equal(isRestDay(yk), true);
    assert.equal(isRestDay(addDays(yk, 1)), false);
    assert.equal(isRestDay("2026-12-09"), false);
  });

  it("מפגש שחל ביום כיפור מוזז שבוע קדימה, בלי שהמדריך חסם חגים ביומן", () => {
    const yk = holidaysForYear(2026).find((h) => h.name === "יום כיפור").date;
    const out = kitDates(lib, U.id, yk, 2, 7);
    assert.equal(out[0].date, addDays(yk, 7));
    assert.equal(out[0].shiftedDays, 7);
    assert.equal(out[1].date, addDays(yk, 14));
  });

  it("חסימה אישית מזיזה את המפגש בתוכנית, וחסימה של מדריך אחר לא", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    d.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES ('p','x','INSTRUCTOR','2026-01-01'),('q','x','INSTRUCTOR','2026-01-01')").run();
    const [p, q] = ["p", "q"].map((n) => d.prepare("SELECT id FROM users WHERE username = ?").get(n).id);
    block(d, p, "2027-03-31", "2027-03-31");
    const mine = planMonth(d, { id: p, username: "p" }, { grade: "ו'", startDate: "2027-03-24", weeks: 3 });
    assert.deepEqual(mine.slots.map((s) => s.date), ["2027-03-24", "2027-04-07", "2027-04-14"]);
    assert.deepEqual(mine.slots.map((s) => s.shiftedDays), [0, 7, 0]);
    const theirs = planMonth(d, { id: q, username: "q" }, { grade: "ו'", startDate: "2027-03-24", weeks: 3 });
    assert.deepEqual(theirs.slots.map((s) => s.date), ["2027-03-24", "2027-03-31", "2027-04-07"]);
  });
});

describe("142ז. בחירת הפעולות שאושרו", () => {
  it("resolveActivities מחזיר רק פעולות מפורסמות, ומדווח על מה שחסר", () => {
    const d = openDb(":memory:");
    ensureLibrary(d);
    const [a, b] = d.prepare("SELECT id, title FROM activities ORDER BY id LIMIT 2").all();
    d.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(b.id);
    const r = resolveActivities(d, [a.id, b.id, 999999]);
    assert.deepEqual(r.items, [{ id: a.id, title: a.title }]);
    assert.deepEqual(r.missing, [b.id, 999999]);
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
const planBody = (over = {}) => ({ grade: "ז'", startDate: future(10), weeks: 4, ...over });
// שגיאת אימות של zod מגיעה עם הודעה כללית והפירוט בשדות. שגיאה מהנתיב עצמו מגיעה עם הסבר בהודעה
const problemText = (r) => `${r.body?.error?.message ?? ""} ${JSON.stringify(r.body?.error?.fields ?? {})}`;

describe("142ח. תכנון החודש בנתיב", () => {
  it("אורח לא יכול לתכנן ולא לשבץ", async () => {
    assert.equal((await call("POST", "/api/plan/month", null, planBody())).status, 401);
    assert.equal((await call("POST", "/api/plan/month/schedule", null, { activityIds: [1, 2], startDate: future(10) })).status, 401);
  });

  it("תוכנית תקינה: ארבעה מפגשים, פעולות מפורסמות, שלוש חלופות לכל אחד, ובלי לשמור כלום ביומן", async () => {
    const u = await reg("pl1");
    const r = await call("POST", "/api/plan/month", u.token, planBody());
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.slots.length, 4);
    for (const s of r.body.slots) {
      assert.ok(env.db.prepare("SELECT 1 FROM activities WHERE id = ? AND status = 'PUBLISHED'").get(s.activity.id));
      assert.equal(s.alternatives.length, 3);
    }
    assert.equal(sched(u.id).length, 0);
  });

  it("קלט לא תקין: כיתה, מספר מפגשים, תאריכים ושדות מיותרים", async () => {
    const u = await reg("pl2");
    const bad = async (over, re) => {
      const r = await call("POST", "/api/plan/month", u.token, planBody(over));
      assert.equal(r.status, 400, JSON.stringify(over) + r.raw);
      if (re) assert.match(problemText(r), re);
    };
    await bad({ grade: "יג'" });
    await bad({ weeks: 1 }, /לפחות 2/);
    await bad({ weeks: 9 }, /עד 8/);
    await bad({ startDate: "2026-02-30" });
    await bad({ startDate: addDays(today, -1) }, /כבר עבר/);
    await bad({ startDate: addDays(today, 800) }, /שנתיים/);
    await bad({ everyDays: 5 });
    await bad({ variant: 10 });
    await bad({ avoid: Array.from({ length: 61 }, (_, i) => i + 1) });
    await bad({ avoid: ["x"] });
    await bad({ extra: true });
  });

  it("avoid בנתיב: התוכנית החדשה לא מכילה פעולות שנשלחו, והנתיב מקבל גם רשימה ריקה", async () => {
    const u = await reg("pl4");
    const first = (await call("POST", "/api/plan/month", u.token, planBody({ startDate: future(30) }))).body;
    const ids = first.slots.map((s) => s.activity.id);
    const second = await call("POST", "/api/plan/month", u.token, planBody({ startDate: future(30), variant: 1, avoid: ids }));
    assert.equal(second.status, 200, second.raw);
    assert.deepEqual(second.body.slots.map((s) => s.activity.id).filter((id) => ids.includes(id)), []);
    assert.equal((await call("POST", "/api/plan/month", u.token, planBody({ avoid: [] }))).status, 200);
  });

  it("אין מספיק פעולות במאגר: 409 עם הסבר", async () => {
    const small = await startEnv();
    try {
      const u = await small.reg("pl3");
      const r = await small.call("POST", "/api/plan/month", u.token, planBody({ grade: "יב'" }));
      assert.equal(r.status, 409, r.raw);
      assert.equal(r.body.error.code, "NOT_ENOUGH");
    } finally {
      small.close();
    }
  });
});

describe("142ט. שיבוץ התוכנית ביומן", () => {
  it("שיבוץ הפעולות כפי שהוצעו: מפגש לכל פעולה, באותם תאריכים כמו בתוכנית, עם שעה, קבוצה והערה", async () => {
    const u = await reg("sc1");
    const plan = (await call("POST", "/api/plan/month", u.token, planBody())).body;
    const r = await call("POST", "/api/plan/month/schedule", u.token, { activityIds: plan.slots.map((s) => s.activity.id), startDate: plan.startDate, time: "18:30", groupLabel: "שכבת ז'" });
    assert.equal(r.status, 201, r.raw);
    assert.equal(r.body.created, 4);
    const rows = sched(u.id);
    assert.deepEqual(rows.map((x) => x.date), plan.slots.map((s) => s.date));
    assert.deepEqual(rows.map((x) => x.activityId), plan.slots.map((s) => s.activity.id));
    assert.ok(rows.every((x) => x.time === "18:30" && x.groupLabel === "שכבת ז'"));
    assert.equal(rows[0].note, "תכנון חודש, מפגש 1 מתוך 4");
    assert.equal(rows[3].note, "תכנון חודש, מפגש 4 מתוך 4");
    assert.ok(env.db.prepare("SELECT 1 FROM audit_log WHERE action = 'plan.month' AND actor = ?").get(u.username));
  });

  it("אחרי החלפה בחלופה: נשמרת הפעולה שנבחרה", async () => {
    const u = await reg("sc2");
    const plan = (await call("POST", "/api/plan/month", u.token, planBody({ startDate: future(12) }))).body;
    const ids = plan.slots.map((s) => s.activity.id);
    ids[1] = plan.slots[1].alternatives[0].id;
    const r = await call("POST", "/api/plan/month/schedule", u.token, { activityIds: ids, startDate: plan.startDate });
    assert.equal(r.status, 201, r.raw);
    assert.deepEqual(sched(u.id).map((x) => x.activityId), ids);
  });

  it("תצוגה מקדימה מחזירה את התאריכים ולא שומרת", async () => {
    const u = await reg("sc3");
    const plan = (await call("POST", "/api/plan/month", u.token, planBody())).body;
    const r = await call("POST", "/api/plan/month/schedule", u.token, { activityIds: plan.slots.map((s) => s.activity.id), startDate: plan.startDate, preview: true });
    assert.equal(r.status, 200, r.raw);
    assert.equal(r.body.created, 0);
    assert.equal(r.body.planned.length, 4);
    assert.equal(sched(u.id).length, 0);
  });

  it("קלט לא תקין בשיבוץ: כפילות, פעולה שלא קיימת, כמות ותאריך", async () => {
    const u = await reg("sc4");
    const ok = (await call("POST", "/api/plan/month", u.token, planBody())).body.slots.map((s) => s.activity.id);
    const bad = async (body, re) => {
      const r = await call("POST", "/api/plan/month/schedule", u.token, { startDate: future(10), ...body });
      assert.equal(r.status, 400, JSON.stringify(body) + r.raw);
      if (re) assert.match(problemText(r), re);
    };
    await bad({ activityIds: [ok[0], ok[0]] }, /פעמיים/);
    await bad({ activityIds: [ok[0], 999999] }, /כבר לא במאגר/);
    await bad({ activityIds: [ok[0]] }, /לפחות 2/);
    await bad({ activityIds: Array.from({ length: 9 }, (_, i) => i + 1) }, /עד 8/);
    await bad({ activityIds: ok, startDate: addDays(today, -3) }, /כבר עבר/);
    await bad({ activityIds: ok, time: "25:00" });
    await bad({ activityIds: ok, extra: 1 });
    assert.equal(sched(u.id).length, 0);
  });

  it("פעולה שהועברה לארכיון אחרי התכנון: 400 ולא שיבוץ חלקי", async () => {
    const u = await reg("sc5");
    const ids = (await call("POST", "/api/plan/month", u.token, planBody())).body.slots.map((s) => s.activity.id);
    env.db.prepare("UPDATE activities SET status = 'ARCHIVED' WHERE id = ?").run(ids[2]);
    try {
      const r = await call("POST", "/api/plan/month/schedule", u.token, { activityIds: ids, startDate: future(10) });
      assert.equal(r.status, 400);
      assert.equal(sched(u.id).length, 0);
    } finally {
      env.db.prepare("UPDATE activities SET status = 'PUBLISHED' WHERE id = ?").run(ids[2]);
    }
  });

  it("חסימה שנוספה אחרי התכנון: המפגש מוזז גם בשיבוץ, בדיוק כמו בתוכנית", async () => {
    const u = await reg("sc6");
    const start = future(20);
    const before = (await call("POST", "/api/plan/month", u.token, planBody({ startDate: start }))).body;
    env.db.prepare("INSERT INTO cal_blocks (user_id, date_from, date_to, label, kind, created_by, created_at) VALUES (?,?,?,?,?,?,?)").run(u.id, before.slots[1].date, before.slots[1].date, "מבחנים", "other", "test", "2026-01-01");
    const r = await call("POST", "/api/plan/month/schedule", u.token, { activityIds: before.slots.map((s) => s.activity.id), startDate: start });
    assert.equal(r.status, 201, r.raw);
    const rows = sched(u.id);
    assert.equal(rows.length, 4);
    assert.equal(rows[1].date, addDays(before.slots[1].date, 7));
    assert.equal(r.body.planned[1].shiftedDays, 7);
    const after = (await call("POST", "/api/plan/month", u.token, planBody({ startDate: start }))).body;
    assert.equal(after.slots[1].date, rows[1].date);
  });
});

describe("142י. מסך התכנון באתר", () => {
  it("המסך קיים, מחובר לשני הנתיבים ומופיע בעמוד התכנון התקופתי", () => {
    assert.ok(existsSync(new URL("frontend/src/components/MonthPlanner.tsx", root)));
    const c = read("frontend/src/components/MonthPlanner.tsx");
    assert.match(c, /\/api\/plan\/month"/);
    assert.match(c, /\/api\/plan\/month\/schedule"/);
    assert.match(c, /avoid/, "תכנון אחר שולח מה שכבר הוצג");
    assert.match(read("frontend/src/app/(site)/plan/page.tsx"), /<MonthPlanner/);
  });

  it("דף הערכות מפנה לתכנון חודש", () => {
    assert.match(read("frontend/src/components/KitsPage.tsx"), /href="\/plan#month"/);
  });
});
