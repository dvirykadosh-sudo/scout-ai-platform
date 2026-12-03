// שלב 79: וואטסאפ והורים. בדיקות יחידה: ספריית התבניות, עיצוב ומונה, קצב ודחיפות, בוט רב-לשוני,
// קישורים קצרים בלי מעקב, הרצה יבשה, שבוע ושאלות שלא נענו. בדיקות מקצה לקצה מול גשר מדומה נמצאות ב-stage79-e2e.test.js.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

process.env.NODE_ENV = "test";
process.env.DB_PATH = ":memory:";

const { openDb } = await import("../src/db.js");
const { ilToUtc } = await import("../src/wa/il-time.js");
const T = await import("../src/wa/templates.js");
const P = await import("../src/wa/rate-policy.js");
const L = await import("../src/wa/library79.js");
const { parseRsvp, scriptOf } = await import("../src/wa/bot.js");
const { normalizeWaId, isLocalId, waHint } = await import("../src/wa/phone.js");
const links = await import("../src/wa/links79.js");
const { board, dryRun, warmupDay } = await import("../src/wa/antiban79.js");
const { weekStartFor, composeWeekly, createWeeklyDraft } = await import("../src/wa/weekly79.js");
const { unansweredQuestions } = await import("../src/chat-analyze.js");
const { validEmail, addEmails, renderNewsletter } = await import("../src/wa/parents79.js");
const W = await import("../../frontend/src/lib/wa79.ts");

describe("ספריית תבניות להורים", () => {
  it("28 תבניות: 7 סוגים בארבע שפות, בלי כפילות שם או מזהה, ובלי בעיות", () => {
    assert.equal(L.PARENT_LIBRARY.length, 28);
    assert.equal(new Set(L.PARENT_LIBRARY.map((t) => t.id)).size, 28);
    assert.equal(new Set(L.PARENT_LIBRARY.map((t) => t.name)).size, 28);
    assert.deepEqual(L.checkLibrary(), []);
    for (const lang of Object.keys(L.LANGS)) assert.equal(L.libraryItems({ lang }).length, 7, lang);
    for (const k of L.KINDS) assert.equal(L.libraryItems({ kind: k.id }).length, 4, k.id);
  });
  it("כל תבנית תקינה לפי מנוע התבניות, כתובה בכתב של שפתה וחתומה", () => {
    for (const t of L.PARENT_LIBRARY) {
      assert.ok(T.validateTemplate(t.body).ok, `${t.id}: ${JSON.stringify(T.validateTemplate(t.body))}`);
      assert.equal(scriptOf(t.body.replace(/\{\{[^}]*\}\}/g, "").replace(/«[^»]*»/g, "")), t.lang, t.id);
      assert.ok(t.body.length <= 700, `${t.id} ארוכה`);
      assert.match(t.body, /Maoz|Маоз|מעוז/i, `${t.id} בלי חתימה`);
    }
  });
  it("שתי התבניות שמבקשות אישור כוללות הוראת תשובה, והשאר לא", () => {
    const ask = L.PARENT_LIBRARY.filter((t) => t.rsvp === "approval");
    assert.equal(ask.length, 8);
    for (const t of ask) assert.match(t.body, /(^|\D)1(\D|$)/, t.id);
    assert.ok(L.PARENT_LIBRARY.filter((t) => t.rsvp !== "approval").every((t) => !t.rsvp));
  });
  it("הצגה עם ערכים לא משאירה סוגריים, וחסר ערך מסומן", () => {
    const body = L.libraryItems({ kind: "cancel", lang: "ar" })[0].body;
    const full = T.renderTemplate(body, { activity: "رحلة", date: "الخميس 10 ديسمبر", time: "17:30", reason: "مطر" });
    assert.deepEqual(full.missing, []);
    assert.ok(!full.text.includes("{{") && full.text.includes("رحلة") && full.text.includes("17:30"));
    const none = T.renderTemplate(body, {});
    assert.ok(none.missing.length >= 3 && !none.text.includes("{{"));
  });
  it("תזכורת אחת בכל שפה, לכל סוג, עם שם האירוע ועם הוראת תשובה", () => {
    for (const kind of ["rsvp", "approval"]) for (const lang of Object.keys(L.LANGS)) {
      const t = L.reminderFor({ kind, lang, title: "טיול שנתי" });
      assert.ok(t.includes("טיול שנתי") && /1/.test(t), `${kind}/${lang}`);
      assert.equal(scriptOf(t.replace("טיול שנתי", "")), lang, `${kind}/${lang}`);
    }
    assert.ok(L.reminderFor({ lang: "xx", title: "א" }).includes("א"), "שפה לא מוכרת נופלת לעברית");
  });
});

