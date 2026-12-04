// שלב 147: תרגיל שחזור. גיבוי שמעולם לא שוחזר הוא רק תקווה, ולכן פעם בשבוע (ואפשר גם בלחיצה) השרת עושה את מה שהיה צריך לעשות ביום שהנתונים נעלמו:
// לוקח את הגיבוי, משחזר אותו לעותק זמני (המסד החי לא נוגע בו) ובודק שאפשר באמת לעבוד איתו, ולא רק שהקובץ נפתח:
//   1. הקובץ הוא מסד SQLite ועובר בדיקת תקינות מלאה, וטבלאות היסוד קיימות,
//   2. יש בו אדמין פעיל עם סיסמה (אחרת אי אפשר להתחבר אחרי שחזור), ויש בו פעולות,
//   3. כל הפעולות ומסמכי הכתיבה נקראים (JSON תקין). בדיקת תקינות של SQLite לא תופסת תוכן פגום בתוך עמודת טקסט,
//   4. לא חסר בו הרבה לעומת המסד החי (גיבוי ריק או ישן מאוד), ואין בו עודף חשוד (ייתכן שנמחקו נתונים במסד החי),
//   5. הקוד הנוכחי פותח אותו ומעלה אותו לגרסת הסכמה הנוכחית, והעלייה של השרת (זרע וספרייה) עוברת עליו בלי שגיאה.
//      ensureAdmin לא רץ בעלייה המדומה: במסד בלי משתמשים הוא יוצר אדמין, ובייצור עם ADMIN_PASSWORD חלשה הוא מסיים את התהליך (process.exit). את זה לא עושים בתרגיל שרץ בתוך השרת החי.
//      גיבוי בלי אדמין פעיל נתפס בבדיקה 2.
// הבדיקות של 2 עד 4 רצות על הקובץ כמו שהוא, לפני שעלייה מדומה תשלים בו מה שחסר, כדי שהעלייה לא תסתיר גיבוי ריק.
// התוצאה נשמרת (האחרונה במלואה, ועוד 20 ריצות בתמצית) ומזינה את כרטיס "מצב הנתונים" באדמין ואת ההתראה כשתרגיל נכשל.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { rowToActivity } from "./activities.js";
import { backupDirFor, listBackups } from "./backup.js";
import { openDb, SCHEMA_VERSION } from "./db.js";
import { scrubSensitive } from "./field78-schema.js";
import { ensureLibrary } from "./library/index.js";
import { fetchRemoteBackup, persistConfigured, persistState } from "./persist.js";
import { securityAlert } from "./security.js";
import { seedIfEmpty } from "./seed.js";

/** הטבלאות שמשווים בין הגיבוי למסד החי, עם שם בעברית. */
export const CORE_TABLES = [
  ["users", "משתמשים"],
  ["activities", "פעולות"],
  ["write_docs", "מסמכי כתיבה"],
  ["runs", "הפעלות ביומן"],
  ["ratings", "דירוגים"],
  ["team_events", "אירועי צוות"],
];
/** שם כל בדיקה (שם עצם, כדי שיקרא טוב גם ברשימת הבדיקות וגם במשפט "נכשל: <שם>: <פירוט>"). האתר מחזיק עותק זהה (CHECK_LABEL ב-frontend/src/lib/data-status147.ts), ובדיקה מוודאת שהם זהים. */
export const CHECK_LABELS = {
  file: "הקובץ",
  integrity: "בדיקת תקינות מלאה",
  tables: "טבלאות היסוד",
  admin: "אדמין פעיל",
  library: "פעולות מפורסמות",
  content: "קריאת הפעולות ומסמכי הכתיבה",
  counts: "השוואה למסד החי",
  fresh: "עדכניות הגיבוי",
  schema: "גרסת הסכמה",
  boot: "עלייה מדומה של השרת",
  download: "השגת הגיבוי",
  read: "קריאת הגיבוי",
};
export const DRILL_EVERY_DAYS = 7;
/** אחרי כמה ימים בלי תרגיל כרטיס "מצב הנתונים" מתריע. */
export const DRILL_STALE_DAYS = 10;
const KEEP = 20;
const DAY = 86_400_000;
const KEY_LAST = "drill147.last";
const KEY_HISTORY = "drill147.history";
const KEY_ALERT = "drill147.alertedAt";

