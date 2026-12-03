// שלב 76 (חלק א): לוגיקה טהורה של לוח השנה. תאריכים ושעון הקיץ של Asia/Jerusalem, חגים ודחיותיהם, חזרתיות שבועית,
// ייבוא CSV, איזון עומס, יעדי כיסוי, תכנון אחורה, טיוטת סיכום להורים, ובדיקת מבנה של קובץ ICS לפי RFC 5545.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const C = await import("../src/cal76-core.js");
const O = await import("../src/organizer.js");
const { openDb } = await import("../src/db.js");
const { seedIfEmpty } = await import("../src/seed.js");

import { checkIcs, unesc } from "./helpers/ics.js";

describe("76א. תאריכים: חשבון על ימי לוח, ושעון הקיץ של ישראל", () => {
  it("isDate מקבל רק תאריכים אמיתיים", () => {
    assert.equal(C.isDate("2028-02-29"), true);
    assert.equal(C.isDate("2027-02-29"), false);
    assert.equal(C.isDate("2027-13-01"), false);
    assert.equal(C.isDate("2027-3-1"), false);
    assert.equal(C.isDate(20270301), false);
  });
  it("addDays לא מושפע מעבר השעון: שישי ההתחלה ויום ראשון הסיום הם יום אחד בדיוק", () => {
    assert.equal(C.addDays("2027-03-25", 1), "2027-03-26");
    assert.equal(C.addDays("2027-03-26", 1), "2027-03-27");
    assert.equal(C.addDays("2027-10-30", 1), "2027-10-31");
    assert.equal(C.addDays("2027-10-31", 1), "2027-11-01");
    assert.equal(C.daysBetween("2027-03-01", "2027-04-01"), 31);
    assert.equal(C.daysBetween("2027-10-01", "2027-11-01"), 31);
    assert.equal(C.addDays("2027-12-31", 1), "2028-01-01");
    assert.equal(C.addDays("2028-02-28", 1), "2028-02-29");
  });
  it("יום בשבוע ותחילת שבוע (ראשון) ועבור גבול שנה", () => {
    assert.equal(C.weekdayOf("2026-11-25"), 3); // רביעי
    assert.equal(C.weekStart("2026-11-25"), "2026-11-22");
    assert.equal(C.weekStart("2026-11-22"), "2026-11-22");
    assert.equal(C.weekStart("2026-11-28"), "2026-11-22");
    assert.equal(C.weekStart("2027-01-01"), "2026-12-27");
    assert.equal(C.lastDayOfMonth("2028-02"), "2028-02-29");
    assert.equal(C.lastDayOfMonth("2027-02"), "2027-02-28");
    assert.equal(C.addMonths("2026-11", 2), "2027-01");
    assert.equal(C.addMonths("2026-01", -1), "2025-12");
    assert.equal(C.dayLabel("2026-11-05"), "יום חמישי, 5.11");
  });
  it("התאריך בישראל שונה מתאריך UTC סביב חצות, בקיץ ובחורף", () => {
    assert.equal(C.israelDate(Date.parse("2027-01-10T21:30:00Z")), "2027-01-10"); // 23:30 בחורף
    assert.equal(C.israelDate(Date.parse("2027-01-10T22:00:00Z")), "2027-01-11"); // 00:00 בחורף
    assert.equal(C.israelDate(Date.parse("2027-07-10T20:59:00Z")), "2027-07-10"); // 23:59 בקיץ
    assert.equal(C.israelDate(Date.parse("2027-07-10T21:00:00Z")), "2027-07-11"); // 00:00 בקיץ
    assert.equal(C.israelDate(Date.parse("2027-03-25T22:30:00Z")), "2027-03-26"); // לפני המעבר: חורף
    assert.equal(C.israelDate(Date.parse("2027-03-26T21:30:00Z")), "2027-03-27"); // אחרי המעבר: קיץ
    assert.equal(O.israelToday(new Date("2027-03-25T22:30:00Z")), "2027-03-26", "israelToday מקבל רגע, לא רק 'עכשיו'");
  });
  it("הפרש מ-UTC: 120 בחורף ו-180 בקיץ, וחילופי ההפרש בדיוק בשעה 02:00", () => {
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-01-01T00:00:00Z")), 120);
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-07-01T00:00:00Z")), 180);
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-03-26T23:59:00Z") - 86_400_000 + 1), 120); // 2027-03-26T00:00:00.001Z
    // 2027-03-26 02:00 בחורף = 00:00Z, ואחריה הפרש הקיץ
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-03-25T23:59:00Z")), 120);
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-03-26T00:00:00Z")), 180);
    // 2027-10-31 02:00 בקיץ = 23:00Z של היום הקודם, ואחריה הפרש החורף
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-10-30T22:59:00Z")), 180);
    assert.equal(C.israelOffsetMinutes(Date.parse("2027-10-30T23:00:00Z")), 120);
  });
  it("ימי המעבר ידועים: 2024 עד 2028", () => {
    assert.deepEqual(C.dstDays(2024), { start: "2024-03-29", end: "2024-10-27" });
    assert.deepEqual(C.dstDays(2025), { start: "2025-03-28", end: "2025-10-26" });
    assert.deepEqual(C.dstDays(2026), { start: "2026-03-27", end: "2026-10-25" });
    assert.deepEqual(C.dstDays(2027), { start: "2027-03-26", end: "2027-10-31" });
    assert.deepEqual(C.dstDays(2028), { start: "2028-03-24", end: "2028-10-29" });
  });
  it("הכלל בבלוק VTIMEZONE (שישי שלפני יום ראשון האחרון של מרץ, ויום ראשון האחרון של אוקטובר) זהה למאגר של המערכת בכל השנים 2013 עד 2040", () => {
    const tz = O.VTIMEZONE_JERUSALEM.join("\n");
    assert.match(tz, /RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=FR;BYMONTHDAY=23,24,25,26,27,28,29/);
    assert.match(tz, /RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU/);
    for (let y = 2013; y <= 2040; y++) {
      // הכלל של הבלוק, מחושב ידנית: שישי בין 23 ל-29 במרץ, ויום ראשון אחרון באוקטובר
      let start = null;
      for (let d = 23; d <= 29; d++) {
        const iso = `${y}-03-${d}`;
        if (C.weekdayOf(iso) === 5) start = iso;
      }
      let end = `${y}-10-31`;
      while (C.weekdayOf(end) !== 0) end = C.addDays(end, -1);
      assert.deepEqual(C.dstDays(y), { start, end }, `שנה ${y}`);
      // והשעה 02:00 היא רגע המעבר: ממש לפני – חורף, ממש אחרי – קיץ
      const before = Date.UTC(y, 2, +start.slice(8), 23, 59) - 86_400_000;
      assert.equal(C.israelOffsetMinutes(before), 120);
      assert.equal(C.israelOffsetMinutes(before + 60_000), 180);
    }
  });
  it("שעה על הקיר: קיימת, לא קיימת (קפיצת הקיץ), או קיימת פעמיים (חזרה לחורף)", () => {
    assert.equal(C.wallTime("2027-03-26", "01:59").status, "ok");
    assert.equal(C.wallTime("2027-03-26", "02:00").status, "gap");
    assert.equal(C.wallTime("2027-03-26", "02:59").status, "gap");
    assert.equal(C.wallTime("2027-03-26", "03:00").status, "ok");
    assert.equal(C.wallTime("2027-10-31", "00:59").status, "ok");
    assert.equal(C.wallTime("2027-10-31", "01:00").status, "overlap");
    assert.equal(C.wallTime("2027-10-31", "01:59").status, "overlap");
    assert.equal(C.wallTime("2027-10-31", "02:00").status, "ok");
    assert.equal(C.wallTime("2027-07-01", "12:00").status, "ok");
    assert.equal(C.wallTime("2027-07-01", "25:00").status, "invalid");
    assert.equal(C.wallTime("2027-02-30", "10:00").status, "invalid");
    // 08:00 ביום המעבר הוא 05:00Z (קיץ), ו-08:00 יום קודם הוא 06:00Z (חורף)
    assert.equal(new Date(C.wallTime("2027-03-26", "08:00").utcMs).toISOString(), "2027-03-26T05:00:00.000Z");
    assert.equal(new Date(C.wallTime("2027-03-25", "08:00").utcMs).toISOString(), "2027-03-25T06:00:00.000Z");
  });
});

