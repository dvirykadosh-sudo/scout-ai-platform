// שלב 79 – לוח Anti-Ban: כמה נשלח היום מתוך המכסה, אילו השהיות פעילות, הרצה יבשה לפני שליחה, והודעות תקועות.
// הכול קריאה בלבד: שום פונקציה כאן לא יוצרת משימות ולא שולחת. ההחלטות עצמן נשארות ב-rate-policy.js.
import { dailyCap, decide, gapMs, inQuietHours, inShabbat, REASON_TEXT } from "./rate-policy.js";
import { numKv } from "./settings.js";
import * as repo from "./repo.js";
import * as repo79 from "./repo79.js";

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const URL_RX = /https?:\/\/\S+/gi;

/** באיזה יום חימום המספר נמצא (1–4), או null אם החימום הסתיים או כבוי. */
export function warmupDay(settings, firstSendAt, nowMs) {
  if (!settings.warmup) return null;
  if (!firstSendAt) return 1;
  const d = Math.floor((nowMs - firstSendAt) / DAY);
  return d < 4 ? d + 1 : null;
}

/** מצב הלוח: מכסות, השהיות, עצירה והסבר למה אי אפשר לשלוח עכשיו (אם אי אפשר). */
export function board(db, settings, nowMs = Date.now()) {
  const counts = repo.sentCounts(db, nowMs);
  const first = numKv(db, "first_send_at");
  const nextAllowedAt = numKv(db, "next_allowed_at");
  const breakerUntil = numKv(db, "breaker_until");
  const cap = dailyCap(settings, first, nowMs);
  const d = decide(settings, { now: nowMs, nextAllowedAt, breakerUntil, counts, firstSendAt: first }, { priority: 5 });
  const urgentUsed = repo.urgentSince(db, iso(nowMs - DAY));
  const used = counts.day;
  const tips = [];
  if (!settings.enabled) tips.push("השליחה מושהית בהגדרות.");
  if (breakerUntil > nowMs) tips.push("הייתה עצירה אוטומטית אחרי כשלונות רצופים. בדקו את החיבור לגשר לפני שמבטלים אותה.");
  if (warmupDay(settings, first, nowMs)) tips.push(`המספר עדיין בחימום (יום ${warmupDay(settings, first, nowMs)} מתוך 4), לכן המכסה היומית נמוכה מהרגיל.`);
  if (used >= cap * 0.8) tips.push("נשארה פחות מחמישית מהמכסה היומית. אפשר להמתין למחר עם ההודעות שאינן דחופות.");
  if (settings.minGapSec < 6) tips.push("ההשהיה המינימלית קצרה. השהיות ארוכות יותר מקטינות את הסיכון לחסימה.");
  return {
    now: iso(nowMs),
    enabled: settings.enabled,
    state: { reason: d.reason, text: REASON_TEXT[d.reason] ?? d.reason, allowed: d.allowed },
    quota: {
      day: { used, cap, base: settings.maxPerDay },
      hour: { used: counts.hour, cap: settings.maxPerHour },
      minute: { used: counts.minute, cap: settings.maxPerMinute },
    },
    warmup: { on: !!settings.warmup, day: warmupDay(settings, first, nowMs) },
    delays: {
      minGapSec: settings.minGapSec,
      maxGapSec: settings.maxGapSec,
      perCharMs: settings.perCharMs,
      perContactCooldownSec: settings.perContactCooldownSec,
      nextAllowedInMs: Math.max(0, nextAllowedAt - nowMs),
    },
    quiet: { from: settings.quietFrom, to: settings.quietTo, active: inQuietHours(nowMs, settings) },
    shabbat: { pause: settings.pauseShabbat, active: inShabbat(nowMs) },
    breaker: { until: breakerUntil > nowMs ? iso(breakerUntil) : null, limit: settings.breakerFails, pauseMin: settings.breakerPauseMin },
    urgent: { used: urgentUsed, cap: settings.urgentPerDay ?? 10 },
    queued: repo.queuedCount(db),
    tips,
  };
}

