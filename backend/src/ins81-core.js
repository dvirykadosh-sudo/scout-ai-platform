// שלב 81 (ליבה): תובנות, דשבורדים ו-DNA הקבוצה. חישובים טהורים בלי מסד ובלי רשת.
// הקלט הוא רשימת אירועים של מדריך אחד (הרצה, שיבוץ ביומן או טיוטה עם תאריך), כבר אחרי ניכוי כפילויות.
// כל מדד מגיע עם הסבר: איך חושב ומה לא נכלל בו. עם מעט נתונים התובנות חלשות, והפלט אומר זאת במפורש (lowData).
// אף פונקציה כאן לא מקבלת שמות של חניכים: נוכחות מגיעה כמספרים בלבד (כמה היו, כמה הגיעו).

export const DAY = 86_400_000;
export const MIN_GUIDES = 3; // השוואה לשבט רק כשיש לפחות שלושה מדריכים פעילים נוספים, כדי שאי אפשר יהיה לזהות אדם
export const LOW_DATA = 4; // פחות מזה בתקופה: התובנות מסומנות כחלשות
export const MAX_RANGE_DAYS = 800;
export const PRESETS = ["week", "month", "quarter", "year", "scout", "custom"];

const pad = (n) => String(n).padStart(2, "0");
export const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
const noon = (s) => Date.parse(`${s}T12:00:00Z`);
export const addDays = (s, n) => new Date(noon(s) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / DAY);
export const weekdayOf = (s) => new Date(noon(s)).getUTCDay();
export const weekStart = (s) => addDays(s, -weekdayOf(s));
const r1 = (n) => Math.round(n * 10) / 10;
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export const DAYS_HE = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
export const MONTHS_HE = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
export const monthLabel = (ym) => `${MONTHS_HE[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** מתודות "שקטות" ו"אנרגטיות" לפי רשימת המתודות של האתר. מתודה שלא מופיעה כאן לא נספרת לאף צד. */
export const QUIET_METHODS = ["התבוננות", "שיתוף", "השראה", "הבעה יצירתית", "דיון בשאלה", "פירוק"];
export const ACTIVE_METHODS = ["משחק תחרות", "משחק הדמייה", "עשייה", "ייצוג"];

export function scoutYearOf(today) {
  const y = Number(today.slice(0, 4));
  const start = Number(today.slice(5, 7)) >= 9 ? y : y - 1;
  return { from: `${start}-09-01`, to: `${start + 1}-08-31`, label: `${start}–${start + 1}` };
}

/**
 * תקופה מתוך בקשה. preset: week (7 ימים אחרונים), month (30), quarter (91), year (365), scout (שנת צופים עד היום), custom (from/to).
 * @returns {{from,to,preset,days,label}|{error}}
 */
export function resolvePeriod(q, today) {
  const preset = PRESETS.includes(q?.preset) ? q.preset : q?.from || q?.to ? "custom" : "month";
  const last = (n, label) => ({ from: addDays(today, -(n - 1)), to: today, preset, label });
  let p;
  if (preset === "week") p = last(7, "7 הימים האחרונים");
  else if (preset === "month") p = last(30, "30 הימים האחרונים");
  else if (preset === "quarter") p = last(91, "שלושת החודשים האחרונים");
  else if (preset === "year") p = last(365, "השנה האחרונה");
  else if (preset === "scout") {
    const sy = scoutYearOf(today);
    p = { from: sy.from, to: today < sy.to ? today : sy.to, preset, label: `שנת הצופים ${sy.label}` };
  } else {
    const from = String(q?.from ?? "");
    const to = String(q?.to ?? "");
    if (!isDate(from) || !isDate(to)) return { error: "צריך תאריך התחלה ותאריך סיום תקינים" };
    if (from > to) return { error: "תאריך ההתחלה אחרי תאריך הסיום" };
    if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) return { error: `טווח ארוך מדי (עד ${MAX_RANGE_DAYS} יום)` };
    p = { from, to, preset, label: `${from} עד ${to}` };
  }
  return { ...p, days: daysBetween(p.from, p.to) + 1 };
}

export const inRange = (events, from, to) => events.filter((e) => e.date >= from && e.date <= to);

/**
 * ציון 1–5 לאירוע, ומאיפה הוא בא. סדר העדיפות: דירוג שהמדריך נתן, השתתפות מיומן ההפעלות (1–3 מומר ל-1–5),
 * ומשוב אנונימי של חניכים על הפעולה (רק מ-3 משובים). אירוע בלי אף אחד מהם לא נכנס לחישובי "מה עובד".
 */
export function scoreOf(e) {
  if (e.rating >= 1 && e.rating <= 5) return { score: e.rating, basis: "rating" };
  if (e.engagement >= 1 && e.engagement <= 3) return { score: [0, 1.5, 3, 4.5][e.engagement], basis: "engagement" };
  if (e.kids && e.kids.n >= 3 && e.kids.avg >= 1) return { score: Math.min(5, e.kids.avg), basis: "kids" };
  return null;
}

const tally = (events, keysOf) => {
  const m = new Map();
  for (const e of events)
    for (const k of new Set(keysOf(e))) {
      if (!k) continue;
      const c = m.get(k) ?? { label: k, n: 0, minutes: 0 };
      c.n += 1;
      c.minutes += Number(e.minutes) || 0;
      m.set(k, c);
    }
  return [...m.values()].sort((a, b) => b.n - a.n || b.minutes - a.minutes || a.label.localeCompare(b.label, "he"));
};

/** מונים לתקופה */
export function summarize(events) {
  const scored = events.map(scoreOf).filter(Boolean);
  const values = tally(events, (e) => [e.value]);
  const methods = tally(events, (e) => e.methods ?? []);
  return {
    count: events.length,
    minutes: events.reduce((s, e) => s + (Number(e.minutes) || 0), 0),
    activeDays: new Set(events.map((e) => e.date)).size,
    distinctValues: values.length,
    distinctMethods: methods.length,
    avgScore: scored.length ? r1(avg(scored.map((s) => s.score))) : null,
    rated: scored.length,
    authored: events.filter((e) => e.authored).length,
    values: values.slice(0, 10),
    methods: methods.slice(0, 12),
  };
}

/** מגמה: חודשים (או שבועות כשהתקופה עד 62 יום), רציפה, כולל תקופות ריקות */
export function trend(events, from, to) {
  const weekly = daysBetween(from, to) <= 62;
  const buckets = [];
  if (weekly) {
    for (let w = weekStart(from); w <= to; w = addDays(w, 7)) buckets.push({ key: w, label: `שבוע ${Number(w.slice(8))}.${Number(w.slice(5, 7))}`, n: 0, minutes: 0 });
  } else {
    let ym = from.slice(0, 7);
    while (ym <= to.slice(0, 7)) {
      buckets.push({ key: ym, label: monthLabel(ym), n: 0, minutes: 0 });
      const [y, m] = ym.split("-").map(Number);
      ym = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
    }
  }
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const e of inRange(events, from, to)) {
    const i = idx.get(weekly ? weekStart(e.date) : e.date.slice(0, 7));
    if (i === undefined) continue;
    buckets[i].n += 1;
    buckets[i].minutes += Number(e.minutes) || 0;
  }
  return { unit: weekly ? "week" : "month", buckets };
}

/** מפת חום: שורה לכל שבוע בתקופה, עמודה לכל יום בשבוע. בנוסף סכום לכל יום בשבוע. */
export function heatmap(events, from, to) {
  const weeks = [];
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) weeks.push({ week: w, days: [0, 0, 0, 0, 0, 0, 0] });
  const idx = new Map(weeks.map((w, i) => [w.week, i]));
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  for (const e of inRange(events, from, to)) {
    const i = idx.get(weekStart(e.date));
    if (i === undefined) continue;
    const d = weekdayOf(e.date);
    weeks[i].days[d] += 1;
    byWeekday[d] += 1;
  }
  const max = Math.max(0, ...weeks.flatMap((w) => w.days));
  return { weeks: weeks.slice(-60), byWeekday: byWeekday.map((n, d) => ({ day: DAYS_HE[d], n })), max };
}

const slotOf = (time) => {
  if (!/^\d{1,2}:\d{2}/.test(String(time ?? ""))) return null;
  const h = Number(String(time).split(":")[0]);
  return h < 12 ? "בוקר" : h < 16 ? "צהריים" : "ערב";
};

/** מה עובד: מתודות, ערכים, ימים ושעות לפי ציון ממוצע. רק קבוצות עם שני אירועים מדורגים לפחות. */
export function whatWorks(events) {
  const rated = events.map((e) => ({ e, s: scoreOf(e) })).filter((x) => x.s);
  const group = (keysOf) => {
    const m = new Map();
    for (const { e, s } of rated)
      for (const k of new Set(keysOf(e))) {
        if (!k) continue;
        m.set(k, [...(m.get(k) ?? []), s.score]);
      }
    return [...m]
      .map(([label, xs]) => ({ label, n: xs.length, avg: r1(avg(xs)) }))
      .filter((x) => x.n >= 2)
      .sort((a, b) => b.avg - a.avg || b.n - a.n || a.label.localeCompare(b.label, "he"));
  };
  const bases = { rating: 0, engagement: 0, kids: 0 };
  for (const { s } of rated) bases[s.basis] += 1;
  return {
    rated: rated.length,
    lowData: rated.length < LOW_DATA,
    bases,
    methods: group((e) => e.methods ?? []),
    values: group((e) => [e.value]),
    weekdays: group((e) => [DAYS_HE[weekdayOf(e.date)]]),
    slots: group((e) => [slotOf(e.time)]),
  };
}

/**
 * מדד עומס: שעות הכנה מוערכות מול שעות הרצה. הערכה גסה וגלויה:
 * פעולה שהמדריך כתב בעצמו = 60% מאורכה בהכנה, פעולה מוכנה מהמאגר = 20%. שיבוצים עתידיים לא נכללים.
 */
export const PREP_AUTHORED = 0.6;
export const PREP_REUSED = 0.2;
export function loadIndex(events, days) {
  const run = events.reduce((s, e) => s + (Number(e.minutes) || 0), 0);
  const prep = Math.round(events.reduce((s, e) => s + (Number(e.minutes) || 0) * (e.authored ? PREP_AUTHORED : PREP_REUSED), 0));
  const weeks = Math.max(1, days / 7);
  const perWeek = Math.round((run + prep) / weeks);
  const level = perWeek >= 360 ? "high" : perWeek >= 180 ? "mid" : "low";
  return { runMinutes: run, prepMinutes: prep, perWeekMinutes: perWeek, level, ratio: run ? r1(prep / run) : 0 };
}

const normTitle = (s) =>
  String(s ?? "")
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'״׳`.,:;!?()\-–]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** נושאים שחוזרים יותר מדי: אותה פעולה (לפי כותרת מנורמלת) 3 פעמים ומעלה, או ערך אחד שהוא יותר ממחצית האירועים (מ-6 אירועים). */
export function repeatedTopics(events) {
  const out = [];
  const byTitle = new Map();
  for (const e of events) {
    const k = normTitle(e.title);
    if (!k || k === "פעולה") continue;
    const c = byTitle.get(k) ?? { label: e.title, n: 0, last: "" };
    c.n += 1;
    if (e.date > c.last) c.last = e.date;
    byTitle.set(k, c);
  }
  for (const c of byTitle.values()) if (c.n >= 3) out.push({ kind: "title", label: c.label, n: c.n, last: c.last });
  if (events.length >= 6) {
    const v = tally(events, (e) => [e.value]);
    if (v[0] && v[0].n / events.length > 0.5) out.push({ kind: "value", label: v[0].label, n: v[0].n, share: Math.round((v[0].n / events.length) * 100) });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** מדד מעורבות מנוכחות: לכל רישום נוכחות רק {date, total, came}. בלי שמות ובלי שיפוט של ילד בודד: ממוצע לפי חודש. */
export function engagementIndex(att, from, to) {
  const rows = att.filter((a) => a.total > 0 && a.date >= from && a.date <= to);
  const months = new Map();
  for (const a of rows) {
    const ym = a.date.slice(0, 7);
    const c = months.get(ym) ?? { total: 0, came: 0, sessions: 0 };
    c.total += a.total;
    c.came += Math.min(a.came, a.total);
    c.sessions += 1;
    months.set(ym, c);
  }
  const series = [...months]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ym, c]) => ({ month: ym, label: monthLabel(ym), sessions: c.sessions, rate: Math.round((c.came / c.total) * 100) }));
  const all = rows.reduce((s, a) => ({ t: s.t + a.total, c: s.c + Math.min(a.came, a.total) }), { t: 0, c: 0 });
  return { sessions: rows.length, rate: all.t ? Math.round((all.c / all.t) * 100) : null, series, lowData: rows.length < 3 };
}

