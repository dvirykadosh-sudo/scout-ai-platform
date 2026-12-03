// שלב 80 (עזרי הלקוח): אותם קבצים שהדפדפן טוען, נבדקים ישירות בלי דפדפן.
// גלגל עם משקלים, מחולל קבוצות מאוזנות, חידון בלי אינטרנט, עורך השאלות ושעון השרת מול שעון המכשיר.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as W from "../../frontend/src/lib/wheel80.ts";
import * as T from "../../frontend/src/lib/teams80.ts";
import * as Q from "../../frontend/src/lib/quiz80.ts";
import * as O from "../../frontend/src/lib/offline80.ts";
import { cleanQuestion, normalizeCode as serverNormalize, CODE_RE } from "../src/qz80-core.js";

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("80כ. גלגל מזל עם משקלים", () => {
  it("parseWheel: משקל אחרי כוכבית, איקס או כפל; ברירת מחדל 1; תקרה; בלי שורות ריקות", () => {
    const items = W.parseWheel("שיר *3\n  ריקוד ×2 \n\nקפיצות x5\nסתם\nחתיכה * 99\nx3\nשלוש כוכביות *0");
    assert.deepEqual(items.map((i) => [i.label, i.weight]), [["שיר", 3], ["ריקוד", 2], ["קפיצות", 5], ["סתם", 1], ["חתיכה", W.WEIGHT_MAX], ["x3", 1], ["שלוש כוכביות", 1]]);
    assert.equal(items[0].raw, "שיר *3");
  });
  it("תקרת 16 אפשרויות ואורך תווית", () => {
    const many = Array.from({ length: 30 }, (_, i) => `אפשרות ${i}`).join("\n");
    assert.equal(W.parseWheel(many).length, 16);
    assert.equal(W.parseWheel("א".repeat(200))[0].label.length, 60);
  });
  it("זוויות הפלחים מסתכמות ב-360 והפלח פרופורציוני למשקל", () => {
    const items = W.parseWheel("א *3\nב\nג *2");
    const s = W.sliceAngles(items);
    assert.equal(Math.round(s.reduce((x, y) => x + y.size, 0)), 360);
    assert.ok(Math.abs(s[0].size - 180) < 1e-9);
    assert.ok(Math.abs(s[1].size - 60) < 1e-9);
    assert.ok(Math.abs(s[2].size - 120) < 1e-9);
    assert.equal(s[1].start, 180);
  });
  it("בחירה לפי משקל: ההתפלגות קרובה למשקלים (מדגם גדול עם זרע קבוע)", () => {
    const items = W.parseWheel("נדיר\nרגיל *3\nשכיח *6");
    const rnd = seeded(7);
    const hits = [0, 0, 0];
    const N = 20000;
    for (let i = 0; i < N; i++) hits[W.pickWeighted(items, rnd)]++;
    const expected = [0.1, 0.3, 0.6];
    hits.forEach((h, i) => assert.ok(Math.abs(h / N - expected[i]) < 0.02, `${items[i].label}: ${h / N}`));
  });
  it("הגלגל נעצר בדיוק על מי שנבחר: לכל נבחר ולכל סטייה, בכל משקל", () => {
    const items = W.parseWheel("א *4\nב\nג *7\nד *2\nה");
    for (let winner = 0; winner < items.length; winner++) for (const jitter of [-0.35, -0.1, 0, 0.2, 0.35, 9, -9]) for (const turns of [3, 5, 8]) {
      const target = W.spinTargetW(items, winner, turns, jitter);
      assert.equal(W.landingW(target, items), winner, `winner=${winner} jitter=${jitter}`);
      assert.equal(W.landingW(target + 720, items), winner, "סיבובים מלאים לא משנים");
    }
  });
  it("בלי משקלים זה בדיוק הגלגל הרגיל (פלחים שווים)", () => {
    const items = W.parseWheel("א\nב\nג\nד");
    assert.deepEqual(W.sliceAngles(items).map((s) => s.size), [90, 90, 90, 90]);
    assert.equal(W.landingW(-135, items), 1);
  });
  it("הסרת הנבחר שומרת את המשקלים של השאר; גלגל ריק או בלי משקל לא קורס", () => {
    const items = W.parseWheel("א *3\nב\nג *2");
    assert.equal(W.withoutItem(items, 1), "א *3\nג *2");
    assert.equal(W.pickWeighted([], seeded(1)), -1);
    assert.equal(W.landingW(100, []), 0);
    assert.equal(W.percentOf(items, 0), 50);
    assert.equal(W.percentOf(items, 9), 0);
  });
});

