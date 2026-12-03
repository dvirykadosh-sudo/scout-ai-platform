// שלב 91: נתיבים ומידלוור של אבטחת חשבונות ב'. ראו sec91.js.
import { z } from "zod";
import { audit, nowIso } from "./db.js";
import { signToken, verifyPassword } from "./auth.js";
import { securityAlert } from "./security.js";
import { getSet, putSet } from "./ops.js";
import { COOKIE, SEC91_SCHEMA, clearAuthCookies, flags, hasReauth, isSensitive, issueRefresh, markReauth, parseCookies, rotateRefresh, safeEq, setAuthCookies } from "./sec91.js";
import jwt from "jsonwebtoken";
import { config } from "./config.js";

/** הגדרות האבטחה של שלב 91 (נשמרות בהגדרות האתר) */
export const sec91Settings = (db) => {
  let saved = {};
  try {
    saved = JSON.parse(getSet(db, "sec91", "{}") || "{}");
  } catch {
    /* הגדרה פגומה: ברירות מחדל */
  }
  return { adminTwoFactor: false, reauthSensitive: false, shareMaxDays: 90, ...saved };
};

/**
 * מידלוור שרץ לפני כל הנתיבים:
 *  1. במצב עוגייה: כל תשובה עם אסימון התחברות (כניסה, הרשמה, הארכה) הופכת לעוגיות, והאסימון לא חוזר בגוף התשובה.
 *  2. במצב עוגייה: בקשת כתיבה שמזוהה בעוגייה (ולא בכותרת Authorization) חייבת X-CSRF-Token תואם.
 *  3. חובת 2FA לאדמינים ואישור מחדש לפעולות רגישות (כשההגדרות פעילות).
 */
export function sec91Middleware({ db, fail }) {
  db.exec(SEC91_SCHEMA);
  return (req, res, next) => {
    if (!req.path.startsWith("/api/")) return next();
    const cookieMode = flags.cookieAuth();
    if (cookieMode) {
      const jar = parseCookies(req.headers.cookie);
      req.cookies91 = jar;
      const bearer = String(req.headers.authorization ?? "");
      const viaCookie = !!jar[COOKIE.session] && (!bearer || bearer === "Bearer cookie");
      if (viaCookie) {
        // האסימון מהעוגייה מוזרק לכותרת, כך שכל בדיקות ההרשאה הקיימות עובדות בלי שינוי
        req.headers.authorization = `Bearer ${jar[COOKIE.session]}`;
        req.viaCookie = true;
        if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !safeEq(req.headers["x-csrf-token"], jar[COOKIE.csrf])) {
          return res.status(403).json(fail("CSRF", "הבקשה נחסמה (חסר אסימון CSRF). רעננו את העמוד ונסו שוב"));
        }
      } else if (bearer === "Bearer cookie") delete req.headers.authorization;
      // תשובות עם אסימון התחברות: עוגייה במקום גוף
      const json = res.json.bind(res);
      res.json = (body) => {
        if (body && typeof body.token === "string" && body.token.split(".").length === 3 && /^\/api\/(auth|a86|me\/2fa)/.test(req.path) && res.statusCode < 300) {
          try {
            const p = jwt.verify(body.token, config.jwtSecret);
            if (p.sub && !p.purpose) {
              const short = signToken({ id: p.sub, username: p.username, role: p.role, must_change_pw: p.mustChangePw ? 1 : 0 }, p.sid, `${15}m`);
              const refresh = p.sid ? issueRefresh(db, p.sid, p.sub) : null;
              setAuthCookies(req, res, { access: short, refresh });
              return json({ ...body, token: "cookie", cookieAuth: true });
            }
          } catch {
            /* לא אסימון שלנו: מחזירים כמו שהוא */
          }
        }
        return json(body);
      };
    }
    next();
  };
}

/** שומרי הרשאה שרצים אחרי זיהוי המשתמש (מוזרקים ל-requireAdmin דרך app.locals) */
export function adminGuards(db) {
  return (req, res) => {
    const s = sec91Settings(db);
    const path = req.originalUrl.split("?")[0];
    if (s.adminTwoFactor && !/^\/api\/(me\/2fa|auth|me\/security|me$)/.test(path)) {
      const u = db.prepare("SELECT totp_enabled, email_otp_enabled FROM users WHERE id = ?").get(req.user.id);
      if (u && !u.totp_enabled && !u.email_otp_enabled) return { status: 403, code: "TWO_FACTOR_REQUIRED", message: "אדמינים חייבים אימות דו-שלבי. הפעילו אותו באזור האישי, אבטחה" };
    }
    if (s.reauthSensitive && isSensitive(req.method, path) && !hasReauth(req.user.sid ?? `u${req.user.id}`)) {
      return { status: 403, code: "REAUTH_REQUIRED", message: "פעולה רגישה: הקלידו שוב את הסיסמה כדי להמשיך" };
    }
    return null;
  };
}

