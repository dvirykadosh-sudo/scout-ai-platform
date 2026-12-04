// שלב 147: כרטיס "מצב הנתונים". מרכז למקום אחד, בעברית פשוטה, אם הנתונים מוגנים: איפה הם נשמרים, מתי נשמרו לאחרונה,
// מה תרגיל השחזור האחרון מצא, ומה לעשות כשיש בעיה. האזהרות הפרטניות שהיו פזורות בלוח "מצב המערכת וגיבוי" נשארות שם, וכאן יש סדר עדיפויות.
import fs from "node:fs";
import { backupDirFor, listBackups } from "./backup.js";
import { SCHEMA_VERSION, schemaVersion } from "./db.js";
import { DRILL_EVERY_DAYS, DRILL_STALE_DAYS, drillHistory, firstProblem, lastDrill } from "./drill147.js";
import { lastIntegrity } from "./ops93.js";
import { persistHealthy, persistState } from "./persist.js";

const DAY = 86_400_000;
const DB_BIG = 50 * 1024 * 1024;
const RANK = { fail: 0, warn: 1, info: 2 };

/**
 * הפונקציה הטהורה: מקבלת מה שנאסף ומחזירה { level, headline, issues, ... }. בלי גישה למסד, לקבצים ולשעון (now מגיע מבחוץ), כדי שאפשר יהיה לבדוק כל תרחיש.
 * issues: [{ id, level: "fail"|"warn"|"info", text, action }], ממוינות מהחמור לקל.
 */