describe("משתני תבנית חדשים", () => {
  it("כל המשתנים החדשים מוכרים, גם באותיות בעברית וכינויים", () => {
    for (const v of ["שעה_חדשה", "שעה_קודמת", "שעת_סיום", "מקום_איסוף", "מה_להביא", "מחיר", "עד_תאריך", "סיבה", "קישור"]) assert.ok(T.validateTemplate(`היי {{${v}}}`).ok, v);
    assert.equal(T.aliasKey("סיבה"), "reason");
    assert.equal(T.aliasKey("לא_קיים"), null);
    assert.equal(T.renderTemplate("{{שעה_חדשה}} במקום {{שעה_קודמת}}", { newTime: "18:00", oldTime: "17:30" }).text, "18:00 במקום 17:30");
  });
});

describe("דחוף ותקרות קצב", () => {
  const s = { ...P.DEFAULTS };
  const NOON = ilToUtc("2026-11-04", "12:00");
  const state = (o = {}) => ({ now: NOON, nextAllowedAt: 0, breakerUntil: 0, counts: { minute: 0, hour: 0, day: 0 }, firstSendAt: 0, ...o });
  it("הודעה דחופה עוקפת השהיה ושעות שקט אך לא מכסות ולא עצירת חירום", () => {
    const urgent = { priority: 1, urgent: true };
    assert.equal(P.decide(s, state({ nextAllowedAt: NOON + 5000 }), { priority: 5 }).reason, "gap");
    assert.ok(P.decide(s, state({ nextAllowedAt: NOON + 5000 }), urgent).allowed);
    assert.ok(P.decide(s, state({ now: ilToUtc("2026-11-04", "23:30") }), urgent).allowed);
    assert.equal(P.decide(s, state({ counts: { minute: 3, hour: 0, day: 0 } }), urgent).reason, "minute");
    assert.equal(P.decide(s, state({ counts: { minute: 0, hour: 40, day: 0 } }), urgent).reason, "hour");
    assert.equal(P.decide(s, state({ breakerUntil: NOON + 60_000 }), urgent).reason, "breaker");
  });
  it("הגדרות שלב 79: תקרות קשיחות", () => {
    assert.equal(P.DEFAULTS.urgentPerDay, 10);
    assert.ok(P.settingsSchema.parse({ urgentPerDay: 30 }));
    assert.throws(() => P.settingsSchema.parse({ urgentPerDay: 31 }));
    assert.throws(() => P.settingsSchema.parse({ urgentPerDay: -1 }));
    assert.throws(() => P.settingsSchema.parse({ weeklyDraftDay: 7 }));
    assert.throws(() => P.settingsSchema.parse({ weeklyDraftHour: 24 }));
    assert.equal(P.mergeSettings({ urgentPerDay: 3 }).urgentPerDay, 3);
  });
  it("ניסיון חוזר: ההשהיה גדלה פי שניים בכל פעם ונעצרת בשעה", () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => P.retryDelayMs(n) / 60_000), [2, 4, 8, 16]);
    assert.equal(P.retryDelayMs(30), 3_600_000);
  });
});

describe("בוט: תשובות בכמה שפות", () => {
  it("מזהה כן, לא ואולי בערבית, ברוסית ובאנגלית", () => {
    for (const [t, a] of [["نعم", "yes"], ["لا", "no"], ["ربما", "maybe"], ["да", "yes"], ["нет", "no"], ["возможно", "maybe"], ["Yes", "yes"], ["no", "no"], ["maybe", "maybe"], ["לא מאשר", "no"], ["מאשר", "yes"]]) assert.equal(parseRsvp(t), a, t);
    for (const t of ["", "שלום", "when does it start", "متى تبدأ الفعالية"]) assert.equal(parseRsvp(t), null, t);
  });
  it("מזהה את שפת ההודעה לפי הכתב", () => {
    assert.equal(scriptOf("שלום"), "he");
    assert.equal(scriptOf("مرحبا"), "ar");
    assert.equal(scriptOf("Привет"), "ru");
    assert.equal(scriptOf("Hello"), "en");
    assert.equal(scriptOf(""), "he");
    assert.equal(scriptOf(null, undefined, "1 = כן"), "he");
  });
});