describe("80ל. מחולל קבוצות מאוזנות", () => {
  it("parsePeople: שם, עד שלוש תכונות, ותגית אחרי #", () => {
    const { people, cut } = T.parsePeople("דנה 4 2 #ו\nיוסי כהן 3\n\nרוני\nאבי 5 5 5 5\n  נועה  #ז");
    assert.equal(cut, 0);
    assert.deepEqual(people.map((p) => p.name), ["דנה", "יוסי כהן", "רוני", "אבי 5", "נועה"]);
    assert.deepEqual(people[0].traits, [4, 2]);
    assert.equal(people[0].group, "ו");
    assert.deepEqual(people[3].traits, [5, 5, 5], "מקסימום שלוש תכונות, השאר נשאר בשם");
    assert.equal(people[4].group, "ז");
    assert.deepEqual(people[2].traits, []);
  });
  it("תקרת אנשים", () => {
    const text = Array.from({ length: 95 }, (_, i) => `חניך${i} 3`).join("\n");
    const r = T.parsePeople(text);
    assert.equal(r.people.length, T.MAX_PEOPLE);
    assert.equal(r.cut, 15);
  });
  const crowd = (n, seed = 3) => {
    const r = seeded(seed);
    return Array.from({ length: n }, (_, i) => ({ name: `חניך ${i}`, traits: [1 + Math.floor(r() * 5), 1 + Math.floor(r() * 5)], group: ["ו", "ז", "ח"][i % 3] }));
  };
  it("גדלים שווים (הפרש עד אחד), כולם משובצים פעם אחת בדיוק", () => {
    for (const [n, k] of [[12, 3], [13, 3], [25, 4], [17, 6], [80, 6], [4, 2]]) {
      const r = T.balanceTeams(crowd(n), k, 5);
      assert.ok(!("error" in r), JSON.stringify(r));
      assert.equal(r.teams.length, k);
      assert.equal(r.sizes.reduce((a, b) => a + b, 0), n);
      assert.ok(Math.max(...r.sizes) - Math.min(...r.sizes) <= 1, `${n}/${k}: ${r.sizes}`);
      const names = r.teams.flatMap((t) => t.members.map((m) => m.name));
      assert.equal(new Set(names).size, n);
    }
  });
  it("האיזון טוב בהרבה מחלוקה אקראית, ותגיות מתפזרות", () => {
    const people = crowd(30, 11);
    let wins = 0;
    let trials = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const r = T.balanceTeams(people, 4, seed);
      assert.ok(!("error" in r));
      // חלוקה אקראית באותו גודל, לצורך השוואה
      const rnd = seeded(seed * 97);
      const shuf = people.slice().sort(() => rnd() - 0.5);
      const rand = [0, 1, 2, 3].map((t) => shuf.filter((_, i) => i % 4 === t));
      const randGap = [0, 1].map((tr) => {
        const means = rand.map((m) => m.reduce((s, p) => s + p.traits[tr], 0) / m.length);
        return Math.max(...means) - Math.min(...means);
      });
      trials++;
      if (r.traitGaps[0] + r.traitGaps[1] <= randGap[0] + randGap[1]) wins++;
      assert.ok(r.traitGaps.every((g) => g <= 0.6), `פער גדול: ${r.traitGaps}`);
      assert.ok(r.groupClumps <= 2, `תגיות מתנפחות: ${r.groupClumps}`);
    }
    assert.ok(wins >= trials * 0.9, `${wins}/${trials}`);
  });
  it("אותו זרע אותה חלוקה, זרע אחר חלוקה אחרת", () => {
    const people = crowd(20);
    const a = T.balanceTeams(people, 4, 8);
    const b = T.balanceTeams(people, 4, 8);
    assert.deepEqual(a, b);
    const c = T.balanceTeams(people, 4, 9);
    assert.notDeepEqual(a.teams.map((t) => t.members.map((m) => m.name)), c.teams.map((t) => t.members.map((m) => m.name)));
  });
  it("שם וסיסמה ייחודיים לכל קבוצה, והסיסמה תואמת את הכללים של השרת", async () => {
    const { cleanTeamPass } = await import("../src/qz80-core.js");
    for (let seed = 1; seed < 30; seed++) {
      const r = T.balanceTeams(crowd(24), 6, seed);
      assert.equal(new Set(r.teams.map((t) => t.name)).size, 6);
      assert.equal(new Set(r.teams.map((t) => t.pass)).size, 6);
      for (const t of r.teams) assert.match(t.pass, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
      const ok = cleanTeamPass(r.teams.map((t) => t.pass), 6);
      assert.ok(!ok.error, "השרת מקבל את הסיסמאות שנוצרו");
    }
  });
  it("קלט לא תקין: מעט אנשים, מספר קבוצות לא חוקי, בלי תכונות בכלל", () => {
    assert.match(T.balanceTeams(crowd(5), 3).error, /לפחות 6/);
    assert.match(T.balanceTeams(crowd(20), 1).error, /בין 2 ל-6/);
    assert.match(T.balanceTeams(crowd(20), 7).error, /בין 2 ל-6/);
    assert.ok(T.balanceTeams(crowd(20), Number.NaN).error);
    const plain = T.balanceTeams(Array.from({ length: 10 }, (_, i) => ({ name: `ש${i}`, traits: [], group: "" })), 2, 1);
    assert.deepEqual(plain.sizes, [5, 5]);
    assert.deepEqual(plain.traitGaps, []);
  });
  it("טקסט להעתקה כולל שם, סיסמה וחברים", () => {
    const r = T.balanceTeams(crowd(8), 2, 1);
    const t = T.teamsToText(r.teams);
    assert.ok(t.includes("סיסמה:") && t.includes(r.teams[0].name) && t.includes(r.teams[1].members[0].name));
    assert.ok(!T.teamsToText(r.teams, false).includes("סיסמה"));
  });
});