export function buildDataStatus({ now, isProd = false, hasDisk = false, env = {}, startedAtMs = now, persist, integrity = null, dbBytes = null, schema = null, backups = { count: 0, newest: null }, drill = null, history = [] }) {
  const issues = [];
  const add = (id, level, text, action = "") => issues.push({ id, level, text, action });
  const days = (ms) => Math.floor(ms / DAY);

  // איפה הנתונים נשמרים
  const mode = persist.configured ? "github" : hasDisk ? "disk" : "none";
  if (persist.configured) {
    if (persist.blocked) add("blocked", "fail", `שמירת הנתונים עצורה כדי לא לדרוס את הגיבוי הקיים: ${persist.blocked}`, "תקנו את הסיבה (טוקן, BACKUP_KEY או JWT_SECRET_PREVIOUS) והפעילו מחדש את השרת. אל תמחקו כלום.");
    else if (!persistHealthy(now, startedAtMs, persist)) add("stuck", "fail", "השמירה ל-GitHub תקועה: נתונים חדשים לא נשמרים מחוץ לשרת.", "בדקו את הטוקן DATA_TOKEN ב-Render ואת הלוג של השרת.");
    else if (persist.lastError) add("save-error", "warn", `השמירה האחרונה ל-GitHub נכשלה: ${persist.lastError}`, "אם זה חוזר, בדקו את הטוקן DATA_TOKEN ב-Render.");
    if (persist.encrypted === false) add("plain", "warn", "הצילום ששמור ב-GitHub אינו מוצפן.", "הגדירו BACKUP_KEY ב-Render.");
    else if (persist.keySource === "JWT_SECRET" && !env.BACKUP_KEY) add("key", "warn", "הצילום ב-GitHub מוצפן במפתח שנגזר מ-JWT_SECRET, והחלפת JWT_SECRET תנעל אותו.", "הגדירו ב-Render גם BACKUP_KEY (מחרוזת אקראית של 32 תווים ומעלה) ושמרו עותק שלו במנהל סיסמאות.");
  } else if (isProd && !hasDisk) {
    add("no-offsite", "fail", "אין שמירה חיצונית של הנתונים: אם השרת יופעל מחדש, הנתונים עלולים להימחק.", "הגדירו שמירה ב-GitHub (DATA_REPO ו-DATA_TOKEN ב-Render). ההוראות ב-docs/OPERATIONS.md.");
  } else if (backups.newest == null) {
    add("no-local", isProd ? "warn" : "info", "אין גיבוי מקומי.", "הגדירו BACKUP_EVERY_HOURS, או הורידו גיבוי ידני מ״מצב המערכת וגיבוי״.");
  } else if (now - Date.parse(backups.newest.createdAt) > 3 * DAY) {
    add("local-old", "warn", `הגיבוי המקומי האחרון בן ${days(now - Date.parse(backups.newest.createdAt))} ימים.`, "בדקו ש-BACKUP_EVERY_HOURS לא כבוי, או הורידו גיבוי ידני.");
  }

  // המסד החי
  if (integrity && integrity.ok === false) add("integrity", "fail", `בדיקת התקינות של המסד החי נכשלה: ${integrity.result}`, "הורידו גיבוי עכשיו, אל תבצעו שינויים, ופעלו לפי docs/RUNBOOK.md.");
  if (dbBytes != null && dbBytes > DB_BIG) add("size", "warn", `מסד הנתונים גדול (${Math.round(dbBytes / 1048576)}MB). השמירה ב-GitHub מוגבלת ל-100MB.`, "נקו נתונים ישנים (יומני גישה, גרסאות ישנות).");
  if (schema && schema.version !== schema.expected) add("schema", "warn", `גרסת הסכמה של המסד (${schema.version}) שונה מהצפויה (${schema.expected}).`, "הפעילו את השרת מחדש.");

  // תרגיל השחזור
  if (!drill) {
    add("drill-never", "warn", "תרגיל השחזור עוד לא רץ.", "לחצו על ״הפעל תרגיל שחזור עכשיו״. אחר כך הוא ירוץ לבד פעם בשבוע.");
  } else {
    if (drill.level === "fail") add("drill-fail", "fail", `תרגיל השחזור האחרון נכשל: ${firstProblem(drill)}`, "הנתונים החיים לא נפגעו, אבל אי אפשר לסמוך על הגיבוי עד שזה יתוקן. אל תמחקו כלום, וראו בפירוט מה נכשל. אחרי התיקון הפעילו תרגיל שוב.");
    else if (drill.level === "warn") add("drill-warn", "warn", `תרגיל השחזור עבר עם הערה: ${firstProblem(drill)}`, "");
    const age = now - Date.parse(drill.at);
    if (age > DRILL_STALE_DAYS * DAY) add("drill-old", "warn", `תרגיל השחזור לא רץ כבר ${days(age)} ימים.`, "הפעילו אותו עכשיו. התרגיל השבועי רץ רק כשהשרת ער, ואם הוא נרדם הרבה הוא מתפספס.");
    if (drill.source === "snapshot") add("drill-snapshot", "warn", "התרגיל האחרון רץ על צילום טרי של המסד, כי אין גיבוי חיצוני או מקומי לבדוק.", "הגדירו שמירה ב-GitHub, או ודאו שהגיבוי המקומי פועל.");
  }

  issues.sort((a, b) => RANK[a.level] - RANK[b.level]);
  const fails = issues.filter((i) => i.level === "fail").length;
  const warns = issues.filter((i) => i.level === "warn").length;
  const level = fails ? "fail" : warns ? "warn" : "ok";
  const headline = fails ? "יש בעיה בהגנה על הנתונים" : warns ? `הנתונים מוגנים, אבל יש ${warns === 1 ? "דבר אחד" : `${warns} דברים`} לטפל בהם` : "הנתונים מוגנים";
  return {
    level,
    headline,
    issues,
    storage: { mode, encrypted: persist.encrypted ?? null, keySource: persist.keySource ?? null, lastGoodAt: persist.lastGoodAt ?? null, lastSavedAt: persist.lastSavedAt ?? null, saves: persist.saves ?? 0, failStreak: persist.failStreak ?? 0, blocked: persist.blocked ?? null },
    live: { dbBytes, integrity, schema },
    localBackup: backups,
    drill: {
      last: drill,
      history,
      everyDays: DRILL_EVERY_DAYS,
      nextDueAt: drill ? new Date(Date.parse(drill.at) + (drill.ok ? DRILL_EVERY_DAYS * DAY : DAY - 4 * 3600_000)).toISOString() : null,
    },
  };
}

/** אוסף את הקלט מהשרת החי ומחזיר את התשובה של GET /api/admin/data-status. */
export function dataStatusFor(db, dbFile, { isProd = false, startedAtMs, now = Date.now(), env = process.env, backupDir } = {}) {
  let dbBytes = null;
  try {
    if (dbFile !== ":memory:") dbBytes = fs.statSync(dbFile).size;
  } catch {
    /* ignore */
  }
  const list = listBackups(backupDir ?? backupDirFor(dbFile));
  return buildDataStatus({
    now,
    isProd,
    hasDisk: Boolean(env.RENDER_DISK_PATH) || String(dbFile).startsWith("/data"),
    env,
    startedAtMs,
    persist: { ...persistState },
    integrity: lastIntegrity(db),
    dbBytes,
    schema: { version: schemaVersion(db), expected: SCHEMA_VERSION },
    backups: { count: list.length, newest: list[0] ?? null },
    drill: lastDrill(db),
    history: drillHistory(db),
  });
}
