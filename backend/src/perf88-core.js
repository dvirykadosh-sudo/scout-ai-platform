// שלב 88: ביצועים בשרת ובמסד. כל שינוי כאן נמדד לפני ואחרי (scripts/bench.mjs, docs/bench/*.json).
//  • PRAGMAs: מטמון דפים של 16MB, טבלאות זמניות בזיכרון ו-mmap של 64MB (WAL ו-synchronous=NORMAL כבר משלב 64).
//  • אינדקסים שחסרו לפי EXPLAIN QUERY PLAN (ספירות לפי בעלים ותאריך, יומן הביקורת לפי פעולה ושחקן, דירוגים והפעלות לפי תאריך).
//  • גרסאות טבלה בזיכרון: טריגרים זמניים (TEMP, לא משנים את הסכמה) מעלים מונה בכל שינוי בטבלה, ולכן מטמון יכול לדעת מתי הנתונים השתנו.
//  • memo: מטמון בזיכרון עם תפוגה ועם גרסת הטבלאות, לחישובים כבדים ולנתיבים ציבוריים.
//  • מטמון הצהרות מוכנות: db.prepare על אותו SQL מחזיר את אותה הצהרה (חוסך הידור בכל בקשה).
//  • מגביל מקביליות לעבודות כבדות (Word, PDF): תור קצר, ואם הוא מלא תשובה 503 עם "נסו שוב".
export const PERF_INDEXES = [
  "CREATE INDEX IF NOT EXISTS idx_activities_owner_created ON activities(owner_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_activities_owner_status ON activities(owner_id, status)",
  "CREATE INDEX IF NOT EXISTS idx_activities_created ON activities(created_at)",
  // שלב 146: חיפוש פעולה לפי שם מדויק (ערכות: שתים עשרה שאילתות בבקשה, ובכל עלייה של השרת בדיקה לכל פעולה בספרייה). בלי אינדקס כל אחת סרקה את כל הטבלה
  "CREATE INDEX IF NOT EXISTS idx_activities_title ON activities(title, is_seed)",
  "CREATE INDEX IF NOT EXISTS idx_audit_action_at ON audit_log(action, at)",
  "CREATE INDEX IF NOT EXISTS idx_audit_actor_action ON audit_log(actor, action, at)",
  "CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at)",
  "CREATE INDEX IF NOT EXISTS idx_ratings_created ON ratings(created_at)",
  "CREATE INDEX IF NOT EXISTS idx_runs_ran_on ON runs(ran_on)",
  "CREATE INDEX IF NOT EXISTS idx_write_docs_created ON write_docs(owner_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_access_flagged ON access_log(id) WHERE flag IS NOT NULL AND flag != ''",
  "CREATE INDEX IF NOT EXISTS idx_access_kind_country ON access_log(kind, at, country)",
];
export const VERSIONED = ["activities", "ratings", "runs", "schedule", "write_docs", "users", "feedback"];

const versions = new WeakMap();