describe("76ב. חגים לפי הלוח העברי, כולל הדחיות", () => {
  const find = (y, name) => C.holidaysForYear(y).filter((h) => h.name === name).map((h) => h.date);
  it("תאריכים ידועים: 2024, 2025, 2026, 2027", () => {
    assert.deepEqual(find(2024, "ראש השנה"), ["2024-10-03", "2024-10-04"]);
    assert.deepEqual(find(2024, "יום העצמאות"), ["2024-05-14"]);
    assert.deepEqual(find(2025, "יום כיפור"), ["2025-10-02"]);
    assert.deepEqual(find(2025, "פסח"), ["2025-04-13"]);
    assert.deepEqual(find(2025, "תשעה באב"), ["2025-08-03"], "חל בשבת ונדחה לראשון");
    assert.deepEqual(find(2026, "ראש השנה"), ["2026-09-12", "2026-09-13"]);
    assert.deepEqual(find(2026, "יום העצמאות"), ["2026-04-22"]);
    assert.deepEqual(find(2026, "שבועות"), ["2026-05-22"]);
    assert.equal(find(2026, "חנוכה")[0], "2026-12-05");
    assert.deepEqual(find(2027, "פסח"), ["2027-04-22"]);
    assert.deepEqual(find(2027, "יום העצמאות"), ["2027-05-12"]);
    assert.deepEqual(find(2027, "פורים"), ["2027-03-23"]);
  });
  it("חנוכה: שמונה ימים רצופים, גם כשהוא גולש לינואר של השנה הבאה", () => {
    for (let y = 2024; y <= 2040; y++) {
      // שלוש שנים רצופות, ובלי שוליים (גלישה של חנוכה מהשנה שלפני ינואר, או לינואר שאחרי הטווח)
      const days = [...find(y - 1, "חנוכה"), ...find(y, "חנוכה"), ...find(y + 1, "חנוכה")].filter((d) => d >= `${y - 1}-03-01` && d <= `${y + 1}-10-31`).sort();
      // כל חנוכה (קבוצה רצופה) מונה שמונה ימים
      let run = 1;
      const runs = [];
      for (let i = 1; i <= days.length; i++) {
        if (i < days.length && C.daysBetween(days[i - 1], days[i]) === 1) run++;
        else {
          runs.push(run);
          run = 1;
        }
      }
      assert.ok(runs.every((n) => n === 8), `שנה ${y}: ${runs}`);
    }
  });
  it("כללי דחייה בכל השנים 2020 עד 2045: העצמאות לא בשישי, בשבת או בשני, הזיכרון יום לפניה, השואה לא בשישי או בראשון, תשעה באב לא בשבת", () => {
    for (let y = 2020; y <= 2045; y++) {
      const [ind] = find(y, "יום העצמאות");
      const [zik] = find(y, "יום הזיכרון לחללי מערכות ישראל");
      const [shoah] = find(y, "יום השואה והגבורה");
      const [av] = find(y, "תשעה באב");
      assert.ok(![5, 6, 1].includes(C.weekdayOf(ind)), `${y} עצמאות ${ind}`);
      assert.equal(C.daysBetween(zik, ind), 1, `${y} זיכרון`);
      assert.ok(![5, 0].includes(C.weekdayOf(shoah)), `${y} שואה ${shoah}`);
      assert.notEqual(C.weekdayOf(av), 6, `${y} תשעה באב ${av}`);
    }
  });
  it("ימי חג מלאים (חסימה אוטומטית): תשעה ביום בכל שנה, בלי חול המועד וחנוכה", () => {
    for (let y = 2025; y <= 2035; y++) {
      const rest = C.restDays(y);
      assert.equal(rest.length, 9, `שנה ${y}: ${rest.map((r) => r.name)}`);
      assert.ok(rest.every((r) => r.rest && r.kind === "chag"));
    }
    assert.ok(!C.restDays(2026).some((r) => /חול המועד|חנוכה/.test(r.name)));
  });
  it("שנה מעוברת: פורים נופל באדר ב׳ ולא באדר א׳ (2027 הוא 5787, לא מעוברת; 2028 היא 5788, מעוברת)", () => {
    assert.deepEqual(find(2028, "פורים"), ["2028-03-12"]);
  });
});

