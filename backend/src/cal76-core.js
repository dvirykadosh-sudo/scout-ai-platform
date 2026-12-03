// שלב 76: ליבת לוח השנה. פונקציות טהורות (בלי מסד ובלי שרת) כדי שאפשר לבדוק אותן לעומק:
// תאריכים ושעון קיץ של ישראל, חגים, חזרתיות שבועית, ייבוא CSV, תכנון אחורה, איזון עומס, יעדי כיסוי וטיוטת סיכום להורים.
// כל חשבון תאריכים נעשה על ימי לוח (UTC בצהריים), ולכן מעבר שעון קיץ אף פעם לא מזיז יום.
import { hebrewParts } from "./topics.js";
import { ilParts } from "./wa/il-time.js";

// ───────────────────────── תאריכים ─────────────────────────

export const isDate = (s) => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const noon = (s) => new Date(`${s}T12:00:00Z`);
export const addDays = (s, n) => new Date(noon(s).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((noon(to) - noon(from)) / 86_400_000);
/** 0 = ראשון ... 6 = שבת, כמו בלוח העברי של האתר. */
export const weekdayOf = (s) => noon(s).getUTCDay();
/** ראשון של השבוע שבו התאריך. */
export const weekStart = (s) => addDays(s, -weekdayOf(s));
export const lastDayOfMonth = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
};
export const monthRange = (ym) => ({ from: `${ym}-01`, to: lastDayOfMonth(ym) });
export const addMonths = (ym, n) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  return d.toISOString().slice(0, 7);
};
export const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
export const DAYS_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
export const monthName = (ym) => `${MONTHS_HE[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** "יום חמישי, 5.11" */
export const dayLabel = (s) => `יום ${DAYS_HE[weekdayOf(s)]}, ${Number(s.slice(8))}.${Number(s.slice(5, 7))}`;

/** התאריך בישראל ברגע נתון (ברירת מחדל: עכשיו). שונה מתאריך UTC בין חצות לשעתיים-שלוש בלילה. */
export const israelDate = (at = Date.now()) => ilParts(at).date;

/** הפרש מ-UTC בדקות (120 בחורף, 180 בקיץ) ברגע נתון. */
export function israelOffsetMinutes(atMs) {
  const p = ilParts(atMs);
  const [y, m, d] = p.date.split("-").map(Number);
  const local = Date.UTC(y, m - 1, d, Math.floor(p.minutes / 60), p.minutes % 60);
  return Math.round((local - Math.floor(atMs / 60_000) * 60_000) / 60_000);
}

/**
 * מה קורה לשעה על הקיר ביום נתון: "ok" (קיימת פעם אחת), "gap" (לא קיימת: קפיצת הקיץ, למשל 02:30 ביום ההתחלה),
 * "overlap" (קיימת פעמיים: חזרה לשעון חורף). utcMs הוא הרגע לפי ההפרש שלפני המעבר, כפי ש-RFC 5545 קובע.
 */
export function wallTime(date, time) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || "");
  if (!isDate(date) || !m) return { status: "invalid", utcMs: NaN, offsetMin: NaN };
  const [y, mo, d] = date.split("-").map(Number);
  const asIfUtc = Date.UTC(y, mo - 1, d, +m[1], +m[2]);
  const seen = [];
  for (const off of [120, 180]) {
    const utc = asIfUtc - off * 60_000;
    const back = ilParts(utc);
    if (back.date === date && back.time === time) seen.push({ utcMs: utc, offsetMin: off });
  }
  if (seen.length === 0) return { status: "gap", utcMs: asIfUtc - 120 * 60_000, offsetMin: 120 };
  if (seen.length === 2) return { status: "overlap", utcMs: seen[1].utcMs, offsetMin: 120 };
  return { status: "ok", ...seen[0] };
}

/** ימי המעבר של שעון הקיץ בשנה: { start: יום שישי, end: יום ראשון } לפי המאגר של המערכת. */
export function dstDays(year) {
  let start = null;
  let end = null;
  let prev = israelOffsetMinutes(Date.UTC(year, 0, 1, 12));
  for (let i = 1; i <= 366; i++) {
    const day = new Date(Date.UTC(year, 0, 1 + i, 12));
    if (day.getUTCFullYear() !== year) break;
    const off = israelOffsetMinutes(day.getTime());
    const iso = day.toISOString().slice(0, 10);
    if (off > prev) start = iso;
    if (off < prev) end = iso;
    prev = off;
  }
  return { start, end };
}

// ───────────────────────── חגים ─────────────────────────

const holidayCache = new Map();

/** כל החגים והימים המיוחדים בשנה אזרחית, לפי הלוח העברי של המערכת (כולל דחיות יום העצמאות, השואה ותשעה באב). */
export function holidaysForYear(year) {
  if (holidayCache.has(year)) return holidayCache.get(year);
  const heb = new Map();
  const start = Date.UTC(year - 1, 11, 1, 12);
  const end = Date.UTC(year, 11, 31, 12);
  for (let t = start; t <= end; t += 86_400_000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    const p = hebrewParts(new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8), 0)));
    heb.set(iso, p);
  }
  const out = [];
  const push = (date, name, kind, rest = false) => {
    if (date.startsWith(String(year))) out.push({ date, name, kind, rest });
  };
  const find = (m, d) => {
    for (const [iso, p] of heb) if (p.day === d && m.includes(p.month) && iso >= `${year}-01-01` && iso <= `${year}-12-31`) return iso;
    return null;
  };
  const range = (m, from, to, fn) => {
    for (const [iso, p] of heb) if (m.includes(p.month) && p.day >= from && p.day <= to && iso.startsWith(String(year))) fn(iso, p.day);
  };
  range(["Tishri"], 1, 2, (iso) => push(iso, "ראש השנה", "chag", true));
  range(["Tishri"], 10, 10, (iso) => push(iso, "יום כיפור", "chag", true));
  range(["Tishri"], 15, 15, (iso) => push(iso, "סוכות", "chag", true));
  range(["Tishri"], 16, 21, (iso) => push(iso, "חול המועד סוכות", "vacation"));
  range(["Tishri"], 22, 22, (iso) => push(iso, "שמיני עצרת ושמחת תורה", "chag", true));
  range(["Shevat"], 15, 15, (iso) => push(iso, 'ט"ו בשבט', "minor"));
  range(["Adar", "Adar II"], 14, 14, (iso) => push(iso, "פורים", "minor"));
  range(["Nisan"], 15, 15, (iso) => push(iso, "פסח", "chag", true));
  range(["Nisan"], 16, 20, (iso) => push(iso, "חול המועד פסח", "vacation"));
  range(["Nisan"], 21, 21, (iso) => push(iso, "שביעי של פסח", "chag", true));
  range(["Iyar"], 18, 18, (iso) => push(iso, 'ל"ג בעומר', "minor"));
  range(["Iyar"], 28, 28, (iso) => push(iso, "יום ירושלים", "minor"));
  range(["Sivan"], 6, 6, (iso) => push(iso, "שבועות", "chag", true));
  range(["Av"], 15, 15, (iso) => push(iso, 'ט"ו באב', "minor"));

  // חנוכה: שמונה ימים מ-25 בכסלו (נמשך לטבת, ולפעמים לינואר של השנה הבאה)
  for (const [iso, p] of heb) {
    if (p.month === "Kislev" && p.day === 25) for (let i = 0; i < 8; i++) push(addDays(iso, i), "חנוכה", "vacation");
  }

  // יום השואה: 27 בניסן. אם חל ביום שישי, מוקדם ליום חמישי. אם חל ביום ראשון, נדחה ליום שני.
  const shoah = find(["Nisan"], 27);
  if (shoah) {
    const wd = weekdayOf(shoah);
    push(wd === 5 ? addDays(shoah, -1) : wd === 0 ? addDays(shoah, 1) : shoah, "יום השואה והגבורה", "memorial");
  }
  // יום הזיכרון ויום העצמאות: 4 ו-5 באייר. אם 5 באייר חל ביום שישי או בשבת, מקדימים ליום חמישי. אם חל ביום שני, נדחה ליום שלישי.
  const atz = find(["Iyar"], 5);
  if (atz) {
    const wd = weekdayOf(atz);
    let independence = atz;
    if (wd === 5) independence = addDays(atz, -1);
    else if (wd === 6) independence = addDays(atz, -2);
    else if (wd === 1) independence = addDays(atz, 1);
    push(addDays(independence, -1), "יום הזיכרון לחללי מערכות ישראל", "memorial");
    push(independence, "יום העצמאות", "chag", true);
  }
  // תשעה באב: אם חל בשבת, נדחה לראשון
  const av9 = find(["Av"], 9);
  if (av9) push(weekdayOf(av9) === 6 ? addDays(av9, 1) : av9, "תשעה באב", "fast");

  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  holidayCache.set(year, out);
  return out;
}

/** ימי חג מלאים (לא עובדים בהם): מקור לחסימה אוטומטית של לוח השנה. */
export const restDays = (year) => holidaysForYear(year).filter((h) => h.rest);

// ───────────────────────── חזרתיות שבועית ─────────────────────────

export const MAX_SERIES = 60;
export const MAX_SERIES_DAYS = 400;

/**
 * התאריכים של סדרה שבועית: מ-start, כל everyWeeks שבועות, עד until (כולל), בלי התאריכים ב-skips.
 * מוגבל ל-60 מופעים ול-400 יום. מחזיר { dates, truncated }.
 */
export function weeklyDates({ start, until, everyWeeks = 1, skips = [] }) {
  if (!isDate(start) || !isDate(until) || until < start) return { dates: [], truncated: false };
  const step = Math.min(4, Math.max(1, Math.floor(everyWeeks) || 1)) * 7;
  const skip = new Set(skips);
  const hardEnd = addDays(start, MAX_SERIES_DAYS);
  const dates = [];
  let truncated = false;
  for (let d = start; d <= until; d = addDays(d, step)) {
    if (d > hardEnd || dates.length >= MAX_SERIES) {
      truncated = true;
      break;
    }
    if (!skip.has(d)) dates.push(d);
  }
  return { dates, truncated };
}

// ───────────────────────── שנת פעילות ויעדי כיסוי ─────────────────────────

/** שנת הפעילות של התנועה נמשכת מ-1 בספטמבר עד 31 באוגוסט. */
export function scoutYear(today) {
  const y = Number(today.slice(0, 4));
  const startYear = Number(today.slice(5, 7)) >= 9 ? y : y - 1;
  return { from: `${startYear}-09-01`, to: `${startYear + 1}-08-31` };
}

export const COVERAGE_DIMS = ["value", "method"];
const norm = (s) => String(s ?? "").replace(/[֑-ׇ]/g, "").replace(/["'״׳`]/g, "").replace(/\s+/g, " ").trim();
export const normKey = norm;

