// שלב 88: מדידת שאילתות. עוטף את db.prepare כך שכל הרצה של הצהרה נמדדת (זמן וכמות), לפי טקסט ה-SQL.
// פעיל רק כשמבקשים (סקריפט המדידה, או PERF_SQL=1), כדי לא להוסיף עלות בייצור.
// גם מונה שאילתות לכל בקשה: כך מוצאים N+1 (רשימה שמריצה שאילתה לכל שורה).
export function instrumentDb(db) {
  if (db.__perf) return db.__perf;
  const stats = new Map();
  let reqCount = 0;
  const orig = db.prepare.bind(db);
  db.prepare = (sql) => {
    const st = orig(sql);
    if (st.__perf88) return st; // הצהרה מהמטמון שכבר נעטפה
    st.__perf88 = true;
    const key = sql.replace(/\s+/g, " ").trim().slice(0, 300);
    const wrap = (fn) =>
      function (...a) {
        const t = performance.now();
        try {
          return fn.apply(st, a);
        } finally {
          const ms = performance.now() - t;
          reqCount++;
          const s = stats.get(key) ?? { sql: key, n: 0, ms: 0, max: 0 };
          s.n++;
          s.ms += ms;
          if (ms > s.max) s.max = ms;
          stats.set(key, s);
        }
      };
    for (const m of ["get", "all", "run"]) st[m] = wrap(st[m]);
    return st;
  };
  db.__perf = {
    stats,
    reset: () => {
      stats.clear();
      reqCount = 0;
    },
    count: () => reqCount,
    top: (k = 10, by = "ms") => [...stats.values()].sort((a, b) => b[by] - a[by]).slice(0, k),
  };
  return db.__perf;
}