/**
 * הרצה יבשה: מדמה שליחה של count הודעות לפי הקצב והמכסות הנוכחיים, ומחזירה מתי תסתיים, על כמה ימים תתפרס ומה מסוכן.
 * לא יוצרת משימות. השהיות אקראיות מחושבות באמצע הטווח (rand = 0.5), לכן הזמנים מקורבים.
 * הסימולציה מתחשבת בשליחות שכבר נשלחו היום, בשעות שקט, בשבת (אם הוגדרה), בחימום ובמכסות דקה/שעה/יום.
 */
export function dryRun(db, settings, { count, text = "", sameText = true, urgent = false, nowMs = Date.now(), bridgeUp = true }) {
  const n = Math.max(0, Math.min(Number(count) || 0, settings.maxQueue ?? 500));
  const textLen = String(text).length;
  const sent = repo79.recentSentTimes(db, nowMs - DAY);
  const first = numKv(db, "first_send_at") || 0;
  let nextAllowedAt = numKv(db, "next_allowed_at");
  const breakerUntil = numKv(db, "breaker_until");
  const waits = {};
  const perDay = new Map();
  let t = nowMs, firstAt = null, lastAt = null, firstEver = first, done = 0, guard = 0;
  const horizon = nowMs + 7 * DAY;
  const countsAt = (at) => ({
    minute: sent.filter((x) => x > at - 60_000 && x <= at).length,
    hour: sent.filter((x) => x > at - 3_600_000 && x <= at).length,
    day: sent.filter((x) => x > at - DAY && x <= at).length,
  });
  while (done < n && t < horizon && guard++ < 60_000) {
    const d = decide(settings, { now: t, nextAllowedAt, breakerUntil, counts: countsAt(t), firstSendAt: firstEver || 0 }, { priority: urgent ? 1 : 5, urgent });
    if (!d.allowed) {
      waits[d.reason] = (waits[d.reason] ?? 0) + Math.max(1000, d.retryInMs);
      t += Math.max(1000, d.retryInMs);
      continue;
    }
    sent.push(t);
    if (!firstEver) firstEver = t;
    firstAt ??= t;
    lastAt = t;
    const day = new Date(t + 2 * 3_600_000).toISOString().slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    done++;
    // כמו completeJob: אחרי 5 נמענים עם אותו טקסט ההשהיה מוארכת
    nextAllowedAt = t + gapMs(settings, textLen, () => 0.5, sameText && done >= 5);
  }
  const incomplete = n - done;
  const capNow = dailyCap(settings, first || firstEver, nowMs);
  const usedToday = repo.sentCounts(db, nowMs).day;
  const links = (String(text).match(URL_RX) ?? []).length;
  const warnings = [];
  if (!bridgeUp) warnings.push("אין גשר מחובר. ההודעות יחכו בתור עד שהגשר יתחבר.");
  if (!settings.enabled) warnings.push("השליחה מושהית בהגדרות, ולכן שום הודעה לא תישלח עד שתופעל מחדש.");
  if (n > Math.max(0, capNow - usedToday)) warnings.push(`היום נשארו ${Math.max(0, capNow - usedToday)} שליחות במכסה, ולכן ההודעות יתפרסו על כמה ימים.`);
  if (sameText && n >= 10) warnings.push("אותו טקסט בדיוק יוצא להרבה אנשים. זה דפוס שוואטסאפ מזהה כספאם. עדיף לשלוח לקבוצת הורים, או להתאים כל הודעה אישית.");
  if (n >= 20) warnings.push("20 הודעות פרטיות או יותר בבת אחת. אם יש קבוצת הורים, שליחה אליה אחת מקטינה מאוד את הסיכון.");
  if (links > 0 && n >= 10) warnings.push("קישור זהה בהודעות רבות מעלה את הסיכון. אפשר לקצר אותו בלי מעקב, ועדיף לשלוח בכמה קבוצות קטנות.");
  if (warmupDay(settings, first, nowMs)) warnings.push("המספר עדיין בחימום, לכן הקצב איטי בכוונה.");
  if (lastAt && lastAt - nowMs > 3 * 3_600_000) warnings.push(`השליחה תימשך כ-${Math.round((lastAt - nowMs) / 3_600_000)} שעות.`);
  if (incomplete > 0) warnings.push(`${incomplete} הודעות לא ייכנסו לשבעת הימים הקרובים לפי המכסות הנוכחיות.`);
  let score = 0;
  if (sameText && n >= 10) score += 2;
  if (n > Math.max(0, capNow - usedToday)) score += 2;
  if (warmupDay(settings, first, nowMs)) score += 1;
  if (n >= 20) score += 1;
  if (links > 0 && n >= 10) score += 1;
  if (usedToday >= capNow * 0.8) score += 2;
  return {
    count: n,
    scheduled: done,
    incomplete,
    firstAt: firstAt ? iso(firstAt) : null,
    finishAt: lastAt ? iso(lastAt) : null,
    durationMs: lastAt ? lastAt - nowMs : 0,
    perDay: [...perDay].map(([date, c]) => ({ date, count: c })),
    waitedMs: waits,
    waitedText: Object.fromEntries(Object.entries(waits).map(([k, v]) => [REASON_TEXT[k] ?? k, v])),
    warnings,
    risk: score >= 4 ? "high" : score >= 2 ? "medium" : "low",
    note: "הרצה יבשה היא הערכה בלבד. לא נשלחה שום הודעה, והזמנים משתנים לפי ההשהיות האקראיות.",
  };
}