/**
 * מד כיסוי: לכל יעד (ערך או מתודה) כמה כבר הופעלו (runs) וכמה משובצים ביומן עד סוף התקופה.
 * done/planned: [{dim, key}] רשימות של מופעי פעולה (פעולה אחת יכולה להכיל כמה מתודות).
 */
export function coverageReport({ targets, done, planned, today, end }) {
  const count = (list) => {
    const m = new Map();
    for (const x of list) {
      const k = `${x.dim}|${norm(x.key)}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const d = count(done);
  const p = count(planned);
  const weeksLeft = Math.max(0, Math.ceil((daysBetween(today, end) + 1) / 7));
  const rows = [];
  const seen = new Set();
  for (const t of targets) {
    const k = `${t.dim}|${norm(t.key)}`;
    seen.add(k);
    const have = (d.get(k) ?? 0) + (p.get(k) ?? 0);
    const missing = Math.max(0, t.target - have);
    rows.push({
      dim: t.dim,
      key: t.key,
      target: t.target,
      done: d.get(k) ?? 0,
      planned: p.get(k) ?? 0,
      missing,
      perWeek: weeksLeft > 0 ? Math.round((missing / weeksLeft) * 10) / 10 : missing,
      // חסר ועוד לא מתוכנן, או שהקצב הדרוש הוא יותר מפעולה אחת בשבוע
      status: missing === 0 ? "met" : weeksLeft === 0 ? "missed" : missing > weeksLeft ? "impossible" : "open",
    });
  }
  const extra = [];
  for (const [k, n] of new Map([...d, ...p].map(([key]) => [key, (d.get(key) ?? 0) + (p.get(key) ?? 0)]))) {
    if (seen.has(k)) continue;
    const [dim, key] = k.split("|");
    extra.push({ dim, key, have: n });
  }
  rows.sort((a, b) => b.missing - a.missing || a.key.localeCompare(b.key, "he"));
  extra.sort((a, b) => b.have - a.have || a.key.localeCompare(b.key, "he"));
  return { weeksLeft, rows, untargeted: extra };
}

// ───────────────────────── איזון עומס ─────────────────────────

/**
 * אזהרות איזון עומס לרשימת אירועים ממוינת. אירוע: { id, date, title, energetic (true/false/null), value }.
 *  - רצף אנרגטי: שלוש פעולות אנרגטיות ברציפות (בין פעולה לפעולה לא יותר משלושה שבועות), בלי פעולה רגועה ביניהן.
 *  - חודש בלי ערך מרכזי: חודש עם שלוש פעולות מהמאגר או יותר, שבו אין ערך שחוזר פעמיים.
 */
export function loadWarnings(events) {
  const list = [...events].filter((e) => isDate(e.date)).sort((a, b) => a.date.localeCompare(b.date) || (a.id ?? 0) - (b.id ?? 0));
  const out = [];
  let run = [];
  const flush = () => {
    if (run.length >= 3) {
      out.push({
        code: "energy-streak",
        date: run[2].date,
        ids: run.map((e) => e.id),
        message: `${run.length} פעולות אנרגטיות ברצף (${run.map((e) => dayLabel(e.date).replace("יום ", "")).join(", ")}). כדאי לשלב ביניהן פעולה רגועה או שיח`,
      });
    }
    run = [];
  };
  for (const e of list) {
    if (e.energetic === null || e.energetic === undefined) continue; // אירוע חופשי: לא יודעים, לא קוטעים ולא סופרים
    if (e.energetic) {
      if (run.length && daysBetween(run[run.length - 1].date, e.date) > 21) flush();
      run.push(e);
    } else flush();
  }
  flush();

  const byMonth = new Map();
  for (const e of list) {
    if (!e.value) continue;
    const m = e.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m).push(norm(e.value));
  }
  for (const [m, vals] of byMonth) {
    if (vals.length < 3) continue;
    const c = new Map();
    for (const v of vals) c.set(v, (c.get(v) ?? 0) + 1);
    if (Math.max(...c.values()) < 2) {
      out.push({ code: "no-central-value", month: m, date: `${m}-01`, ids: [], message: `ב${monthName(m)} יש ${vals.length} פעולות מהמאגר ואף ערך לא חוזר פעמיים. כדאי לבחור ערך מרכזי לחודש` });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ───────────────────────── תכנון אחורה מאירוע מרכזי ─────────────────────────

const PLAN_TEMPLATES = {
  camp: {
    label: "מחנה",
    steps: [
      { weeks: 8, title: "קובעים תאריך ומקום ומשריינים את האתר", hint: "מתאמים עם ההנהגה ועם השבט" },
      { weeks: 6, title: "שולחים להורים מידע והרשמה", hint: "תאריכים, עלות, מה לוקחים" },
      { weeks: 5, title: "פעולת היכרות עם נושא המחנה", hint: "פעולה קצרה שמכינה את החניכים", search: "מחנה" },
      { weeks: 4, title: "אוספים אישורי הורים וטפסי בריאות", hint: "מי שלא החזיר מקבל תזכורת" },
      { weeks: 3, title: "פעולת הכנה: עבודת צוות", hint: "חלוקה לקבוצות מחנה", search: "עבודת צוות" },
      { weeks: 2, title: "תדריך מדריכים ובדיקת בטיחות", hint: "תפקידים, נהלי חירום, עזרה ראשונה" },
      { weeks: 1, title: "בדיקת ציוד ורשימת אריזה למשפחות", hint: "ציוד קבוצתי מול רשימה" },
      { weeks: 0, title: "", hint: "" },
    ],
  },
  trip: {
    label: "טיול",
    steps: [
      { weeks: 5, title: "בוחרים מסלול ומקבלים אישור מטיילים", hint: "אורך, קושי, מים ונקודות פינוי" },
      { weeks: 3, title: "אישורי הורים, מזג אוויר ובדיקת המסלול", hint: "מסלול חלופי למקרה של חום או גשם" },
      { weeks: 2, title: "פעולה: הכנה לטיול וניווט", hint: "מפות ומצפנים, כללי בטיחות", search: "ניווט" },
      { weeks: 1, title: "בדיקת ציוד וחלוקת משימות", hint: "מי נושא מים, עזרה ראשונה וקשר" },
      { weeks: 0, title: "", hint: "" },
    ],
  },
  general: {
    label: "אירוע",
    steps: [
      { weeks: 4, title: "מגדירים מטרה, תקציב ותפקידים", hint: "מי אחראי על מה" },
      { weeks: 2, title: "חזרה או הכנה עם הקבוצה", hint: "מה עוד חסר לפני היום הגדול" },
      { weeks: 1, title: "בדיקה אחרונה: ציוד, הודעה להורים", hint: "רשימה קצרה וסימון" },
      { weeks: 0, title: "", hint: "" },
    ],
  },
};
export const PLAN_KINDS = Object.entries(PLAN_TEMPLATES).map(([id, t]) => ({ id, label: t.label }));

/**
 * תכנון אחורה: מתאריך האירוע לשבועות ההכנה. כל שלב נופל ביום השבוע הקבוע של המדריך (weekday) ולא אחרי האירוע,
 * חוצים תאריכים חסומים אחורה בשבוע, ושלבים שהתאריך שלהם כבר עבר מצטמצמים לשבוע הקרוב (compressed) במקום להיעלם.
 * blocked(date) מחזיר true אם התאריך חסום.
 */
export function backwardPlan({ eventDate, title, kind = "general", weekday = null, today, blocked = () => false }) {
  if (!isDate(eventDate) || !isDate(today)) return { steps: [], warnings: ["תאריך לא תקין"], weeksAvailable: 0 };
  const tpl = PLAN_TEMPLATES[kind] ?? PLAN_TEMPLATES.general;
  const warnings = [];
  const weeksAvailable = Math.floor(daysBetween(today, eventDate) / 7);
  const wd = Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : null;
  const steps = [];
  for (const s of tpl.steps) {
    if (s.weeks === 0) {
      steps.push({ weeksBefore: 0, date: eventDate, title: title || tpl.label, hint: "", search: null, main: true, status: "ok" });
      continue;
    }
    let date = addDays(eventDate, -7 * s.weeks);
    // מיישרים ליום הקבוע, אחורה, אבל לא לפני תחילת התקופה
    if (wd !== null) date = addDays(date, -((weekdayOf(date) - wd + 7) % 7));
    let status = "ok";
    let tries = 0;
    while (blocked(date) && tries < 4) {
      date = addDays(date, -7);
      tries++;
      status = "moved-from-block";
    }
    if (blocked(date)) status = "blocked";
    if (date < today) {
      // מצמצמים: מקדימים לראשון הקרוב ביום הקבוע, אם הוא עדיין לפני האירוע
      let c = wd !== null ? addDays(today, (wd - weekdayOf(today) + 7) % 7) : today;
      while (blocked(c) && c < eventDate) c = addDays(c, 7);
      if (c < eventDate) {
        date = c;
        status = "compressed";
      } else {
        status = "no-time";
      }
    }
    steps.push({ weeksBefore: s.weeks, date, title: s.title, hint: s.hint, search: s.search ?? null, main: false, status });
  }
  steps.sort((a, b) => a.date.localeCompare(b.date) || b.weeksBefore - a.weeksBefore);
  if (eventDate <= today) warnings.push("האירוע כבר התחיל או עבר");
  else if (weeksAvailable < Math.max(...tpl.steps.map((x) => x.weeks))) warnings.push(`נשארו ${weeksAvailable} שבועות בלבד. השלבים הוצמדו לשבוע הקרוב, כדאי לוותר על חלקם`);
  if (steps.some((s) => s.status === "blocked")) warnings.push("חלק מהשלבים נופלים על תאריכים חסומים. אפשר לשבץ אותם בעקיפה מפורשת");
  return { steps, warnings, weeksAvailable };
}

// ───────────────────────── שכפול שבוע או חודש ─────────────────────────

/** הזזה של שנה קדימה שמשמרת את היום בשבוע: 52 שבועות. */
export const YEAR_SHIFT_DAYS = 364;

// ───────────────────────── ייבוא CSV ─────────────────────────

export const CSV_MAX_ROWS = 300;
export const CSV_MAX_CHARS = 60_000;

/** מפרק טקסט CSV: BOM, פסיק או נקודה-פסיק או טאב, שדות במירכאות עם שורות בתוכן, וסוף שורה של וינדוס או יוניקס. */
export function parseCsv(input) {
  const text = String(input ?? "").replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  const delimiter = counts[0][1] > 0 ? counts[0][0] : ",";
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += c;
    } else if (c === '"' && cur === "") q = true;
    else if (c === delimiter) {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return { delimiter, header: rows[0]?.map((h) => h.trim()) ?? [], rows: rows.slice(1), unterminatedQuote: q };
}

const HEADERS = {
  date: ["תאריך", "יום", "date", "day"],
  time: ["שעה", "שעת התחלה", "time", "start"],
  title: ["שם", "שם הפעולה", "כותרת", "פעולה", "נושא", "title", "name", "activity"],
  durationMin: ["משך", "דקות", "משך בדקות", "duration", "minutes"],
  groupLabel: ["קבוצה", "שכבה", "כיתה", "group"],
  room: ["חדר", "מקום", "room", "place", "location"],
  note: ["הערה", "הערות", "note", "notes"],
};
const headerKey = (h) => {
  const x = norm(h).toLowerCase();
  return Object.keys(HEADERS).find((k) => HEADERS[k].some((a) => a.toLowerCase() === x)) ?? null;
};

/** תאריך בכל אחד מהפורמטים הנפוצים בישראל: 2027-03-10, 10/3/2027, 10.3.27, 10-03-2027. מחזיר YYYY-MM-DD או null. */
export function parseDateLoose(s) {
  const t = String(s ?? "").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  let y;
  let mo;
  let d;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(t))) [d, mo, y] = [+m[1], +m[2], m[3].length === 2 ? 2000 + +m[3] : +m[3]];
  else return null;
  const iso = `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDate(iso) ? iso : null;
}

export function parseTimeLoose(s) {
  const t = String(s ?? "").trim();
  if (!t) return "";
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(t);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** ממפה את שורות ה-CSV לאירועי יומן. כל שורה פגומה מדווחת בנפרד עם מספר שורה (כמו בגיליון, הכותרת היא 1). */
export function mapScheduleCsv(parsed) {
  const errors = [];
  const items = [];
  const cols = {};
  parsed.header.forEach((h, i) => {
    const k = headerKey(h);
    if (k && cols[k] === undefined) cols[k] = i;
  });
  if (cols.date === undefined || cols.title === undefined) {
    return { items, errors: [{ row: 1, message: "בשורה הראשונה חייבות להופיע העמודות: תאריך ושם (אפשר גם: שעה, משך, קבוצה, חדר, הערה)" }], columns: Object.keys(cols) };
  }
  if (parsed.unterminatedQuote) errors.push({ row: 0, message: "יש מירכאות שלא נסגרו. בדקו את הקובץ" });
  if (parsed.rows.length > CSV_MAX_ROWS) errors.push({ row: 0, message: `אפשר לייבא עד ${CSV_MAX_ROWS} שורות בבת אחת` });
  parsed.rows.slice(0, CSV_MAX_ROWS).forEach((cells, i) => {
    const row = i + 2;
    const get = (k) => (cols[k] === undefined ? "" : String(cells[cols[k]] ?? "").trim());
    const date = parseDateLoose(get("date"));
    if (!date) return errors.push({ row, message: `תאריך לא תקין: "${get("date")}"` });
    const title = get("title");
    if (title.length < 2 || title.length > 120) return errors.push({ row, message: "שם הפעולה חייב להיות בין 2 ל-120 תווים" });
    const time = parseTimeLoose(get("time"));
    if (time === null) return errors.push({ row, message: `שעה לא תקינה: "${get("time")}"` });
    let durationMin = null;
    if (get("durationMin")) {
      const n = Number(get("durationMin").replace(/[^\d]/g, ""));
      if (!Number.isInteger(n) || n < 5 || n > 600) return errors.push({ row, message: `משך לא תקין: "${get("durationMin")}" (5 עד 600 דקות)` });
      durationMin = n;
    }
    const groupLabel = get("groupLabel").slice(0, 60);
    const room = get("room").slice(0, 60);
    const note = get("note");
    if (note.length > 300) return errors.push({ row, message: "הערה ארוכה מ-300 תווים" });
    items.push({ row, date, time, title, durationMin, groupLabel, room, note });
  });
  return { items, errors, columns: Object.keys(cols) };
}

// ───────────────────────── סיכום חודשי להורים (טיוטה) ─────────────────────────

/**
 * טיוטת סיכום חודשי להורים. בכוונה בלי שמות חניכים ובלי נתונים אישיים: רק מה שנעשה ומה מתוכנן.
 * events: אירועי החודש, next: אירועי החודש הבא. כל אירוע: { date, time, title, value, gear:[טקסט ציוד להכנה] }.
 */
export function parentSummary({ month, groupLabel = "", events, next = [], guideName = "" }) {
  const lines = [];
  lines.push(groupLabel ? `שלום להורי ${groupLabel},` : "שלום להורים יקרים,");
  lines.push("");
  const past = events.filter((e) => e.date);
  if (past.length) {
    lines.push(`ב${monthName(month)} פגשנו את החניכים ב-${past.length} ${past.length === 1 ? "פעולה" : "פעולות"}:`);
    for (const e of past) lines.push(`• ${dayLabel(e.date)}${e.time ? ` ב-${e.time}` : ""}: ${e.title}${e.value ? ` (ערך: ${e.value})` : ""}`);
    const values = [...new Set(past.map((e) => e.value).filter(Boolean))];
    if (values.length) lines.push("", `הערכים שעבדנו איתם החודש: ${values.join(", ")}.`);
  } else {
    lines.push(`ב${monthName(month)} לא נקבעו פעולות ביומן.`);
  }
  if (next.length) {
    lines.push("", `מה מתוכנן בחודש הבא:`);
    for (const e of next.slice(0, 8)) lines.push(`• ${dayLabel(e.date)}${e.time ? ` ב-${e.time}` : ""}: ${e.title}`);
    const gear = [...new Set(next.flatMap((e) => e.gear ?? []))].slice(0, 6);
    if (gear.length) lines.push("", `אם אפשר, כדאי לוודא שיש בבית: ${gear.join(", ")}.`);
  }
  lines.push("", "תודה על שיתוף הפעולה, ונשמח לשמוע כל שאלה.", guideName ? `${guideName}, שבט מעוז` : "שבט מעוז");
  return lines.join("\n");
}