/** השוואה בין שתי קבוצות אירועים (שתי תקופות או שתי קבוצות חניכים) */
export function compare(a, b) {
  const A = summarize(a);
  const B = summarize(b);
  const metrics = [
    ["count", "פעולות"],
    ["minutes", "דקות פעילות"],
    ["activeDays", "ימים פעילים"],
    ["distinctValues", "ערכים שונים"],
    ["distinctMethods", "מתודות שונות"],
    ["avgScore", "ציון ממוצע"],
  ].map(([k, label]) => ({ key: k, label, a: A[k], b: B[k], diff: A[k] === null || B[k] === null ? null : r1(B[k] - A[k]) }));
  const onlyA = A.values.filter((v) => !B.values.some((w) => w.label === v.label)).map((v) => v.label);
  const onlyB = B.values.filter((v) => !A.values.some((w) => w.label === v.label)).map((v) => v.label);
  return { metrics, a: A, b: B, onlyA, onlyB };
}

/**
 * השוואה לממוצע השבט. others: מונים של מדריכים אחרים שפעילים בתקופה (בלי מזהים).
 * מתחת ל-MIN_GUIDES לא מחזירים ממוצע. "מעל" או "מתחת" רק בפער של 15% לפחות.
 */
export function tribeCompare(mine, others) {
  if (others.length < MIN_GUIDES) return { hidden: true, minGuides: MIN_GUIDES, guides: null };
  const keys = [
    ["count", "פעולות"],
    ["minutes", "דקות פעילות"],
    ["distinctValues", "ערכים שונים"],
    ["distinctMethods", "מתודות שונות"],
    ["avgScore", "ציון ממוצע"],
  ];
  const rows = keys.map(([k, label]) => {
    const xs = others.map((o) => o[k]).filter((x) => x !== null && x !== undefined);
    if (xs.length < MIN_GUIDES || mine[k] === null || mine[k] === undefined) return { key: k, label, mine: mine[k] ?? null, tribe: null, pos: "na" };
    const t = r1(avg(xs));
    const pos = t === 0 ? (mine[k] > 0 ? "above" : "same") : mine[k] >= t * 1.15 ? "above" : mine[k] <= t * 0.85 ? "below" : "same";
    return { key: k, label, mine: mine[k], tribe: t, pos };
  });
  return { hidden: false, guides: others.length + 1, rows };
}

