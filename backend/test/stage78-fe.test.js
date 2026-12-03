// שלב 78 (עזרי הלקוח של מצב שטח ובטיחות): אותו קובץ שהדפדפן טוען, בדיקה ישירה בלי דפדפן.
// כיסוי: קישורי ניווט, זריחה ושקיעה (מול ערכי ייחוס מספרייה בלתי תלויה), מים, ספירת ראש, טיימר ששורד רענון, יומן, ועוד.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as L from "../../frontend/src/lib/field78.ts";
import { deleteOn } from "../src/field78-core.js";

const RISHON = { lat: 31.973, lon: 34.789 };
const hm = (s) => L.parseHHMM(s);

describe("78מ. קישורי ניווט ונקודת מפגש", () => {
  it("parseCoords: מקבל פסיק, רווח ונקודה-פסיק; דוחה כל השאר", () => {
    assert.deepEqual(L.parseCoords("31.973, 34.789"), RISHON);
    assert.deepEqual(L.parseCoords("31.973 34.789"), RISHON);
    assert.deepEqual(L.parseCoords("  31.973;34.789 "), RISHON);
    assert.deepEqual(L.parseCoords("-33.5,151.2"), { lat: -33.5, lon: 151.2 });
    for (const bad of ["", "abc", "91,34", "31,181", "31.9", "31.9,34.7,5", "31.9, x", "javascript:1,2", "31.9,34.7;drop"]) assert.equal(L.parseCoords(bad), null, bad);
  });
  it("wazeUrl ו-gmapsUrl: כתובות אמיתיות של האפליקציות, עם שש ספרות", () => {
    assert.equal(L.wazeUrl(RISHON), "https://waze.com/ul?ll=31.973000,34.789000&navigate=yes");
    assert.equal(L.gmapsUrl(RISHON), "https://www.google.com/maps/search/?api=1&query=31.973000,34.789000");
  });
  it("חיפוש לפי כתובת מקודד נכון ומוגבל באורך", () => {
    assert.equal(L.wazeSearchUrl("פארק הירקון, תל אביב"), "https://waze.com/ul?q=" + encodeURIComponent("פארק הירקון, תל אביב") + "&navigate=yes");
    assert.ok(L.gmapsSearchUrl("a&b=c#d").includes("a%26b%3Dc%23d"), "תווים מיוחדים מקודדים");
    assert.ok(L.wazeSearchUrl("x".repeat(500)).length < 200);
  });
  it("meetingLinks: קואורדינטות קודמות לטקסט; בלי שניהם null", () => {
    assert.match(L.meetingLinks({ text: "גן הסוכנות", coord: RISHON }).waze, /ll=31\.973000/);
    assert.match(L.meetingLinks({ text: "גן הסוכנות" }).waze, /q=/);
    assert.equal(L.meetingLinks({ text: " " }), null);
    assert.equal(L.meetingLinks({}), null);
    assert.equal(L.meetingLinks({ coord: { lat: 999, lon: 0 } }), null);
  });
});