export function registerSec91Routes(app, { db, limiter, fail, requireUser, requireAdmin, mailer }) {
  app.locals.adminGuard91 = adminGuards(db);
  const lim = limiter(15 * 60_000, 30);

  // חידוש אסימון (מצב עוגייה): מחליף את אסימון החידוש. שימוש חוזר בישן מבטל את החיבור כולו
  app.post("/api/auth/refresh", lim, (req, res) => {
    if (!flags.cookieAuth()) return res.status(404).json(fail("NOT_FOUND", "לא זמין"));
    const jar = req.cookies91 ?? parseCookies(req.headers.cookie);
    const tok = jar[COOKIE.refresh];
    if (!tok) return res.status(401).json(fail("UNAUTHORIZED", "נדרשת התחברות"));
    const r = rotateRefresh(db, tok);
    if (!r.ok) {
      clearAuthCookies(req, res);
      if (r.reuse) {
        const u = db.prepare("SELECT username FROM users WHERE id = ?").get(r.userId);
        audit(db, u?.username ?? "?", "auth.refresh.reuse", { sid: r.sid });
        try {
          securityAlert(db, mailer, `שימוש חוזר באסימון חידוש של ${u?.username ?? "?"}. החיבור בוטל כולו (ייתכן שהאסימון נגנב).`);
        } catch {
          /* לא קריטי */
        }
      }
      return res.status(401).json(fail("UNAUTHORIZED", "ההתחברות פגה. התחברו שוב"));
    }
    const u = db.prepare("SELECT * FROM users WHERE id = ?").get(r.userId);
    if (!u || u.disabled) return res.status(401).json(fail("UNAUTHORIZED", "נדרשת התחברות"));
    setAuthCookies(req, res, { access: signToken(u, r.sid, `${15}m`), refresh: r.refresh });
    res.set("Cache-Control", "no-store").json({ ok: true });
  });

  // אישור מחדש בסיסמה (לפעולות ניהול רגישות)
  app.post("/api/auth/reauth", requireUser(), limiter(15 * 60_000, 10), async (req, res) => {
    const v = z.object({ password: z.string().min(1).max(200) }).strict().parse(req.body ?? {});
    const u = db.prepare("SELECT password_hash, username FROM users WHERE id = ?").get(req.user.id);
    if (!u || !(await verifyPassword(v.password, u.password_hash))) {
      audit(db, req.user.username, "auth.reauth.fail", {});
      return res.status(401).json(fail("BAD_PASSWORD", "הסיסמה שגויה"));
    }
    markReauth(req.user.sid ?? `u${req.user.id}`);
    audit(db, req.user.username, "auth.reauth", {});
    res.json({ ok: true, minutes: 10 });
  });

  // יציאה במצב עוגייה: גם מוחקים את העוגיות
  app.post("/api/auth/logout-cookies", (req, res) => {
    clearAuthCookies(req, res);
    res.json({ ok: true });
  });

  app.get("/api/admin/sec91", requireAdmin(), (req, res) => {
    res.set("Cache-Control", "no-store").json({ settings: sec91Settings(db), flags: { cookieAuth: flags.cookieAuth(), cspNonce: flags.cspNonce() } });
  });
  app.put("/api/admin/sec91", requireAdmin(), limiter(15 * 60_000, 20), (req, res) => {
    const v = z.object({ adminTwoFactor: z.boolean().optional(), reauthSensitive: z.boolean().optional(), shareMaxDays: z.number().int().min(1).max(365).optional() }).strict().parse(req.body ?? {});
    const next = { ...sec91Settings(db), ...v };
    putSet(db, "sec91", JSON.stringify(next));
    audit(db, req.user.username, "sec91.settings", v);
    res.json({ settings: next });
  });
  // מצב הדגלים לדפדפן (לא סודי): האם לשלוח X-CSRF-Token ולנסות חידוש
  app.get("/api/auth/mode", (req, res) => res.set("Cache-Control", "no-store").json({ cookieAuth: flags.cookieAuth() }));

  void nowIso;
}