/**
 * הודעות תקועות, מחולקות לארבעה סוגים: באיחור, בניסיון חוזר, חכירה שפגה (הגשר לא דיווח) וכאלה שנכשלו.
 * לכל אחת הסבר בעברית ומתי הניסיון הבא.
 */
export function stuck(db, settings, nowMs = Date.now(), { overdueMin = 10 } = {}) {
  const counts = repo.sentCounts(db, nowMs);
  const pace = { now: nowMs, nextAllowedAt: numKv(db, "next_allowed_at"), breakerUntil: numKv(db, "breaker_until"), counts, firstSendAt: numKv(db, "first_send_at") };
  const why = decide(settings, pace, { priority: 5 });
  const rows = repo79.stuckRows(db, { nowIso: iso(nowMs), overdueIso: iso(nowMs - overdueMin * 60_000), failedSinceIso: iso(nowMs - 3 * DAY) });
  const mins = (ms) => Math.max(0, Math.round(ms / 60_000));
  const items = [
    ...rows.overdue.map((r) => ({ ...r, kind: "overdue", waitedMin: mins(nowMs - Date.parse(r.runAt)), why: why.allowed ? "מוכן לשליחה. ממתין שהגשר ישאל על התור." : REASON_TEXT[why.reason] ?? why.reason })),
    ...rows.retrying.map((r) => ({ ...r, kind: "retry", waitedMin: 0, nextInMin: Math.max(0, mins(Date.parse(r.runAt) - nowMs)), why: `ניסיון ${r.attempts} מתוך ${r.maxAttempts} נכשל${r.error ? `: ${r.error}` : ""}. ההשהיה גדלה בכל ניסיון.` })),
    ...rows.leases.map((r) => ({ ...r, kind: "lease", waitedMin: mins(nowMs - Date.parse(r.leaseUntil)), why: "הגשר לקח את ההודעה ולא דיווח אם נשלחה. היא תחזור לתור, ואם הוא נפל באמצע שליחה כדאי לבדוק בוואטסאפ לפני ניסיון חוזר." })),
    ...rows.failed.map((r) => ({ ...r, kind: "failed", waitedMin: 0, why: r.error || "נכשלה אחרי כל הניסיונות" })),
  ];
  return { reason: why.reason, reasonText: REASON_TEXT[why.reason] ?? why.reason, counts: { overdue: rows.overdue.length, retry: rows.retrying.length, lease: rows.leases.length, failed: rows.failed.length }, items };
}