describe("78נ. זריחה ושקיעה בלי רשת", () => {
  // ערכי ייחוס מ-astral (ספרייה בלתי תלויה) לראשון לציון, שעון ישראל
  const REF = {
    "2026-01-15": ["06:41", "16:58", "06:14", "17:25"],
    "2026-03-21": ["05:43", "17:52", "05:18", "18:17"],
    "2026-06-21": ["05:35", "19:49", "05:06", "20:18"],
    "2026-09-23": ["06:29", "18:36", "06:04", "19:01"],
    "2026-11-30": ["06:22", "16:36", "05:55", "17:03"],
    "2026-12-21": ["06:37", "16:40", "06:09", "17:07"],
  };
  for (const [date, [sr, ss, fl, ll]] of Object.entries(REF)) {
    it(`${date}: זריחה, שקיעה ואור ראשון ואחרון בטווח של שתי דקות מהייחוס`, () => {
      const s = L.sunTimes(date, RISHON.lat, RISHON.lon);
      const near = (ms, ref) => assert.ok(Math.abs(hm(L.clock(ms)) - hm(ref)) <= 2, `${L.clock(ms)} מול ${ref}`);
      near(s.sunrise, sr);
      near(s.sunset, ss);
      near(s.firstLight, fl);
      near(s.lastLight, ll);
    });
  }
  it("הסדר הגיוני: אור ראשון < זריחה < שקיעה < אור אחרון, והיום הארוך ביותר בקיץ", () => {
    const sum = L.sunTimes("2026-06-21", RISHON.lat, RISHON.lon);
    assert.ok(sum.firstLight < sum.sunrise && sum.sunrise < sum.sunset && sum.sunset < sum.lastLight);
    const win = L.sunTimes("2026-12-21", RISHON.lat, RISHON.lon);
    assert.ok(sum.sunset - sum.sunrise > win.sunset - win.sunrise + 4 * 3_600_000, "לפחות ארבע שעות יותר אור בקיץ");
  });
  it("קלט שגוי מחזיר null, ובאזור קוטב אין זריחה", () => {
    assert.equal(L.sunTimes("2026-13-01", 32, 34), null);
    assert.equal(L.sunTimes("hello", 32, 34), null);
    assert.equal(L.sunTimes("2026-06-21", 95, 34), null);
    const polar = L.sunTimes("2026-06-21", 80, 20);
    assert.equal(polar.sunrise, null);
    assert.equal(L.clock(null), "—");
  });
  it("israelDate: התאריך לפי שעון ישראל, גם סביב חצות", () => {
    assert.equal(L.israelDate(Date.UTC(2026, 5, 21, 20, 59)), "2026-06-21");
    assert.equal(L.israelDate(Date.UTC(2026, 5, 21, 21, 0)), "2026-06-22", "קיץ: חצות בישראל = 21:00 UTC");
    assert.equal(L.israelDate(Date.UTC(2026, 11, 21, 22, 0)), "2026-12-22", "חורף: חצות בישראל = 22:00 UTC");
  });
  it("minutesUntil: חיובי לפני, שלילי אחרי", () => {
    assert.equal(L.minutesUntil(1_000_000 + 600_000, 1_000_000), 10);
    assert.equal(L.minutesUntil(1_000_000, 1_000_000 + 120_000), -2);
    assert.equal(L.minutesUntil(null, 5), null);
  });
});

