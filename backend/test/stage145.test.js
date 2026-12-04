// שלב 145: משוב מהשטח. מה שמדריכים רושמים ביומן ההפעלות הפרטי (כמה פעמים, מעורבות 1 עד 3, זמן) והדירוגים מצטברים לרמת ראיה לכל פעולה:
// "נבדקה בשטח", "הופעלה בשטח" או "כדאי לבדוק" (לאדמין בלבד). בודקים את כללי הרמה, את מה שמותר לצאת לכולם (פרטיות), את ה-API (רשימה, פעולה,
// סינון ומיון) ואת הסעיף החדש בלוח בריאות התוכן של האדמין.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ensureLibrary } = await import("../src/library/index.js");
const F = await import("../src/field-evidence.js");
const { startEnv } = await import("./helpers/cal76-env.js");

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

/** שורה גולמית כמו ש-fieldRows מחזיר, עם ברירות מחדל ריקות. */
const S = (o = {}) => ({ id: 1, runs: 0, instructors: 0, engN: 0, eng: 0, tShort: 0, tOk: 0, tLong: 0, ratingN: 0, ratingAvg: 0, ...o });

describe("145א. כללי הרמה", () => {
  it("בלי הפעלות אין רמה", () => {
    assert.deepEqual(F.classify(undefined), { level: null, reasons: [], timing: null });
    assert.deepEqual(F.classify(S()), { level: null, reasons: [], timing: null });
    assert.equal(F.publicField(undefined), null);
  });

  it("פחות משלוש הפעלות, או פחות משני מדריכים, זה רק 'הופעלה'", () => {
    assert.equal(F.classify(S({ runs: 1, instructors: 1 })).level, "tried");
    assert.equal(F.classify(S({ runs: 2, instructors: 2 })).level, "tried");
    assert.equal(F.classify(S({ runs: 9, instructors: 1, engN: 9, eng: 3 })).level, "tried", "מדריך אחד לבדו לא מספיק גם עם הרבה הפעלות");
    assert.equal(F.classify(S({ runs: 3, instructors: 2 })).level, "tested", "בלי עדות שלילית שלוש הפעלות משני מדריכים מספיקות");
  });

  it("מעורבות: 2 ומעלה טובה, בין 1.5 ל-2 לא מספיקה, מתחת ל-1.5 עם שלושה דיווחים מבקשת בדיקה", () => {
    const at = (eng, engN) => F.classify(S({ runs: 4, instructors: 3, engN, eng }));
    assert.equal(at(2.5, 4).level, "tested");
    assert.equal(at(2, 4).level, "tested", "בדיוק 2 עדיין טוב");
    assert.equal(at(1.75, 4).level, "tried");
    assert.equal(at(1.5, 4).level, "tried", "בדיוק 1.5 עוד לא מצוקה");
    const low = at(1.25, 4);
    assert.equal(low.level, "watch");
    assert.deepEqual(low.reasons, ["engagement"]);
    assert.equal(at(1, 2).level, "tried", "שני דיווחים נמוכים לא מספיקים כדי לסמן מצוקה, אבל גם לא כדי לסמן 'נבדקה'");
    assert.equal(at(1, 1).level, "tested", "דיווח מעורבות בודד לא מכריע");
  });

  it("דירוג: 3.5 ומעלה טוב, מתחת ל-3 עם שלושה דירוגים מבקש בדיקה, ושני דירוגים לא משנים", () => {
    const at = (ratingAvg, ratingN) => F.classify(S({ runs: 5, instructors: 3, ratingN, ratingAvg }));
    assert.equal(at(4.2, 3).level, "tested");
    assert.equal(at(3.5, 3).level, "tested");
    assert.equal(at(3.2, 3).level, "tried");
    assert.deepEqual(at(2.67, 3), { level: "watch", reasons: ["rating"], timing: null });
    assert.equal(at(1, 2).level, "tested");
  });

  it("מעורבות ודירוג נמוכים יחד נותנים שתי סיבות, בסדר קבוע", () => {
    const c = F.classify(S({ runs: 6, instructors: 3, engN: 5, eng: 1.2, ratingN: 4, ratingAvg: 2 }));
    assert.equal(c.level, "watch");
    assert.deepEqual(c.reasons, ["engagement", "rating"]);
  });

  it("הערת זמן: שני שליש ומעלה 'ארוך' או 'קצר' (לפחות שלושה דיווחים), והיא לא משנה את הרמה", () => {
    const t = (tShort, tOk, tLong, extra = {}) => F.classify(S({ runs: tShort + tOk + tLong, instructors: 2, engN: 3, eng: 2.6, tShort, tOk, tLong, ...extra }));
    assert.equal(t(0, 1, 4).timing, "long");
    assert.equal(t(0, 1, 4).level, "tested", "פעולה טובה שהזמן שלה ארוך נשארת נבדקה");
    assert.equal(t(3, 2, 0).timing, "short", "בדיוק 0.6");
    assert.equal(t(0, 1, 2).timing, "long");
    assert.equal(t(1, 1, 1).timing, null);
    assert.equal(t(0, 1, 1, { runs: 3 }).timing, null, "פחות משלושה דיווחי זמן");
    assert.equal(F.classify(S({ runs: 2, instructors: 1, tLong: 2 })).timing, null, "בלי מספיק הפעלות אין הערה");
  });
});