describe("76ג. חזרתיות שבועית", () => {
  it("שבועי: כל שבעה ימים, כולל יום המעבר לשעון קיץ, ובלי להזיז יום", () => {
    const { dates, truncated } = C.weeklyDates({ start: "2027-03-12", until: "2027-04-09" });
    assert.deepEqual(dates, ["2027-03-12", "2027-03-19", "2027-03-26", "2027-04-02", "2027-04-09"]);
    assert.equal(truncated, false);
    assert.ok(dates.every((d) => C.weekdayOf(d) === 5), "כולם ביום שישי, גם יום המעבר");
    const fall = C.weeklyDates({ start: "2027-10-17", until: "2027-11-07" }).dates;
    assert.deepEqual(fall, ["2027-10-17", "2027-10-24", "2027-10-31", "2027-11-07"]);
    assert.ok(fall.every((d) => C.weekdayOf(d) === 0));
  });
  it("כל שבועיים, חריגים (skips), וקצוות", () => {
    assert.deepEqual(C.weeklyDates({ start: "2026-11-22", until: "2027-01-03", everyWeeks: 2 }).dates, ["2026-11-22", "2026-12-06", "2026-12-20", "2027-01-03"]);
    assert.deepEqual(C.weeklyDates({ start: "2026-11-22", until: "2026-12-13", skips: ["2026-11-29"] }).dates, ["2026-11-22", "2026-12-06", "2026-12-13"]);
    assert.deepEqual(C.weeklyDates({ start: "2026-11-22", until: "2026-11-22" }).dates, ["2026-11-22"]);
    assert.deepEqual(C.weeklyDates({ start: "2026-11-22", until: "2026-11-21" }).dates, []);
    assert.deepEqual(C.weeklyDates({ start: "לא", until: "2026-11-21" }).dates, []);
    assert.deepEqual(C.weeklyDates({ start: "2026-11-22", until: "2026-12-13", everyWeeks: 99 }).dates, ["2026-11-22"], "מקסימום כל 4 שבועות");
  });
  it("תקרות: עד 60 מופעים ועד 400 יום, עם דגל truncated", () => {
    const a = C.weeklyDates({ start: "2026-01-04", until: "2030-01-01" });
    assert.equal(a.dates.length, 58, "400 יום הם 58 שבועות, לפני תקרת 60");
    assert.equal(a.truncated, true);
    assert.ok(C.daysBetween(a.dates[0], a.dates.at(-1)) <= 400);
    const b = C.weeklyDates({ start: "2026-01-04", until: "2026-12-31", everyWeeks: 1 });
    assert.equal(b.truncated, false);
    assert.equal(b.dates.length, 52);
  });
});