export function setupPerf(db) {
  for (const p of ["PRAGMA cache_size = -16000", "PRAGMA temp_store = MEMORY", "PRAGMA mmap_size = 67108864"]) {
    try {
      db.exec(p);
    } catch {
      /* לא קריטי */
    }
  }
  for (const sql of PERF_INDEXES) db.exec(sql);
  // גרסאות טבלה: פונקציה של JS שהטריגרים קוראים לה
  const v = new Map(VERSIONED.map((t) => [t, 0]));
  versions.set(db, v);
  if (typeof db.function === "function") {
    db.function("perf88_bump", { deterministic: false }, (t) => {
      v.set(t, (v.get(t) ?? 0) + 1);
      return null;
    });
    for (const t of VERSIONED) {
      const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
      if (!exists) continue;
      for (const ev of ["INSERT", "UPDATE", "DELETE"]) db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS perf88_${t}_${ev.toLowerCase()} AFTER ${ev} ON main.${t} BEGIN SELECT perf88_bump('${t}'); END`);
    }
  }
  cachePrepare(db);
  return db;
}

/** גרסה משולבת של כמה טבלאות. אם הטריגרים לא הותקנו (אין db.function), מחזיר null, וה-memo נשען רק על התפוגה. */
export function dataVersion(db, tables) {
  const v = versions.get(db);
  if (!v || typeof db.function !== "function") return null;
  return tables.map((t) => v.get(t) ?? 0).join(".");
}

/** מטמון הצהרות מוכנות לפי טקסט ה-SQL (עד 800). בטוח: node:sqlite סינכרוני, וכל הרצה מסתיימת לפני הבאה. */
export function cachePrepare(db) {
  if (db.__stmtCache) return;
  const cache = new Map();
  const orig = db.prepare.bind(db);
  db.prepare = (sql) => {
    let st = cache.get(sql);
    if (!st) {
      st = orig(sql);
      if (cache.size >= 800) cache.delete(cache.keys().next().value);
      cache.set(sql, st);
    }
    return st;
  };
  db.__stmtCache = cache;
}

/** מטמון בזיכרון: לפי מפתח, תפוגה וגרסת הטבלאות. עד 500 רשומות (הישנה יוצאת ראשונה). */
const memoStore = new WeakMap();
export function memo(db, key, { tables = [], ttlMs = 60_000 } = {}, fn) {
  let m = memoStore.get(db);
  if (!m) memoStore.set(db, (m = new Map()));
  const ver = dataVersion(db, tables);
  const hit = m.get(key);
  const now = Date.now();
  if (hit && hit.exp > now && hit.ver === ver) {
    memoStats.hit++;
    return hit.value;
  }
  memoStats.miss++;
  const value = fn();
  if (m.size >= 500) m.delete(m.keys().next().value);
  m.set(key, { value, ver, exp: now + ttlMs });
  return value;
}
export const memoStats = { hit: 0, miss: 0 };
export const memoClear = (db) => memoStore.get(db)?.clear();

/** מגביל מקביליות: עד max עבודות במקביל, ועד queue ממתינות. מעבר לזה זורק שגיאה עם status 503. */
export function limitConcurrency(max = 2, queue = 8) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= max || !waiting.length) return;
    active++;
    const { fn, ok, no } = waiting.shift();
    Promise.resolve()
      .then(fn)
      .then(ok, no)
      .finally(() => {
        active--;
        next();
      });
  };
  const run = (fn) =>
    new Promise((ok, no) => {
      if (waiting.length >= queue) {
        const e = new Error("BUSY");
        e.status = 503;
        e.code = "BUSY";
        return no(e);
      }
      waiting.push({ fn, ok, no });
      next();
    });
  run.stats = () => ({ active, waiting: waiting.length, max, queue });
  return run;
}
export const heavyJobs = limitConcurrency(Number(process.env.HEAVY_CONCURRENCY || 2), Number(process.env.HEAVY_QUEUE || 40)); // שלב 99: תור של 40 (בנייה של Word לוקחת כ-30ms), כדי שפיצוץ בקשות קר לא יידחה

/** שער לחיבורי SSE: עד max חיבורים פתוחים לכל משתמש (או כתובת), ושחרור כשהחיבור נסגר */
export function sseGate(max = 4) {
  const open = new Map();
  return {
    acquire(key) {
      const n = open.get(key) ?? 0;
      if (n >= max) return null;
      open.set(key, n + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const m = (open.get(key) ?? 1) - 1;
        if (m <= 0) open.delete(key);
        else open.set(key, m);
      };
    },
    count: (key) => open.get(key) ?? 0,
    total: () => [...open.values()].reduce((a, b) => a + b, 0),
  };
}
export const sse = sseGate(Number(process.env.SSE_PER_USER || 4));

/* ───────────── ניקוי רקע ותחזוקה בשעות שקטות ───────────── */
const has = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
/** מוחק נתוני ניטור ישנים. לא נוגע בתוכן של משתמשים. מחזיר כמה שורות נמחקו מכל טבלה. */
export function cleanupLogs(db, now = Date.now()) {
  const iso = (days) => new Date(now - days * 86_400_000).toISOString();
  const out = {};
  const run = (name, sql, ...a) => {
    if (!has(db, name)) return;
    out[name] = (out[name] ?? 0) + db.prepare(sql).run(...a).changes;
  };
  run("web_vitals", "DELETE FROM web_vitals WHERE at < ?", iso(30));
  run("client_errors", "DELETE FROM client_errors WHERE created_at < ?", iso(60));
  run("client_errors", "DELETE FROM client_errors WHERE id NOT IN (SELECT id FROM client_errors ORDER BY id DESC LIMIT 4000)");
  run("audit_log", "DELETE FROM audit_log WHERE at < ?", iso(400));
  run("s85_idem", "DELETE FROM s85_idem WHERE created_at < ?", now - 3 * 86_400_000);
  return out;
}

/** שעה בישראל (0–23), בלי תלות באזור הזמן של השרת */
export const israelHour = (now = Date.now()) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Jerusalem" }).format(now));

/** כיווץ המסד בשעות שקטות (03:00–05:00 בישראל), פעם ביום לכל היותר.
 *  בפעם הראשונה (אם יש מספיק מקום פנוי) עוברים ל-auto_vacuum=INCREMENTAL עם VACUUM אחד; אחר כך רק incremental_vacuum במנות קטנות, שלא חוסם. */
export function quietVacuum(db, now = Date.now(), state = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  const h = israelHour(now);
  if (h < 3 || h >= 5 || state.lastDay === day) return { ran: false, reason: "not-quiet" };
  state.lastDay = day;
  const pages = db.prepare("PRAGMA page_count").get().page_count;
  const free = db.prepare("PRAGMA freelist_count").get().freelist_count;
  const pageSize = db.prepare("PRAGMA page_size").get().page_size;
  const mode = db.prepare("PRAGMA auto_vacuum").get().auto_vacuum; // 0 none, 1 full, 2 incremental
  if (mode === 2) {
    if (free) db.exec("PRAGMA incremental_vacuum(2000)");
    return { ran: !!free, mode: "incremental", freed: Math.min(free, 2000) };
  }
  if (free * pageSize > 1_000_000 && free / Math.max(1, pages) > 0.2) {
    db.exec("PRAGMA auto_vacuum = INCREMENTAL");
    db.exec("VACUUM");
    return { ran: true, mode: "convert", freed: free };
  }
  return { ran: false, reason: "small", free, pages };
}

/* ───────────── מדידה חיה לכל נתיב (לאדמין) ───────────── */
export function createRouteStats(size = 200) {
  const byRoute = new Map();
  const oversize = new Map();
  return {
    record(route, ms, bytes) {
      let r = byRoute.get(route);
      if (!r) byRoute.set(route, (r = { route, n: 0, ring: [], maxBytes: 0 }));
      r.n++;
      r.ring.push(ms);
      if (r.ring.length > size) r.ring.shift();
      if (bytes > r.maxBytes) r.maxBytes = bytes;
    },
    oversize(route, bytes) {
      oversize.set(route, Math.max(bytes, oversize.get(route) ?? 0));
    },
    snapshot(limit = 15) {
      const q = (a, p) => {
        const s = [...a].sort((x, y) => x - y);
        return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : 0;
      };
      const rows = [...byRoute.values()].map((r) => ({ route: r.route, n: r.n, p50: q(r.ring, 0.5), p95: q(r.ring, 0.95), maxKB: +(r.maxBytes / 1024).toFixed(1) }));
      return { slowest: rows.sort((a, b) => b.p95 - a.p95).slice(0, limit), routes: rows.length, oversize: [...oversize].map(([route, bytes]) => ({ route, kb: Math.round(bytes / 1024) })) };
    },
  };
}
/** תקציב גודל תשובה: חריגה נרשמת (לא נחסמת), כדי לא לשבור ייצוא */
export const RESPONSE_BUDGET = 1_000_000;