describe("145ב. מה יוצא לכולם", () => {
  it("פעולה שנבדקה: מספרים מצטברים בלבד, ממוצע מעוגל לספרה אחת", () => {
    const p = F.publicField(S({ runs: 5, instructors: 3, engN: 4, eng: 2.6667, tShort: 0, tOk: 4, tLong: 1 }));
    assert.deepEqual(p, { level: "tested", runs: 5, instructors: 3, engagement: { average: 2.7, n: 4 }, timing: { short: 0, ok: 4, long: 1 } });
  });

  it("פעולה שרק הופעלה: מספר הפעלות ומספר מדריכים, בלי ממוצעים", () => {
    assert.deepEqual(F.publicField(S({ runs: 2, instructors: 1, engN: 2, eng: 3, tOk: 2 })), { level: "tried", runs: 2, instructors: 1 });
  });

  it("פעולה שמבקשת בדיקה מוצגת לכולם כרגיל, בלי להסגיר את הבעיה", () => {
    const row = S({ runs: 6, instructors: 3, engN: 5, eng: 1.1, ratingN: 3, ratingAvg: 2 });
    assert.equal(F.classify(row).level, "watch");
    assert.deepEqual(F.publicField(row), { level: "tried", runs: 6, instructors: 3 });
  });

  it("בלי מספיק דיווחי מעורבות או זמן, הם לא מוצגים גם בפעולה שנבדקה", () => {
    const p = F.publicField(S({ runs: 3, instructors: 2, engN: 1, eng: 3, tOk: 2 }));
    assert.equal(p.level, "tested");
    assert.ok(!("engagement" in p), "דיווח מעורבות בודד היה חושף מדריך");
    assert.ok(!("timing" in p));
  });

  it("אף תשובה ציבורית לא כוללת שדה מעבר לרשימה הקבועה", () => {
    const allowed = new Set(["level", "runs", "instructors", "engagement", "timing"]);
    for (const row of [S({ runs: 1, instructors: 1 }), S({ runs: 5, instructors: 3, engN: 4, eng: 2.5, tOk: 5 }), S({ runs: 6, instructors: 3, engN: 5, eng: 1, ratingN: 3, ratingAvg: 1 })]) {
      for (const k of Object.keys(F.publicField(row))) assert.ok(allowed.has(k), k);
    }
  });
});