describe("76ד. ייבוא CSV", () => {
  const map = (t) => C.mapScheduleCsv(C.parseCsv(t));
  it("מפריד נבחר לפי שורת הכותרת: פסיק, נקודה-פסיק או טאב, עם BOM", () => {
    assert.equal(C.parseCsv("תאריך,שם\r\n1/1/2027,א").delimiter, ",");
    assert.equal(C.parseCsv("﻿תאריך;שם\n1/1/2027;א").delimiter, ";");
    assert.equal(C.parseCsv("תאריך\tשם\n1/1/2027\tא").delimiter, "\t");
    assert.deepEqual(C.parseCsv("﻿תאריך;שם\n1/1/2027;א").header, ["תאריך", "שם"]);
  });
  it("שדות במירכאות: פסיק, שורה חדשה ומירכאות כפולות בתוך שדה", () => {
    const p = C.parseCsv('תאריך,שם,הערה\n2027-03-10,"פעולה, עם פסיק","שורה א\nשורה ב ו""ציטוט"""\n\n2027-03-11,ב,');
    assert.equal(p.rows.length, 2);
    assert.equal(p.rows[0][1], "פעולה, עם פסיק");
    assert.equal(p.rows[0][2], 'שורה א\nשורה ב ו"ציטוט"');
    assert.equal(p.unterminatedQuote, false);
    assert.equal(C.parseCsv('א,ב\n1,"פתוח').unterminatedQuote, true);
  });
  it("כותרות בעברית ובאנגלית, ותבניות תאריך ושעה של ישראל", () => {
    const r = map("תאריך;שעה;שם;משך;קבוצה;חדר;הערה\n10/3/2027;17:30;פעולת פתיחה;45 דק';ו';חדר א;להביא כדורים\n2027-03-11;8.05;משחק;;;;\n5.4.27;;יום שלם;60;;;");
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.items[0], { row: 2, date: "2027-03-10", time: "17:30", title: "פעולת פתיחה", durationMin: 45, groupLabel: "ו'", room: "חדר א", note: "להביא כדורים" });
    assert.equal(r.items[1].time, "08:05");
    assert.equal(r.items[2].date, "2027-04-05", "שנה בשתי ספרות");
    assert.equal(r.items[2].time, "");
    const en = map("date,time,title,duration\n2027-03-10,17:30:00,Opening,30");
    assert.equal(en.items[0].time, "17:30", "שניות מתעלמים");
    assert.equal(en.items[0].durationMin, 30);
    assert.equal(C.parseDateLoose("3/10/2027"), "2027-10-03", "יום לפני חודש, כמו בישראל");
  });
  it("שורות פגומות מדווחות עם מספר שורה (הכותרת היא 1), ושורות תקינות נשארות", () => {
    const r = map("תאריך,שעה,שם,משך\n2027-02-30,10:00,אאא,\n2027-03-10,25:00,בבב,\n2027-03-11,10:00,,\n2027-03-12,10:00,טוב,3\n2027-03-13,10:00,טוב,45");
    assert.equal(r.items.length, 1);
    assert.deepEqual(r.errors.map((e) => e.row), [2, 3, 4, 5]);
    assert.match(r.errors[0].message, /תאריך לא תקין/);
    assert.match(r.errors[1].message, /שעה לא תקינה/);
    assert.match(r.errors[2].message, /שם הפעולה/);
    assert.match(r.errors[3].message, /משך לא תקין/);
  });
  it("חסרה עמודת חובה, יותר מדי שורות, והערה ארוכה מדי", () => {
    assert.match(map("שם,שעה\nא,10:00").errors[0].message, /תאריך ושם/);
    const many = "תאריך,שם\n" + Array.from({ length: 301 }, (_, i) => `2027-03-10,פעולה ${i}`).join("\n");
    const r = map(many);
    assert.equal(r.items.length, C.CSV_MAX_ROWS);
    assert.ok(r.errors.some((e) => /עד 300/.test(e.message)));
    assert.match(map(`תאריך,שם,הערה\n2027-03-10,שם,${"א".repeat(301)}`).errors[0].message, /300 תווים/);
  });
  it("נוסחאות אקסל לא מקבלות משמעות: הטקסט נשמר כמו שהוא (React ו-ICS מבצעים escape)", () => {
    const r = map('תאריך,שם\n2027-03-10,"=HYPERLINK(""http://x"")"');
    assert.equal(r.items[0].title, '=HYPERLINK("http://x")');
  });
});

