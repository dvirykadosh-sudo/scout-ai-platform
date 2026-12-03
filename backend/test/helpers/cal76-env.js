// סביבת בדיקה משותפת לבדיקות ה-API של שלב 76: שרת עם מסד בזיכרון, משתמשים ועזרי קריאה.
export async function startEnv() {
  process.env.NODE_ENV = "test";
  process.env.DB_PATH = ":memory:";
  process.env.SIGNUP_CODE = "shevet-code";
  process.env.BACKUP_DIR = (await import("node:os")).tmpdir() + "/scout-m76-backups-" + process.pid;
  const { createApp } = await import("../../src/app.js");
  const { openDb } = await import("../../src/db.js");
  const { seedIfEmpty } = await import("../../src/seed.js");
  const { ensureAdmin } = await import("../../src/auth.js");
  const { createMailer } = await import("../../src/email.js");
  const db = openDb(":memory:");
  seedIfEmpty(db);
  ensureAdmin(db);
  const server = createApp({ db, mailer: createMailer(db, { host: "", adminEmail: "" }), serveStatic: false }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, path, tok, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const raw = await r.text();
    let json = null;
    try {
      json = JSON.parse(raw);
    } catch {
      /* לא JSON */
    }
    return { status: r.status, body: json, raw, headers: r.headers };
  };
  const reg = async (name) => {
    const username = name + Math.random().toString(36).slice(2, 7);
    const r = await call("POST", "/api/auth/register", null, { username, password: "Str0ng!Passw0rd", displayName: "מדריך " + name, acceptTerms: true, signupCode: "shevet-code" });
    return { token: r.body.token, id: db.prepare("SELECT id FROM users WHERE username = ?").get(username).id, name: "מדריך " + name, username };
  };
  const adminTok = (await call("POST", "/api/auth/login", null, { username: "admin", password: "admin123" })).body.token;
  return { db, base, call, reg, adminTok, close: () => server.close() };
}