describe("145ג. הצטברות מהמסד", () => {
  const db = openDb(":memory:");
  ensureLibrary(db);
  const ids = db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' ORDER BY id LIMIT 4").all().map((r) => r.id);
  const [A, B, C, D] = ids;
  const run = (activityId, userId, engagement = null, timing = null, day = "2026-11-02") =>
    db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, engagement, timing, created_at) VALUES (?,?,?,?,?,?)").run(activityId, userId, day, engagement, timing, new Date().toISOString());
  const rate = (activityId, stars) => db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(activityId, stars, new Date().toISOString());

  run(A, 1, 3, "ok");
  run(A, 1, 3, "ok");
  run(A, 2, 2, "long");
  run(A, 3, null, null);
  rate(A, 5);
  rate(A, 4);
  run(B, 1, 1, "short");
  rate(C, 5); // דירוג בלי הפעלות אינו ראיה מהשטח

  it("ספירת הפעלות, מדריכים שונים, דיווחי מעורבות (בלי ריקים), זמן ודירוגים", () => {
    const row = F.fieldRows(db).get(A);
    assert.equal(row.runs, 4);
    assert.equal(row.instructors, 3);
    assert.equal(row.engN, 3, "הפעלה בלי דיווח מעורבות לא נספרת בממוצע");
    assert.ok(Math.abs(row.eng - 8 / 3) < 1e-9);
    assert.deepEqual([row.tShort, row.tOk, row.tLong], [0, 2, 1]);
    assert.equal(row.ratingN, 2);
    assert.equal(row.ratingAvg, 4.5);
  });

  it("פעולה עם דירוגים בלי הפעלות לא נכנסת, ופעולה בלי כלום לא נכנסת", () => {
    const m = F.fieldRows(db);
    assert.ok(!m.has(C));
    assert.ok(!m.has(D));
    assert.deepEqual([...m.keys()].sort((a, b) => a - b), [A, B].sort((a, b) => a - b));
  });

  it("ביקשנו מזהים מסוימים: רק הם חוזרים, ורשימה ריקה לא מפילה", () => {
    assert.deepEqual([...F.fieldRows(db, [B]).keys()], [B]);
    assert.equal(F.fieldRows(db, []).size, 0);
    assert.equal(F.fieldRows(db, [999999]).size, 0);
  });

  it("publicFieldFor ו-testedIds מסכמים את אותו הדבר, והזיכרון מתעדכן אחרי הפעלה חדשה", () => {
    assert.deepEqual(F.testedIds(db), [A], "A: 4 הפעלות מ-3 מדריכים, מעורבות 2.7, דירוג 4.5");
    assert.equal(F.publicFieldFor(db, [A, B, C, D]).get(A).level, "tested");
    assert.equal(F.publicFieldFor(db, [A, B, C, D]).get(B).level, "tried");
    run(B, 2, 3, "ok");
    run(B, 3, 3, "ok");
    assert.deepEqual(F.testedIds(db), [A, B].sort((a, b) => a - b), "B הגיעה ל-3 הפעלות מ-3 מדריכים ומעורבות 2.33");
    for (let u = 10; u < 14; u++) run(A, u, 1, "ok");
    assert.deepEqual(F.testedIds(db), [B], "A ירדה: מעורבות ממוצעת 1.8 אחרי ארבע הפעלות חלשות, ולכן היא כבר לא נבדקה");
  });
});

/** הכנה לבדיקות ה-API הציבורי: שלושה מדריכים ורישומי הפעלה על ארבע פעולות. */
const setupApi = async () => {
  const env = await startEnv();
  after(() => env.close());
  ensureLibrary(env.db);
  const pick = env.db.prepare("SELECT id, age_group AS age, title FROM activities WHERE status = 'PUBLISHED' ORDER BY id LIMIT 6").all();
  const [A, B, C, D] = pick;
  const SECRET_NOTE = "הערה-פרטית-אלף";
  const SECRET_GROUP = "קבוצת-סודית-בית";
  const u1 = await env.reg("field1");
  const u2 = await env.reg("field2");
  const u3 = await env.reg("field3");
  const log = async (u, act, engagement, timing = "ok") => {
    const r = await env.call("POST", `/api/activities/${act.id}/runs`, u.token, { ranOn: "2026-11-20", engagement, timing, groupLabel: SECRET_GROUP, worked: SECRET_NOTE, changeNext: SECRET_NOTE, notes: SECRET_NOTE });
    assert.equal(r.status, 201, r.raw);
    return r.body.id;
  };
  // A נבדקה (3 הפעלות משני מדריכים, מעורבות 2.7), B מבקשת בדיקה (מעורבות 1), C רק הופעלה, D בלי כלום
  await log(u1, A, 3);
  await log(u1, A, 3);
  await log(u2, A, 2);
  await log(u1, B, 1, "long");
  await log(u2, B, 1, "long");
  await log(u3, B, 1, "long");
  const runC = await log(u1, C, 3);
  /** כל פעולות המאגר, עמוד אחרי עמוד (הרשימה ברירת המחדל מציגה את החדשות ראשונות, והפעולות שבדקנו ישנות). */
  const items = async () => {
    const out = [];
    for (let page = 1; ; page++) {
      const r = (await env.call("GET", `/api/activities?pageSize=50&page=${page}`)).body;
      out.push(...r.items);
      if (out.length >= r.total) return out;
    }
  };
  const byId = (list, id) => list.find((x) => x.id === id);
  return { env, pick, A, B, C, D, u1, u2, u3, runC, log, items, byId, SECRET_NOTE, SECRET_GROUP };
};
const API = await setupApi();