describe("78ס. מחשבון מים: הערכה, וערכי הייחוס הרשמיים ללינה", () => {
  it("הקצב עולה עם החום", () => {
    const r = [10, 20, 26, 30, 34, 40].map(L.waterRate);
    for (let i = 1; i < r.length; i++) assert.ok(r[i] > r[i - 1], `${r}`);
    assert.equal(L.waterRate(null), 0.4);
    assert.equal(L.waterRate(NaN), 0.4);
  });
  it("הערכה: יותר חום, יותר שעות ויותר מאמץ מעלים את הכמות; גיבוי עשרים אחוז; סה״כ לפי גודל הקבוצה", () => {
    const base = L.waterPlan({ people: 20, hours: 3, tempC: 30, effort: "normal" });
    assert.equal(base.basis, "estimate");
    assert.ok(L.waterPlan({ people: 20, hours: 3, tempC: 36, effort: "normal" }).perPersonL > base.perPersonL);
    assert.ok(L.waterPlan({ people: 20, hours: 6, tempC: 30, effort: "normal" }).perPersonL > base.perPersonL);
    assert.ok(L.waterPlan({ people: 20, hours: 3, tempC: 30, effort: "hard" }).perPersonL > base.perPersonL);
    assert.ok(L.waterPlan({ people: 20, hours: 3, tempC: 30, effort: "easy" }).perPersonL < base.perPersonL);
    assert.equal(base.totalL, 20 * (base.perPersonL + base.backupPerPersonL));
    assert.equal(base.bottles, Math.ceil(base.totalL / 1.5));
    assert.equal(base.perPersonL % 0.5, 0, "מעוגל לחצי ליטר");
  });
  it("דוגמה ידועה: 3 שעות, 30°C, מאמץ רגיל = 0.55×3 = 1.65 → 2 ל׳ + גיבוי 0.5", () => {
    const p = L.waterPlan({ people: 10, hours: 3, tempC: 30, effort: "normal" });
    assert.equal(p.perPersonL, 2);
    assert.equal(p.backupPerPersonL, 0.5);
    assert.equal(p.totalL, 25);
  });
  it("לינה בשטח: ערכי הייחוס של אגף הבטיחות, 10 ל׳ + 1.5 גיבוי, ובעומס חום 12 + 2", () => {
    const n = L.waterPlan({ people: 10, hours: 20, tempC: 20, effort: "normal", overnight: true });
    assert.deepEqual([n.perPersonL, n.backupPerPersonL, n.totalL, n.basis], [10, 1.5, 115, "official-overnight"]);
    const h = L.waterPlan({ people: 10, hours: 20, tempC: 20, effort: "normal", overnight: true, heatLoad: true });
    assert.deepEqual([h.perPersonL, h.backupPerPersonL, h.totalL], [12, 2, 140]);
  });
  it("קלט קיצוני לא שובר: אפס אנשים, שעות שליליות, NaN", () => {
    for (const i of [{ people: 0, hours: 0, tempC: 30, effort: "normal" }, { people: -4, hours: -2, tempC: null, effort: "hard" }, { people: NaN, hours: NaN, tempC: NaN, effort: "easy" }, { people: 99999, hours: 999, tempC: 99, effort: "hard" }]) {
      const p = L.waterPlan(i);
      assert.ok(Number.isFinite(p.totalL) && p.totalL > 0 && p.totalL < 100000, JSON.stringify(i));
    }
  });
  it("ההערה אומרת שזו הערכה ולא הנחיה רפואית", () => {
    assert.match(L.waterPlan({ people: 5, hours: 2, tempC: 25, effort: "normal" }).note, /הערכה כללית בלבד, לא הנחיה רפואית/);
  });
});

