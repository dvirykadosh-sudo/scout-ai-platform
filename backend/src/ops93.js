// שלב 93: אמינות ותפעול. פונקציות בלי תלות ב-Express, כדי שאפשר לבדוק כל תרחיש כשל.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSet, putSet } from "./ops.js";
import { SCHEMA_VERSION, openDb } from "./db.js";

/** מזהה גרסה: הקומיט ש-Render בנה, או "dev" כשאין */
export const buildId = (env = process.env) => String(env.RENDER_GIT_COMMIT || env.GIT_COMMIT || env.SOURCE_VERSION || "dev").slice(0, 7);

/** אזהרת דיסק: מסד גדול מדי ביחס לשטח הפנוי, או פחות מ-100MB פנויים */
export function diskWarnings({ dbBytes, freeBytes }) {
  const out = [];
  const mb = (n) => Math.round(n / 1048576);
  if (freeBytes != null && freeBytes < 100 * 1048576) out.push(`נשאר מעט מקום בדיסק (${mb(freeBytes)}MB). שחזור, גיבוי וכתיבה עלולים להיכשל.`);
  if (dbBytes != null && freeBytes != null && dbBytes * 3 > freeBytes + dbBytes) out.push(`המסד (${mb(dbBytes)}MB) תופס יותר משליש מהשטח הזמין. שימו לב לפני גיבוי או VACUUM, שצריכים מקום לעותק.`);
  if (dbBytes != null && dbBytes > 80 * 1048576) out.push(`המסד גדול (${mb(dbBytes)}MB). שמירה ב-GitHub מוגבלת ל-100MB לקובץ.`);
  return out;
}

const statOf = (dbFile, statfs = fs.statfsSync) => {
  let dbBytes = null;
  let freeBytes = null;
  try {
    if (dbFile !== ":memory:") dbBytes = fs.statSync(dbFile).size;
  } catch {
    /* אין קובץ */
  }
  try {
    const s = statfs(dbFile === ":memory:" ? os.tmpdir() : path.dirname(path.resolve(dbFile)));
    freeBytes = Number(s.bavail) * Number(s.bsize);
  } catch {
    /* לא נתמך */
  }
  return { dbBytes, freeBytes };
};

/**
 * בדיקה עמוקה: האם אפשר לקרוא ולכתוב במסד (בלי לחכות לנעילה יותר מרבע שנייה), שטח דיסק, תורים ושמירת הנתונים.
 * לא זורקת שגיאה: כל כשל מדווח כשדה.
 */
export function deepHealth(db, dbFile, { statfs, persist, extra = {} } = {}) {
  const r = { ok: true, build: buildId(), schema: SCHEMA_VERSION, checks: {} };
  const t0 = Date.now();
  let prevBusy = 5000;
  try {
    prevBusy = db.prepare("PRAGMA busy_timeout").get()?.timeout ?? 5000;
    db.exec("PRAGMA busy_timeout = 250");
    db.prepare("SELECT 1").get();
    r.checks.read = { ok: true };
    db.exec("CREATE TEMP TABLE IF NOT EXISTS ops93_probe (x INTEGER)");
    db.exec("INSERT INTO ops93_probe VALUES (1)");
    db.exec("DELETE FROM ops93_probe");
    // כתיבה אמיתית לקובץ (טבלת temp לא נועלת אותו), בטרנזקציה שמתבטלת
    db.exec("SAVEPOINT ops93");
    putSet(db, "ops93.probe", String(Date.now()));
    db.exec("ROLLBACK TO ops93; RELEASE ops93");
    r.checks.write = { ok: true };
  } catch (e) {
    try {
      db.exec("ROLLBACK TO ops93; RELEASE ops93");
    } catch {
      /* לא נפתחה נקודת שמירה */
    }
    r.ok = false;
    r.checks[r.checks.read ? "write" : "read"] = { ok: false, error: String(e.message).slice(0, 120) };
  } finally {
    try {
      db.exec(`PRAGMA busy_timeout = ${Number(prevBusy) || 5000}`);
    } catch {
      /* ignore */
    }
  }
  r.dbMs = Date.now() - t0;
  const { dbBytes, freeBytes } = statOf(dbFile, statfs);
  const warnings = diskWarnings({ dbBytes, freeBytes });
  r.checks.disk = { ok: !warnings.length, dbBytes, freeBytes, warnings };
  if (freeBytes != null && freeBytes < 20 * 1048576) r.ok = false;
  try {
    const q = (sql) => db.prepare(sql).all();
    r.queues = { email: q("SELECT status, COUNT(*) AS n FROM email_queue GROUP BY status") };
    const oldest = db.prepare("SELECT MIN(created_at) AS t FROM email_queue WHERE status = 'PENDING'").get()?.t;
    r.queues.emailOldestPendingMin = oldest ? Math.round((Date.now() - Date.parse(oldest)) / 60_000) : 0;
    try {
      r.queues.whatsapp = q("SELECT status, COUNT(*) AS n FROM wa_outbox GROUP BY status");
    } catch {
      r.queues.whatsapp = null; // אין טבלה כזו בגרסה זו
    }
  } catch {
    r.queues = null;
  }
  if (r.queues?.emailOldestPendingMin > 120) r.checks.mailQueue = { ok: false, error: "הודעות מייל ממתינות יותר משעתיים" };
  if (persist) r.persist = persist;
  Object.assign(r, extra);
  return r;
}