describe("145ד. ה-API הציבורי: field ברשימה ובפרטי הפעולה, סינון, מיון ופרטיות", () => {
  const { env, pick, A, B, C, D, u1, u2, u3, runC, log, items, byId, SECRET_NOTE, SECRET_GROUP } = API;

  it("הרשימה מחזירה field לכל פעולה: null בלי הפעלות", async () => {
    const list = await items();
    assert.deepEqual(byId(list, A.id).field, { level: "tested", runs: 3, instructors: 2, engagement: { average: 2.7, n: 3 }, timing: { short: 0, ok: 3, long: 0 } });
    assert.deepEqual(byId(list, C.id).field, { level: "tried", runs: 1, instructors: 1 });
    assert.equal(byId(list, D.id).field, null);
    assert.equal(byId(list, A.id).runCount, 3, "הספירה הקיימת נשארה");
  });

  it("פעולה שמבקשת בדיקה מוצגת לכולם כ'הופעלה' בלבד", async () => {
    const f = byId(await items(), B.id).field;
    assert.deepEqual(f, { level: "tried", runs: 3, instructors: 3 });
  });

  it("פרטי הפעולה כוללים את אותו field", async () => {
    const d = await env.call("GET", `/api/activities/${A.id}`);
    assert.equal(d.status, 200);
    assert.equal(d.body.field.level, "tested");
    assert.equal(d.body.field.instructors, 2);
    assert.equal((await env.call("GET", `/api/activities/${D.id}`)).body.field, null);
  });

  it("פרטיות: שמות, הערות, שם קבוצה ומזהי משתמש לא מופיעים באף תשובה ציבורית", async () => {
    const bodies = [
      (await env.call("GET", "/api/activities?pageSize=50")).raw,
      (await env.call("GET", `/api/activities/${A.id}`)).raw,
      (await env.call("GET", "/api/activities?field=1")).raw,
      (await env.call("GET", "/api/activities?fields=summary&pageSize=50")).raw,
    ];
    for (const raw of bodies) {
      for (const secret of [SECRET_NOTE, SECRET_GROUP, u1.username, u2.username, u1.name]) assert.ok(!raw.includes(secret), `נחשף: ${secret}`);
      assert.ok(!/"user_?[iI]d"/.test(raw), "אין מזהה משתמש בתשובה");
    }
  });

  it("רשימה קלה (fields=summary) כוללת field", async () => {
    const r = await env.call("GET", `/api/activities?fields=summary&ids=${A.id},${D.id}`);
    assert.equal(byId(r.body.items, A.id).field.level, "tested");
    assert.equal(byId(r.body.items, D.id).field, null);
  });

  it("מסנן field=1: רק מה שנבדקה בשטח, ומתאים בדיוק לרמה בכל הרשימה", async () => {
    const only = await env.call("GET", "/api/activities?field=1&pageSize=50");
    assert.equal(only.status, 200);
    assert.deepEqual(only.body.items.map((x) => x.id), [A.id]);
    assert.equal(only.body.total, 1);
    const all = (await items()).filter((x) => x.field?.level === "tested").map((x) => x.id);
    assert.deepEqual(only.body.items.map((x) => x.id), all);
  });

  it("המסנן משתלב עם שאר המסננים ועם חיפוש חופשי", async () => {
    const withAge = await env.call("GET", `/api/activities?field=1&age=${encodeURIComponent(A.age)}`);
    assert.deepEqual(withAge.body.items.map((x) => x.id), [A.id]);
    const otherAge = pick.find((x) => x.age !== A.age);
    assert.equal((await env.call("GET", `/api/activities?field=1&age=${encodeURIComponent(otherAge.age)}`)).body.total, 0);
    const q = await env.call("GET", `/api/activities?field=1&q=${encodeURIComponent(A.title)}`);
    assert.deepEqual(q.body.items.map((x) => x.id), [A.id]);
    const miss = await env.call("GET", `/api/activities?field=1&q=${encodeURIComponent(C.title)}`);
    assert.ok(!miss.body.items.some((x) => x.id === C.id), "C רק הופעלה, ולכן לא בסינון");
  });

  it("מיון field: מה שנבדקה קודם, אחר כך לפי מספר המדריכים שהפעילו", async () => {
    const r = await env.call("GET", "/api/activities?sort=field&pageSize=4");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items.slice(0, 3).map((x) => x.id), [A.id, B.id, C.id], "A נבדקה, B הופעלה על ידי שלושה מדריכים, C על ידי אחד");
  });

  it("ערכים לא חוקיים נדחים", async () => {
    assert.equal((await env.call("GET", "/api/activities?field=2")).status, 400);
    assert.equal((await env.call("GET", "/api/activities?sort=fields")).status, 400);
  });

  it("הפעלה חדשה משנה את הרשימה מיד, ומחיקת הפעלה מחזירה אחורה", async () => {
    assert.equal(byId(await items(), C.id).field.level, "tried");
    await log(u3, C, 3);
    await log(u3, C, 3);
    const after = byId(await items(), C.id).field;
    assert.equal(after.level, "tested", "3 הפעלות משני מדריכים, מעורבות 3");
    assert.deepEqual((await env.call("GET", "/api/activities?field=1&pageSize=50")).body.items.map((x) => x.id).sort((a, b) => a - b), [A.id, C.id].sort((a, b) => a - b));
    const del = await env.call("DELETE", `/api/runs/${runC}`, u1.token);
    assert.equal(del.status, 200);
    assert.equal(byId(await items(), C.id).field.level, "tried", "אחרי המחיקה: שתי הפעלות בלבד");
  });
});