describe("80מ. שעון השרת מול שעון המכשיר", () => {
  it("הפרש השעונים נסלל, ושלבי הספירה לאחור, השאלה והסוף נקבעים לפי שעון השרת", () => {
    const device = 1_000_000;
    const server = 1_005_000; // השרת מקדים ב-5 שניות
    const off = Q.clockOffset(server, device);
    assert.equal(off, 5000);
    const startsAt = server + 3000;
    const endsAt = startsAt + 20_000;
    assert.equal(Q.phaseOf(startsAt, endsAt, off, device), "lead");
    assert.equal(Q.phaseOf(startsAt, endsAt, off, device + 3000), "open");
    assert.equal(Q.phaseOf(startsAt, endsAt, off, device + 23_000), "over");
    assert.equal(Q.remainingMs(endsAt, off, device + 3000), 20_000);
    assert.equal(Q.remainingMs(endsAt, off, device + 99_000), 0);
    assert.equal(Q.secsCeil(2001), 3);
    assert.equal(Q.secsCeil(0), 0);
    assert.equal(Q.secsCeil(-5), 0);
  });
  it("קוד חדר: ניקוי זהה לשרת, כתובות הצטרפות ומקרן", () => {
    for (const raw of [" ab-c 2d3x9 ", "abcdef", "A B C", "!!!", "אבג234"]) assert.equal(Q.normalizeCode(raw), serverNormalize(raw), raw);
    assert.ok(Q.CODE_OK.test("ABC234") && CODE_RE.test("ABC234"));
    assert.equal(Q.joinUrl("https://x.il/", "ABC234"), "https://x.il/play/ABC234");
    assert.equal(Q.screenUrl("https://x.il", "ABC234"), "https://x.il/play/ABC234/screen");
    assert.equal(Q.codeSpaced("ABC234"), "ABC 234");
  });
  it("הזזת פריט בשאלת סידור: גבולות ולא משנה את המקור", () => {
    const o = [0, 1, 2];
    assert.deepEqual(Q.moveItem(o, 0, 1), [1, 0, 2]);
    assert.deepEqual(Q.moveItem(o, 0, -1), [0, 1, 2]);
    assert.deepEqual(Q.moveItem(o, 2, 1), [0, 1, 2]);
    assert.deepEqual(o, [0, 1, 2]);
  });
});