const getSet = (db, key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
const putSet = (db, key, value) => db.prepare("INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
const parse = (s, def) => {
  try {
    return s ? JSON.parse(s) : def;
  } catch {
    return def;
  }
};
const yieldLoop = () => new Promise((r) => setImmediate(r));
const tableNames = (d) => new Set(d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
const countOf = (d, names, t) => (names.has(t) ? d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n : null);
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.round(n / 1024)}KB`);
const when = (ms) => new Date(ms).toLocaleString("he-IL", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jerusalem" });

/** הכי חדש שנכתב במסד: מתוך כמה טבלאות שמתעדכנות בשימוש רגיל. null כשאין כלום. */
export function newestWrite(d, names = tableNames(d)) {
  let best = 0;
  for (const [t, col] of [["audit_log", "at"], ["activities", "updated_at"], ["write_docs", "updated_at"], ["runs", "created_at"], ["ratings", "created_at"], ["users", "created_at"]]) {
    if (!names.has(t)) continue;
    try {
      const v = Date.parse(d.prepare(`SELECT MAX(${col}) AS v FROM ${t}`).get().v ?? "");
      if (v > best) best = v;
    } catch {
      /* עמודה שלא קיימת בגרסה ישנה */
    }
  }
  return best || null;
}

/**
 * השוואת ספירות בין הגיבוי למסד החי. הגיבוי נלקח לפני כמה דקות, ולכן במסד החי יש בדרך כלל קצת יותר: זה תקין.
 * כשלון: הגיבוי מחזיק פחות ממחצית ממה שיש במסד החי (עם לפחות 10 שורות), כלומר חסר או ריק.
 * אזהרה: פחות מ-90%, או עודף מעל 10% (ולפחות 5 שורות) בגיבוי, שאולי אומר שנמחקו נתונים במסד החי.
 */
export function compareCounts(counts) {
  const fail = [];
  const warn = [];
  for (const [t, label] of CORE_TABLES) {
    const c = counts[t];
    if (!c || c.backup == null || c.live == null) continue;
    const line = `${label}: בגיבוי ${c.backup}, במסד החי ${c.live}`;
    if (c.live >= 10 && c.backup < c.live * 0.5) fail.push(line);
    else if (c.live >= 10 && c.backup < c.live * 0.9) warn.push(line);
    else if (c.backup > c.live + Math.max(5, c.live * 0.1)) warn.push(`${line} (בגיבוי יש יותר: ייתכן שנמחקו נתונים במסד החי)`);
  }
  return { fail, warn };
}

/**
 * תרגיל שחזור על בייטים של קובץ SQLite (הגיבוי אחרי פענוח). live: המסד החי להשוואה (לא חובה).
 * לא זורק: כל כשל נרשם כבדיקה. מחזיר { ok, level: "ok"|"warn"|"fail", checks, counts, schema, newestAt, ms, bytes, source, at }.
 */
export async function restoreDrill(bytes, { live = null, source = "file", now = Date.now() } = {}) {
  const t0 = performance.now();
  const checks = [];
  const add = (id, level, detail = "") => checks.push({ id, label: CHECK_LABELS[id], level, ok: level !== "fail", detail });
  const out = { at: new Date(now).toISOString(), source, bytes: bytes?.length ?? 0, checks, counts: {}, schema: null, newestAt: null, ms: 0, ok: false, level: "fail" };
  const finish = () => {
    out.ms = Math.round(performance.now() - t0);
    out.level = checks.some((c) => c.level === "fail") ? "fail" : checks.some((c) => c.level === "warn") ? "warn" : "ok";
    out.ok = out.level !== "fail";
    return out;
  };
  if (!Buffer.isBuffer(bytes) || bytes.length < 4096 || bytes.subarray(0, 15).toString("latin1") !== "SQLite format 3") {
    add("file", "fail", "ריק, קטן מדי או שאינו מסד SQLite");
    return finish();
  }
  add("file", "ok", sizeText(bytes.length));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scout-drill-"));
  const file = path.join(dir, "restored.db");
  try {
    fs.writeFileSync(file, bytes);
    let raw = null;
    try {
      // שלבים 1 עד 4: על הקובץ כמו שהוא, בקריאה בלבד
      let sound = false;
      let why = "";
      try {
        raw = new DatabaseSync(file, { readOnly: true });
        const res = raw.prepare("PRAGMA integrity_check").all().map((x) => Object.values(x)[0]);
        sound = res.length === 1 && res[0] === "ok";
        why = res.slice(0, 3).join("; ");
      } catch (e) {
        why = e.message; // הקובץ פגום עד כדי כך שאי אפשר אפילו לבדוק אותו
      }
      add("integrity", sound ? "ok" : "fail", sound ? "" : why.slice(0, 200));
      if (!sound) return finish();
      const names = tableNames(raw);
      const missing = ["users", "activities", "settings"].filter((t) => !names.has(t));
      add("tables", missing.length ? "fail" : "ok", missing.length ? `חסרות ${missing.join(", ")}` : `${names.size} טבלאות`);
      out.schema = { from: raw.prepare("PRAGMA user_version").get().user_version, to: null, expected: SCHEMA_VERSION };
      if (missing.length) return finish();
      await yieldLoop();

      for (const [t] of CORE_TABLES) out.counts[t] = { backup: countOf(raw, names, t), live: live ? countOf(live, tableNames(live), t) : null };
      let admins = 0;
      try {
        admins = raw.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND disabled = 0 AND password_hash != ''").get().n;
      } catch {
        admins = raw.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND password_hash != ''").get().n; // גיבוי ישן, לפני עמודת disabled
      }
      add("admin", admins ? "ok" : "fail", admins ? (admins === 1 ? "אדמין אחד שאפשר להתחבר איתו" : `${admins} אדמינים שאפשר להתחבר איתם`) : "אין בגיבוי אדמין פעיל עם סיסמה, ולכן אחרי שחזור אי אפשר יהיה להתחבר");
      const published = raw.prepare("SELECT COUNT(*) AS n FROM activities WHERE status = 'PUBLISHED'").get().n;
      add("library", published ? "ok" : "fail", published ? `${published} פעולות מפורסמות` : "אין בגיבוי אף פעולה מפורסמת");

      // תוכן קריא: עמודות ה-JSON של הפעולות ושל מסמכי הכתיבה
      const bad = [];
      for (const r of raw.prepare("SELECT * FROM activities LIMIT 5000").all()) {
        try {
          rowToActivity(r);
        } catch {
          bad.push(`פעולה ${r.id}`);
        }
      }
      if (names.has("write_docs")) {
        for (const r of raw.prepare("SELECT id, blocks_json FROM write_docs LIMIT 5000").all()) {
          try {
            JSON.parse(r.blocks_json);
          } catch {
            bad.push(`מסמך ${r.id}`);
          }
        }
      }
      add("content", bad.length ? "fail" : "ok", bad.length ? `לא נקראו ${bad.slice(0, 5).join(", ")}${bad.length > 5 ? ` ועוד ${bad.length - 5}` : ""}` : "כולם נקראים");

      if (live) {
        const cmp = compareCounts(out.counts);
        if (cmp.fail.length) add("counts", "fail", `בגיבוי חסר מאוד (${cmp.fail.join(" · ")})`);
        else if (cmp.warn.length) add("counts", "warn", cmp.warn.join(" · "));
        else add("counts", "ok", CORE_TABLES.map(([t, l]) => `${l} ${out.counts[t].backup ?? "—"}`).join(" · "));
      }
      const newest = newestWrite(raw, names);
      out.newestAt = newest ? new Date(newest).toISOString() : null;
      const liveNewest = live ? newestWrite(live) : null;
      if (newest && liveNewest && liveNewest - newest > 3 * DAY) add("fresh", "warn", `הנתונים בגיבוי מגיעים עד ${when(newest)}, ובמסד החי יש נתונים חדשים מ-${when(liveNewest)}`);
      else add("fresh", "ok", newest ? `הנתונים בגיבוי מגיעים עד ${when(newest)}` : "אין עדיין נתונים עם תאריך");
    } catch (e) {
      add("read", "fail", String(e.message).slice(0, 200));
      return finish();
    } finally {
      try {
        raw?.close();
      } catch {
        /* ignore */
      }
    }
    await yieldLoop();

    // שלב 5: עלייה מדומה, כמו אחרי שחזור אמיתי. פותחים עותק עם הקוד הנוכחי (מיגרציות), ומריצים את סדר העלייה של all.js
    let copy = null;
    try {
      copy = openDb(file);
      const to = copy.prepare("PRAGMA user_version").get().user_version;
      out.schema.to = to;
      const newer = out.schema.from > SCHEMA_VERSION;
      add("schema", newer ? "warn" : to === SCHEMA_VERSION ? "ok" : "fail", newer ? `הגיבוי נוצר בגרסה חדשה מהקוד (סכמה ${out.schema.from}, הקוד מכיר עד ${SCHEMA_VERSION}). אחרי חזרה לגרסה ישנה זה בדרך כלל עובד, אבל כדאי לבדוק` : out.schema.from === to ? `גרסה ${to}` : `גרסה ${out.schema.from} עלתה ל-${to}`);
      seedIfEmpty(copy);
      const added = ensureLibrary(copy);
      add("boot", "ok", added ? `הספרייה השלימה ${added} פעולות שחסרו בגיבוי` : "");
    } catch (e) {
      add("boot", "fail", String(e.message).slice(0, 200));
    } finally {
      try {
        copy?.close();
      } catch {
        /* ignore */
      }
    }
    return finish();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ───── מאיפה לוקחים גיבוי ─────
/** github: הגיבוי המוצפן ב-GitHub. local: הגיבוי המקומי האחרון. snapshot: צילום טרי של המסד החי, בדיוק כמו זה שעולה ל-GitHub. */
export const DRILL_SOURCES = ["auto", "github", "local", "snapshot"];

async function acquire(db, dbFile, { source, env, fetchFn, backupDir }) {
  if (source === "github" || (source === "auto" && persistConfigured(env))) {
    const r = await fetchRemoteBackup({ env, fetchFn });
    return { source: "github", bytes: r.data, meta: { encrypted: r.encrypted, keySource: r.keySource } };
  }
  if (source === "local" || source === "auto") {
    const dir = backupDir ?? backupDirFor(dbFile);
    const newest = listBackups(dir)[0];
    if (newest) return { source: "local", bytes: fs.readFileSync(path.join(dir, newest.name)), meta: { name: newest.name, createdAt: newest.createdAt } };
    if (source === "local") throw Object.assign(new Error("אין גיבוי מקומי לבדוק"), { code: "NONE" });
  }
  if (dbFile === ":memory:") throw Object.assign(new Error("אין קובץ מסד לצלם (הרצה בזיכרון)"), { code: "NONE" });
  const tmp = path.join(os.tmpdir(), `scout-drill-snap-${process.pid}-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    scrubSensitive(tmp);
    return { source: "snapshot", bytes: fs.readFileSync(tmp), meta: {} };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// ───── תוצאות והיסטוריה ─────
export const lastDrill = (db) => parse(getSet(db, KEY_LAST), null);
export const drillHistory = (db) => parse(getSet(db, KEY_HISTORY), []);
const compact = (r) => ({
  at: r.at,
  ok: r.ok,
  level: r.level,
  source: r.source,
  ms: r.ms,
  bytes: r.bytes,
  failed: r.checks.filter((c) => c.level !== "ok").map((c) => c.id),
  counts: Object.fromEntries(Object.entries(r.counts).map(([t, c]) => [t, c.backup])),
});
export function recordDrill(db, result) {
  putSet(db, KEY_LAST, JSON.stringify(result));
  putSet(db, KEY_HISTORY, JSON.stringify([compact(result), ...drillHistory(db)].slice(0, KEEP)));
}

/** ההודעה הראשונה בתוצאה שנכשלה או הערה: לתצוגה בשורה אחת. */
export const firstProblem = (r) => {
  const c = r?.checks?.find((x) => x.level === "fail") ?? r?.checks?.find((x) => x.level === "warn");
  return c ? `${c.label}: ${c.detail}`.replace(/: $/, "") : "";
};

let running = null;
/**
 * מריץ תרגיל על הגיבוי שנבחר, שומר את התוצאה ומעדכן את מצב בדיקת השחזור הישן (persistState) כשהמקור הוא GitHub.
 * שתי קריאות במקביל מקבלות את אותה ריצה. אף פעם לא זורק: כשל בהורדה או בפענוח הוא תוצאה שנכשלה.
 */
export function runDrill(db, dbFile, { source = "auto", env = process.env, fetchFn = fetch, backupDir, now = Date.now() } = {}) {
  running ??= (async () => {
    let res;
    try {
      const got = await acquire(db, dbFile, { source, env, fetchFn, backupDir });
      res = await restoreDrill(got.bytes, { live: db, source: got.source, now });
      res.meta = got.meta;
    } catch (e) {
      res = { at: new Date(now).toISOString(), source: source === "auto" ? (persistConfigured(env) ? "github" : "local") : source, bytes: 0, ms: 0, counts: {}, schema: null, newestAt: null, meta: {}, ok: false, level: "fail", checks: [{ id: "download", label: CHECK_LABELS.download, level: "fail", ok: false, detail: String(e.message).slice(0, 200) }] };
    }
    try {
      recordDrill(db, res);
    } catch {
      /* מסד נעול או סגור: התוצאה עדיין חוזרת לקורא */
    }
    if (res.source === "github") {
      persistState.lastVerifiedAt = res.at;
      persistState.verifyOk = res.ok;
      persistState.verifyError = res.ok ? null : firstProblem(res);
    }
    return res;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** כשהשרת עולה, מחזירים את מצב בדיקת השחזור מהתרגיל האחרון, כדי שהאדמין לא יראה "עדיין לא רצה" אחרי כל הפעלה מחדש. */
export function hydrateVerifyState(db, now = Date.now()) {
  const last = lastDrill(db);
  if (!last || last.source !== "github" || now - Date.parse(last.at) > (DRILL_EVERY_DAYS + 1) * DAY) return false;
  persistState.lastVerifiedAt = last.at;
  persistState.verifyOk = last.ok;
  persistState.verifyError = last.ok ? null : firstProblem(last);
  return true;
}

/** תרגיל שבועי. אחרי כשל מנסים שוב אחרי יום, כדי שתיקון יאושר מהר. */
export function drillDue(db, now = Date.now()) {
  const last = lastDrill(db);
  if (!last) return true;
  const age = now - Date.parse(last.at);
  return age > (last.ok ? DRILL_EVERY_DAYS * DAY : DAY - 4 * 3600_000);
}

/** התראה (באתר ובמייל) כשתרגיל נכשל: בכשל חדש מיד, ובכשל שנמשך פעם בשלושה ימים. תרגיל שעבר מאפס את הספירה. */
export function drillAlert(db, mailer, res) {
  if (res.ok) {
    putSet(db, KEY_ALERT, "0");
    return false;
  }
  const at = Date.parse(res.at);
  if (at - Number(getSet(db, KEY_ALERT) || 0) < 3 * DAY) return false;
  putSet(db, KEY_ALERT, String(at));
  return securityAlert(db, mailer, `תרגיל השחזור של הגיבוי נכשל: ${firstProblem(res)}. ייתכן שאי אפשר יהיה לשחזר את האתר מהגיבוי. פרטים בכרטיס "מצב הנתונים" בלוח הבקרה.`);
}

/** נקרא מהמתזמן של התפעול: מריץ תרגיל אם הגיע זמנו, ושולח התראה אם נכשל. מחזיר את התוצאה, או null אם לא הגיע הזמן. */
export async function drillIfDue(db, dbFile, { mailer = null, ...opts } = {}) {
  if (!drillDue(db, opts.now)) return null;
  const res = await runDrill(db, dbFile, opts);
  drillAlert(db, mailer, res);
  return res;
}
