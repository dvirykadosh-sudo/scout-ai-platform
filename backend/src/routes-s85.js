// שלב 85: נייד, PWA ועבודה בלי קליטה (צד השרת).
//  • idempotencyMiddleware: שינוי שנשלח מתור הלא מקוון עם Idempotency-Key מבוצע פעם אחת בלבד. שליחה חוזרת (למשל כשהקליטה
//    חזרה באמצע) מקבלת את אותה תשובה בלי לבצע שוב. רק למשתמש מחובר, 24 שעות.
//  • Push: מנוי בהסכמה בלבד, תזכורת לפני פעולה ביומן. נשלח Push בלי תוכן (חתום ב-VAPID); ה-service worker שואל את השרת מה להציג,
//    לפי כתובת המנוי (סוד שרק הדפדפן מכיר). בלי מפתחות VAPID ב-Environment, השרת יוצר זוג ושומר אותו בהגדרות.
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { getSet, putSet } from "./ops.js";
import * as S from "./s85-core.js";

/** נרשם מוקדם ב-app.js, לפני כל הנתיבים */
export function idempotencyMiddleware({ db, fail, optionalAuth }) {
  const inflight = new Set();
  return (req, res, next) => {
    const key = req.get("idempotency-key");
    if (!key || !S.IDEM_METHODS.has(req.method) || !req.path.startsWith("/api/")) return next();
    if (!S.IDEM_RE.test(key)) return res.status(400).json(fail("BAD_IDEMPOTENCY_KEY", "מפתח כפילות לא תקין"));
    const u = optionalAuth(req);
    if (!u) return next(); // אורח: בלי שמירה (אין למי לשייך)
    const owner = `u${u.id}`;
    const scope = `${req.method} ${req.path}`.slice(0, 200);
    const hit = db.prepare("SELECT scope, status, body FROM s85_idem WHERE owner = ? AND key = ? AND created_at > ?").get(owner, key, Date.now() - S.IDEM_TTL_MS);
    if (hit) {
      if (hit.scope !== scope) return res.status(422).json(fail("IDEMPOTENCY_MISMATCH", "המפתח כבר שימש לבקשה אחרת"));
      res.set("Idempotent-Replay", "true");
      return res.status(hit.status).type("application/json").send(hit.body);
    }
    const lock = `${owner}:${key}`;
    if (inflight.has(lock)) return res.status(409).json(fail("IN_PROGRESS", "הבקשה כבר בטיפול"));
    inflight.add(lock);
    res.on("finish", () => inflight.delete(lock));
    res.on("close", () => inflight.delete(lock));
    const json = res.json.bind(res);
    res.json = (body) => {
      // שומרים רק תשובות סופיות (הצלחה או שגיאת קלט). תקלת שרת (5xx) או 429 לא נשמרות, כדי שניסיון חוזר יבוצע באמת
      if (res.statusCode < 500 && res.statusCode !== 429 && res.statusCode !== 409) {
        try {
          db.prepare("INSERT OR IGNORE INTO s85_idem (owner, key, scope, status, body, created_at) VALUES (?,?,?,?,?,?)").run(owner, key, scope, res.statusCode, JSON.stringify(body ?? null), Date.now());
        } catch {
          /* שמירה היא בונוס */
        }
      }
      return json(body);
    };
    next();
  };
}