describe("78ע. ספירת ראש", () => {
  it("evaluateCount: תואם, חסר, יותר", () => {
    assert.deepEqual(L.evaluateCount(20, 20), { status: "ok", diff: 0 });
    assert.deepEqual(L.evaluateCount(20, 18), { status: "short", diff: -2 });
    assert.deepEqual(L.evaluateCount(20, 23), { status: "over", diff: 3 });
    assert.deepEqual(L.evaluateCount(20, 19.9), { status: "short", diff: -1 }, "שברים מעוגלים כלפי מטה");
  });
  it("checkpoints: שעות קבועות כולל הקצוות; קלט שגוי מחזיר ריק", () => {
    assert.deepEqual(L.checkpoints("10:00", "12:00", 30), ["10:00", "10:30", "11:00", "11:30", "12:00"]);
    assert.deepEqual(L.checkpoints("09:15", "10:00", 20), ["09:15", "09:35", "09:55"]);
    assert.deepEqual(L.checkpoints("10:00", "09:00", 30), []);
    assert.deepEqual(L.checkpoints("10:00", "12:00", 2), [], "מינימום חמש דקות");
    assert.deepEqual(L.checkpoints("25:00", "12:00", 30), []);
    assert.ok(L.checkpoints("00:00", "23:59", 5).length <= 24, "לא יותר מ-24 ספירות");
  });
  it("parseHHMM ו-fmtHHMM הפיכים", () => {
    assert.equal(L.parseHHMM("7:05"), 425);
    assert.equal(L.parseHHMM("24:00"), null);
    assert.equal(L.parseHHMM("10:60"), null);
    assert.equal(L.fmtHHMM(425), "07:05");
    for (const t of ["00:00", "09:30", "23:59"]) assert.equal(L.fmtHHMM(L.parseHHMM(t)), t);
  });
  it("nextCheckpoint: הקרובה הבאה, null כשהכול עבר", () => {
    const list = ["10:00", "11:00", "12:00"];
    assert.deepEqual(L.nextCheckpoint(list, hm("10:30")), { time: "11:00", inMin: 30 });
    assert.deepEqual(L.nextCheckpoint(list, hm("11:00")), { time: "11:00", inMin: 0 });
    assert.equal(L.nextCheckpoint(list, hm("12:01")), null);
    assert.equal(L.nextCheckpoint([], 5), null);
  });
  it("overdueCheckpoints: אחרי גרייס ובלי ספירה = באיחור; ספירה מקדימה או מאוחרת מכסה", () => {
    const list = ["10:00", "10:30", "11:00"];
    assert.deepEqual(L.overdueCheckpoints(list, hm("10:03"), []), [], "בתוך הגרייס");
    assert.deepEqual(L.overdueCheckpoints(list, hm("10:06"), []), ["10:00"]);
    assert.deepEqual(L.overdueCheckpoints(list, hm("10:40"), []), ["10:00", "10:30"]);
    assert.deepEqual(L.overdueCheckpoints(list, hm("10:40"), [hm("10:02")]), ["10:30"], "ספירה ב-10:02 מכסה את 10:00 ואת 10:30 לא");
    assert.deepEqual(L.overdueCheckpoints(list, hm("10:40"), [hm("10:25")]), [], "ספירה 5 דקות לפני 10:30 מכסה גם את 10:00 וגם את 10:30");
    assert.deepEqual(L.overdueCheckpoints(list, hm("11:10"), [hm("10:55")]), [], "ספירה מאוחרת מכסה גם את הנקודות שלפניה: כולם נספרו");
    assert.deepEqual(L.overdueCheckpoints(list, hm("11:10"), [hm("10:35")]), ["11:00"], "ספירה ב-10:35 מכסה עד 10:30 ולא את 11:00");
  });
  it("countAlertText: אין התראה כשמתאים, ויש ניסוח ברור כשחסר או כשיש יותר", () => {
    assert.equal(L.countAlertText(undefined), null);
    assert.equal(L.countAlertText({ at: 1, expected: 20, counted: 20 }), null);
    assert.match(L.countAlertText({ at: 1, expected: 20, counted: 18 }), /חסרים 2: נספרו 18 מתוך 20/);
    assert.match(L.countAlertText({ at: 1, expected: 20, counted: 21 }), /יותר מהצפוי/);
  });
  it("minuteOfDay: לפי שעון ישראל, בקיץ ובחורף", () => {
    assert.equal(L.minuteOfDay(Date.UTC(2026, 5, 21, 10, 30)), 13 * 60 + 30, "קיץ: UTC+3");
    assert.equal(L.minuteOfDay(Date.UTC(2026, 11, 21, 10, 30)), 12 * 60 + 30, "חורף: UTC+2");
    assert.equal(L.minuteOfDay(Date.UTC(2026, 5, 21, 21, 5)), 0 * 60 + 5, "אחרי חצות");
  });
});