describe("מספרים מקומיים", () => {
  it("כינוי מקומי עובר נרמול, ולא נחשב טלפון או קבוצה", () => {
    assert.equal(normalizeWaId("local:k7m2xq9ab3"), "local:k7m2xq9ab3");
    assert.ok(isLocalId("local:k7m2xq9ab3"));
    assert.equal(waHint("local:k7m2xq9ab3"), "מקומי");
    for (const bad of ["local:abc", "local:", "Local:k7m2xq9ab3", "local:k7m2xq9ab3; DROP", "local:" + "a".repeat(30), "local:אבגדהוזחט"]) assert.equal(normalizeWaId(bad), null, bad);
  });
});

describe("קישורים קצרים בלי מעקב", () => {
  it("מנקה פרמטרי מעקב ודוחה כתובות מסוכנות", () => {
    assert.equal(links.cleanUrl("https://example.org/p?utm_source=x&id=5&fbclid=abc&gclid=1"), "https://example.org/p?id=5");
    for (const bad of ["http://localhost:3000/x", "https://127.0.0.1/x", "https://10.0.0.5/x", "https://[::1]/x", "ftp://a.example.org/c", "https://user:pw@example.org/", "https://intranet/x", "https://server.local/x", "https://x.internal/y", "javascript:alert(1)", "לא כתובת", "", "https://example.org/" + "a".repeat(2100)]) assert.equal(links.cleanUrl(bad), null, bad.slice(0, 40));
  });
  it("קוד קצר לאותה כתובת פעם אחת, ובטבלה אין שום ספירה", () => {
    const db = openDb(":memory:");
    const a = links.shorten(db, "https://example.org/a/very/long/path/to/a/form?utm_campaign=z", "t");
    const b = links.shorten(db, "https://example.org/a/very/long/path/to/a/form", "t");
    assert.ok(a.ok && b.ok && b.reused && a.code === b.code);
    assert.ok(links.isCode(a.code) && a.code.length === 7);
    assert.equal(links.resolve(db, a.code), "https://example.org/a/very/long/path/to/a/form");
    assert.equal(links.resolve(db, "zzzzzzz"), null);
    assert.equal(links.resolve(db, "x'; DROP TABLE wa_links;--"), null);
    assert.deepEqual(db.prepare("PRAGMA table_info(wa_links)").all().map((c) => c.name).sort(), ["code", "created_at", "created_by", "url"]);
    assert.equal(links.shorten(db, "http://localhost/x", "t").ok, false);
  });
  it("מחליף בטקסט רק כתובות ארוכות, משאיר פיסוק, ולא מקצר קישור קצר של האתר", () => {
    const db = openDb(":memory:");
    const long = "https://docs.example.org/forms/d/e/1FAIpQLSe9x/viewform?usp=sf_link";
    const out = links.shortenInText(db, `מלאו כאן: ${long}. וגם https://a.io/x ו-https://maoz.test/l/abcdefg`, "https://maoz.test/", "t");
    assert.equal(out.links.length, 1);
    assert.match(out.text, /^מלאו כאן: https:\/\/maoz\.test\/l\/[a-z2-9]{7}\. וגם https:\/\/a\.io\/x ו-https:\/\/maoz\.test\/l\/abcdefg$/);
    assert.equal(links.shortenInText(db, `x ${long}`, "", "t").text, `x ${long}`, "בלי כתובת אתר, הטקסט לא משתנה");
  });
});