describe("76ה. איזון עומס, כיסוי, תכנון אחורה וסיכום להורים", () => {
  const ev = (id, date, energetic, value = "") => ({ id, date, title: "פעולה " + id, energetic, value });
  it("שלוש פעולות אנרגטיות ברצף מזהירות, פעולה רגועה קוטעת, ופעולה חופשית (לא ידוע) לא קוטעת", () => {
    assert.equal(C.loadWarnings([ev(1, "2026-12-03", true), ev(2, "2026-12-10", true)]).length, 0);
    const w = C.loadWarnings([ev(1, "2026-12-03", true), ev(2, "2026-12-10", true), ev(3, "2026-12-17", true)]);
    assert.equal(w.length, 1);
    assert.equal(w[0].code, "energy-streak");
    assert.deepEqual(w[0].ids, [1, 2, 3]);
    assert.equal(C.loadWarnings([ev(1, "2026-12-03", true), ev(2, "2026-12-10", true), ev(3, "2026-12-17", false), ev(4, "2026-12-24", true)]).length, 0);
    assert.equal(C.loadWarnings([ev(1, "2026-12-03", true), ev(2, "2026-12-10", null), ev(3, "2026-12-17", true), ev(4, "2026-12-24", true)]).length, 1, "אירוע חופשי לא קוטע");
    assert.equal(C.loadWarnings([ev(1, "2026-12-03", true), ev(2, "2026-12-10", true), ev(3, "2027-02-17", true)]).length, 0, "פער של יותר משלושה שבועות שובר את הרצף");
    assert.equal(C.loadWarnings([ev(3, "2026-12-17", true), ev(1, "2026-12-03", true), ev(2, "2026-12-10", true)])[0].date, "2026-12-17", "הקלט לא חייב להיות ממוין");
  });
  it("חודש בלי ערך מרכזי: שלוש פעולות בערכים שונים. שני ערכים זהים מספיקים, ופחות משלוש לא מזהירות", () => {
    const m = (vals) => C.loadWarnings(vals.map((v, i) => ev(i + 1, `2026-12-${String(i + 3).padStart(2, "0")}`, false, v)));
    assert.equal(m(["אחריות", "חברות", "עזרה"]).length, 1);
    assert.equal(m(["אחריות", "חברות", "עזרה"])[0].code, "no-central-value");
    assert.match(m(["אחריות", "חברות", "עזרה"])[0].message, /דצמבר 2026/);
    assert.equal(m(["אחריות", "חברות", "אחריות"]).length, 0);
    assert.equal(m(["אחריות", "חברות"]).length, 0);
    assert.equal(m(["אחריות", "", ""]).length, 0, "בלי ערך מוגדר לא סופרים");
    assert.equal(m(["אחריות", "אחריות ", "עזרה"]).length, 0, "רווחים וגרשיים לא יוצרים ערך נפרד");
  });
  it("שנת הפעילות: ספטמבר עד אוגוסט", () => {
    assert.deepEqual(C.scoutYear("2026-11-25"), { from: "2026-09-01", to: "2027-08-31" });
    assert.deepEqual(C.scoutYear("2027-08-31"), { from: "2026-09-01", to: "2027-08-31" });
    assert.deepEqual(C.scoutYear("2027-09-01"), { from: "2027-09-01", to: "2028-08-31" });
  });
  it("מד כיסוי: בוצע, מתוכנן, חסר, קצב שבועי, ומי שאין לו יעד", () => {
    const r = C.coverageReport({
      targets: [
        { dim: "value", key: "אחריות", target: 6 },
        { dim: "method", key: "משחק", target: 2 },
        { dim: "value", key: "חברות", target: 1 },
      ],
      done: [{ dim: "value", key: "אחריות" }, { dim: "value", key: "אחריות" }, { dim: "method", key: "משחק" }, { dim: "value", key: "אחדות" }],
      planned: [{ dim: "value", key: "אחריות" }, { dim: "method", key: "משחק" }, { dim: "value", key: "חברות" }],
      today: "2026-11-25",
      end: "2026-12-22", // 28 ימים כולל היום: ארבעה שבועות
    });
    assert.equal(r.weeksLeft, 4);
    const by = (k) => r.rows.find((x) => x.key === k);
    assert.deepEqual([by("אחריות").done, by("אחריות").planned, by("אחריות").missing, by("אחריות").perWeek, by("אחריות").status], [2, 1, 3, 0.8, "open"]);
    assert.equal(by("משחק").status, "met");
    assert.equal(by("חברות").status, "met");
    assert.deepEqual(r.untargeted, [{ dim: "value", key: "אחדות", have: 1 }]);
    assert.equal(r.rows[0].key, "אחריות", "החסר ביותר ראשון");
    const imp = C.coverageReport({ targets: [{ dim: "value", key: "א", target: 9 }], done: [], planned: [], today: "2026-11-25", end: "2026-12-08" });
    assert.equal(imp.rows[0].status, "impossible", "חסרות 9 פעולות בשבועיים");
    const over = C.coverageReport({ targets: [{ dim: "value", key: "א", target: 1 }], done: [], planned: [], today: "2026-12-09", end: "2026-12-08" });
    assert.equal(over.rows[0].status, "missed");
  });
  it("תכנון אחורה למחנה: שמונה שבועות, יום קבוע, חסימות נדחות אחורה, והאירוע עצמו", () => {
    const p = C.backwardPlan({ eventDate: "2027-03-18", title: "מחנה פסח", kind: "camp", weekday: 4, today: "2026-11-25" });
    assert.equal(p.steps.at(-1).main, true);
    assert.equal(p.steps.at(-1).date, "2027-03-18");
    assert.equal(p.steps.at(-1).title, "מחנה פסח");
    assert.equal(p.steps.length, 8);
    assert.ok(p.steps.slice(0, -1).every((s) => C.weekdayOf(s.date) === 4 && s.date < "2027-03-18"), "כל שלבי ההכנה ביום חמישי ולפני האירוע");
    assert.deepEqual(p.steps.map((s) => s.weeksBefore), [8, 6, 5, 4, 3, 2, 1, 0]);
    assert.deepEqual(p.warnings, []);
    // חסימה: השלב של שבועיים לפני נופל על תאריך חסום, עובר שבוע אחורה
    const target = p.steps.find((s) => s.weeksBefore === 2).date;
    const q = C.backwardPlan({ eventDate: "2027-03-18", title: "מחנה", kind: "camp", weekday: 4, today: "2026-11-25", blocked: (d) => d === target });
    const moved = q.steps.find((s) => s.weeksBefore === 2);
    assert.equal(moved.date, C.addDays(target, -7));
    assert.equal(moved.status, "moved-from-block");
  });
  it("תכנון אחורה כשנשאר מעט זמן: שלבים שעברו מוצמדים לשבוע הקרוב, עם אזהרה, ולא נעלמים", () => {
    const p = C.backwardPlan({ eventDate: "2026-12-17", title: "טיול", kind: "trip", weekday: 4, today: "2026-11-25" });
    assert.ok(p.warnings.some((w) => /נשארו 3 שבועות/.test(w)));
    assert.ok(p.steps.some((s) => s.status === "compressed"));
    assert.ok(p.steps.every((s) => s.date >= "2026-11-25" && s.date <= "2026-12-17"), "כל השלבים בין היום לאירוע");
    const past = C.backwardPlan({ eventDate: "2026-11-20", kind: "general", today: "2026-11-25" });
    assert.ok(past.warnings.some((w) => /עבר/.test(w)));
    assert.deepEqual(C.backwardPlan({ eventDate: "לא", today: "2026-11-25" }).steps, []);
  });
  it("טיוטת סיכום להורים: בלי שמות חניכים, עם מה שנעשה, מה מתוכנן וציוד", () => {
    const t = C.parentSummary({
      month: "2026-11",
      groupLabel: "שכבת ו׳",
      events: [{ date: "2026-11-05", time: "17:00", title: "פעולת אחריות", value: "אחריות" }, { date: "2026-11-12", time: "", title: "טיול קצר", value: "" }],
      next: [{ date: "2026-12-03", time: "17:00", title: "פעולת חנוכה", gear: ["נרות", "גפרורים"] }],
      guideName: "דביר",
    });
    assert.match(t, /^שלום להורי שכבת ו׳,/);
    assert.match(t, /בנובמבר 2026 פגשנו את החניכים ב-2 פעולות/);
    assert.match(t, /יום חמישי, 5\.11 ב-17:00: פעולת אחריות \(ערך: אחריות\)/);
    assert.match(t, /הערכים שעבדנו איתם החודש: אחריות/);
    assert.match(t, /יום חמישי, 3\.12 ב-17:00: פעולת חנוכה/);
    assert.match(t, /נרות, גפרורים/);
    assert.match(t, /דביר, שבט מעוז$/);
    assert.match(C.parentSummary({ month: "2026-11", events: [] }), /לא נקבעו פעולות/);
  });
});