describe("78פ. טיימר ששורד רענון", () => {
  const NOW = 1_800_000_000_000;
  const ctx = { activityId: 7, stages: 5, now: NOW };
  const save = (o = {}) => L.makeSaved({ activityId: 7, idx: 2, running: true, remaining: 300, now: NOW - 60_000, ...o });

  it("טיימר שרץ: אחרי דקה בלי הדף, נשארו 4 דקות", () => {
    const r = L.restoreTimer(JSON.stringify(save()), ctx);
    assert.deepEqual(r, { idx: 2, running: true, remaining: 240, overdue: false });
  });
  it("טיימר שהסתיים בזמן שהדף היה סגור: שלילי ומסומן באיחור", () => {
    const r = L.restoreTimer(save({ remaining: 30 }), ctx);
    assert.equal(r.remaining, -30);
    assert.equal(r.overdue, true);
  });
  it("טיימר מושהה: הזמן קפוא, לא יורד", () => {
    const r = L.restoreTimer(save({ running: false, remaining: 300 }), ctx);
    assert.deepEqual(r, { idx: 2, running: false, remaining: 300, overdue: false });
  });
  it("מצב ישן מ-12 שעות, מעתיד, מפעולה אחרת או משלב שאינו קיים: null", () => {
    assert.equal(L.restoreTimer(L.makeSaved({ activityId: 7, idx: 2, running: true, remaining: 300, now: NOW - L.TIMER_MAX_AGE_MS - 1 }), ctx), null);
    assert.ok(L.restoreTimer(L.makeSaved({ activityId: 7, idx: 2, running: true, remaining: 300, now: NOW - L.TIMER_MAX_AGE_MS + 1000 }), ctx));
    assert.equal(L.restoreTimer(L.makeSaved({ activityId: 7, idx: 2, running: true, remaining: 300, now: NOW + 10 * 60_000 }), ctx), null, "שעון מהעתיד");
    assert.equal(L.restoreTimer(save(), { ...ctx, activityId: 8 }), null);
    assert.equal(L.restoreTimer(save({ idx: 5 }), ctx), null);
    assert.equal(L.restoreTimer(save({ idx: -1 }), ctx), null);
    assert.equal(L.restoreTimer(save({ idx: 1.5 }), ctx), null);
  });
  it("זבל נדחה בלי לזרוק", () => {
    for (const bad of [null, undefined, "", "{", "[]", "null", 5, {}, { v: 2 }, { ...save(), running: "yes" }, { ...save(), endAt: "x" }, { ...save(), remaining: NaN }, { ...save(), savedAt: Infinity }]) {
      assert.equal(L.restoreTimer(bad, ctx), null, JSON.stringify(bad));
    }
  });
  it("איחור של יותר משעה נחתך ל-3600- (כמו בחדרי הצוות)", () => {
    const r = L.restoreTimer(L.makeSaved({ activityId: 7, idx: 0, running: true, remaining: 10, now: NOW - 5 * 3_600_000 }), ctx);
    assert.equal(r.remaining, -3600);
  });
  it("סיבוב שלם: שומרים, 'סוגרים את הדפדפן', ומשחזרים בדיוק את מה שנשמר", () => {
    const saved = L.makeSaved({ activityId: 7, idx: 3, running: true, remaining: 600, now: NOW - 90_000 });
    const back = L.restoreTimer(JSON.parse(JSON.stringify(saved)), ctx);
    assert.equal(back.idx, 3);
    assert.equal(back.remaining, 510);
  });
});

describe("78צ. יומן אירועי שטח", () => {
  const NOW = 2_000_000_000_000;
  const e = (n, o = {}) => ({ id: `e${n}`, at: NOW - n * 60_000, kind: "note", text: `הערה ${n}`, ...o });
  it("addLog: מוסיף, מסדר לפי זמן, מכווץ רווחים וחותך אורך", () => {
    let l = [];
    l = L.addLog(l, { id: "b", at: NOW - 1000, kind: "note", text: "  שני   רווחים  " }, NOW);
    l = L.addLog(l, { id: "a", at: NOW - 5000, kind: "incident", text: "x".repeat(500) }, NOW);
    assert.deepEqual(l.map((x) => x.id), ["a", "b"]);
    assert.equal(l[1].text, "שני רווחים");
    assert.equal(l[0].text.length, 160);
  });
  it("טקסט ריק לא נוסף", () => assert.deepEqual(L.addLog([], { id: "z", at: NOW, kind: "note", text: "   " }, NOW), []));
  it("pruneLog: מוחק רשומות ישנות מ-3 ימים, מעתיד, וסוג לא מוכר; חותך ל-200", () => {
    const old = e(1, { at: NOW - L.LOG_MAX_AGE_MS - 1 });
    const fut = e(2, { at: NOW + 10 * 60_000 });
    const bad = e(3, { kind: "weird" });
    const good = e(4);
    assert.deepEqual(L.pruneLog([old, fut, bad, good], NOW).map((x) => x.id), ["e4"]);
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, at: NOW - (300 - i) * 1000, kind: "count", text: "ספירה" }));
    const kept = L.pruneLog(many, NOW);
    assert.equal(kept.length, L.LOG_MAX);
    assert.equal(kept.at(-1).id, "m299", "נשארות החדשות ביותר");
  });
  it("parseLog: JSON שבור או לא מערך מחזיר ריק", () => {
    assert.deepEqual(L.parseLog("{", NOW), []);
    assert.deepEqual(L.parseLog('{"a":1}', NOW), []);
    assert.deepEqual(L.parseLog(null, NOW), []);
    assert.equal(L.parseLog(JSON.stringify([e(1), { nope: 1 }, null, 5]), NOW).length, 1);
  });
  it("logLine ו-logToText: שעה, סוג וטקסט, בעברית", () => {
    const at = Date.UTC(2026, 5, 21, 11, 5); // 14:05 בישראל
    const line = L.logLine({ id: "1", at, kind: "incident", text: "נפילה בשביל" });
    assert.equal(line, "14:05 · אירוע: נפילה בשביל");
    const txt = L.logToText([{ id: "1", at, kind: "count", text: "20 מתוך 20" }, { id: "2", at: at + 600_000, kind: "note", text: "המשכנו" }], "טיול לים");
    assert.equal(txt.split("\n").length, 3);
    assert.ok(txt.startsWith("טיול לים\n14:05 · ספירת ראש"));
  });
});