/** שינויים ב-DNA בין שתי נקודות זמן, כמשפטים קצרים. */
export function dnaChanges(before, after) {
  const out = [];
  if (!after?.ready) return out;
  if (!before?.ready) {
    out.push("הפרופיל נוצר לראשונה החודש, מתוך הפעלות עם דירוג השתתפות.");
    return out;
  }
  const PREF = { high: "פעולות אנרגטיות", calm: "פעולות רגועות", mixed: "שילוב של אנרגטי ורגוע" };
  if (before.energy?.pref !== after.energy?.pref && after.energy?.pref) out.push(`העדפת האנרגיה השתנתה ל${PREF[after.energy.pref]}.`);
  const names = (xs) => new Set((xs ?? []).map((m) => m.name));
  const bw = names(before.winMethods);
  const aw = names(after.winMethods);
  for (const m of aw) if (!bw.has(m)) out.push(`נוספה מתודה שעובדת: ${m}.`);
  for (const m of bw) if (!aw.has(m)) out.push(`${m} כבר לא בין המתודות שעובדות הכי טוב.`);
  const bk = names(before.weakMethods);
  for (const m of names(after.weakMethods)) if (!bk.has(m)) out.push(`מתודה שפחות עבדה לאחרונה: ${m}.`);
  if (before.timing !== after.timing && after.timing) out.push(after.timing === "ok" ? "ניהול הזמן התאזן." : after.timing === "long" ? "הפעולות התחילו להימשך יותר מדי." : "הפעולות נגמרות מוקדם מהמתוכנן.");
  if (after.rated > before.rated) out.push(`נוספו ${after.rated - before.rated} הפעלות עם דירוג השתתפות.`);
  if (before.confidence !== after.confidence) out.push(`רמת הביטחון בפרופיל: ${{ low: "נמוכה", medium: "בינונית", high: "גבוהה" }[after.confidence]}.`);
  return out.slice(0, 6);
}