describe("לוח Anti-Ban והרצה יבשה", () => {
  const NOON = ilToUtc("2026-11-04", "12:00");
  const base = { ...P.DEFAULTS, quietFrom: "00:00", quietTo: "00:00", warmup: false };
  it("הרצה יבשה לא יוצרת משימות ומתפרסת לפי המכסות", () => {
    const db = openDb(":memory:");
    const before = db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c;
    const r = dryRun(db, base, { count: 45, text: "x".repeat(120), sameText: true, nowMs: NOON });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM wa_jobs").get().c, before);
    assert.equal(r.scheduled, 45);
    assert.equal(r.incomplete, 0);
    assert.ok(r.durationMs > 10 * 60_000, "מכסת השעה (40) מאריכה את השליחה");
    assert.ok(r.warnings.some((w) => /אותו טקסט/.test(w)));
    assert.equal(r.risk, "medium");
    assert.equal(r.perDay.reduce((s, d) => s + d.count, 0), 45);
  });
  it("מעט הודעות שונות: סיכון נמוך ובלי אזהרות", () => {
    const r = dryRun(openDb(":memory:"), base, { count: 4, text: "שלום", sameText: false, nowMs: NOON });
    assert.equal(r.risk, "low");
    assert.deepEqual(r.warnings, []);
    assert.equal(r.scheduled, 4);
  });
  it("קישורים בהודעות רבות מעלים את הסיכון", () => {
    const r = dryRun(openDb(":memory:"), base, { count: 25, text: "מלאו https://example.org/form", sameText: true, nowMs: NOON });
    assert.equal(r.risk, "high");
    assert.ok(r.warnings.some((w) => /קישור/.test(w)));
  });
  it("חימום ושעות שקט מפזרים על כמה ימים", () => {
    const db = openDb(":memory:");
    const warm = dryRun(db, { ...base, warmup: true }, { count: 45, text: "א", sameText: false, nowMs: NOON });
    assert.ok(warm.perDay.length >= 2, "מכסת היום הראשון בחימום היא 25");
    assert.ok(warm.warnings.some((w) => /חימום/.test(w)));
    const quiet = dryRun(db, { ...P.DEFAULTS, warmup: false }, { count: 45, text: "א", sameText: false, nowMs: ilToUtc("2026-11-04", "21:00") });
    assert.equal(quiet.perDay.length, 2);
    assert.ok(quiet.waitedMs.quiet > 0);
  });
  it("דחוף עוקף השהיה: מסתיים מהר יותר מרגיל", () => {
    const db = openDb(":memory:");
    const normal = dryRun(db, base, { count: 6, text: "א", sameText: false, nowMs: NOON });
    const urgent = dryRun(db, base, { count: 6, text: "א", sameText: false, urgent: true, nowMs: NOON });
    assert.ok(urgent.durationMs < normal.durationMs, `${urgent.durationMs} < ${normal.durationMs}`);
  });
  it("אין גשר, או שליחה מושהית: אזהרה ברורה", () => {
    const db = openDb(":memory:");
    assert.ok(dryRun(db, base, { count: 2, bridgeUp: false, nowMs: NOON }).warnings.some((w) => /גשר/.test(w)));
    assert.ok(dryRun(db, { ...base, enabled: false }, { count: 2, nowMs: NOON }).warnings.some((w) => /מושהית/.test(w)));
  });
  it("הלוח מדווח מכסות, חימום ודחופות", () => {
    const db = openDb(":memory:");
    const b = board(db, { ...P.DEFAULTS, warmup: true }, NOON);
    assert.equal(b.quota.day.used, 0);
    assert.equal(b.quota.day.cap, 25);
    assert.equal(b.warmup.day, 1);
    assert.deepEqual(b.urgent, { used: 0, cap: 10 });
    assert.ok(b.tips.some((t) => /חימום/.test(t)));
    assert.equal(warmupDay({ warmup: false }, 0, NOON), null);
    assert.equal(warmupDay({ warmup: true }, NOON - 5 * 86_400_000, NOON), null);
  });
});