/** הכנה לבדיקות האדמין: ארבע פעולות במצבים שונים. */
const setupAdmin = async () => {
  const env = await startEnv();
  after(() => env.close());
  ensureLibrary(env.db);
  const [A, B, C, D] = env.db.prepare("SELECT id, title FROM activities WHERE status = 'PUBLISHED' ORDER BY id LIMIT 4").all();
  const mkRun = (act, user, engagement, timing = "ok") =>
    env.db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, engagement, timing, notes, created_at) VALUES (?,?,?,?,?,?,?)").run(act, user, "2026-11-10", engagement, timing, "פרטי-אסור-לחשוף", new Date().toISOString());
  // A: נבדקה, מועמדת לחותמת. B: מבקשת בדיקה (מעורבות נמוכה, זמן ארוך). C: הופעלה בלבד. D: כלום
  for (const [u, e] of [[1, 3], [2, 3], [3, 2], [4, 3]]) mkRun(A.id, u, e);
  for (const u of [1, 2, 3, 4]) mkRun(B.id, u, 1, "long");
  for (let i = 0; i < 3; i++) env.db.prepare("INSERT INTO ratings (activity_id, stars, created_at) VALUES (?,?,?)").run(B.id, 2, new Date().toISOString());
  mkRun(C.id, 1, 2);
  const health = async () => (await env.call("GET", "/api/admin/content-health", env.adminTok)).body;
  return { env, A, B, C, D, mkRun, health };
};
const ADM = await setupAdmin();

describe("145ה. אדמין: סעיף השטח בלוח בריאות התוכן", () => {
  const { env, A, B, C, mkRun, health } = ADM;

  it("הסעיף כולל ספירות לפי רמה, והסכום הוא כל הפעולות שבמאגר", async () => {
    const h = await health();
    assert.deepEqual(h.field.counts, { tested: 1, tried: 1, watch: 1, none: h.total - 3 });
    assert.deepEqual(h.field.thresholds, { runs: 3, instructors: 2 });
    assert.equal(h.field.stamped, 0);
  });

  it("מועמדת לחותמת: נבדקה ועדיין בלי חותמת של הצוות, עם מספרים בלבד", async () => {
    const f = (await health()).field;
    assert.equal(f.candidatesTotal, 1);
    assert.deepEqual(f.candidates.map((x) => x.id), [A.id]);
    const c = f.candidates[0];
    assert.equal(c.runs, 4);
    assert.equal(c.instructors, 4);
    assert.deepEqual(c.engagement, { average: 2.8, n: 4 });
    assert.equal(c.rating, null);
    assert.deepEqual(c.reasons, []);
  });

  it("פעולה שמבקשת בדיקה: הסיבות בעברית, ובנפרד הערת הזמן", async () => {
    const f = (await health()).field;
    assert.deepEqual(f.watch.map((x) => x.id), [B.id]);
    const w = f.watch[0];
    assert.deepEqual(w.reasons.map((r) => r.key), ["engagement", "rating"]);
    assert.ok(w.reasons.every((r) => /[א-ת]/.test(r.label)));
    assert.deepEqual(w.rating, { average: 2, count: 3 });
    assert.deepEqual(f.timing.map((x) => [x.id, x.timing]), [[B.id, "long"]]);
    assert.match(f.timing[0].label, /ארוך/);
  });

  it("בלי הערות, שמות או מזהי משתמש בתשובה", async () => {
    const raw = (await env.call("GET", "/api/admin/content-health", env.adminTok)).raw;
    assert.ok(!raw.includes("פרטי-אסור-לחשוף"));
    assert.ok(!/"user_?[iI]d"/.test(raw));
  });

  it("הענקת חותמת דרך הנתיב הקיים מורידה את הפעולה מהמועמדות ומעדכנת את הספירה מיד", async () => {
    const put = await env.call("PUT", `/api/admin/security/stamps/${A.id}`, env.adminTok, { verified: true, note: "נבדקה בשטח: 4 מדריכים" });
    assert.equal(put.status, 200);
    const f = (await health()).field;
    assert.equal(f.candidatesTotal, 0);
    assert.equal(f.stamped, 1);
    assert.equal((await env.call("GET", `/api/activities/${A.id}`)).body.verified.note, "נבדקה בשטח: 4 מדריכים");
    // והסרת החותמת מחזירה אותה
    await env.call("PUT", `/api/admin/security/stamps/${A.id}`, env.adminTok, { verified: false });
    assert.equal((await health()).field.candidatesTotal, 1);
  });

  it("רשימות ארוכות נחתכות, והסך הכול נשאר מדויק", async () => {
    const ids = env.db.prepare("SELECT id FROM activities WHERE status = 'PUBLISHED' ORDER BY id LIMIT 14 OFFSET 4").all().map((r) => r.id);
    for (const id of ids) for (const u of [1, 2, 3]) mkRun(id, u, 3);
    const f = (await health()).field;
    assert.equal(f.candidatesTotal, 15);
    assert.equal(f.candidates.length, 8);
    assert.ok(f.candidates.every((c, i, a) => i === 0 || a[i - 1].instructors >= c.instructors), "ממוינות לפי מספר המדריכים");
  });

  it("הלוח כולו עדיין נשמר בזיכרון, והסעיף משתנה כשנוספת הפעלה", async () => {
    const before = (await health()).field.counts;
    mkRun(C.id, 2, 3);
    mkRun(C.id, 3, 3);
    const after = (await health()).field.counts;
    assert.equal(after.tested, before.tested + 1, "C הגיעה ל-3 הפעלות משלושה מדריכים");
    assert.equal(after.tried, before.tried - 1);
  });
});