/**
 * תובנות שבועיות בשפה פשוטה. כל תובנה: {id, tone: good|tip|warn, text, why}. עד ארבע, לפי חשיבות.
 * ctx: {today, last30, last90, upcoming (אירועים ב-14 הימים הבאים), coverage (שורות יעד פתוחות), works, repeated, load, streak}
 */
export function weeklyInsights(ctx) {
  const out = [];
  const { last30 = [], last90 = [] } = ctx;
  if (last90.length < LOW_DATA) {
    return [{ id: "low", tone: "tip", text: "עוד אין מספיק נתונים לתובנות. סמנו פעולות כ״הורצו״ ודרגו אותן, והתובנות יתחזקו.", why: `נמצאו ${last90.length} פעולות ב-90 הימים האחרונים. צריך לפחות ${LOW_DATA}.` }];
  }
  const has = (list, names) => list.some((e) => (e.methods ?? []).some((m) => names.includes(m)));
  if (last30.length >= 3 && !has(last30, QUIET_METHODS))
    out.push({ id: "quiet", tone: "tip", text: "בחודש האחרון לא הרצת פעולה שקטה (שיתוף, התבוננות, השראה או דיון). כדאי לשלב אחת בשבוע הבא.", why: `${last30.length} פעולות ב-30 הימים האחרונים, ואף אחת לא כללה מתודה שקטה.` });
  if (last30.length >= 3 && !has(last30, ACTIVE_METHODS))
    out.push({ id: "active", tone: "tip", text: "בחודש האחרון לא הייתה פעולה עם משחק או עשייה. משחק קצר בפתיחה מחזיר אנרגיה.", why: `${last30.length} פעולות ב-30 הימים האחרונים בלי משחק תחרות, הדמייה, ייצוג או עשייה.` });
  const gap = (ctx.coverage ?? []).find((r) => r.dim === "value" && r.missing > 0 && !last90.some((e) => e.value === r.key));
  if (gap) out.push({ id: "goal", tone: "warn", text: `הערך "${gap.key}" עוד חסר ביעד השנתי, ולא הופיע ב-90 הימים האחרונים.`, why: `יעד ${gap.target}, בוצעו ${gap.done}, משובצים ${gap.planned}.` });
  const rep = (ctx.repeated ?? [])[0];
  if (rep) out.push({ id: "repeat", tone: "tip", text: rep.kind === "title" ? `הפעולה "${rep.label}" חזרה ${rep.n} פעמים. אולי הגיע הזמן לגרסה חדשה?` : `הערך "${rep.label}" הוא ${rep.share}% מהפעולות שלך. כדאי לגוון.`, why: "נבדקו 90 הימים האחרונים." });
  const best = ctx.works && !ctx.works.lowData ? ctx.works.methods[0] : null;
  if (best && best.avg >= 4) out.push({ id: "best", tone: "good", text: `המתודה "${best.label}" קיבלה אצלך את הציון הגבוה ביותר (${best.avg} מתוך 5). שווה לחזור אליה.`, why: `ממוצע של ${best.n} הפעלות מדורגות.` });
  if ((ctx.upcoming ?? []).length === 0) out.push({ id: "empty", tone: "warn", text: "אין פעולה משובצת ביומן לשבועיים הקרובים.", why: "נבדק היומן מהיום ועד 14 יום קדימה." });
  if (ctx.load?.level === "high") out.push({ id: "load", tone: "warn", text: "העומס השבועי שלך גבוה (הכנה והרצה). אפשר להיעזר בפעולה מוכנה מהמאגר.", why: `כ-${Math.round(ctx.load.perWeekMinutes / 60)} שעות בשבוע, לפי הערכה גסה.` });
  if ((ctx.streak ?? 0) >= 4) out.push({ id: "streak", tone: "good", text: `${ctx.streak} שבועות ברצף עם פעולה. יפה מאוד.`, why: "שבוע נספר כשיש בו לפחות פעולה אחת." });
  const order = { warn: 0, tip: 1, good: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 4);
}

