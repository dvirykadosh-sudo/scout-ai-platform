import crypto from "node:crypto";
import { registerTeam97Routes } from "./routes-team97.js";
import { registerLearn96Routes } from "./routes-learn96.js";
import { buildId, jsonLogMiddleware } from "./ops93.js";
import { registerOps93Routes } from "./routes-ops93.js";
import { p92Middleware, registerP92Routes } from "./routes-p92.js";
import { stripImage } from "./p92.js";
import { registerSec91Routes, sec91Middleware } from "./routes-sec91.js";
import { perfMiddleware, registerP88Routes } from "./routes-p88.js";
import { registerX90Routes } from "./routes-x90.js";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import helmet from "helmet";
import { ZodError } from "zod";
import { aiConfigured } from "./ai-router.js";
import { apportion, buildExternalPrompt, generateActivity, normalizeDraft, parseExternal } from "./ai.js";
import { analyzeSample, extractText } from "./style.js";
import { getActivity, insertActivity, rowToActivity, searchActivities, snapshotOf, updateActivity, publishedActivities } from "./activities.js";
import { findLibraryReference } from "./library-ref.js";
import { withExemplars } from "./library-exemplars.js";
import { buildPlan } from "./plan.js";
import { newActivityStatus, registerExtraRoutes } from "./routes-extra.js";
import { generateKinded } from "./kinds.js";
import { researchTopic } from "./research.js";
import { registerContentRoutes } from "./routes-content.js";
import { registerOrganizerRoutes } from "./routes-organizer.js";
import { registerCareRoutes } from "./routes-care.js";
import { registerCommunityRoutes } from "./routes-community.js";
import { registerAssistRoutes } from "./routes-assist.js";
import { registerAccountRoutes } from "./routes-accounts.js";
import { registerSecurityRoutes } from "./routes-security.js";
import { registerWriteRoutes } from "./routes-write.js";
import { registerWriteSuggestRoutes } from "./routes-write-suggest.js";
import { findLogo, registerWriteExportRoutes } from "./routes-write-export.js";
import { registerWriteFinalRoutes } from "./routes-write-final.js";
import { registerWriteV36Routes } from "./routes-write-v36.js";
import { registerOpsRoutes } from "./routes-ops.js";
import { registerWriteV39Routes } from "./routes-write-v39.js";
import { registerWriteV47Routes } from "./routes-write-v47.js";
import { registerWriteV50Routes } from "./routes-write-v50.js";
import { registerWriteV51Routes } from "./routes-write-v51.js";
import { registerWriteV53Routes } from "./routes-write-v53.js";
import { registerV54Routes } from "./routes-v54.js";
import { registerWaRoutes } from "./wa/index.js";
import { registerV57Routes } from "./routes-v57.js";
import { registerV69Routes } from "./routes-v69.js";
import { registerLive70Routes } from "./routes-live70.js";
import { registerWrite75Routes } from "./write75.js";
import { registerCal76Routes } from "./routes-cal76.js";
import { registerField78Routes } from "./routes-field78.js";
import { registerQuiz80Routes } from "./routes-qz80.js";
import { registerInsights81Routes } from "./routes-ins81.js";
import { reqContext } from "./t82-quota.js";
import { registerT82Routes } from "./routes-t82.js";
import { recordFork, registerC83Routes } from "./routes-c83.js";
import { registerN84Routes } from "./routes-n84.js";
import { idempotencyMiddleware, registerS85Routes } from "./routes-s85.js";
import { registerCupboardRoutes } from "./routes-cb77.js";
import { registerCupboardRoutesB } from "./routes-cb77b.js";
import { registerCal76bRoutes } from "./routes-cal76b.js";
import { registerKitRoutes } from "./routes-kits.js";
import { registerMonthRoutes } from "./routes-month.js";
import { registerResourceRoutes } from "./routes-res71.js";
import { registerLab74Routes } from "./routes-lab74.js";
import { importReport } from "./lab74.js";
import { registerLuxRoutes } from "./routes-lux.js";
import { registerV56Routes } from "./routes-v56.js";
import { cleanDict } from "./human-voice.js";
import { persistHealthy, persistState } from "./persist.js";
import { guestDailyCap, takeDaily } from "./guest-limits.js";
import { recordServerError } from "./server-errors.js";
import { publicAuthor, scrubContact } from "./guest-guard.js";
import compression from "compression";
import { registerAccountV52Routes } from "./routes-accounts-v52.js";
import { pageCountMiddleware, registerPilotRoutes } from "./routes-pilot.js";
import { maintenanceGuard, maintenanceMessage } from "./ops.js";
import { registerWriteSearchRoutes, registerWriteCommunityRoutes, registerWriteMoreRoutes, registerWriteStatsRoutes } from "./routes-write-more.js";
import { ipHash, isBlocked, logAccess, pageFrom, purgeOld, readSettings } from "./security.js";
import { registerKindRoutes } from "./routes-kinds.js";
import { EMERGENCY_METHODS, buildEmergencyDraft, emergencyGuide, parseLooseDoc, pickIcebreakers, regenerateStage } from "./tools.js";
import { checkQuality } from "./quality.js";
import { optionalAuth, optionalUser, requireAdmin, requireUser } from "./auth.js";
import { BACKUP_NAME, backupDirFor, createBackup, listBackups } from "./backup.js";
import { styleSchema } from "./style.js";
import { config } from "./config.js";
import { audit, nowIso } from "./db.js";
import { dataVersion, memo } from "./perf88-core.js";
import { notifyAdmins } from "./notify.js";
import { buildBookletDocx, buildDocx, exportOpts } from "./docx.js";
import { setWatermarkSource } from "./watermark.js";
import { registerSystemRoutes, startedAt as bootedAt } from "./routes-system.js";
import { registerDrillRoutes } from "./routes-drill147.js";
import { activityEmailHtml } from "./email.js";
import { AGE_GROUPS, GRADES, GENDER_GROUPS, METHODS, ROLES, STAGE_LAYERS, STAGE_NAMES, MIDOT } from "./shared/constants.js";
import { emergencySchema, importParsedSchema, regenSchema, bookletSchema, duplicateSchema, generateSchema, importSchema, listQuerySchema, planSchema, qualitySchema, ratingSchema, runSchema, stagesSchema, updateSchema } from "./validate.js";
import { fieldRows, publicField } from "./field-evidence.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const fail = (code, message, fields) => ({ error: { code, message, ...(fields ? { fields } : {}) } });

// שלב 55: מפתח פנימי שבו שרת הדפים (Next.js, אותו תהליך) קורא ל-API בלי להיספר כמבקר ובלי להעמיס על מגבלת הקצב.
// ההכרה דורשת גם מפתח אקראי וגם חיבור מהמחשב עצמו, כך שמבחוץ אי אפשר לנצל את זה.
process.env.INTERNAL_SSR_KEY ||= crypto.randomBytes(16).toString("hex");
export const isInternal = (req) => {
  const k = req.headers["x-internal-ssr"];
  const a = req.socket?.remoteAddress || "";
  return typeof k === "string" && k === process.env.INTERNAL_SSR_KEY && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(a);
};