describe("78ק. נוסח אירוע, רשימת יציאה וקישורים רשמיים", () => {
  it("מספרי החירום: 100, 101, 102 בלבד", () => {
    assert.deepEqual(L.EMERGENCY_NUMBERS.map((n) => n.number), ["101", "100", "102"]);
  });
  it("נוסח ברירת המחדל לוגיסטי בלבד: אין בו אף הוראה רפואית", () => {
    const all = L.INCIDENT_STEPS_DEFAULT.join(" ");
    assert.doesNotMatch(all, /החייא|דימום|חבישה|תחבושת|עירוי|כריתה|מנה|תרופ|אלרג|שבר|כוויה|חנק|לחץ על|הנשמ|מיקום הפצוע|מזרק|אפיפן|מים קרים|צינון/);
    assert.ok(L.INCIDENT_STEPS_DEFAULT.length >= 4 && L.INCIDENT_STEPS_DEFAULT.length <= L.INCIDENT_MAX_STEPS);
    for (const s of L.INCIDENT_STEPS_DEFAULT) assert.ok(s.length <= L.INCIDENT_MAX_LEN);
  });
  it("cleanSteps: מנקה, מסיר ריקים, מגביל מספר ואורך, ומתעלם ממה שאינו טקסט", () => {
    assert.deepEqual(L.cleanSteps(["  א   ב ", "", "   ", 5, null, "ג"]), ["א ב", "ג"]);
    assert.equal(L.cleanSteps(Array(30).fill("סעיף")).length, L.INCIDENT_MAX_STEPS);
    assert.equal(L.cleanSteps(["x".repeat(900)])[0].length, L.INCIDENT_MAX_LEN);
    assert.deepEqual(L.cleanSteps("string"), []);
    assert.deepEqual(L.cleanSteps(undefined), []);
  });
  it("רשימת יציאה: חתימה רק כשהכול מסומן ויש שם", () => {
    assert.equal(L.canSign([true, true, true], "דביר"), true);
    assert.equal(L.canSign([true, false, true], "דביר"), false);
    assert.equal(L.canSign([true, true], " "), false);
    assert.equal(L.canSign([], "דביר"), false);
    assert.equal(L.canSign([true], "ד"), false);
    assert.ok(L.DEPARTURE_DEFAULT.length >= 6);
  });
  it("הקישורים הרשמיים: https בלבד, מדומיינים של משרד החינוך ומד״א בלבד, ללא כפילויות", () => {
    const hosts = new Set();
    for (const l of L.OFFICIAL_LINKS) {
      const u = new URL(l.url);
      assert.equal(u.protocol, "https:", l.url);
      assert.match(u.hostname, /^(meyda\.education\.gov\.il|www\.mda\.org\.il)$/, l.url);
      assert.ok(l.title.length > 5 && l.by.length > 3);
      hosts.add(l.url);
    }
    assert.equal(hosts.size, L.OFFICIAL_LINKS.length);
    assert.ok(L.OFFICIAL_LINKS.length >= 3);
  });
  it("safeHttpsUrl: רק https תקין בלי משתמש וסיסמה; דוחה javascript, data, http וקצר מדי", () => {
    assert.equal(L.safeHttpsUrl("https://example.org/nohal.pdf"), "https://example.org/nohal.pdf");
    for (const bad of ["http://example.org/x", "javascript:alert(1)", "data:text/html,<b>x</b>", "https://user:pw@example.org/x", "https://", "ftp://example.org/file", "", "x", "https://" + "a".repeat(400) + ".com"]) assert.equal(L.safeHttpsUrl(bad), null, bad);
  });
});