export function registerS85Routes(app, { db, limiter, fail, requireUser, requireAdmin, fetchImpl = (...a) => globalThis.fetch(...a), timers = true }) {
  const lim = limiter(60_000, 30);
  const keys = () => {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      try {
        const pub = Buffer.from(process.env.VAPID_PUBLIC_KEY, "base64url");
        return { publicKey: process.env.VAPID_PUBLIC_KEY, privateJwk: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33, 65).toString("base64url"), d: process.env.VAPID_PRIVATE_KEY } };
      } catch {
        /* מפתח לא תקין ב-Environment: נופלים למפתח השמור */
      }
    }
    let k = null;
    try {
      k = JSON.parse(getSet(db, "s85.vapid", "null"));
    } catch {
      k = null;
    }
    if (!k?.publicKey) {
      k = S.generateVapid();
      putSet(db, "s85.vapid", JSON.stringify(k));
    }
    return k;
  };
  const pushOn = () => getSet(db, "s85.pushOff", "0") !== "1";
  const subject = () => process.env.VAPID_SUBJECT || "mailto:admin@maoz.local";

  /** שולח Push בלי תוכן למנוי. 404/410 = המנוי בוטל בדפדפן, ולכן נמחק. */
  async function send(sub, msg) {
    db.prepare("UPDATE s85_push SET last_msg = ? WHERE id = ?").run(JSON.stringify({ ...msg, at: nowIso() }), sub.id);
    try {
      const r = await (app.locals.s85Fetch ?? fetchImpl)(sub.endpoint, { method: "POST", headers: { TTL: "3600", Urgency: "normal", Authorization: S.vapidHeader(sub.endpoint, keys(), subject()), "Content-Length": "0" }, redirect: "manual", signal: AbortSignal.timeout(10_000) });
      if (r.status === 404 || r.status === 410) {
        db.prepare("DELETE FROM s85_push WHERE id = ?").run(sub.id);
        return "gone";
      }
      if (r.status >= 200 && r.status < 300) {
        db.prepare("UPDATE s85_push SET last_ok_at = ?, fails = 0 WHERE id = ?").run(nowIso(), sub.id);
        return "ok";
      }
      db.prepare("UPDATE s85_push SET fails = fails + 1 WHERE id = ?").run(sub.id);
      return "fail";
    } catch {
      db.prepare("UPDATE s85_push SET fails = fails + 1 WHERE id = ?").run(sub.id);
      return "fail";
    }
  }

  /** תזכורות שהגיע זמנן: לכל מדריך עם מנוי, שיבוצים שמתחילים בקרוב. נקרא כל 5 דקות. */
  async function runPush(nowMs = Date.now()) {
    if (!pushOn()) return 0;
    const users = db.prepare("SELECT user_id, MAX(hours_before) AS h FROM s85_push GROUP BY user_id").all();
    let sent = 0;
    const today = new Date(nowMs).toISOString().slice(0, 10);
    for (const u of users) {
      const rows = db
        .prepare(
          `SELECT s.id, s.date, s.time, s.group_label, COALESCE(a.title, s.title) AS title FROM schedule s LEFT JOIN activities a ON a.id = s.activity_id
            WHERE s.time IS NOT NULL AND s.time <> '' AND s.date >= date(?, '-1 day') AND s.date <= date(?, '+1 day')
              AND (s.user_id = ? OR s.id IN (SELECT schedule_id FROM schedule_guides WHERE user_id = ? AND status <> 'no')) LIMIT 40`,
        )
        .all(today, today, u.user_id, u.user_id);
      const already = new Set(db.prepare("SELECT schedule_id FROM s85_push_sent WHERE user_id = ?").all(u.user_id).map((r) => r.schedule_id));
      for (const r of S.dueReminders(rows, { nowMs, hoursBefore: u.h, sent: already })) {
        db.prepare("INSERT OR IGNORE INTO s85_push_sent (user_id, schedule_id, sent_at) VALUES (?,?,?)").run(u.user_id, r.id, nowIso());
        const msg = { title: "תזכורת לפעולה", body: `בעוד ${r.minutes >= 60 ? `כ-${Math.round(r.minutes / 60)} שעות` : `${r.minutes} דקות`}: ${r.title || "פעולה"}${r.group_label ? ` (${r.group_label})` : ""}`, url: "/calendar" };
        for (const sub of db.prepare("SELECT * FROM s85_push WHERE user_id = ?").all(u.user_id)) if ((await send(sub, msg)) === "ok") sent++;
      }
    }
    db.prepare("DELETE FROM s85_push_sent WHERE sent_at < ?").run(new Date(nowMs - 14 * 86_400_000).toISOString());
    db.prepare("DELETE FROM s85_idem WHERE created_at < ?").run(nowMs - S.IDEM_TTL_MS);
    return sent;
  }
  app.locals.s85RunPush = runPush;
  if (timers) {
    const t = setInterval(() => void runPush().catch(() => {}), 5 * 60_000);
    t.unref();
  }

  // ───────────── Push ─────────────
  app.get("/api/s85/push/key", lim, (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ enabled: pushOn(), publicKey: pushOn() ? keys().publicKey : null });
  });
  const subZ = z.object({ endpoint: z.string().max(700), hoursBefore: z.number().int().min(1).max(24).default(2) }).strict();
  app.post("/api/s85/push/subscribe", requireUser(), lim, (req, res) => {
    if (!pushOn()) return res.status(503).json(fail("PUSH_OFF", "התראות כבויות באתר כרגע"));
    const v = subZ.parse(req.body ?? {});
    if (!S.validPushEndpoint(v.endpoint)) return res.status(400).json(fail("BAD_ENDPOINT", "כתובת התראות לא מוכרת"));
    if (db.prepare("SELECT COUNT(*) AS c FROM s85_push WHERE user_id = ?").get(req.user.id).c >= 5 && !db.prepare("SELECT 1 FROM s85_push WHERE endpoint = ?").get(v.endpoint)) return res.status(409).json(fail("TOO_MANY", "עד 5 מכשירים עם התראות"));
    // שלב 98 (ממצא 98-2): כתובת שכבר רשומה על משתמש אחר לא עוברת אליכם
    const owner = db.prepare("SELECT user_id FROM s85_push WHERE endpoint = ?").get(v.endpoint);
    if (owner && owner.user_id !== req.user.id) return res.status(409).json(fail("TAKEN", "המכשיר הזה כבר רשום על חשבון אחר"));
    db.prepare("INSERT INTO s85_push (user_id, endpoint, hours_before, created_at) VALUES (?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, hours_before = excluded.hours_before").run(req.user.id, v.endpoint, v.hoursBefore, nowIso());
    audit(db, req.user.username, "s85.push.subscribe", {});
    res.status(201).json({ ok: true });
  });
  app.delete("/api/s85/push/subscribe", requireUser(), lim, (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().max(700) }).strict().parse(req.body ?? {});
    db.prepare("DELETE FROM s85_push WHERE endpoint = ? AND user_id = ?").run(endpoint, req.user.id);
    res.json({ ok: true });
  });
  app.get("/api/s85/push/me", requireUser(), lim, (req, res) => {
    const rows = db.prepare("SELECT hours_before, last_ok_at FROM s85_push WHERE user_id = ?").all(req.user.id);
    res.json({ devices: rows.length, hoursBefore: rows[0]?.hours_before ?? 2, lastOk: rows.map((r) => r.last_ok_at).filter(Boolean).sort().at(-1) ?? null });
  });
  app.post("/api/s85/push/test", requireUser(), limiter(10 * 60_000, 5), async (req, res) => {
    const subs = db.prepare("SELECT * FROM s85_push WHERE user_id = ?").all(req.user.id);
    if (!subs.length) return res.status(404).json(fail("NO_SUB", "המכשיר הזה עוד לא נרשם להתראות"));
    const out = [];
    for (const s of subs) out.push(await send(s, { title: "בדיקת התראה", body: "ככה תיראה תזכורת לפעולה.", url: "/calendar" }));
    res.json({ sent: out.filter((x) => x === "ok").length, of: subs.length });
  });
  /** ה-service worker שואל מה להציג. מזוהה בכתובת המנוי (סוד של הדפדפן), בלי אסימון. רק ההודעה האחרונה, עד שעה. */
  app.post("/api/s85/push/latest", limiter(60_000, 30), (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().max(700) }).strict().parse(req.body ?? {});
    res.set("Cache-Control", "no-store");
    const row = db.prepare("SELECT last_msg FROM s85_push WHERE endpoint = ?").get(endpoint);
    let msg = null;
    try {
      msg = row?.last_msg ? JSON.parse(row.last_msg) : null;
    } catch {
      msg = null;
    }
    if (!msg || Date.now() - Date.parse(msg.at) > 3_600_000) return res.json({ title: "מחולל הפעולות", body: "יש עדכון ביומן שלך.", url: "/calendar" });
    res.json({ title: msg.title, body: msg.body, url: msg.url });
  });
  app.put("/api/admin/s85/settings", requireAdmin(), lim, (req, res) => {
    const { pushOff } = z.object({ pushOff: z.boolean() }).strict().parse(req.body ?? {});
    putSet(db, "s85.pushOff", pushOff ? "1" : "0");
    audit(db, req.user.username, "s85.settings", { pushOff });
    res.json({ ok: true });
  });
  app.get("/api/admin/s85/status", requireAdmin(), lim, (_req, res) => {
    res.json({ pushOn: pushOn(), subscriptions: db.prepare("SELECT COUNT(*) AS c FROM s85_push").get().c, users: db.prepare("SELECT COUNT(DISTINCT user_id) AS c FROM s85_push").get().c, vapidFromEnv: !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY), idempotencyRows: db.prepare("SELECT COUNT(*) AS c FROM s85_idem").get().c, budget: S.HOME_BUDGET });
  });
}
