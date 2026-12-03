// שלב 80 (ליבה): חוקי החידון בלי מסד ובלי רשת. סוגי שאלות, ניקוד, ערבוב נגד העתקה, כינויים, CSV, סיכום להורים, מדד כיף, ליגה,
// סיסמאות קבוצה, וספריית המשחקים (כל תוכנית צריכה להסתכם בדיוק בזמן שביקשו).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as Q from "../src/qz80-core.js";
import * as P from "../src/play80.js";

const mcq = (o = {}) => ({ kind: "mcq", prompt: "מה בירת ישראל?", options: ["חיפה", "ירושלים", "אילת", "צפת"], answer: 1, secs: 20, ...o });

describe("80א. אימות שאלות", () => {
  it("רב-ברירה תקינה נשמרת בצורה נקייה", () => {
    const r = Q.cleanQuestion({ kind: "mcq", prompt: "  מה   בירת ישראל? ", options: ["חיפה", " ירושלים", "אילת"], answer: 1, topic: " גיאוגרפיה ", ageBand: "7-9", secs: 15, explain: "ירושלים" });
    assert.ok(r.q, r.error);
    assert.equal(r.q.prompt, "מה בירת ישראל?");
    assert.deepEqual(r.q.options, ["חיפה", "ירושלים", "אילת"]);
    assert.equal(r.q.topic, "גיאוגרפיה");
    assert.equal(r.q.ageBand, "7-9");
    assert.equal(r.q.secs, 15);
  });
  it("תווי כיוון נסתרים ותווי בקרה מוחלפים ברווח", () => {
    const r = Q.cleanQuestion(mcq({ prompt: "שאלה‮עם\u0000תווים‏נסתרים?" }));
    assert.ok(r.q);
    assert.ok(!/[‮\u0000‏]/.test(r.q.prompt));
  });
  it("דחייה: שאלה קצרה, תשובה כפולה, אינדקס מחוץ לטווח, סוג לא מוכר, תמונה לא ב-https", () => {
    assert.ok(Q.cleanQuestion(mcq({ prompt: "מה" })).error);
    assert.ok(Q.cleanQuestion(mcq({ options: ["א", "א", "ב"] })).error);
    assert.ok(Q.cleanQuestion(mcq({ answer: 9 })).error);
    assert.ok(Q.cleanQuestion(mcq({ answer: -1 })).error);
    assert.ok(Q.cleanQuestion(mcq({ options: ["אחת"], answer: 0 })).error);
    assert.ok(Q.cleanQuestion(mcq({ kind: "essay" })).error);
    assert.ok(Q.cleanQuestion(mcq({ imageUrl: "http://example.com/a.png" })).error);
    assert.ok(Q.cleanQuestion(mcq({ imageUrl: "https://user:pw@example.com/a.png" })).error);
    assert.ok(Q.cleanQuestion(mcq({ imageUrl: "javascript:alert(1)" })).error);
    assert.equal(Q.cleanQuestion(mcq({ imageUrl: "https://example.com/a.png" })).q.imageUrl, "https://example.com/a.png");
  });
  it("השניות מוגבלות לטווח, גם אם נשלח ערך מוגזם או לא מספרי", () => {
    assert.equal(Q.cleanQuestion(mcq({ secs: 1 })).q.secs, Q.LIMITS.secsMin);
    assert.equal(Q.cleanQuestion(mcq({ secs: 9999 })).q.secs, Q.LIMITS.secsMax);
    assert.equal(Q.cleanQuestion(mcq({ secs: "abc" })).q.secs, Q.LIMITS.secsDefault);
  });
  it("נכון או לא נכון: האפשרויות קבועות והתשובה 0 או 1", () => {
    const r = Q.cleanQuestion({ kind: "tf", prompt: "השמש היא כוכב?", answer: 0 });
    assert.deepEqual(r.q.options, ["נכון", "לא נכון"]);
    assert.ok(Q.cleanQuestion({ kind: "tf", prompt: "השמש היא כוכב?", answer: 2 }).error);
  });
  it("סידור: 3 עד 5 פריטים, התשובה היא הסדר שנכתב", () => {
    const r = Q.cleanQuestion({ kind: "order", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול", "פיל"] });
    assert.deepEqual(r.q.answer, [0, 1, 2]);
    assert.ok(Q.cleanQuestion({ kind: "order", prompt: "סדרו מהקטן לגדול", options: ["נמלה", "חתול"] }).error);
    assert.ok(Q.cleanQuestion({ kind: "order", prompt: "סדרו מהקטן לגדול", options: ["א", "ב", "ג", "ד", "ה", "ו"] }).error);
  });
  it("ניחוש מספר: ערך, טווח וטעות מותרת", () => {
    const r = Q.cleanQuestion({ kind: "number", prompt: "כמה ימים יש בשבוע?", answer: { value: 7, range: 5, tol: 0 } });
    assert.deepEqual(r.q.answer, { value: 7, range: 5, tol: 0 });
    assert.ok(Q.cleanQuestion({ kind: "number", prompt: "כמה ימים יש בשבוע?", answer: "שבעה" }).error);
    assert.ok(Q.cleanQuestion({ kind: "number", prompt: "כמה ימים יש בשבוע?", answer: { value: 7, range: 5, tol: 6 } }).error, "טעות מותרת גדולה מהטווח");
    assert.ok(Q.cleanQuestion({ kind: "number", prompt: "כמה ימים יש בשבוע?", answer: { value: 1e12 } }).error, "מספר עצום");
  });
});

describe("80ב. ניקוד", () => {
  const q = mcq();
  it("תשובה נכונה מיידית: 1000. בסוף הזמן: 500. תשובה שגויה: 0", () => {
    assert.equal(Q.scoreAnswer(q, 1, 0).points, 1000);
    assert.equal(Q.scoreAnswer(q, 1, 20_000).points, 500);
    assert.equal(Q.scoreAnswer(q, 1, 10_000).points, 750);
    assert.equal(Q.scoreAnswer(q, 0, 0).points, 0);
    assert.equal(Q.scoreAnswer(q, 0, 0).correct, false);
  });
  it("הניקוד יורד עם הזמן (מונוטוני) ולא יורד מתחת לחצי", () => {
    let prev = Infinity;
    for (let ms = 0; ms <= 40_000; ms += 1000) {
      const p = Q.scoreAnswer(q, 1, ms).points;
      assert.ok(p <= prev && p >= 500, `ms=${ms} p=${p}`);
      prev = p;
    }
  });
  it("תשובה לא תקינה מחזירה שגיאה ולא ניקוד", () => {
    for (const bad of [-1, 4, 1.5, "x", null, undefined, [1], {}]) assert.ok(Q.scoreAnswer(q, bad, 0).error, String(bad));
  });
  it("סידור: ניקוד חלקי לפי המיקומים הנכונים, ורק סדר מושלם נחשב נכון", () => {
    const o = Q.cleanQuestion({ kind: "order", prompt: "סדרו מהקטן לגדול", options: ["א", "ב", "ג", "ד"] }).q;
    assert.equal(Q.scoreAnswer(o, [0, 1, 2, 3], 0).correct, true);
    const half = Q.scoreAnswer(o, [0, 1, 3, 2], 0);
    assert.equal(half.correct, false);
    assert.equal(half.points, 500);
    assert.equal(Q.scoreAnswer(o, [3, 2, 1, 0], 0).points, 0);
    assert.ok(Q.scoreAnswer(o, [0, 0, 1, 2], 0).error, "כפילות");
    assert.ok(Q.scoreAnswer(o, [0, 1, 2], 0).error, "קצר מדי");
  });
  it("ניחוש מספר: בטווח הטעות המותרת מלא, אחרת חלקי, ורחוק מדי 0 (וגם מחרוזת מספרית מתקבלת)", () => {
    const n = Q.cleanQuestion({ kind: "number", prompt: "כמה ימים בשבוע?", answer: { value: 100, range: 50, tol: 2 } }).q;
    assert.equal(Q.scoreAnswer(n, 101, 0).correct, true);
    assert.equal(Q.scoreAnswer(n, 101, 0).points, 1000);
    const near = Q.scoreAnswer(n, 110, 0);
    assert.equal(near.correct, false);
    assert.ok(near.points > 0 && near.points < 1000);
    assert.equal(Q.scoreAnswer(n, 500, 0).points, 0);
    assert.equal(Q.scoreAnswer(n, "100", 0).points, 1000);
    assert.ok(Q.scoreAnswer(n, "abc", 0).error);
    assert.ok(Q.scoreAnswer(n, Infinity, 0).error);
    assert.ok(Q.scoreAnswer(n, NaN, 0).error);
  });
});

describe("80ג. ערבוב נגד העתקה", () => {
  const q = mcq();
  it("אותו זרע, אותו סדר; הסדר תמיד תמורה חוקית", () => {
    assert.deepEqual(Q.viewOrder(q, "a|1"), Q.viewOrder(q, "a|1"));
    for (let i = 0; i < 50; i++) assert.deepEqual(Q.viewOrder(q, `p${i}|0`).slice().sort(), [0, 1, 2, 3]);
  });
  it("שחקנים שונים רואים סדרים שונים (לא כולם אותו סדר)", () => {
    const seen = new Set();
    for (let i = 0; i < 40; i++) seen.add(Q.viewOrder(q, `player${i}|0`).join());
    assert.ok(seen.size >= 8, `רק ${seen.size} סדרים שונים`);
  });
  it("נכון/לא נכון ומספר נשארים בסדר קבוע; סידור לעולם לא מוצג כבר פתור", () => {
    assert.deepEqual(Q.viewOrder({ kind: "tf", options: ["נכון", "לא נכון"] }, "x"), [0, 1]);
    const o = Q.cleanQuestion({ kind: "order", prompt: "סדרו מהקטן לגדול", options: ["א", "ב", "ג"] }).q;
    for (let i = 0; i < 200; i++) assert.notDeepEqual(Q.viewOrder(o, `s${i}`), [0, 1, 2]);
  });
});

describe("80ד. כינויים וקוד חדר", () => {
  it("מקבל כינוי רגיל ומנקה רווחים", () => {
    assert.equal(Q.cleanNick("  נשר   שמח ").nick, "נשר שמח");
    assert.equal(Q.cleanNick("Dana_1").nick, "Dana_1");
  });
  it("דוחה מספר טלפון, כתובת, תווים מוזרים, קצר וארוך", () => {
    for (const bad of ["0501234567", "דנה 054-123", "www.x.co.il", "https://a.b", "x", "א", "דנה<script>", "😀😀😀", "a".repeat(17), "דנה 12345"]) assert.ok(Q.cleanNick(bad).error, bad);
  });
  it("קוד חדר: 6 תווים בלי תווים מבלבלים, וניקוי קלט", () => {
    for (let i = 0; i < 200; i++) assert.match(Q.makeCode(), Q.CODE_RE);
    assert.equal(Q.normalizeCode(" ab-c 2d3x9 "), "ABC2D3");
    assert.ok(!Q.CODE_RE.test("ABCDE0"), "אפס אסור");
    assert.ok(!Q.CODE_RE.test("ABCDEI"), "I אסור");
  });
  it("הצעת כינוי תמיד תקינה", () => {
    for (let i = 0; i < 100; i++) assert.ok(Q.cleanNick(Q.suggestNick()).nick);
  });
});

describe("80ה. CSV", () => {
  const csv = [
    "סוג,נושא,גיל,שאלה,תשובה נכונה,שגויה 1,שגויה 2,שגויה 3,שניות,הסבר,תמונה",
    'רב-ברירה,טבע,7-9,"מה גדול יותר, פיל או נמלה?",פיל,נמלה,,,15,"הפיל, כמובן",',
    "נכון או לא נכון,טבע,,השמש היא כוכב,נכון,,,,10,,",
    "סידור,טבע,10-12,סדרו מהקטן לגדול,נמלה; חתול; פיל,,,,20,,",
    "מספר,מספרים,,כמה ימים בשבוע,7,5,0,,20,,",
    "בלה,טבע,,שאלה מוזרה,כן,לא,,,,,",
    "רב-ברירה,טבע,,בלי שגויה,כן,,,,,,",
  ].join("\n");
  it("קורא ארבעה סוגים, תמיכה במרכאות ובפסיקים בתוך שדה, ומדווח שורות פגומות עם מספר שורה", () => {
    const r = Q.parseQuizCsv(csv);
    assert.equal(r.questions.length, 4);
    assert.equal(r.errors.length, 2);
    assert.deepEqual(r.errors.map((e) => e.line), [6, 7]);
    const [a, b, c, d] = r.questions;
    assert.equal(a.prompt, "מה גדול יותר, פיל או נמלה?");
    assert.equal(a.options[a.answer], "פיל");
    assert.equal(a.explain, "הפיל, כמובן");
    assert.equal(a.ageBand, "7-9");
    assert.equal(b.kind, "tf");
    assert.deepEqual(c.options, ["נמלה", "חתול", "פיל"]);
    assert.deepEqual(d.answer, { value: 7, range: 5, tol: 0 });
  });
  it("הנכונה לא תמיד ראשונה (מעורבבת בזרע קבוע), ואותו קובץ מניב אותו סדר", () => {
    const rows = ["שאלה,תשובה נכונה,שגויה 1,שגויה 2,שגויה 3"];
    for (let i = 0; i < 40; i++) rows.push(`שאלה מספר ${i} כאן,נכון${i},ב${i},ג${i},ד${i}`);
    const r1 = Q.parseQuizCsv(rows.join("\n"));
    const r2 = Q.parseQuizCsv(rows.join("\n"));
    assert.equal(r1.questions.length, 40);
    assert.deepEqual(r1.questions.map((q) => q.answer), r2.questions.map((q) => q.answer));
    assert.ok(new Set(r1.questions.map((q) => q.answer)).size >= 3, "התשובה הנכונה מפוזרת בין מקומות");
  });
  it("קובץ ריק, ומקסימום שורות", () => {
    assert.equal(Q.parseQuizCsv("").questions.length, 0);
    const rows = ["שאלה,תשובה נכונה,שגויה 1"];
    for (let i = 0; i < Q.LIMITS.importRows + 50; i++) rows.push(`שאלה ${i} של חידון,א${i},ב${i}`);
    const r = Q.parseQuizCsv(rows.join("\n"));
    assert.equal(r.questions.length, Q.LIMITS.importRows);
  });
  it("ייצוא וייבוא חוזרים לאותן שאלות, ותא שמתחיל בסימן נוסחה לא נפתח כנוסחה באקסל", () => {
    const list = Q.parseQuizCsv(csv).questions;
    list.push(Q.cleanQuestion({ kind: "mcq", prompt: "=SUM(1)+1 כמה זה?", options: ["2", "@evil", "-1+1"], answer: 0, topic: "+x" }).q);
    const out = Q.questionsToCsv(list);
    assert.ok(out.startsWith("\ufeff"));
    for (const line of out.split(/\r?\n/).slice(1)) for (const cell of line.split(",")) assert.ok(!/^["]?[=+@\-]/.test(cell) || /^"?'/.test(cell) || /^-?\d/.test(cell), `תא מסוכן: ${cell}`);
    const back = Q.parseQuizCsv(out);
    assert.equal(back.errors.length, 0, JSON.stringify(back.errors));
    assert.equal(back.questions.length, list.length);
    assert.equal(back.questions.at(-1).prompt, "=SUM(1)+1 כמה זה?", "הגרש המגן מוסר בייבוא");
    assert.equal(back.questions[0].options[back.questions[0].answer], "פיל");
  });
});

describe("80ו. סיכום להורים, מדד כיף, ליגה", () => {
  const questions = [
    { topic: "טבע", answered: 10, correct: 8 },
    { topic: "היסטוריה", answered: 10, correct: 3 },
  ];
  it("הסיכום להורים בלי כינויים ובלי ניקוד אישי, עם הצהרה על כינויים בלבד", () => {
    const t = Q.parentSummary({ title: "חידון שבט", mode: "teams", questions, teams: [{ name: "הנמרים", points: 9000 }, { name: "הזאבים", points: 4000 }], players: 10, fun: { visible: true, avg: 4.5, n: 8 } });
    assert.match(t, /חידון שבט/);
    assert.match(t, /55%/);
    assert.match(t, /הנושא שהכי הצליח: טבע/);
    assert.match(t, /כדאי לחזור עליו: היסטוריה/);
    assert.match(t, /הקבוצה המובילה: הנמרים/);
    assert.match(t, /4.5 מתוך 5/);
    assert.match(t, /כינויים בלבד/);
    assert.ok(!/\d{4}/.test(t.replace(/9000|4000/g, "")), "בלי ניקוד אישי");
  });
  it("מדד כיף מוסתר מתחת ל-3 הצבעות, כדי שאי אפשר לזהות מי דירג", () => {
    assert.equal(Q.funSummary([5, 5]).visible, false);
    assert.equal(Q.funSummary([5, 5]).avg, null);
    const f = Q.funSummary([5, 4, 3, 1, 0, 9]);
    assert.equal(f.n, 4, "ערכים מחוץ ל-1..5 מתעלמים");
    assert.equal(f.visible, true);
    assert.equal(f.avg, 3.3);
    assert.deepEqual(f.dist, [1, 0, 1, 1, 1]);
  });
  it("טבלת ליגה: רק משחקים בתוך העונה, איחוד שמות בלי הבדל אותיות, דירוג עם תיקו", () => {
    const rows = [
      { game_id: 1, team_name: "נמרים", points: 5000, players: 5, correct: 20, answered: 25, ended_day: "2026-11-02" },
      { game_id: 2, team_name: " נמרים ", points: 3000, players: 5, correct: 10, answered: 25, ended_day: "2026-11-09" },
      { game_id: 1, team_name: "זאבים", points: 8000, players: 5, correct: 15, answered: 25, ended_day: "2026-11-02" },
      { game_id: 3, team_name: "דובים", points: 8000, players: 4, correct: 15, answered: 20, ended_day: "2026-11-02" },
      { game_id: 4, team_name: "נשרים", points: 99999, players: 4, correct: 1, answered: 2, ended_day: "2026-01-01" },
    ];
    const s = Q.leagueStandings(rows, { start: "2026-09-01", end: "2026-12-31" });
    assert.equal(s.length, 3, "משחק מחוץ לעונה לא נספר");
    assert.equal(s[0].points, 8000);
    assert.equal(s[1].points, 8000);
    assert.equal(s[0].place, 1);
    assert.equal(s[1].place, 1, "תיקו");
    const t = s.find((x) => x.name === "נמרים");
    assert.equal(t.points, 8000);
    assert.equal(t.games, 2);
    assert.equal(t.place, 1);
    assert.equal(t.accuracy, 60);
    assert.equal(t.best, 5000);
  });
});

describe("80ז. קבוצות וסיסמאות", () => {
  it("2 עד 6 קבוצות, בלי שמות כפולים", () => {
    assert.ok(Q.cleanTeams(["א"]).error);
    assert.ok(Q.cleanTeams(["א", "ב", "ג", "ד", "ה", "ו", "ז"]).error);
    assert.ok(Q.cleanTeams(["נמרים", "נמרים"]).error);
    assert.deepEqual(Q.cleanTeams([" נמרים ", "זאבים"]).teams, ["נמרים", "זאבים"]);
  });
  it("סיסמאות: אוטומטית שונות זו מזו, ידניות בתנאים, או בלי בכלל", () => {
    for (let i = 0; i < 50; i++) {
      const r = Q.cleanTeamPass(true, 6);
      assert.equal(new Set(r.pass).size, 6);
      for (const p of r.pass) assert.match(p, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    }
    assert.deepEqual(Q.cleanTeamPass(undefined, 3), { pass: [] });
    assert.deepEqual(Q.cleanTeamPass(["", ""], 2), { pass: [] });
    assert.deepEqual(Q.cleanTeamPass(["ab c", "xyz1"], 2).pass, ["ABC", "XYZ1"]);
    assert.ok(Q.cleanTeamPass(["abc", "abc"], 2).error, "אותה סיסמה");
    assert.ok(Q.cleanTeamPass(["abc"], 2).error, "חסרה סיסמה");
    assert.ok(Q.cleanTeamPass(["ab", "cde"], 2).error, "סיסמה קצרה");
  });
});

describe("80ח. ספריית משחקים ומחולל פעולה", () => {
  it("כל חימום ומשחק הכרות מתויג ברמת אנרגיה חוקית, ויש מכל רמה", () => {
    const lib = P.playLibrary();
    assert.ok(lib.length >= 28);
    const by = { low: 0, mid: 0, high: 0 };
    for (const g of lib) {
      assert.ok(P.ENERGY.includes(g.energy), g.name);
      by[g.energy]++;
    }
    assert.ok(by.low > 0 && by.mid > 0 && by.high > 0, JSON.stringify(by));
    assert.ok(P.playLibrary({ energy: "high" }).every((g) => g.energy === "high"));
    assert.ok(P.playLibrary({ noEquipment: true }).every((g) => !g.equipment));
    assert.ok(P.playLibrary({ maxMinutes: 3 }).every((g) => g.minutes <= 3));
    assert.ok(P.playLibrary({ kind: "icebreaker" }).every((g) => g.kind === "icebreaker"));
  });
  it("כל תוכנית מסתכמת בדיוק בזמן שביקשו, בכל שילוב גיל, זמן, גודל קבוצה ומקום", () => {
    let plans = 0;
    for (const band of Object.keys(P.BANDS)) for (const minutes of [25, 30, 45, 60, 90, 120]) for (const groupSize of [6, 12, 20, 33, 60]) for (const place of ["any", "indoor", "outdoor"]) for (const seed of [1, 7, 99]) {
      const p = P.buildGamePlan({ band, minutes, groupSize, place, seed });
      if (p.error) continue;
      plans++;
      assert.equal(p.minutes, minutes, `${band}/${minutes}/${groupSize}/${place}`);
      assert.equal(p.stages.reduce((s, x) => s + x.minutes, 0), minutes);
      assert.ok(p.stages.every((x) => x.minutes > 0), "אין שלב באפס דקות");
      assert.equal(p.teams.sizes.reduce((a, b) => a + b, 0), groupSize, "כל החניכים משובצים");
      assert.ok(Math.max(...p.teams.sizes) - Math.min(...p.teams.sizes) <= 1, "קבוצות מאוזנות");
      assert.ok(p.safety.length > 0 && p.rules.length > 0 && p.equipment.length > 0 && p.debrief.length > 0);
      assert.ok(p.note.includes("לא נוסה"), "הערה כנה");
    }
    assert.ok(plans > 300, `נוצרו רק ${plans} תוכניות`);
  });
  it("לא מציע משחק שלא מתאים לגיל, לגודל הקבוצה או למקום", () => {
    for (let seed = 1; seed < 40; seed++) {
      const young = P.buildGamePlan({ band: "7-9", minutes: 45, groupSize: 16, seed });
      assert.notEqual(young.game?.id, "trust-walk", "הליכה בעיניים עצומות לא לצעירים");
      const indoor = P.buildGamePlan({ band: "13-15", minutes: 45, groupSize: 16, place: "indoor", seed });
      assert.notEqual(indoor.game?.id, "treasure-hunt");
      assert.notEqual(indoor.game?.id, "ribbon-tag");
      const tiny = P.buildGamePlan({ band: "10-12", minutes: 45, groupSize: 6, seed });
      assert.ok(!tiny.game || P.GAMES.find((g) => g.id === tiny.game.id).group[0] <= 6);
    }
  });
  it("תנאים לא אפשריים מחזירים הסבר ולא משחק שגוי", () => {
    const r = P.buildGamePlan({ band: "7-9", minutes: 45, groupSize: 20, gameId: "trust-walk" });
    assert.match(r.error, /לא מתאים/);
    assert.ok(P.buildGamePlan({ band: "x" }).error);
    assert.ok(P.buildGamePlan({ minutes: 5 }).error);
    assert.ok(P.buildGamePlan({ minutes: 500 }).error);
    assert.ok(P.buildGamePlan({ groupSize: 2 }).error);
    assert.ok(P.buildGamePlan({ groupSize: 500 }).error);
    assert.ok(P.buildGamePlan({ gameId: "nope" }).error);
    const none = P.buildGamePlan({ band: "7-9", minutes: 20, groupSize: 5, place: "outdoor", energy: "low" });
    assert.ok(none.error && Array.isArray(none.reasons) && none.reasons.length > 0);
  });
  it("אותו זרע אותה תוכנית; זרעים שונים נותנים מגוון", () => {
    const a = P.buildGamePlan({ band: "10-12", minutes: 60, groupSize: 20, seed: 5 });
    const b = P.buildGamePlan({ band: "10-12", minutes: 60, groupSize: 20, seed: 5 });
    assert.deepEqual(a, b);
    const ids = new Set();
    for (let s = 1; s < 60; s++) ids.add(P.buildGamePlan({ band: "10-12", minutes: 60, groupSize: 20, seed: s }).game.id);
    assert.ok(ids.size >= 4, `רק ${ids.size} משחקים שונים`);
  });
  it("דף חוקים וטקסט להעתקה כוללים בטיחות וחוקים, ואין בהם ציוד נסתר", () => {
    const p = P.buildGamePlan({ band: "10-12", minutes: 45, groupSize: 20, seed: 3 });
    const sheet = P.rulesSheet(p);
    assert.deepEqual(Object.keys(sheet).sort(), ["equipment", "goal", "how", "rules", "safety", "scoring", "subtitle", "title"]);
    const t = P.planToText(p);
    assert.ok(t.includes("בטיחות") && t.includes("חוקים") && t.includes("ציוד"));
    assert.ok(!t.includes("undefined") && !t.includes("NaN") && !t.includes("[object"));
  });
  it("חימום שנבחר תואם את רמת האנרגיה של המשחק (לא חימום תנועתי לפני משחק תנועתי)", () => {
    for (let seed = 1; seed < 80; seed++) {
      const p = P.buildGamePlan({ band: "10-12", minutes: 60, groupSize: 20, energy: "high", seed });
      if (p.error || !p.warmup) continue;
      const w = P.playLibrary({ kind: "warmup" }).find((x) => x.name === p.warmup.name);
      assert.notEqual(w.energy, "high", `${p.game.name} + ${w.name}`);
    }
  });
});