describe("הודעה שבועית", () => {
  it("השבוע הוא יום ראשון שאליו שייכת הטיוטה: מיום חמישי זה השבוע הבא", () => {
    const at = (d) => weekStartFor(ilToUtc(d, "12:00"));
    assert.equal(at("2026-12-02"), "2026-11-29"); // רביעי
    assert.equal(at("2026-12-03"), "2026-12-06"); // חמישי
    assert.equal(at("2026-12-05"), "2026-12-06"); // שבת
    assert.equal(at("2026-12-06"), "2026-12-06"); // ראשון
  });
  it("הטקסט כולל כותרות מודגשות לפי יום, ושבוע ריק מסומן להשלמה ידנית", () => {
    const text = composeWeekly({ items: [{ date: "2026-12-07", time: "17:30", group: "שכבת ו'", title: "מסע כוכבים" }, { date: "2026-12-10", time: "", group: "", title: "ערב חנוכה" }], events: [{ date: "2026-12-11", title: "הדלקת נרות", group: "", note: "" }] }, "2026-12-06");
    assert.match(text, /\*יום שני, 7\.12\*\n• 17:30 · שכבת ו' — מסע כוכבים/);
    assert.match(text, /\*יום חמישי, 10\.12\*\n• ערב חנוכה/);
    assert.match(text, /\*אירועי שבט\*\n• יום שישי, 11\.12 — הדלקת נרות/);
    assert.match(text, /צוות שבט מעוז$/);
    assert.match(composeWeekly({ items: [], events: [] }, "2026-12-06"), /אין פעולות רשומות/);
  });
  it("טיוטה אוטומטית לא נוצרת ריקה, וידנית כן, ושבוע אחד מקבל טיוטה אחת", () => {
    const db = openDb(":memory:");
    const auto = createWeeklyDraft(db, { weekStart: "2026-12-06", by: "system", auto: true });
    assert.deepEqual([auto.created, auto.empty, auto.draft], [false, true, null]);
    const a = createWeeklyDraft(db, { weekStart: "2026-12-06", by: "t" });
    const b = createWeeklyDraft(db, { weekStart: "2026-12-06", by: "t" });
    assert.ok(a.created && !b.created && a.draft.id === b.draft.id);
    assert.equal(a.draft.status, "draft");
  });
});

describe("שאלות שלא נענו", () => {
  const H = 3_600_000, t0 = Date.UTC(2026, 11, 1, 6, 0);
  const m = (who, min, text) => ({ who, ts: t0 + min * 60_000, kind: "text", text });
  const chat = [
    m("אמא של נועה", 0, "היי, מישהו יודע באיזו שעה מתחילה הפעולה מחר?"),
    m("אמא של יובל", 10, "בחמש וחצי במועדון, ככה נאמר בהודעה"),
    m("אבא של איתי", 120, "האם צריך להביא ציוד מיוחד לטיול?"),
    m("דביר", 180, "בוקר טוב לכולם"),
    m("אמא של דנה", 30 * 60, "כמה עולה המחנה בחנוכה?"),
    m("דביר", 31 * 60, "המחנה בחנוכה עולה 120 שקלים לחניך"),
  ];
  it("שאלה שאף אחד לא ענה עליה נשארת פתוחה, גם בלי סימן שאלה", () => {
    const r = unansweredQuestions(chat, { meAlias: "דביר", now: t0 + 40 * H });
    assert.deepEqual(r.open.map((q) => q.who), ["אבא של איתי"]);
    assert.equal(r.total, 1);
  });
  it("שאלה שהורה אחר ענה עליה מופרדת, ושאלה שעניתי עליה נעלמת", () => {
    const r = unansweredQuestions(chat, { meAlias: "דביר", now: t0 + 40 * H });
    assert.deepEqual(r.answeredByOthers.map((q) => [q.who, q.answeredBy]), [["אמא של נועה", "אמא של יובל"]]);
    assert.ok(!r.open.some((q) => q.who === "אמא של דנה") && !r.answeredByOthers.some((q) => q.who === "אמא של דנה"));
  });
  it("ברכה קצרה שלי לא נחשבת תשובה, ושאלה דחופה עולה למעלה", () => {
    const more = [...chat, m("אמא של רוני", 200, "מישהו יודע אם הפעולה מחר מתקיימת למרות הגשם")];
    const r = unansweredQuestions(more, { meAlias: "דביר", now: t0 + 40 * H });
    assert.equal(r.open[0].who, "אמא של רוני");
    assert.ok(r.open[0].urgent && r.open[0].implicit);
    assert.ok(r.open.some((q) => q.who === "אבא של איתי"));
  });
});

describe("מיילים וניוזלטר", () => {
  it("בודק כתובות, מסנן כפילויות ומגביל כמות", () => {
    for (const ok of ["a@b.co", "dvir.k+tag@example.org"]) assert.ok(validEmail(ok), ok);
    for (const bad of ["", "a@b", "a b@c.de", "<x>@y.zz", "a@b.c", "a@@b.co", "x".repeat(130) + "@b.co"]) assert.ok(!validEmail(bad), bad);
    const db = openDb(":memory:");
    const r = addEmails(db, "Mom@Example.org\nמשפחה <fam@example.org>, mom@example.org; bad@\nlist@example.net");
    assert.deepEqual([r.added, r.existing, r.invalid.length], [3, 1, 1]);
    const tokens = db.prepare("SELECT token FROM wa_emails").all().map((x) => x.token);
    assert.ok(tokens.every((t) => /^[0-9a-f]{32}$/.test(t)) && new Set(tokens).size === 3);
  });
  it("כל טקסט במייל עובר אסקייפ, ובתחתית קישור הסרה אישי", () => {
    const r = renderNewsletter({ subject: "<b>x</b>", intro: "שורה\n<script>alert(1)</script>", items: [{ title: "<img src=x onerror=1>", date: "2026-12-07", summary: "\"quote\" & <i>" }], unsubUrl: "https://maoz.test/api/wa/unsub/abc\"><x" });
    assert.ok(!/<script|<img|<i>|<b>x/.test(r.html), r.html);
    assert.ok(r.html.includes("&lt;script&gt;") && r.html.includes("7.12"));
    assert.ok(r.html.includes("https://maoz.test/api/wa/unsub/abc&quot;&gt;&lt;x"));
    assert.match(r.text, /להסרה מהרשימה: https:\/\/maoz\.test/);
  });
});

describe("כלי תצוגה בצד הלקוח (wa79.ts)", () => {
  const flat = (s) => s.flat();
  it("עיצוב וואטסאפ: מודגש, נטוי וקו חוצה לפי הכללים", () => {
    const spans = flat(W.parseWaFormat("שלום *מודגש* _נטוי_ ~חצוי~ `קוד`"));
    assert.ok(spans.some((s) => s.b && s.t === "מודגש"));
    assert.ok(spans.some((s) => s.i && s.t === "נטוי"));
    assert.ok(spans.some((s) => s.s && s.t === "חצוי"));
    assert.ok(spans.some((s) => s.m && s.t === "קוד"));
    assert.equal(W.stripWaFormat("*x* _y_ ~z~"), "x y z");
  });
  it("סימון צמוד לאות, ריק, או על פני כמה שורות לא מעוצב", () => {
    for (const t of ["ב*אל*", "2*3*4", "* ריק *", "*שורה\nשנייה*", "**", "snake_case_name"]) assert.ok(!flat(W.parseWaFormat(t)).some((s) => s.b || s.i), t);
    assert.equal(W.parseWaFormat("א\nב").length, 2);
  });
  it("מונה אורך: סטטוס לפי יעד הקהל", () => {
    assert.equal(W.lengthInfo("", "parents").status, "empty");
    assert.equal(W.lengthInfo("x".repeat(100), "parents").status, "ok");
    assert.equal(W.lengthInfo("x".repeat(500), "parents").status, "long");
    assert.equal(W.lengthInfo("x".repeat(900), "parents").status, "toolong");
    assert.equal(W.lengthInfo("x".repeat(500), "guides").status, "ok");
    assert.equal(W.lengthInfo("x".repeat(4001), "other").status, "over");
    assert.equal(W.lengthInfo("*" + "x".repeat(10) + "*", "parents").chars, 10, "הסימנים לא נספרים");
  });
  it("תאריך בשפת ההודעה", () => {
    assert.equal(W.formatDateFor("he", "2026-12-10"), "יום חמישי, 10.12");
    assert.equal(W.formatDateFor("en", "2026-12-10"), "Thursday, 10 December");
    assert.equal(W.formatDateFor("ru", "2026-12-10"), "10 декабря (четверг)");
    assert.match(W.formatDateFor("ar", "2026-12-10"), /^الخميس 10 /);
    for (const bad of ["", "2026-02-30", "10.12.2026", "x"]) assert.equal(W.formatDateFor("he", bad), "", bad);
  });
  it("כינוי מקומי, טלפון וספר טלפונים", () => {
    const a = W.makeAlias(new Uint8Array(10).fill(7));
    assert.ok(W.isLocalId(a) && normalizeWaId(a) === a);
    assert.equal(W.waIdFromPhone("052-1234567"), "972521234567@c.us");
    assert.equal(W.waIdFromPhone("+972 52 123 4567"), normalizeWaId("+972 52 123 4567"));
    for (const bad of ["abc", "123", "05212", ""]) assert.equal(W.waIdFromPhone(bad), null, bad);
    const book = JSON.parse(W.buildPhonebook({ [a]: "972521234567@c.us", "local:short": "972521234567@c.us", "local:abcdefgh12": "not-a-phone", bad: "972521234567@c.us" }));
    assert.deepEqual(book, { version: 1, entries: { [a]: "972521234567@c.us" } });
    assert.equal(W.newIdemKey(new Uint8Array(12)).length, 12);
    assert.notEqual(W.newIdemKey(new Uint8Array(12).fill(1)), W.newIdemKey(new Uint8Array(12).fill(2)));
  });
});