export function weekStreak(dates, today) {
  const weeks = new Set(dates.filter((d) => d <= today).map(weekStart));
  let w = weekStart(today);
  if (!weeks.has(w)) w = addDays(w, -7);
  let n = 0;
  while (weeks.has(w)) {
    n += 1;
    w = addDays(w, -7);
  }
  return n;
}

/** התקדמות ביעד חינוכי. יעד עם ערך מקושר נספר אוטומטית מהאירועים; אחרת לפי עדכון ידני. */
export function goalProgress(goal, events) {
  const done = goal.value ? events.filter((e) => e.value && normTitle(e.value) === normTitle(goal.value)).length : goal.manual_done ?? 0;
  const pct = goal.target > 0 ? Math.min(100, Math.round((done / goal.target) * 100)) : 0;
  return { done, pct, met: done >= goal.target };
}

/** הסבר לכל מדד: איך חושב ומה לא נכלל בו */
export const EXPLAIN = {
  count: "כל פעולה שסומנה כהורצה, שובצה ביומן או נכתבה בעורך עם תאריך בתקופה. אותה פעולה באותו יום נספרת פעם אחת.",
  minutes: "סכום אורך הפעולות לפי מה שנרשם בפעולה או בשיבוץ. לא כולל זמן הכנה.",
  activeDays: "ימים שהייתה בהם לפחות פעולה אחת.",
  distinctValues: "כמה ערכים מרכזיים שונים הופיעו. פעולה בלי ערך לא נספרת.",
  distinctMethods: "כמה מתודות שונות הופיעו בפעולות. פעולה בלי רשימת מתודות לא נספרת.",
  avgScore: "ממוצע מתוך 5: דירוג שנתת, ואם אין, השתתפות מיומן ההפעלות, ואם אין, משוב אנונימי של חניכים (מ-3 משובים). פעולות בלי אף אחד מהם לא נכללות.",
  heat: "כל משבצת היא יום. כמה פעולות היו בו. עמודה = יום בשבוע.",
  load: `הערכה גסה: פעולה שכתבת בעצמך = ${PREP_AUTHORED * 100}% מאורכה בהכנה, פעולה מהמאגר = ${PREP_REUSED * 100}%. לא נמדד זמן אמיתי.`,
  engagement: "אחוז ההגעה מתוך רשימות הנוכחות בעורך, ממוצע לפי חודש. לא מוצג אף ילד בודד.",
  works: "ציון ממוצע לפי מתודה, ערך, יום ושעה. רק קבוצה עם שתי פעולות מדורגות לפחות.",
  tribe: `ממוצע של מדריכים אחרים שהיו פעילים בתקופה. מוצג רק כשיש לפחות ${MIN_GUIDES} כאלה, בלי שמות.`,
  repeated: "אותה פעולה (לפי שם) שלוש פעמים ומעלה, או ערך אחד שהוא יותר ממחצית הפעולות.",
  goals: "יעד עם ערך מקושר נספר אוטומטית מהפעולות בשנת הצופים. יעד בלי ערך מתעדכן ידנית.",
};