const wire = await startEnv();
after(() => wire.close());
ensureLibrary(wire.db);

describe("145ו. חיבור לאתר: ספרייה, עמוד פעולה, תזכורות, יומן ופרטיות", () => {
  const lib = read("frontend/src/components/Library.tsx");
  const ev = read("frontend/src/components/h145/FieldEvidence.tsx");

  it("הספרייה: תג בכרטיס, סינון 'נבדקו בשטח בלבד' ומיון 'הכי נבדקו בשטח', כולם נשמרים בכתובת ובחיפוש השמור", () => {
    assert.match(lib, /import \{ FieldChip \} from "\.\/h145\/FieldEvidence"/);
    assert.match(lib, /\{a\.field\?\.level === "tested" && \(\s*<p className="field-line">\s*<FieldChip f=\{a\.field\} \/>/);
    assert.match(lib, /<option value="field">הכי נבדקו בשטח<\/option>/);
    assert.match(lib, /<span>נבדקו בשטח בלבד<\/span>/);
    // המסנן חי באותו מצב כמו שאר המסננים המתקדמים, ולכן נכנס לכתובת, לקישור ולחיפוש שמור
    assert.match(lib, /field: boolean;/);
    assert.match(lib, /access: \[\], field: false \}/);
    assert.match(lib, /if \(adv\.field\) p\.set\("field", "1"\)/);
    assert.match(lib, /field: g\("field"\) === "1"/);
    assert.match(lib, /const hasFilters = !!\([^)]*adv\.field\)/, "בלי זה כפתור 'ניקוי סינון' לא מופיע כשהמסנן פעיל");
  });

  it("הערכים שהספרייה שולחת הם בדיוק מה שהשרת מקבל", () => {
    const sorts = [...lib.matchAll(/<option value="([a-z]+)">/g)].map((m) => m[1]);
    assert.ok(sorts.includes("field"));
    // מיון שהאתר מציע חייב להיות ברשימה של השרת, אחרת השרת מחזיר 400 והספרייה מציגה שגיאה
    const validate = read("backend/src/validate.js");
    for (const s of ["field", "popular", "rating", "duration", "title"]) assert.match(validate, new RegExp(`"${s}"`), s);
    assert.match(validate, /field: z\.enum\(\["1"\]\)\.optional\(\)/);
  });

  it("עמוד הפעולה מציג את הראיה, מחוץ להדפסה", () => {
    assert.match(read("frontend/src/components/ActivityPage.tsx"), /<FieldEvidence f=\{a\.field\} \/>/);
    assert.match(ev, /field-evidence no-print/g);
    assert.equal((ev.match(/no-print/g) || []).length, 2, "גם הגרסה הקצרה וגם המלאה");
  });

  it("הטקסט באתר זהה לכללים בשרת: שלוש הפעלות, שני מדריכים", () => {
    assert.equal(F.FIELD.MIN_RUNS, 3);
    assert.equal(F.FIELD.MIN_INSTRUCTORS, 2);
    assert.match(ev, /נדרשות שלוש הפעלות משני מדריכים לפחות/, "שינוי הסף בשרת מחייב לעדכן את הטקסט");
    const mirror = /FIELD_MIN = \{ runs: (\d+), instructors: (\d+) \}/.exec(ev);
    assert.ok(mirror, "האתר שומר עותק של הספים");
    assert.deepEqual([Number(mirror[1]), Number(mirror[2])], [F.FIELD.MIN_RUNS, F.FIELD.MIN_INSTRUCTORS], "הספים באתר זהים לשרת");
    // פעולה שהגיעה לסף אבל מסומנת (watch) מוצגת לכולם כ'הופעלה', בלי המשפט שחסרים רישומים
    assert.match(ev, /\{enough \? "" : " עוד אין מספיק רישומים/);
    assert.match(read("frontend/src/components/h145/AdminFieldSection.tsx"), /f\.thresholds\.runs/, "באדמין הסף נקרא מהשרת");
  });

  it("התג נשאר קצר ולא מציג מספרים של מדריך בודד: רק כמה מדריכים", () => {
    assert.match(ev, /נבדקה בשטח \(\{instructorsText\(f\.instructors\)\}\)/);
    assert.ok(!/notes|groupLabel|worked|changeNext/.test(ev), "הרכיב הציבורי לא נוגע בשדות הפרטיים של היומן");
    const types = read("frontend/src/lib/types.ts");
    const summary = /export interface FieldSummary \{([^}]*)\}/.exec(types)[1];
    assert.ok(!/notes|group|worked|changeNext|user/i.test(summary), "הטיפוס הציבורי כולל רק מספרים מצטברים");
  });

  it("תזכורת 'לתיעוד': שלוש לחיצות רושמות הפעלה עם מעורבות, גם בלי קליטה", () => {
    const rb = read("frontend/src/components/RemindersBanner.tsx");
    assert.match(rb, /r\.type === "log" && r\.activityId && <QuickLog reminder=\{r\} onDone=\{load\} \/>/);
    assert.match(rb, /לתיעוד מלא/, "הרישום המלא נשאר זמין");
    const ql = read("frontend/src/components/h145/QuickLog.tsx");
    assert.match(ql, /sendOrQueue\(\{ method: "POST", path: `\/api\/activities\/\$\{reminder\.activityId\}\/runs`, body: \{ ranOn: reminder\.date, engagement \}/);
    for (const [v, label] of [[3, "הרבה"], [2, "בינוני"], [1, "מעט"]]) assert.match(ql, new RegExp(`value: ${v}, label: "${label}"`));
    assert.match(ql, /role="group" aria-label=\{`כמה החניכים השתתפו ב\$\{reminder\.title\}`\}/);
  });

  it("הרישום המהיר מתקבל בשרת כמו הרישום המלא, ומגיע לתג", async () => {
    const u = await wire.reg("ql145");
    const a = (await wire.call("GET", "/api/activities?pageSize=1")).body.items[0];
    const today = new Date().toISOString().slice(0, 10);
    const r = await wire.call("POST", `/api/activities/${a.id}/runs`, u.token, { ranOn: today, engagement: 3 });
    assert.equal(r.status, 201);
    assert.equal(r.body.engagement, 3);
    assert.ok(!r.body.groupLabel, "בלי קבוצה ובלי הערות זה עדיין רישום תקין");
  });

  it("חיפוש שמור בחשבון שומר את 'נבדקו בשטח' ואת המיון, וסופר חדשים בלי להיכשל", async () => {
    const u = await wire.reg("saved145");
    const ok = await wire.call("POST", "/api/me/saved-searches", u.token, { name: "נבדקו בשטח", qs: "field=1&sort=field" });
    assert.equal(ok.status, 201, ok.raw);
    assert.match(ok.body.qs, /(^|&)field=1(&|$)/);
    assert.match(ok.body.qs, /(^|&)sort=field(&|$)/);
    const list = await wire.call("GET", "/api/me/saved-searches", u.token);
    assert.equal(list.status, 200);
    assert.equal(typeof list.body[0].fresh, "number");
    // ערך לא מוכר נדחה כמו בכל מסנן אחר, ולא נשמר חיפוש שבור
    assert.equal((await wire.call("POST", "/api/me/saved-searches", u.token, { name: "שבור", qs: "field=2" })).status, 400);
  });

  it("היומן והפרטיות אומרים במפורש מה יוצא החוצה", () => {
    assert.match(read("frontend/src/components/RunsLog.tsx"), /הרישום שלכם פרטי\. רק מספרים מצטברים, בלי שם, נגזרים ממנו/);
    const privacy = read("frontend/src/components/PrivacyPage.tsx");
    assert.match(privacy, /תיעוד ההפעלה \(שם הקבוצה, מה עבד ומה לשנות\) פרטי\. רק מספרים מצטברים נגזרים ממנו ומוצגים לכולם, בלי שם/);
  });

  it("כרטיס האדמין: 'מה השטח אומר' בתוך בריאות התוכן, עם חותמת לאדמין הראשי בלבד", () => {
    const ch = read("frontend/src/components/h144/AdminContentHealth.tsx");
    assert.match(ch, /import \{ AdminFieldSection \} from "\.\.\/h145\/AdminFieldSection"/);
    assert.match(ch, /<AdminFieldSection d=\{d\} onChanged=\{load\} \/>/);
    const s = read("frontend/src/components/h145/AdminFieldSection.tsx");
    for (const part of ["מה השטח אומר", "מועמדות לחותמת הצוות", "כדאי לבדוק", "הערות על הזמן", "מתן חותמת"]) assert.ok(s.includes(part), part);
    assert.match(s, /\/api\/admin\/security\/stamps\/\$\{x\.id\}/);
    // נתיב החותמת שייך לאזור 'security', שמנהל תוכן לא מורשה אליו, ולכן הכפתור רק לאדמין הראשי
    assert.match(s, /effectiveStaffOf\(user\?\.staffRole\) === "SUPER"/);
    assert.match(s, /\{canStamp && \(\s*<button/);
    // אחרי הענקת חותמת הכפתור נעלם מהרשימה, והמיקוד עובר להודעה
    assert.match(s, /msgRef\.current\?\.focus\(\)/);
    assert.match(s, /role=\{msg && !msg\.ok \? "alert" : "status"\}/);
  });

  it("אזור 'security' באמת סגור למנהל תוכן (ההנחה שמאחורי הכפתור)", async () => {
    const c = await wire.call("POST", "/api/admin/users", wire.adminTok, { username: "content145", displayName: "תוכן צוות", role: "ADMIN", staffRole: "CONTENT", password: "staff-pass-1234" });
    assert.equal(c.status, 201);
    const l = await wire.call("POST", "/api/auth/login", null, { username: "content145", password: "staff-pass-1234" });
    const tok = (await wire.call("POST", "/api/auth/change-password", l.body.token, { currentPassword: "staff-pass-1234", newPassword: "staff-pass-5678" })).body.token;
    const a = (await wire.call("GET", "/api/activities?pageSize=1")).body.items[0];
    assert.equal((await wire.call("GET", "/api/admin/content-health", tok)).status, 200, "רואה את הכרטיס");
    assert.equal((await wire.call("PUT", `/api/admin/security/stamps/${a.id}`, tok, { verified: true, note: "x" })).status, 403, "אבל לא נותן חותמת");
  });

  it("DesignFX: המשקיף על מחלקות <html> לא מפעיל את עצמו (תקע את הדף בלחיצה הראשונה בדפדפן שמיישם את classList לפי התקן)", () => {
    const fx = read("frontend/src/components/DesignFX.tsx");
    const at = fx.indexOf("new MutationObserver(");
    assert.ok(at > 0);
    const body = fx.slice(at, fx.indexOf("mo.observe(", at));
    // ההשוואה לערכה הקודמת באה לפני כל כתיבה למחלקות, ושתי המחלקות שהמשקיף עצמו או המקלדת מחליפים לא נחשבות שינוי ערכה
    assert.match(fx, /c !== "theme-anim" && c !== "kbd"/);
    assert.match(fx, /\.dataset\.palette \?\? ""/, "גם ערכת הצבעים נספרת");
    assert.ok(body.indexOf("if (now === lastTheme) return;") > 0, "אין תגובה בלי שינוי אמיתי");
    assert.ok(body.indexOf("if (now === lastTheme) return;") < body.indexOf('classList.add("theme-anim")'), "ההשוואה קודמת לכתיבה");
  });

  it("העיצוב: תג, מסגרת ראיה ורישום מהיר מוגדרים, והתג לא מסתמך על צבע בלבד", () => {
    const css = read("frontend/src/app/globals.css");
    for (const sel of [".field-chip", "div.field-evidence", ".quick-log", ".ch145-msg", ".ch145-reason"]) assert.ok(css.includes(sel), sel);
    assert.match(ev, /<span aria-hidden="true">✔ <\/span>נבדקה בשטח/, "סימן ✔ וטקסט, לא רק צבע");
    assert.match(css, /@media \(forced-colors: active\) \{\s*\.field-chip, div\.field-evidence \{ border-color: CanvasText; \}/);
  });

  it("הנתיב מופיע במפרט ה-API עם המסנן והמיון החדשים, ויש רשומה ביומן השלבים", () => {
    const spec = read("docs/openapi.json");
    assert.ok(JSON.parse(spec).paths["/api/activities"], "הריצו npm run docs:api");
    assert.match(read("docs/STAGES-LOG.md"), /^## 145 - /m);
  });
});
