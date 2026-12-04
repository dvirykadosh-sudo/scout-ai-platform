// שלב 146: נתוני מדידה מוגדלים, משותפים לכלי המדידה (bench.mjs, profile146.mjs) ולבדיקות. נפרד מ-bench.mjs כדי שאפשר לייבא בלי להריץ מדידה.
export function grow(db, scale = 1) {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const cols = db.prepare("PRAGMA table_info(activities)").all().map((c) => c.name).filter((c) => c !== "id");
  const sel = cols.map((c) => (c === "title" ? "title || ' #' || ?" : c)).join(", ");
  const copy = db.prepare(`INSERT INTO activities (${cols.join(", ")}) SELECT ${sel} FROM activities WHERE id = ?`);
  const base = db.prepare("SELECT id FROM activities ORDER BY id").all().map((r) => r.id);
  db.exec("BEGIN");
  for (let i = 0; base.length && i < 1500 * scale; i++) copy.run(String(i), base[i % base.length]);
  const pw = "x";
  const addU = db.prepare("INSERT INTO users (username, password_hash, role, must_change_pw, created_at, display_name) VALUES (?, ?, 'INSTRUCTOR', 0, ?, ?)");
  for (let i = 0; i < 300 * scale; i++) addU.run(`bench${i}`, pw, iso(now - i * 3600_000), `מדריך ${i}`);
  const aIds = db.prepare("SELECT id FROM activities").all().map((r) => r.id);
  const uIds = db.prepare("SELECT id FROM users").all().map((r) => r.id);
  const rate = db.prepare("INSERT INTO ratings (activity_id, stars, comment, author, created_at) VALUES (?, ?, ?, ?, ?)");
  for (let i = 0; i < 6000 * scale; i++) rate.run(aIds[(i * 7) % aIds.length], 1 + (i % 5), i % 3 ? null : "היה טוב", `מדריך ${i % 300}`, iso(now - i * 60_000));
  const run = db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, created_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 4000 * scale; i++) run.run(aIds[(i * 13) % aIds.length], uIds[i % uIds.length], iso(now - i * 3 * 3600_000).slice(0, 10), iso(now - i * 3600_000));
  const acc = db.prepare("INSERT INTO access_log (at, kind, user_id, username, ip_hash, device) VALUES (?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < 50000 * scale; i++) acc.run(iso(now - i * 50_000), i % 9 ? "login" : "fail", uIds[i % uIds.length], `bench${i % 300}`, "h" + (i % 800), i % 2 ? "mobile" : "desktop");
  const aud = db.prepare("INSERT INTO audit_log (at, actor, action, details) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 20000 * scale; i++) aud.run(iso(now - i * 120_000), `bench${i % 300}`, ["activity.create", "user.login", "write.save", "rating.add"][i % 4], "{}");
  db.exec("COMMIT");
  db.exec("ANALYZE");
}