describe("76ו. ICS: מבנה לפי RFC 5545, אזור זמן ושעון קיץ", () => {
  const items = [
    { id: 11, activityId: 5, title: "פעולה; עם, תווים\\ מיוחדים\nושורה שנייה", date: "2027-03-26", time: "08:00", durationMin: 45, groupLabel: "ו׳", note: "להביא כדורים", remindDays: 1, room: "חדר א׳" },
    { id: 12, title: "יום שלם", date: "2027-03-27", time: "", remindDays: 0 },
    { id: 13, title: "אירוע שחוצה חצות", date: "2027-10-31", time: "23:30", durationMin: 90, remindDays: 0 },
    { id: 14, title: "כותרת ארוכה מאוד ".repeat(12), date: "2027-04-02", time: "17:00", durationMin: 60, note: "הערה ארוכה ".repeat(30) },
  ];
  const ics = O.buildIcs(items, { origin: "https://maoz.example", now: new Date("2026-11-25T08:00:00Z"), alarm24: true });
  it("הקובץ עובר את בדיקת המבנה, וכל אירוע עם UID קבוע לפי מספר השורה", () => {
    const ev = checkIcs(ics);
    assert.deepEqual(ev.map((e) => e.uid), ["schedule-11@shevet-maoz", "schedule-12@shevet-maoz", "schedule-13@shevet-maoz", "schedule-14@shevet-maoz"]);
    assert.ok(ics.includes("DTSTAMP:20261125T080000Z\r\n"));
    assert.ok(!ics.includes("ZZ"));
  });
  it("שעות עם TZID=Asia/Jerusalem, וסיום שחוצה חצות עובר ליום הבא", () => {
    const ev = checkIcs(ics);
    assert.equal(ev[0].start, "20270326T080000");
    assert.equal(ev[0].end, "20270326T084500");
    assert.ok(ev[0].startLine.startsWith("DTSTART;TZID=Asia/Jerusalem:"));
    assert.equal(ev[2].start, "20271031T233000");
    assert.equal(ev[2].end, "20271101T010000");
    assert.ok(ev[1].startLine.includes("VALUE=DATE"));
    assert.equal(ev[1].start, "20270327");
    assert.equal(ev[1].end, "20270328");
  });
  it("תווים מיוחדים עוברים escape ומקופלים בלי לחתוך תו עברי באמצע, ופריסת הקיפול מחזירה את המקור", () => {
    const ev = checkIcs(ics);
    assert.equal(unesc(ev[0].summary), items[0].title);
    assert.equal(ev[0].location, "חדר א׳");
    assert.equal(unesc(ev[3].summary), items[3].title);
    assert.ok(unesc(ev[3].description).includes(items[3].note.trim().slice(0, 40)));
    assert.ok(ics.split("\r\n").some((l) => l.startsWith(" ")), "יש שורות מקופלות");
    assert.ok(!ics.includes("�"), "אין תו חלופי שנוצר מחיתוך באמצע תו");
  });
  it("התראות: לפי הגדרת הפעולה, ו-24 שעות לפני רק לאירוע עם שעה שאין לו כבר תזכורת של יום", () => {
    const ev = checkIcs(ics);
    assert.equal(ev[0].alarms, 1, "remindDays=1 הוא כבר 24 שעות");
    assert.equal(ev[1].alarms, 1, "אירוע בלי שעה: רק התראת הפעולה");
    assert.equal(ev[2].alarms, 2, "remindDays=0 עם שעה ועוד 24 שעות לפני");
    assert.equal(ev[3].alarms, 1, "ללא הגדרה: רק ה-24 שעות");
    const plain = checkIcs(O.buildIcs(items, { now: new Date("2026-11-25T08:00:00Z") }));
    assert.equal(plain[3].alarms, 0);
  });
  it("מנוי: כותרות רענון. קובץ ריק עדיין תקין", () => {
    const sub = O.buildIcs([], { subscription: true });
    assert.ok(sub.includes("REFRESH-INTERVAL;VALUE=DURATION:PT1H\r\n") && sub.includes("X-PUBLISHED-TTL:PT1H\r\n"));
    assert.deepEqual(checkIcs(sub), []);
    assert.ok(!O.buildIcs([]).includes("REFRESH-INTERVAL"));
  });
  it("תזכורת 24 שעות באתר מחשבת שעות אמיתיות בין ימים עם מעבר שעון: 08:00 ביום הקיץ הראשון הוא 11 שעות אחרי 20:00 בערב שלפני", () => {
    const db = openDb(":memory:");
    seedIfEmpty(db);
    const uid = db.prepare("INSERT INTO users (username, password_hash, role, created_at) VALUES ('t','x','USER',?)").run(new Date().toISOString()).lastInsertRowid;
    db.prepare("INSERT INTO cal_prefs (user_id, remind24, wa24, updated_at) VALUES (?,1,0,?)").run(uid, new Date().toISOString());
    db.prepare("INSERT INTO schedule (user_id, title, date, time, dismissed, created_at) VALUES (?, 'בוקר קיץ', '2027-03-26', '08:00', 0, ?)").run(uid, new Date().toISOString());
    const at = (iso) => O.computeReminders(db, uid, C.israelDate(Date.parse(iso)), Date.parse(iso));
    // 2027-03-25 20:00 בחורף = 18:00Z. עד 08:00 בקיץ (05:00Z) – 11 שעות אמיתיות
    const r = at("2027-03-25T18:00:00Z");
    assert.equal(r.length, 1);
    assert.equal(r[0].type, "soon");
    assert.match(r[0].message, /^בעוד 11 שעות \(08:00\)/);
    assert.equal(at("2027-03-25T04:59:00Z").length, 0, "יותר מ-24 שעות לפני: אין תזכורת");
    assert.equal(at("2027-03-26T05:00:01Z").length, 0, "אחרי תחילת האירוע: אין תזכורת");
    // כבוי כברירת מחדל
    db.prepare("UPDATE cal_prefs SET remind24 = 0").run();
    assert.equal(at("2027-03-25T18:00:00Z").length, 0);
  });
});