/** בדיקת integrity_check מלאה, ושמירת התוצאה. מחזירה { ok, result, at } */
export function runIntegrity(db, now = Date.now()) {
  let result;
  try {
    result = db.prepare("PRAGMA integrity_check").all().map((x) => Object.values(x)[0]).slice(0, 5).join("; ");
  } catch (e) {
    result = `שגיאה: ${e.message}`;
  }
  const out = { ok: result === "ok", result: result.slice(0, 300), at: new Date(now).toISOString() };
  putSet(db, "ops93.integrity", JSON.stringify(out));
  return out;
}
export const lastIntegrity = (db) => {
  try {
    return JSON.parse(getSet(db, "ops93.integrity", "null"));
  } catch {
    return null;
  }
};

/** שגיאות לקוח, מקובצות לפי חתימה: כמה פעמים, מתי לאחרונה, באילו עמודים */
export function groupClientErrors(db, days = 14, limit = 30) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows = db.prepare("SELECT sig, COUNT(*) AS n, MAX(created_at) AS last, MIN(created_at) AS first, COUNT(DISTINCT user_id) AS users FROM client_errors WHERE created_at >= ? GROUP BY sig ORDER BY n DESC, last DESC LIMIT ?").all(since, limit);
  return rows.map((g) => {
    const s = db.prepare("SELECT message, page FROM client_errors WHERE sig = ? ORDER BY id DESC LIMIT 1").get(g.sig);
    const pages = db.prepare("SELECT page, COUNT(*) AS n FROM client_errors WHERE sig = ? AND created_at >= ? AND page IS NOT NULL GROUP BY page ORDER BY n DESC LIMIT 3").all(g.sig, since);
    return { sig: g.sig, count: g.n, first: g.first, last: g.last, users: g.users, message: String(s?.message ?? "").slice(0, 200), pages: pages.map((p) => p.page) };
  });
}

/** טבלת גרסאות מיגרציה: רושמת את גרסת הסכמה הנוכחית פעם אחת */
export function recordMigration(db) {
  db.exec("CREATE TABLE IF NOT EXISTS ops93_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL, build TEXT)");
  const v = db.prepare("PRAGMA user_version").get().user_version;
  db.prepare("INSERT OR IGNORE INTO ops93_migrations (version, applied_at, build) VALUES (?,?,?)").run(v, new Date().toISOString(), buildId());
  return db.prepare("SELECT * FROM ops93_migrations ORDER BY version DESC LIMIT 20").all();
}

/**
 * בדיקת מיגרציה על עותק: יוצרת עותק של המסד, פותחת אותו עם הקוד הנוכחי (שמריץ את כל המיגרציות) ובודקת תקינות.
 * המסד החי לא נוגע. מחזירה { ok, from, to, ms, integrity }.
 */
export function migrationCheck(db, dbFile, { open = openDb } = {}) {
  if (dbFile === ":memory:") return { ok: true, skipped: "מסד בזיכרון (בדיקות)" };
  const tmp = path.join(os.tmpdir(), `ops93-mig-${process.pid}-${Date.now()}.db`);
  const t0 = Date.now();
  try {
    const from = db.prepare("PRAGMA user_version").get().user_version;
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const copy = open(tmp);
    try {
      const to = copy.prepare("PRAGMA user_version").get().user_version;
      const integrity = copy.prepare("PRAGMA integrity_check").get().integrity_check;
      return { ok: integrity === "ok" && to === SCHEMA_VERSION, from, to, expected: SCHEMA_VERSION, integrity, ms: Date.now() - t0 };
    } finally {
      copy.close();
    }
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 200), ms: Date.now() - t0 };
  } finally {
    for (const s of ["", "-wal", "-shm"]) fs.rmSync(tmp + s, { force: true });
  }
}

/** נתיב לרישום בלוג בלי מידע אישי: מספרים ואסימונים ארוכים מוחלפים */
export const safePath = (p) => String(p ?? "").split("?")[0].replace(/\/\d+/g, "/:n").replace(/\/[A-Za-z0-9_-]{20,}/g, "/:t").slice(0, 100);

/** מידלוור לוג JSON שורה לבקשה (LOG_JSON=1): מזהה בקשה, שיטה, נתיב נקי, סטטוס וזמן. בלי כתובת IP, גוף או כותרות */
export function jsonLogMiddleware({ write = (s) => process.stdout.write(s + "\n"), enabled = () => process.env.LOG_JSON === "1" } = {}) {
  return (req, res, next) => {
    if (!enabled() || !req.path.startsWith("/api/") || req.path.startsWith("/api/health") || req.path === "/api/ready") return next();
    const t0 = process.hrtime.bigint();
    res.on("finish", () => {
      write(JSON.stringify({ t: new Date().toISOString(), rid: res.getHeader("X-Request-Id") ?? null, m: req.method, p: safePath(req.originalUrl), s: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e6) }));
    });
    next();
  };
}

/** חיבורי SSE פתוחים: בכיבוי שולחים להם "bye" כדי שהדפדפן יתחבר מחדש לשרת החדש בלי לחכות לתפוגה */
const streams = new Set();
export const trackSse = (res) => {
  streams.add(res);
  res.on("close", () => streams.delete(res));
  return res;
};
export const openStreams = () => streams.size;
export function closeStreams(msg = "restart") {
  let n = 0;
  for (const res of streams) {
    try {
      res.write(`event: bye\ndata: ${JSON.stringify({ reason: msg })}\n\n`);
      res.end();
      n++;
    } catch {
      /* כבר נסגר */
    }
  }
  streams.clear();
  return n;
}