describe("80נ. עורך השאלות", () => {
  const draft = (o) => ({ ...Q.blankDraft("mcq"), prompt: "מה בירת ישראל?", ...o });
  it("מה שהעורך שולח מתקבל בשרת, בכל ארבעת הסוגים", () => {
    const cases = [
      draft({ options: ["חיפה", "ירושלים", "", "צפת"], right: 1 }),
      { ...Q.blankDraft("tf"), prompt: "השמש היא כוכב?", right: 0 },
      { ...Q.blankDraft("order"), prompt: "סדרו מהקטן לגדול", options: ["נמלה", "", "חתול", "פיל"] },
      { ...Q.blankDraft("number"), prompt: "כמה ימים בשבוע?", numValue: "7", numRange: "5", numTol: "0" },
    ];
    for (const d of cases) {
      assert.equal(Q.draftProblem(d), "", d.kind);
      const r = cleanQuestion(Q.draftToBody(d));
      assert.ok(r.q, `${d.kind}: ${r.error}`);
    }
  });
  it("הסרת שורה ריקה באמצע לא מזיזה את התשובה הנכונה", () => {
    const d = draft({ options: ["א", "", "ב", "ג"], right: 2 });
    const r = cleanQuestion(Q.draftToBody(d)).q;
    assert.equal(r.options[r.answer], "ב");
  });
  it("הודעות ידידותיות לפני שליחה", () => {
    assert.match(Q.draftProblem(draft({ prompt: "" })), /כתבו/);
    assert.match(Q.draftProblem(draft({ options: ["א", "א"] })), /זהות/);
    assert.match(Q.draftProblem(draft({ options: ["א", ""], right: 1 })), /לפחות שתי|תשובה נכונה/);
    assert.match(Q.draftProblem({ ...Q.blankDraft("order"), prompt: "סדרו את אלה", options: ["א", "ב", ""] }), /שלושה/);
    assert.match(Q.draftProblem({ ...Q.blankDraft("number"), prompt: "כמה כמה כמה", numValue: "abc" }), /מספר/);
  });
  it("עריכה של שאלה קיימת וחזרה לשרת לא משנה אותה", () => {
    for (const q of [
      { id: 1, kind: "mcq", topic: "ט", ageBand: "7-9", prompt: "שאלה כלשהי כאן", options: ["א", "ב", "ג"], answer: 2, secs: 25, explain: "הסבר", imageUrl: "", imageId: null, image: "", source: "manual" },
      { id: 2, kind: "number", topic: "", ageBand: "all", prompt: "כמה ימים בשבוע", options: [], answer: { value: 7, range: 5, tol: 1 }, secs: 20, explain: "", imageUrl: "", imageId: null, image: "", source: "manual" },
      { id: 3, kind: "order", topic: "", ageBand: "all", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל"], answer: [0, 1, 2], secs: 20, explain: "", imageUrl: "", imageId: null, image: "", source: "manual" },
      { id: 4, kind: "tf", topic: "", ageBand: "all", prompt: "השמש היא כוכב", options: ["נכון", "לא נכון"], answer: 0, secs: 10, explain: "", imageUrl: "", imageId: null, image: "", source: "manual" },
    ]) {
      const back = cleanQuestion(Q.draftToBody(Q.draftFromQuestion(q)));
      assert.ok(back.q, `${q.kind}: ${back.error}`);
      assert.deepEqual(back.q.options, q.options);
      assert.deepEqual(back.q.answer, q.answer);
      assert.equal(back.q.secs, q.secs);
    }
  });
});

describe("80ס. חידון בלי אינטרנט", () => {
  const bank = [
    { kind: "mcq", prompt: "בירת ישראל?", options: ["חיפה", "ירושלים"], answer: 1, secs: 20, explain: "ירושלים", topic: "גיאוגרפיה" },
    { kind: "tf", prompt: "השמש היא כוכב", options: ["נכון", "לא נכון"], answer: 0, secs: 10, explain: "", topic: "" },
    { kind: "order", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל"], answer: [0, 1, 2], secs: 20, explain: "", topic: "" },
    { kind: "number", prompt: "כמה ימים בשבוע?", options: [], answer: { value: 7, range: 5, tol: 0 }, secs: 20, explain: "", topic: "" },
  ].map(O.toLocal);
  const fresh = () => O.newLocalGame("חידון", bank, ["נמרים", "זאבים", "נשרים"], 100);
  it("המרת שאלות: טקסט התשובה לכל סוג", () => {
    assert.equal(bank[0].answerText, "ירושלים");
    assert.equal(bank[1].answerText, "נכון");
    assert.equal(bank[2].answerText, "נמלה ← חתול ← פיל");
    assert.equal(bank[3].answerText, "7");
    assert.deepEqual(bank[2].options, []);
  });
  it("יצירה: ולידציה של קבוצות ושאלות", () => {
    assert.ok(O.newLocalGame("א", [], ["א", "ב"]).error);
    assert.ok(O.newLocalGame("א", bank, ["א"]).error);
    assert.ok(O.newLocalGame("א", bank, ["א", "ב", "ג", "ד", "ה", "ו", "ז"]).error);
    assert.ok(O.newLocalGame("א", bank, ["א", "א"]).error);
    assert.equal(O.newLocalGame("א", bank, ["א", "ב"], 5).worth, 10);
    assert.equal(O.newLocalGame("א", bank, ["א", "ב"], 99999).worth, 1000);
  });
  it("מהלך מלא: שאלה, חשיפה, סימון קבוצות, שאלה הבאה, סוף ודירוג", () => {
    let g = O.startLocal(fresh());
    assert.equal(g.phase, "question");
    assert.equal(O.toggleMark(g, 0).teams[0].points, 0, "אי אפשר לסמן לפני חשיפה");
    g = O.nextLocal(g);
    assert.equal(g.phase, "reveal");
    g = O.toggleMark(O.toggleMark(g, 0), 2);
    assert.deepEqual(g.teams.map((t) => t.points), [100, 0, 100]);
    g = O.toggleMark(g, 2);
    assert.deepEqual(g.teams.map((t) => t.points), [100, 0, 0], "סימון שני מבטל");
    g = O.nextLocal(g);
    assert.equal(g.qi, 1);
    assert.equal(g.phase, "question");
    assert.deepEqual(g.marked, []);
    for (let i = 1; i < bank.length; i++) {
      g = O.nextLocal(g);
      if (i === 1) g = O.toggleMark(g, 1);
      g = O.nextLocal(g);
    }
    assert.equal(g.phase, "end");
    const s = O.standings(g);
    assert.deepEqual(s.map((x) => [x.name, x.points, x.place]), [["נמרים", 100, 1], ["זאבים", 100, 1], ["נשרים", 0, 3]]);
  });
  it("ביטול הסימון האחרון, ורק באותה שאלה", () => {
    let g = O.nextLocal(O.startLocal(fresh()));
    g = O.toggleMark(g, 1);
    g = O.undoMark(g);
    assert.equal(g.teams[1].points, 0);
    assert.deepEqual(g.marked, []);
    g = O.toggleMark(g, 1);
    g = O.nextLocal(O.nextLocal(g));
    const same = O.undoMark(g);
    assert.equal(same.teams[1].points, 100, "אחרי מעבר לשאלה הבאה אין מה לבטל");
  });
  it("שמירה במכשיר: שאלות, משחק, ורענון באמצע; אחסון חסום או פגום לא קורס", () => {
    const mem = new Map();
    const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    assert.equal(O.saveCache(store, bank), 4);
    assert.equal(O.loadCache(store).questions.length, 4);
    let g = O.nextLocal(O.startLocal(fresh()));
    g = O.toggleMark(g, 0);
    O.saveLocalGame(store, g);
    assert.deepEqual(O.loadLocalGame(store), g);
    O.saveLocalGame(store, null);
    assert.equal(O.loadLocalGame(store), null);
    mem.set(O.CACHE_KEY, "{לא json");
    mem.set(O.GAME_KEY, JSON.stringify({ v: 2 }));
    assert.equal(O.loadCache(store), null);
    assert.equal(O.loadLocalGame(store), null);
    const broken = { getItem: () => { throw new Error("חסום"); }, setItem: () => { throw new Error("חסום"); }, removeItem: () => { throw new Error("חסום"); } };
    assert.doesNotThrow(() => O.saveCache(broken, bank));
    assert.equal(O.loadCache(broken), null);
    assert.doesNotThrow(() => O.saveLocalGame(broken, g));
  });
  it("תקרת שאלות במטמון וטיפוסים לא תקינים נזרקים", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ ...bank[0], prompt: `שאלה ${i}` }));
    const mem = new Map();
    const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    assert.equal(O.saveCache(store, many), O.CACHE_MAX);
    mem.set(O.CACHE_KEY, JSON.stringify({ at: 1, questions: [null, { prompt: 5 }, bank[0]] }));
    assert.equal(O.loadCache(store).questions.length, 1);
  });
});