const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // חסימת נוסחאות בגיליון
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** הורדת הנתונים האישיים כ-CSV (עם BOM לעברית באקסל). בלי שמות חניכים: אין שדה כזה באירוע. */
export function eventsCsv(events) {
  const SRC = { run: "הורצה", schedule: "ביומן", write: "בעורך" };
  const head = ["תאריך", "שעה", "פעולה", "ערך", "מתודות", "דקות", "מקור", "קבוצה", "ציון"];
  const lines = [head.map(csvCell).join(",")];
  for (const e of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const s = scoreOf(e);
    lines.push([e.date, e.time ?? "", e.title, e.value, (e.methods ?? []).join("; "), e.minutes ?? "", SRC[e.source] ?? e.source, e.group ?? "", s ? r1(s.score) : ""].map(csvCell).join(","));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * טיוטת דוח חודשי לרכז. personal: מונים של המדריך עצמו; tribe: מונים מצטברים של השבט (בלי שמות).
 * הטקסט הוא טיוטה: המדריך עורך ומאשר לפני שליחה.
 */
export function monthlyReportText({ month, scope, s, guides = null, insights = [] }) {
  const lines = [];
  lines.push(scope === "tribe" ? `דוח חודשי לשבט: ${monthLabel(month)}` : `דוח חודשי: ${monthLabel(month)}`);
  lines.push("");
  if (scope === "tribe" && guides) lines.push(`מדריכים פעילים: ${guides}`);
  lines.push(`פעולות: ${s.count}`);
  lines.push(`זמן פעילות: ${Math.round(s.minutes / 60)} שעות (${s.minutes} דקות)`);
  if (s.values.length) lines.push(`ערכים מרכזיים: ${s.values.slice(0, 5).map((v) => `${v.label} (${v.n})`).join(", ")}`);
  if (s.methods.length) lines.push(`מתודות: ${s.methods.slice(0, 5).map((v) => `${v.label} (${v.n})`).join(", ")}`);
  if (s.avgScore !== null) lines.push(`ציון ממוצע: ${s.avgScore} מתוך 5 (${s.rated} פעולות מדורגות)`);
  if (insights.length) {
    lines.push("");
    lines.push("לשים לב:");
    for (const i of insights) lines.push(`- ${i.text}`);
  }
  lines.push("");
  lines.push("הדוח כולל מונים בלבד, בלי שמות של חניכים.");
  return lines.join("\n");
}

/** בדיקת בטיחות לטקסט חופשי שהמדריך כתב בדוח: מסמן מספרי טלפון ושמות מתוך רשימת הנוכחות לפני אישור. */
export function scanReport(text, attendanceNames = []) {
  const issues = [];
  if (/(?:\+?972|0)(?:[-\s]?\d){8,9}/.test(text)) issues.push("נראה שיש בדוח מספר טלפון");
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) issues.push("נראה שיש בדוח כתובת מייל");
  const found = attendanceNames.filter((n) => n && n.length >= 2 && new RegExp(`(^|[^א-ת])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^א-ת])`).test(text));
  if (found.length) issues.push(`נמצאו ${found.length} שמות מרשימות הנוכחות`);
  return issues;
}