export function createApp({ db, mailer, serveStatic = true, dbFile = config.dbPath }) {
  const app = express();
  app.disable("x-powered-by");
  // שלב 64 (ממצא 37): רק שיטות HTTP שהאתר צריך. TRACE, CONNECT וכדומה נדחות לפני כל דבר אחר.
  const METHODS_OK = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
  app.use((req, res, next) => (METHODS_OK.has(req.method) ? next() : res.status(405).set("Allow", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS").type("text/plain; charset=utf-8").send("שיטת הבקשה אינה נתמכת")));
  // behind a hosting proxy (Render, Fly...) req.ip must be the visitor, not the proxy.
  // שלב 63: מספר הקפיצות ניתן להגדרה (TRUST_PROXY), ואפשר גם לקבוע כותרת שהפלטפורמה מציבה עם כתובת המבקר (CLIENT_IP_HEADER).
  // אימות מול האתר החי: אדמין ← מערכת ← "איזו כתובת השרת רואה אצלי" (או GET /api/admin/ip-check).
  if (config.isProd) app.set("trust proxy", config.trustProxy);
  if (config.clientIpHeader) {
    app.use((req, res, next) => {
      const v = String(req.headers[config.clientIpHeader] || "").split(",")[0].trim();
      if (v && net.isIP(v)) Object.defineProperty(req, "ip", { value: v, configurable: true, enumerable: true });
      next();
    });
  }
  // strict headers for the API; pages (Next.js) need inline scripts, so no CSP there
  const apiHelmet = helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } }, hsts: config.isProd ? { maxAge: 63072000, includeSubDomains: true } : false });
  // pages: Next.js needs inline scripts/styles, everything else is locked to this origin
  const pageHelmet = helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"], // שלב 64: הגופנים מתארחים באתר, ללא Google
        fontSrc: ["'self'", "data:"],
        imgSrc: ["'self'", "data:", "blob:"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProd ? [] : null,
      },
    },
    hsts: config.isProd ? { maxAge: 63072000, includeSubDomains: true } : false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  });
  app.use((req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(self), geolocation=(), payment=(), usb=()");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    next();
  });
  // שלב 54: מזהה בקשה (433/428), Server-Timing ודחיסת gzip לתשובות ה-API
  app.use((req, res, next) => {
    const rid = crypto.randomBytes(5).toString("hex");
    const t0 = process.hrtime.bigint();
    res.setHeader("X-Request-Id", rid);
    if (req.path.startsWith("/api")) res.setHeader("X-Robots-Tag", "noindex, nofollow");
    const head = res.writeHead;
    res.writeHead = function (...args) {
      if (!res.headersSent) res.setHeader("Server-Timing", `app;dur=${(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1)}`);
      return head.apply(this, args);
    };
    const json = res.json.bind(res);
    res.json = (body) => (res.statusCode >= 500 && body?.error && typeof body.error === "object" && !body.error.requestId ? json({ ...body, error: { ...body.error, requestId: rid } }) : json(body));
    next();
  });
  app.use(perfMiddleware(app)); // שלב 88: מדידה חיה לכל נתיב
  app.use("/api", compression({ threshold: 1024 }));
  // שלב 58: תשובות אישיות לא נשמרות במטמון (דפדפן, שרת ביניים).
  // שלב 88: תשובות ציבוריות ב-GET נבדקות מחדש בכל פעם (no-cache), ואז ETag חוסך את הגוף כשלא השתנה (304)
  app.use("/api", (req, res, next) => {
    if (req.headers.authorization || req.headers["x-maoz-ext"] || /^\/api\/(me|admin|auth|chat|wa)(\/|$)/.test(req.originalUrl.replace(/\?.*/, ""))) res.setHeader("Cache-Control", "private, no-store");
    else if (req.method === "GET") {
      // ברירת מחדל בלבד: נתיב שקבע מטמון משלו (למשל max-age=60 לאורחים) נשאר כמו שהוא
      const send = res.send.bind(res);
      res.send = (body) => {
        if (!res.getHeader("Cache-Control")) res.setHeader("Cache-Control", "no-cache");
        return send(body);
      };
    }
    next();
  });
  app.use((req, res, next) => (req.path.startsWith("/api") ? apiHelmet(req, res, next) : pageHelmet(req, res, next)));
  // CORS: only the configured site origin (same-origin calls need no CORS at all); no wildcard, no credentials
  // שלב 91: CORS לרשימת מקורות מפורשת (WEB_ORIGIN, ואפשר כמה מופרדים בפסיק ב-CORS_ORIGINS). בלי כוכבית ובלי credentials
  const corsList = [config.webOrigin, ...String(process.env.CORS_ORIGINS || "").split(",")].map((x) => x.trim()).filter((x) => /^https?:\/\/[^/\s]+$/.test(x));
  app.use(cors({ origin: (o, cb) => cb(null, !!o && corsList.includes(o) ? o : false), methods: ["GET", "POST", "PUT", "PATCH", "DELETE"], allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-CSRF-Token", "X-Page"], maxAge: 600 }));
  // שלב 58: גוף של עד 3MB נקרא רק אם נשלחה כותרת התחברות (האימות המלא נעשה בנתיב עצמו)
  app.use("/api/chat", (req, res, next) => {
    const h = req.headers.authorization || req.headers["x-maoz-ext"];
    if (typeof h === "string" && h.length > 10 && h.length < 800) return next();
    return res.status(401).json(fail("UNAUTHORIZED", "נדרשת התחברות"));
  });
  app.use("/api/chat", express.json({ limit: "3mb" }));
  // שלב 88: גבולות גוף בקשה לפי נתיב. כניסה, ניטור ו-Push קטנים מאוד; השאר עד 200KB
  for (const p of ["/api/auth", "/api/client-error", "/api/vitals", "/api/s85/push"]) app.use(p, express.json({ limit: "16kb" }));
  app.use(express.json({ limit: "200kb" }));
  app.use(sec91Middleware({ db, fail })); // שלב 91: עוגייה + CSRF (מאחורי COOKIE_AUTH)
  app.use(maintenanceGuard(db));
  app.use(pageCountMiddleware(db));
  // האימות מול מסד הנתונים (חיבורים מבוטלים, תפקידים) קורא את המסד דרך הבקשה
  app.use((req, res, next) => {
    req.db = db;
    // שלב 82: הקשר הבקשה (למכסות לפי תפקיד בנתב ה-AI ובשמירת פעולה)
    reqContext.run({ req }, next);
  });
  // חייב לבוא אחרי req.db: קריאת האסימון נשמרת בבקשה, ובלי המסד היא לא בודקת חיבורים מבוטלים
  app.use(p92Middleware({ db, optionalAuth })); // שלב 92: מצב פרטיות מוגבר
  app.use(jsonLogMiddleware()); // שלב 93: לוג JSON (LOG_JSON=1)
  // שלב 85: שינוי מתור הלא מקוון (עם Idempotency-Key) מבוצע פעם אחת, גם אם נשלח שוב
  app.use(idempotencyMiddleware({ db, fail, optionalAuth }));

  const limiter = (windowMs, limit) =>
    rateLimit({
      windowMs,
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => config.nodeEnv === "test",
      handler: (req, res) => res.status(429).json(fail("RATE_LIMIT", "יותר מדי בקשות. נסו שוב בעוד כמה דקות")),
    });

  // ── הגבלת קצב כללית לכל ה-API (בנוסף להגבלות הפרטניות): קריאות נדיבות, כתיבות מחמירות ──
  // שלב 70: מחוברים נספרים לפי משתמש (config.rate.read / write), אורחים לפי כתובת (readAnon / writeAnon), כך שמדריכים רבים על אותו NAT
  // לא חוסמים זה את זה. הערכים נקבעים ב-Environment: API_READ_LIMIT, API_READ_LIMIT_ANON, API_WRITE_LIMIT, API_WRITE_LIMIT_ANON.
  const whoKey = (req) => {
    const u = optionalAuth(req);
    return u ? `u${u.id}` : ipKeyGenerator(req.ip || "0.0.0.0");
  };
  const whoLimiter = (authed, anon) =>
    rateLimit({
      windowMs: 60_000,
      limit: (req) => (optionalAuth(req) ? authed : anon),
      keyGenerator: whoKey,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => config.nodeEnv === "test",
      handler: (req, res) => res.status(429).json(fail("RATE_LIMIT", "יותר מדי בקשות. נסו שוב בעוד כמה דקות")),
    });
  const apiReadLimit = whoLimiter(config.rate.read, config.rate.readAnon);
  const apiWriteLimit = whoLimiter(config.rate.write, config.rate.writeAnon);
  app.use("/api", (req, res, next) => {
    // שלב 80: כיתה שלמה יושבת על אותה כתובת רשת. נתיבי השחקנים (/qz80/play/) מוגבלים לפי חדר ושחקן בתוך הנתיב עצמו, ולא לפי כתובת.
    if (req.path.startsWith("/health") || req.path.startsWith("/qz80/play/") || req.path.startsWith("/qz80/img/") || isInternal(req)) return next();
    return (["GET", "HEAD", "OPTIONS"].includes(req.method) ? apiReadLimit : apiWriteLimit)(req, res, next);
  });

  // ── יצירת פעולות בלי התחברות (עותק, התאמה, "מהיר"...): מגבלה לכתובת ותקרה יומית כללית נגד הצפת המסד ──
  const anonCreateIp = limiter(60 * 60_000, 15);
  const ANON_CREATE = /^\/api\/activities\/(quick|generate|emergency|import|import-parsed|\d+\/(duplicate|similar|upgrade-peak|shorten|adapt|adapt-multi|for-group))\/?$/; // שלב 58: נוספו generate/emergency/import/import-parsed. שלב 74: adapt-multi ו-for-group יוצרים עותק לאורחים בדיוק כמו adapt
  app.use((req, res, next) => {
    if (req.method !== "POST" || !ANON_CREATE.test(req.path) || optionalAuth(req)) return next();
    // שלב 64: מכסה יומית לכל כתובת, כדי שמשתמש אחד לא ימלא את המכסה הכללית לכולם
    if ((config.nodeEnv !== "test" || process.env.DAILY_CAPS === "1") && !takeDaily("anon-create", req.ip || "", config.guestDailyPerIp)) return res.status(429).json(fail("DAILY_CAP", "הגעתם למכסה היומית של פעולות בלי התחברות. התחברו כמדריכים כדי להמשיך"));
    if (config.nodeEnv !== "test") {
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const n = db.prepare("SELECT COUNT(*) AS c FROM activities WHERE owner_id IS NULL AND is_seed = 0 AND created_at >= ?").get(since).c;
      if (n >= 300) return res.status(429).json(fail("DAILY_CAP", "הגענו למכסה היומית של פעולות בלי התחברות. התחברו כמדריכים כדי להמשיך"));
    }
    return anonCreateIp(req, res, next);
  });

  // ── כתובות חסומות: לפני כל השאר, גם לדפים וגם ל-API ──
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/health") && isBlocked(db, req.ip)) {
      return req.path.startsWith("/api") ? res.status(403).json(fail("BLOCKED", "הגישה מהכתובת הזו נחסמה. אם זו טעות, פנו למנהל המערכת")) : res.status(403).type("text/plain; charset=utf-8").send("הגישה מהכתובת הזו נחסמה. אם זו טעות, פנו למנהל המערכת.");
    }
    next();
  });

  // ── מעקב מבקרים (ללוח האדמין): חיבור לפי כתובת ודפדפן, ורישום "ביקור" אחד בכל 30 דקות ──
  // שלב 63: כתיבה למסד לכל היותר פעם בדקה לכל מבקר; לכל כתובת עד 4 דפדפנים שונים ביום (מעבר לכך נספרים כ"אחר"),
  // ותקרה לגודל הטבלה, כדי שכותרת User-Agent מזויפת בכל בקשה לא תנפח את המסד.
  const visitSeen = new Map();
  const visitWrote = new Map();
  const uaPerIp = new Map();
  let visitWrites = 0;
  app.locals.resetVisitThrottle = () => visitWrote.clear(); // אחרי שינוי מצב הצגת כתובות ה-IP, הרישום הבא כותב מיד
  app.use((req, res, next) => {
    if (req.path.startsWith("/api") && !req.path.startsWith("/api/health") && !isInternal(req)) {
      const hash = ipHash(req.ip);
      const day = nowIso().slice(0, 10);
      let rec = uaPerIp.get(hash);
      if (!rec || rec.day !== day) {
        if (uaPerIp.size > 20000) uaPerIp.clear();
        rec = { day, set: new Set() };
        uaPerIp.set(hash, rec);
      }
      let ua = String(req.headers["user-agent"] || "").slice(0, 200);
      if (!rec.set.has(ua)) {
        if (rec.set.size >= 40) ua = "other"; // רשת משותפת (בית שבט, בית ספר) יכולה להכיל הרבה מכשירים
        else rec.set.add(ua);
      }
      const key = crypto.createHash("sha1").update(`${hash}|${ua}`).digest("hex");
      const who = optionalUser(req);
      const now = Date.now();
      const w = visitWrote.get(key);
      if (!w || now - w.t > 60_000 || (who && w.u !== who)) {
        if (visitWrote.size > 20000) visitWrote.clear();
        visitWrote.set(key, { t: now, u: who || w?.u || "" });
        const shown = readSettings(db).visitorIpMode === "hashed" ? `h:${hash.slice(0, 10)}` : req.ip || "";
        const t = nowIso();
        db.prepare(
          `INSERT INTO sessions (key, ip, user_agent, first_seen, last_seen, username) VALUES (?,?,?,?,?,?)
           ON CONFLICT(key) DO UPDATE SET last_seen=excluded.last_seen, ip=excluded.ip, username=COALESCE(excluded.username, sessions.username)`,
        ).run(key, shown, ua, t, t, who);
        if (++visitWrites % 500 === 0) {
          try {
            if (db.prepare("SELECT COUNT(*) AS c FROM sessions").get().c > 50_000) db.prepare("DELETE FROM sessions WHERE key IN (SELECT key FROM sessions ORDER BY last_seen ASC LIMIT 15000)").run();
          } catch {
            /* ניקוי הוא בונוס, לא מפילים בקשה */
          }
        }
      }
      const last = visitSeen.get(key) ?? 0;
      if (now - last > 30 * 60_000) {
        if (visitSeen.size > 5000) visitSeen.clear();
        visitSeen.set(key, now);
        logAccess(db, req, "visit", { username: who, page: pageFrom(req) });
      } else visitSeen.set(key, last);
    }
    next();
  });

  if (serveStatic) app.use(express.static(path.join(here, "..", "public")));


  // ── לוגו השבט: מועלה על ידי האדמין, נשמר כקובץ ליד מסד הנתונים ──
  const logoFile = dbFile === ":memory:" ? null : path.join(path.dirname(path.resolve(dbFile)), "logo.bin");
  const sniff = (b) =>
    b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      ? "image/png"
      : b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
        ? "image/jpeg"
        : b.length > 12 && b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP"
          ? "image/webp"
          : null;
  const makeLogo = (buf) => (buf && sniff(buf) ? { buf, type: sniff(buf), v: crypto.createHash("sha1").update(buf).digest("hex").slice(0, 10) } : null);
  let logo = null;
  try {
    if (logoFile && fs.existsSync(logoFile)) logo = makeLogo(fs.readFileSync(logoFile));
  } catch {
    logo = null;
  }

  setWatermarkSource(() => findLogo(() => logo && /png|jpeg/.test(logo.type) ? logo : null));

  // ── public: meta ──
  // שלב 63: מזהה הפעלה אטום (בלי שעת העלייה של השרת). הלקוח משווה בו כדי לזהות שהאתר התעדכן.
  const BOOT_ID = crypto.randomBytes(6).toString("hex");
  app.get("/api/health", (req, res) => res.json({ ok: true, time: nowIso(), boot: BOOT_ID, build: buildId(), maintenance: maintenanceMessage(db), persist: persistState.configured ? (persistState.blocked ? "blocked" : persistHealthy() ? "ok" : "stuck") : "off" }));
  // שלב 64: תוכן שמשתנה רק בעדכון גרסה או בהגדרת אדמין: אפשר לשמור דקה בדפדפן (בקשה של מחובר נשארת no-store)
  const shortCache = (req, res, next) => {
    if (!res.getHeader("Cache-Control")) res.set("Cache-Control", "public, max-age=60");
    next();
  };
  app.get("/api/methods", shortCache, (req, res) => res.json(METHODS));
  app.get("/api/meta", shortCache, (req, res) =>
    res.json({ ageGroups: AGE_GROUPS, grades: GRADES, genderGroups: GENDER_GROUPS, roles: ROLES, stageNames: STAGE_NAMES, stageLayers: STAGE_LAYERS, midot: MIDOT, aiEnabled: aiConfigured(), signupOpen: true, signupNeedsCode: false, logoVersion: logo?.v ?? null }),
  );

  app.get("/api/logo", (req, res) => {
    if (!logo) return res.status(404).json(fail("NOT_FOUND", "אין לוגו"));
    res.set({ "Content-Type": logo.type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" }).send(logo.buf);
  });
  app.post("/api/admin/logo", requireAdmin(), express.raw({ type: () => true, limit: "700kb" }), (req, res) => {
    const next = makeLogo(Buffer.isBuffer(req.body) ? stripImage(req.body) : null); // שלב 92: בלי EXIF ומיקום
    if (!next) return res.status(415).json(fail("BAD_IMAGE", "הקובץ חייב להיות תמונה מסוג PNG, JPG או WebP, עד 700KB"));
    logo = next;
    if (logoFile) fs.writeFileSync(logoFile, next.buf);
    audit(db, optionalUser(req), "logo.set", { type: next.type, size: next.buf.length });
    res.json({ ok: true, logoVersion: next.v });
  });
  app.delete("/api/admin/logo", requireAdmin(), (req, res) => {
    logo = null;
    if (logoFile) fs.rmSync(logoFile, { force: true });
    audit(db, optionalUser(req), "logo.clear", {});
    res.json({ ok: true });
  });

  // ── my account: own activities + saved writing style ──
  app.get("/api/me/activities", requireUser(), (req, res) => {
    const rows = db.prepare("SELECT * FROM activities WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT 200").all(req.user.id);
    res.json(rows.map(rowToActivity));
  });
  app.get("/api/me/style", requireUser(), (req, res) => {
    const u = db.prepare("SELECT style_json FROM users WHERE id = ?").get(req.user.id);
    res.json({ style: u?.style_json ? JSON.parse(u.style_json) : null });
  });
  app.put("/api/me/style", requireUser(), (req, res) => {
    const style = styleSchema.parse(req.body?.style ?? undefined);
    if (req.body?.style?.card === undefined || req.body?.style?.voice === undefined) {
      try {
        const cur = JSON.parse(db.prepare("SELECT style_json FROM users WHERE id = ?").get(req.user.id)?.style_json || "{}");
        if (req.body?.style?.card === undefined) style.card = cur.card || "";
        if (req.body?.style?.voice === undefined && cur.voice) style.voice = cleanDict(cur.voice);
      } catch { /* ignore */ }
    }
    db.prepare("UPDATE users SET style_json = ? WHERE id = ?").run(JSON.stringify(style), req.user.id);
    res.json({ style });
  });

  // ── activities: public read ──
  app.get("/api/activities", (req, res) => {
    const f = listQuerySchema.parse(req.query);
    // שלב 99: חיפוש הוא הנתיב הכבד ביותר (LIKE על כמה עמודות). התשובה נשמרת עד 30 שניות ומתבטלת מיד בכל שינוי בפעולות, בדירוגים או בהרצות
    const SEARCH_TABLES = ["activities", "ratings", "runs"];
    // בלי גרסאות טבלה (גרסת Node בלי db.function) אין ביטול מדויק, ולכן לא שומרים במטמון
    const out = dataVersion(db, SEARCH_TABLES) === null ? searchActivities(db, f) : { ...memo(db, `search:${JSON.stringify(f)}`, { tables: SEARCH_TABLES, ttlMs: 30_000 }, () => searchActivities(db, f)) };
    // שלב 88: fields=summary לרשימות קטנות (בית, יומן, חיפוש בחלון): בלי טקסט השלבים, ההערות והציוד. בערך פי 5 פחות נתונים
    if (f.fields === "summary") out.items = out.items.map(({ stages, conclusionNote, safetyNotes, equipment, ...a }) => ({ ...a, stageCount: Array.isArray(stages) ? stages.length : 0 }));
    res.json(out);
  });

  app.get("/api/activities/:id", (req, res) => {
    const a = getActivity(db, Number(req.params.id));
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    res.json({ ...a, rating: ratingSummary(a.id), field: publicField(fieldRows(db, [a.id]).get(a.id)) });
  });

  // שלב 63: ייצוא Word פתוח לכולם, אבל בנייה של קובץ היא עבודה כבדה: מגבלה לכתובת ומטמון קצר לאותה פעולה ואותן אפשרויות.
  const docxCache = new Map();
  app.get("/api/activities/:id/export/docx", limiter(60_000, 15), async (req, res) => {
    const a = getActivity(db, Number(req.params.id));
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    const opts = exportOpts(req.query);
    const ck = `${a.id}|${a.updatedAt}|${a.verified?.at ?? ""}|${logo?.v ?? ""}|${JSON.stringify(opts)}`;
    // שלב 99: שומרים את ההבטחה (single-flight): בקשות זהות במקביל מחכות לאותה בנייה במקום לבנות כל אחת בנפרד ולמלא את התור
    let ent = docxCache.get(ck);
    if (!ent || Date.now() - ent.at > 10 * 60_000) {
      const p = buildDocx(a, opts);
      ent = { data: p, at: Date.now() };
      docxCache.set(ck, ent);
      p.catch(() => docxCache.get(ck) === ent && docxCache.delete(ck));
      while (docxCache.size > 100) docxCache.delete(docxCache.keys().next().value);
    }
    const buf = await ent.data;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="activity-${a.id}.docx"; filename*=UTF-8''${encodeURIComponent(a.title)}.docx`);
    res.send(buf);
  });

  // ── ratings ──
  const ratingSummary = (id) => {
    const r = db.prepare("SELECT COUNT(*) AS count, AVG(stars) AS avg FROM ratings WHERE activity_id = ?").get(id);
    return { count: r.count, average: r.count ? Math.round(r.avg * 10) / 10 : 0 };
  };

  app.get("/api/activities/:id/ratings", (req, res) => {
    const id = Number(req.params.id);
    if (!getActivity(db, id)) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    const items = db
      .prepare("SELECT id, stars, comment, author, age_used AS ageUsed, created_at AS createdAt FROM ratings WHERE activity_id = ? ORDER BY id DESC LIMIT 100")
      .all(id)
      // שלב 66: שם הכותב בדירוג ציבורי מוצג כשם פרטי בלבד (RATING_AUTHOR_MODE). המלא נשאר במסד לצורכי ניהול
      .map((r) => ({ ...r, author: publicAuthor(r.author, config.ratingAuthorMode) }));
    res.json({ ...ratingSummary(id), items });
  });

  // שלב 64: אורח יכול לדרג פעולה אחת עד 3 פעמים ביום, ועד 30 דירוגים ביום בסך הכול
  const ratingPerActivity = guestDailyCap({ label: "rating-activity", max: 3, keyExtra: (req) => req.params.id, message: "כבר דירגתם את הפעולה הזו כמה פעמים היום. תודה!" });
  const ratingPerIp = guestDailyCap({ label: "rating", max: 30 });
  app.post("/api/activities/:id/ratings", limiter(15 * 60_000, 20), ratingPerActivity, ratingPerIp, (req, res) => {
    const id = Number(req.params.id);
    if (!getActivity(db, id)) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    const r = ratingSchema.parse(req.body ?? {});
    // שלב 64: הערה ושם חופשיים נשמרים בלי טלפונים, מיילים וקישורים (הדירוג מוצג לכולם)
    db.prepare("INSERT INTO ratings (activity_id, stars, comment, author, age_used, created_at) VALUES (?,?,?,?,?,?)").run(
      id,
      r.stars,
      r.comment ? scrubContact(r.comment) : null,
      r.author ? scrubContact(r.author) : null,
      r.ageUsed ?? null,
      nowIso(),
    );
    audit(db, optionalUser(req), "rating.create", { id, stars: r.stars });
    res.status(201).json(ratingSummary(id));
  });

  app.delete("/api/ratings/:ratingId", requireAdmin(), (req, res) => {
    const rid = Number(req.params.ratingId);
    const row = db.prepare("SELECT activity_id FROM ratings WHERE id = ?").get(rid);
    if (!row) return res.status(404).json(fail("NOT_FOUND", "התגובה לא נמצאה"));
    db.prepare("DELETE FROM ratings WHERE id = ?").run(rid);
    audit(db, req.user.username, "rating.delete", { id: row.activity_id, ratingId: rid });
    res.json({ ok: true });
  });

  // ── activities: generate (public) ──
  const saveGenerated = (input, g, req, action) => {
    const who = optionalAuth(req);
    const activity = {
      ownerId: who?.id ?? null,
      status: newActivityStatus(db, who),
      title: g.title,
      durationMin: g.durationMin,
      author: input.instructor,
      instructor: input.instructor,
      instructorRole: input.role,
      tribe: input.tribe,
      battalion: input.battalion,
      ageGroup: input.ageGroup,
      groupSize: input.participants,
      leadingValue: g.leadingValue,
      equipment: g.equipment,
      safetyNotes: g.safetyNotes,
      conclusionNote: g.conclusionNote,
      activeScouting: input.activeScouting,
      energeticMode: input.energeticMode,
      kind: g.kind ?? input.kind ?? null,
      tags: g.tags,
      methods: input.methods,
      stages: g.stages,
      research: g.research ?? null,
    };
    const id = insertActivity(db, activity);
    audit(db, who?.username ?? "anonymous", action, { id, title: activity.title, source: g.source });
    const saved = getActivity(db, id);
    mailer?.enqueue(`פעולה חדשה: ${saved.title}`, activityEmailHtml(saved));
    return { ...saved, source: g.source };
  };

  app.post("/api/activities/generate", limiter(15 * 60_000, 20), async (req, res) => {
    const input = generateSchema.parse(req.body ?? {});
    // שלב 115: חקירת הנושא ברשת (ויקיפדיה ויוטיוב). כשל במחקר לא עוצר את היצירה
    let research = null;
    try {
      research = await researchTopic(input.topic);
    } catch (e) {
      console.warn(`[מחקר] נכשל: ${e.message}`);
    }
    // שלב 131: פעולה מוכנה במאגר באותו נושא משמשת כבסיס למודל (לא נשמרת עם הפעולה)
    let reference = null;
    try {
      reference = findLibraryReference(req.db, input.topic);
    } catch (e) {
      console.warn(`[מאגר] חיפוש בסיס נכשל: ${e.message}`);
    }
    // שלב 140: בלי בסיס מלא, המודל מקבל עד שתי דוגמאות מוצלחות מהמאגר (סוג, גיל ומשך קרובים). הן לא נשמרות בפעולה
    const g = await generateKinded({ ...withExemplars(req.db, input, { reference }), ...(research?.summary ? { background: research.summary.extract } : {}), ...(reference ? { reference } : {}) });
    res.status(201).json(saveGenerated(input, { ...g, research }, req, "activity.generate"));
  });

  // a ready-to-paste prompt for any chat AI (Claude, ChatGPT...) in the user's own style
  app.post("/api/activities/prompt", limiter(15 * 60_000, 60), (req, res) => {
    const input = generateSchema.parse(req.body ?? {});
    res.json({ prompt: buildExternalPrompt(withExemplars(req.db, input)) });
  });

  // saves the reply that the chat AI wrote, as a normal activity
  app.post("/api/activities/import", limiter(15 * 60_000, 20), (req, res) => {
    const { input, text } = importSchema.parse(req.body ?? {});
    let parsed;
    try {
      parsed = parseExternal(text);
    } catch (e) {
      return res.status(e.status || 422).json(fail("PARSE", e.message));
    }
    const draft = normalizeDraft({ ...parsed, title: input.topic }, input);
    res.status(201).json(saveGenerated(input, { ...draft, source: "external" }, req, "activity.import"));
  });

  // שלב 59: גוף של עד 3MB נקרא רק למי שהתחבר באמת (אימות מלא מול המסד). אורחים מוגבלים ל-400KB: מספיק לקובץ Word רגיל של פעולה אחת.
  const uploadBody = (req, res, next) => express.raw({ type: () => true, limit: optionalAuth(req) ? "3mb" : "400kb" })(req, res, next);

  // ── writing style: sample analysis + Word/text extraction ──
  app.post("/api/style/analyze", limiter(15 * 60_000, 60), (req, res) => {
    res.json(analyzeSample(req.body?.sample));
  });
  app.post("/api/style/extract", limiter(15 * 60_000, 30), uploadBody, async (req, res) => {
    try {
      const name = String(req.query.name || "");
      const text = await extractText(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name);
      res.json({ text, analysis: analyzeSample(text) });
    } catch (e) {
      res.status(e.status || 422).json(fail("EXTRACT", e.status ? e.message : "לא הצלחתי לקרוא את הקובץ. נסו להדביק את הטקסט."));
    }
  });

  app.post("/api/activities/:id/duplicate", limiter(15 * 60_000, 40), (req, res) => {
    const src = getActivity(db, Number(req.params.id));
    if (!src) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    const o = duplicateSchema.parse(req.body ?? {});
    let stages = src.stages;
    let durationMin = src.durationMin;
    if (o.durationMin && o.durationMin !== durationMin) {
      const mins = apportion(stages.map((s) => s.minutes), o.durationMin);
      stages = stages.map((s, i) => ({ ...s, minutes: mins[i] }));
      durationMin = o.durationMin;
    }
    const id = insertActivity(db, {
      ...src,
      title: o.title || `העתק של ${src.title}`,
      ageGroup: o.ageGroup || src.ageGroup,
      durationMin,
      stages,
      isSeed: false,
      ownerId: optionalAuth(req)?.id ?? null,
      status: newActivityStatus(db, optionalAuth(req)),
    });
    recordFork(db, src.id, id, optionalAuth(req)?.id ?? null);
    audit(db, optionalUser(req), "activity.duplicate", { from: src.id, id });
    res.status(201).json(getActivity(db, id));
  });

  // ── activities: write (owner or admin) ──
  // canOwn: הבעלים או אדמין (מחיקה, שיתוף). canManage: גם שותף לעריכה (עריכה, גרסאות, הוספת סיפור)
  const canOwn = (user, a) => user.role === "ADMIN" || (!a.isSeed && a.ownerId != null && a.ownerId === user.id);
  const isCollaborator = (user, a) => !a.isSeed && !!db.prepare("SELECT 1 FROM activity_collaborators WHERE activity_id = ? AND user_id = ?").get(a.id, user.id);
  const canManage = (user, a) => canOwn(user, a) || isCollaborator(user, a);
  const forbidden = (res) => res.status(403).json(fail("FORBIDDEN", "אפשר לערוך רק פעולות שיצרתם או שמישהו שיתף איתכם. אדמין יכול לערוך הכול"));

  app.put("/api/activities/:id", requireUser(), (req, res) => {
    const id = Number(req.params.id);
    const existing = getActivity(db, id, { includeArchived: true });
    if (!existing) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!canManage(req.user, existing)) return forbidden(res);
    // הגנה על עריכה משותפת: אם מישהו שמר אחרי שפתחתם את הפעולה, לא דורסים בשקט
    const base = req.body?.baseUpdatedAt;
    if (typeof base === "string" && base !== existing.updatedAt && req.body?.force !== true) {
      const last = db.prepare("SELECT actor FROM audit_log WHERE action = 'activity.update' AND details LIKE ? ORDER BY id DESC LIMIT 1").get(`{"id":${id},%`);
      return res.status(409).json(fail("EDIT_CONFLICT", `${last?.actor && last.actor !== req.user.username ? last.actor : "מישהו"} שמר/ה שינויים בפעולה אחרי שפתחתם אותה. אפשר לרענן ולראות אותם, או לשמור בכל זאת ולדרוס אותם`));
    }
    const patch = updateSchema.parse(req.body ?? {});
    const merged = { ...existing, ...patch };
    if (patch.stages) {
      stagesSchema.parse(patch.stages);
      merged.durationMin = patch.stages.reduce((s, x) => s + x.minutes, 0);
    }
    saveVersion(id, existing, req.user.username, "לפני עריכה");
    updateActivity(db, id, merged);
    audit(db, req.user.username, "activity.update", { id, fields: Object.keys(patch) });
    res.json(getActivity(db, id, { includeArchived: true }));
  });

  app.delete("/api/activities/:id", requireUser(), (req, res) => {
    const id = Number(req.params.id);
    const a = getActivity(db, id, { includeArchived: true });
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!canOwn(req.user, a)) return forbidden(res);
    if (a.isSeed && req.query.confirm !== "yes") {
      return res.status(409).json(fail("SEED_CONFIRM", "זו פעולה מובנית של המערכת. כדי למחוק יש לאשר במפורש (confirm=yes)"));
    }
    db.prepare("UPDATE activities SET status = 'ARCHIVED', updated_at = ? WHERE id = ?").run(nowIso(), id);
    audit(db, req.user.username, "activity.archive", { id, title: a.title });
    res.json({ ok: true, undo: `/api/activities/${id}/restore` });
  });

  app.post("/api/activities/:id/restore", requireUser(), (req, res) => {
    const id = Number(req.params.id);
    const a = getActivity(db, id, { includeArchived: true });
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!canOwn(req.user, a)) return forbidden(res);
    db.prepare("UPDATE activities SET status = ?, updated_at = ? WHERE id = ?").run(newActivityStatus(db, req.user), nowIso(), id);
    audit(db, req.user.username, "activity.restore", { id });
    res.json(getActivity(db, id));
  });

  // ── version history (owner or admin) ──
  const MAX_VERSIONS = 30;
  function saveVersion(activityId, activity, editor, note) {
    db.prepare("INSERT INTO activity_versions (activity_id, snapshot_json, editor, note, saved_at) VALUES (?,?,?,?,?)").run(activityId, JSON.stringify(snapshotOf(activity)), editor, note, nowIso());
    db.prepare("DELETE FROM activity_versions WHERE activity_id = ? AND id NOT IN (SELECT id FROM activity_versions WHERE activity_id = ? ORDER BY id DESC LIMIT ?)").run(activityId, activityId, MAX_VERSIONS);
  }

  app.get("/api/activities/:id/versions", requireUser(), (req, res) => {
    const a = getActivity(db, Number(req.params.id), { includeArchived: true });
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!canManage(req.user, a)) return forbidden(res);
    const items = db.prepare("SELECT id, snapshot_json, editor, note, saved_at FROM activity_versions WHERE activity_id = ? ORDER BY id DESC").all(a.id);
    res.json({ current: snapshotOf(a), items: items.map((v) => ({ id: v.id, editor: v.editor, note: v.note, savedAt: v.saved_at, snapshot: JSON.parse(v.snapshot_json) })) });
  });

  app.post("/api/activities/:id/versions/:vid/restore", requireUser(), (req, res) => {
    const a = getActivity(db, Number(req.params.id), { includeArchived: true });
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!canManage(req.user, a)) return forbidden(res);
    const v = db.prepare("SELECT * FROM activity_versions WHERE id = ? AND activity_id = ?").get(Number(req.params.vid), a.id);
    if (!v) return res.status(404).json(fail("NOT_FOUND", "הגרסה לא נמצאה"));
    saveVersion(a.id, a, req.user.username, "לפני שחזור גרסה");
    updateActivity(db, a.id, { ...a, ...JSON.parse(v.snapshot_json) });
    audit(db, req.user.username, "activity.restoreVersion", { id: a.id, version: v.id });
    res.json(getActivity(db, a.id, { includeArchived: true }));
  });

  // ── private run log ("יומן הפעלות") ──
  const runRow = (r) => ({ id: r.id, activityId: r.activity_id, ranOn: r.ran_on, groupLabel: r.group_label || "", worked: r.worked || "", changeNext: r.change_next || "", notes: r.notes || "", engagement: r.engagement ?? null, timing: r.timing ?? null, createdAt: r.created_at, ...(r.title ? { title: r.title } : {}) });

  app.get("/api/activities/:id/runs", requireUser(), (req, res) => {
    const rows = db.prepare("SELECT * FROM runs WHERE activity_id = ? AND user_id = ? ORDER BY ran_on DESC, id DESC").all(Number(req.params.id), req.user.id);
    res.json(rows.map(runRow));
  });
  app.post("/api/activities/:id/runs", requireUser(), (req, res) => {
    const a = getActivity(db, Number(req.params.id));
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    const v = runSchema.parse(req.body ?? {});
    const r = db.prepare("INSERT INTO runs (activity_id, user_id, ran_on, group_label, worked, change_next, notes, engagement, timing, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(a.id, req.user.id, v.ranOn, v.groupLabel, v.worked, v.changeNext, v.notes, v.engagement ?? null, v.timing ?? null, nowIso());
    res.status(201).json(runRow(db.prepare("SELECT * FROM runs WHERE id = ?").get(Number(r.lastInsertRowid))));
  });
  app.delete("/api/runs/:id", requireUser(), (req, res) => {
    const r = db.prepare("DELETE FROM runs WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.user.id);
    if (!r.changes) return res.status(404).json(fail("NOT_FOUND", "הרישום לא נמצא"));
    res.json({ ok: true });
  });
  app.get("/api/me/runs", requireUser(), (req, res) => {
    const rows = db.prepare("SELECT runs.*, activities.title AS title FROM runs JOIN activities ON activities.id = runs.activity_id WHERE runs.user_id = ? ORDER BY ran_on DESC, runs.id DESC LIMIT 200").all(req.user.id);
    res.json(rows.map(runRow));
  });

  // ── booklet (several activities in one Word file), quality check, periodic plan ──
  app.post("/api/export/booklet", limiter(15 * 60_000, 20), async (req, res) => {
    const { ids, title } = bookletSchema.parse(req.body ?? {});
    const list = ids.map((id) => getActivity(db, id)).filter(Boolean);
    if (!list.length) return res.status(404).json(fail("NOT_FOUND", "לא נמצאו פעולות"));
    const buf = await buildBookletDocx(list, title);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader("Content-Disposition", `attachment; filename="booklet.docx"`);
    res.send(buf);
  });

  app.post("/api/quality", limiter(15 * 60_000, 120), (req, res) => {
    const { items } = qualitySchema.parse(req.body ?? {});
    res.json(checkQuality(items));
  });


  // ── סבב א': שלב בודד מחדש, חירום, היכרות, ייבוא קבצים ──
  app.post("/api/activities/:id/stages/:index/regenerate", limiter(15 * 60_000, 60), async (req, res) => {
    const a = getActivity(db, Number(req.params.id));
    const index = Number(req.params.index);
    if (!a) return res.status(404).json(fail("NOT_FOUND", "הפעולה לא נמצאה"));
    if (!Number.isInteger(index) || index < 0 || index > 4) return res.status(400).json(fail("VALIDATION", "מספר שלב לא תקין"));
    const o = regenSchema.parse(req.body ?? {});
    res.json(await regenerateStage(a, index, o));
  });

  app.post("/api/activities/emergency", limiter(15 * 60_000, 30), async (req, res) => {
    const o = emergencySchema.parse(req.body ?? {});
    const input = generateSchema.parse({ ...o, methods: EMERGENCY_METHODS });
    const tags = ["חירום", "בלי ציוד", "10 דקות"];
    // שלב 112: כש-AI זמין הפעולה נכתבת אליו לפי הנושא; אחרת (או אם הוא לא ענה) נשארת הגרסה המקומית
    let out = null;
    try {
      const noTopic = !o.topic || o.topic === "פעולת חירום";
      // בלי נושא: לא מעבירים את המילים "פעולת חירום" כנושא, כדי שה-AI לא יכתוב על מצבי חירום אלא יבחר נושא צופי מתאים
      const g = await generateActivity({ ...input, topic: noTopic ? "נושא לבחירתך" : input.topic, kindGuide: emergencyGuide(o.topic) });
      if (g.source === "ai") out = { ...g, tags, source: "ai" };
    } catch {
      /* חוזרים לגרסה המקומית */
    }
    if (!out) out = { ...normalizeDraft(buildEmergencyDraft(input, o.seed), input), tags, source: "emergency" };
    res.status(201).json(saveGenerated(input, out, req, "activity.emergency"));
  });

  app.get("/api/icebreakers", (req, res) => {
    const q = req.query;
    res.json(
      pickIcebreakers({
        n: Math.min(8, Math.max(1, Number(q.n) || 3)),
        energetic: q.energetic === "1" ? true : q.energetic === "0" ? false : undefined,
        noEquipment: q.noEquipment === "1",
        maxMinutes: Number(q.maxMinutes) || undefined,
        seed: Number(q.seed) || Date.now(),
      }),
    );
  });

  app.post("/api/activities/import-file", limiter(15 * 60_000, 40), uploadBody, async (req, res) => {
    try {
      const name = String(req.query.name || "");
      const text = await extractText(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name);
      const parsed = parseLooseDoc(text, name);
      res.json({ ...parsed, report: importReport(db, parsed) }); // שלב 74: מה להשלים לפני הפרסום
    } catch (e) {
      res.status(e.status || 422).json(fail("EXTRACT", e.status ? e.message : "לא הצלחתי לקרוא את הקובץ"));
    }
  });

  app.post("/api/activities/import-parsed", limiter(15 * 60_000, 60), (req, res) => {
    const o = importParsedSchema.parse(req.body ?? {});
    const who = optionalAuth(req);
    const id = insertActivity(db, {
      ownerId: who?.id ?? null,
      status: newActivityStatus(db, who),
      title: o.title,
      durationMin: o.stages.reduce((a, s) => a + s.minutes, 0),
      author: o.instructor,
      instructor: o.instructor,
      instructorRole: "מדריך",
      tribe: o.tribe,
      battalion: "",
      ageGroup: o.ageGroup,
      groupSize: 20,
      leadingValue: o.leadingValue || o.title,
      equipment: o.equipment || "לא צוין ציוד",
      safetyNotes: o.safetyNotes || "לא צוינו הערות בטיחות. כדאי להשלים לפני ההפעלה.",
      conclusionNote: null,
      activeScouting: false,
      energeticMode: false,
      tags: ["יובא מקובץ"],
      methods: [],
      stages: o.stages,
    });
    audit(db, who?.username ?? "anonymous", "activity.import-file", { id, title: o.title });
    res.status(201).json(getActivity(db, id));
  });

  app.post("/api/plan", limiter(15 * 60_000, 60), (req, res) => {
    res.json(buildPlan(db, planSchema.parse(req.body ?? {})));
  });

  registerExtraRoutes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth, optionalUser });
  registerKindRoutes(app, { db, limiter, fail, requireAdmin, optionalAuth, optionalUser, saveGenerated });
  registerContentRoutes(app, { db, limiter, fail, requireUser, optionalAuth, canManage, forbidden, saveVersion, runRow });
  registerOrganizerRoutes(app, { db, limiter, fail, requireUser, optionalAuth, canOwn, isCollaborator });
  registerCareRoutes(app, { db, dbFile, limiter, fail, requireUser, requireAdmin, optionalAuth, canManage, forbidden, saveVersion });
  registerCommunityRoutes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth });
  registerAssistRoutes(app, { db, limiter, optionalAuth, fail, requireUser });
  registerSecurityRoutes(app, { db, limiter, fail, requireUser, requireAdmin });
  registerWriteRoutes(app, { db, limiter, fail, requireUser });
  registerWriteSuggestRoutes(app, { db, limiter, fail, requireUser });
  registerWriteMoreRoutes(app, { db, limiter, fail, requireUser });
  registerWriteStatsRoutes(app, { db, limiter, fail, requireUser });
  registerWriteCommunityRoutes(app, { db, limiter, fail, requireUser });
  registerWriteSearchRoutes(app, { db, limiter, fail, requireUser });
  registerWriteFinalRoutes(app, { db, limiter, fail, requireUser });
  registerWriteV36Routes(app, { db, limiter, fail, requireUser });
  registerWriteV39Routes(app, { db, limiter, fail, requireUser });
  registerWriteV47Routes(app, { limiter, requireUser });
  registerWriteV50Routes(app, { db, limiter, requireUser });
  registerWriteV51Routes(app, { limiter, requireUser });
  registerWriteV53Routes(app, { db, limiter, fail, requireUser });
  registerV54Routes(app, { db, dbFile, limiter, fail, requireUser, requireAdmin, audit, mailer, config, bootedAt });
  registerV56Routes(app, { db, limiter, fail, requireUser, optionalAuth, canManage, forbidden, saveVersion, audit, config });
  registerV57Routes(app, { db, limiter, fail, requireUser, audit, config });
  registerLuxRoutes(app, { db, limiter, fail, requireUser, optionalAuth });
  registerV69Routes(app, { db, limiter, fail, requireUser });
  registerField78Routes(app, { db, limiter, fail, requireUser, requireAdmin });
  registerQuiz80Routes(app, { db, limiter, fail, requireUser });
  registerInsights81Routes(app, { db, limiter, fail, requireUser });
  registerLive70Routes(app, { db, limiter, fail, requireUser });
  registerWrite75Routes(app, { db, limiter, fail, requireUser });
  registerResourceRoutes(app, { db, limiter, fail, requireUser });
  registerCal76Routes(app, { db, limiter, fail, requireUser });
  registerCal76bRoutes(app, { db, limiter, fail, requireUser });
  registerKitRoutes(app, { db, limiter, fail, requireUser }); // שלב 141: ערכות מוכנות
  registerMonthRoutes(app, { db, limiter, fail, requireUser }); // שלב 142: תכנון חודש אוטומטי
  registerCupboardRoutes(app, { db, limiter, fail, requireUser });
  registerCupboardRoutesB(app, { db, limiter, fail, requireUser });
  registerLab74Routes(app, { db, limiter, fail, requireUser, optionalAuth, canManage, forbidden, saveVersion });
  // שלב 58: מנוע הוואטסאפ (תור, תבניות, בוט, גשר מקומי). בבדיקות אין טיימרים.
  registerWaRoutes(app, { db, limiter, fail, requireAdmin, audit, notifyAdmins, mailer, publicUrl: config.publicUrl }, { startScheduler: config.nodeEnv !== "test" });
  registerPilotRoutes(app, { db, mailer, config, limiter, fail, requireUser, requireAdmin, audit });
  registerOpsRoutes(app, { db, dbFile, config, mailer, fail, requireUser, requireAdmin, audit, limiter });
  registerWriteExportRoutes(app, { limiter, fail, requireUser, getLogo: () => logo, db, publicUrl: config.publicUrl });
  // שלב 82: לפני נתיבי החשבונות, כדי ש-/api/admin/users/review לא ייתפס כ-/api/admin/users/:id
  registerT82Routes(app, { db, limiter, fail, requireUser, requireAdmin });
  registerC83Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth });
  registerN84Routes(app, { db, limiter, fail, requireAdmin, optionalAuth });
  registerS85Routes(app, { db, limiter, fail, requireUser, requireAdmin, timers: process.env.NODE_ENV !== "test" });
  registerAccountRoutes(app, { db, mailer, limiter, fail, requireUser, requireAdmin });
  registerAccountV52Routes(app, { db, mailer, limiter, fail, requireUser, requireAdmin });

  // מחיקה אוטומטית של יומני כניסות, מבקרים וחיבורים ישנים (לפי ההגדרה), פעם בכמה שעות
  try {
    purgeOld(db);
  } catch {
    /* מסד חדש מאוד */
  }
  const purgeTimer = setInterval(() => { try { purgeOld(db); } catch { /* ignore */ } }, 6 * 3600_000);
  purgeTimer.unref();
  registerP88Routes(app, { db, requireAdmin, timers: process.env.NODE_ENV !== "test" }); // שלב 88
  registerX90Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth }); // שלב 90
  registerSec91Routes(app, { db, limiter, fail, requireUser, requireAdmin, mailer }); // שלב 91
  registerP92Routes(app, { db, limiter, fail, requireUser, requireAdmin, optionalAuth }); // שלב 92
  registerOps93Routes(app, { db, dbFile, requireAdmin, limiter, mailer, timers: process.env.NODE_ENV !== "test" }); // שלב 93
  registerLearn96Routes(app, { db, limiter, fail, requireUser, requireAdmin }); // שלב 96
  registerTeam97Routes(app, { db, limiter, fail, requireUser }); // שלב 97

  // ── admin dashboard data ──
  app.get("/api/admin/sessions", requireAdmin(), (req, res) => {
    const rows = db.prepare("SELECT ip, user_agent AS userAgent, first_seen AS firstSeen, last_seen AS lastSeen, username FROM sessions ORDER BY last_seen DESC LIMIT 200").all();
    res.json(rows);
  });

  app.get("/api/admin/logs", requireAdmin(), (req, res) => {
    const action = typeof req.query.action === "string" ? req.query.action : "";
    const rows = action
      ? db.prepare("SELECT id, at, actor, action, details FROM audit_log WHERE action LIKE ? ORDER BY id DESC LIMIT 300").all(`${action}%`)
      : db.prepare("SELECT id, at, actor, action, details FROM audit_log ORDER BY id DESC LIMIT 300").all();
    res.json(rows.map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null })));
  });

  app.get("/api/admin/stats", requireAdmin(), (req, res) => {
    const all = publishedActivities(db);
    const count = (arr) => arr.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {});
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    res.json({
      total: all.length,
      byAgeGroup: count(all.map((a) => a.ageGroup)),
      byValue: count(all.map((a) => a.leadingValue)),
      byMethod: count(all.flatMap((a) => a.methods.map((m) => m.name))),
      generatedLast7Days: db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action IN ('activity.generate','activity.import') AND at >= ?").get(weekAgo).c,
      emailQueue: db.prepare("SELECT status, COUNT(*) AS c FROM email_queue GROUP BY status").all(),
    });
  });

  // ── admin: backups ──
  const bdir = backupDirFor(dbFile);
  app.get("/api/admin/backups", requireAdmin(), (req, res) => res.json({ dir: bdir, items: listBackups(bdir) }));
  app.post("/api/admin/backups", requireAdmin(), (req, res) => {
    const b = createBackup(db, bdir);
    audit(db, req.user.username, "backup.create", { name: b.name });
    res.status(201).json(b);
  });
  app.get("/api/admin/backups/:name", requireAdmin(), (req, res) => {
    const name = String(req.params.name);
    if (!BACKUP_NAME.test(name) || !listBackups(bdir).some((b) => b.name === name)) return res.status(404).json(fail("NOT_FOUND", "הגיבוי לא נמצא"));
    audit(db, req.user.username, "backup.download", { name });
    res.download(path.join(bdir, name), name);
  });

  registerSystemRoutes(app, { db, dbFile, config, fail, requireAdmin, audit, mailer, limiter });
  registerDrillRoutes(app, { db, dbFile, config, requireAdmin, limiter, audit, fail }); // שלב 147

  // ── errors ──
  app.use("/api", (req, res) => res.status(404).json(fail("NOT_FOUND", "הכתובת לא נמצאה")));

  app.use((err, req, res, next) => {
    if (err?.code === "QUOTA") return res.status(429).json(fail("QUOTA", err.message));
    if (err?.code === "BUSY") return res.status(503).set("Retry-After", "5").json(fail("BUSY", "השרת עסוק ביצירת קבצים. נסו שוב בעוד כמה שניות"));
    if (err instanceof ZodError) {
      const fields = {};
      for (const i of err.issues) (fields[i.path.join(".") || "_"] ||= []).push(i.message);
      return res.status(400).json(fail("VALIDATION", "הנתונים שנשלחו אינם תקינים", fields));
    }
    if (err?.type === "entity.parse.failed") return res.status(400).json(fail("BAD_JSON", "גוף הבקשה אינו JSON תקין"));
    if (err?.type === "entity.too.large") return res.status(413).json(fail("TOO_LARGE", "הבקשה גדולה מדי"));
    // שלב 98 (ממצא 98-3): קידוד אחוזים פגום בכתובת (למשל %E0%A4%A) הוא שגיאת לקוח, לא תקלת שרת
    if (err instanceof URIError) return res.status(400).json(fail("BAD_REQUEST", "הכתובת אינה תקינה"));
    console.error(err);
    recordServerError({ db, mailer, config }, "http500", err, { path: req.path.replace(/\/\d+/g, "/:id").slice(0, 80), method: req.method, requestId: res.getHeader("X-Request-Id") || undefined });
    res.status(500).json(fail("SERVER_ERROR", "אירעה שגיאה בשרת"));
  });

  return app;
}