describe("78ר. הצהרת הורים ורשימת קשר להדפסה", () => {
  it("declDeleteOn בלקוח זהה ל-deleteOn בשרת, בכל טווח הימים", () => {
    for (const d of ["2026-01-31", "2026-02-28", "2027-12-31", "2028-02-29"]) for (const n of [1, 7, 30, 60, 0, 99, 2.7]) assert.equal(L.declDeleteOn(d, n), deleteOn(d, n), `${d} +${n}`);
    assert.equal(L.declDeleteOn("bad", 7), null);
  });
  it("printableContacts: מסיר שורות ריקות, מנקה תווים מסוכנים ומגביל אורכים", () => {
    const out = L.printableContacts([
      { child: " דנה  לוי ", contact: "רונית <b>", phone: "050-123 4567 abc" },
      { child: "", contact: "אין שם", phone: "050" },
      { child: "בלי קשר", contact: "", phone: "" },
      { child: "x".repeat(99), contact: "y", phone: "" },
    ]);
    assert.equal(out.length, 2);
    assert.deepEqual(out[0], { child: "דנה לוי", contact: "רונית b", phone: "050-123 4567" });
    assert.equal(out[1].child.length, 40);
  });
  it("תקרה של 80 שורות, ואין שום שדה רפואי במבנה", () => {
    const rows = Array.from({ length: 200 }, (_, i) => ({ child: `ילד ${i}`, contact: "הורה", phone: "050-1234567" }));
    assert.equal(L.printableContacts(rows).length, L.CONTACT_MAX_ROWS);
    assert.deepEqual(Object.keys(L.printableContacts(rows)[0]).sort(), ["child", "contact", "phone"]);
  });
});

describe("78ש. חלוקות שמורות ושיתוף", () => {
  it("addSplit: החדשה ראשונה, עד 8, אותו מזהה מחליף, שמות מנוקים", () => {
    let list = [];
    for (let i = 0; i < 12; i++) list = L.addSplit(list, { id: `s${i}`, at: i, label: `חלוקה ${i}`, groups: [["א", "ב"], ["ג"]] });
    assert.equal(list.length, L.SPLIT_MAX);
    assert.equal(list[0].id, "s11");
    list = L.addSplit(list, { id: "s11", at: 99, label: "", groups: [["<i>דן</i>"]] });
    assert.equal(list.filter((x) => x.id === "s11").length, 1);
    assert.equal(list[0].label, "חלוקה");
    assert.equal(list[0].groups[0][0], "i דן /i");
  });
  it("splitText ו-whatsappUrl: טקסט מוכן וקישור מקודד, מוגבל באורך", () => {
    const t = L.splitText("חלוקה לבוקר", [["דנה", "יוסי"], ["נועה"]]);
    assert.equal(t, "חלוקה לבוקר\nקבוצה 1: דנה, יוסי\nקבוצה 2: נועה");
    const u = L.whatsappUrl(t);
    assert.ok(u.startsWith("https://wa.me/?text="));
    assert.equal(decodeURIComponent(u.slice("https://wa.me/?text=".length)), t);
    assert.ok(decodeURIComponent(L.whatsappUrl("א".repeat(5000)).slice(20)).length === 1500);
  });
});
