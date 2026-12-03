// שירות יחיד לפריסה: ה-API והאתר (Next.js) באותו פורט ובאותה כתובת.
// הרצה: node backend/src/all.js  (אחרי: node run.mjs build-prod)
import { hasBadEncoding, isUnknownTopicUrl } from "./topics-guard.js";
import { cspNonce } from "./csp91.js";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { ensureAdmin, timingDummyRounds } from "./auth.js";
import { backupDirFor, startBackupSchedule } from "./backup.js";
import { getActivity } from "./activities.js";
import { assertProductionSafe, config } from "./config.js";
import { openDb } from "./db.js";
import { createMailer } from "./email.js";
import { restoreIfMissing, startPersist } from "./persist.js";
import { applyPendingRestore, startOps } from "./ops.js";
import { seedIfEmpty } from "./seed.js";
import { ensureLibrary } from "./library/index.js";
import { installProcessGuards } from "./server-errors.js";

process.env.NEXT_DIST_DIR ||= ".next-prod";
const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "frontend");
const require = createRequire(path.join(frontendDir, "package.json"));
const next = require("next");

// שלב 88: מדידת זמן הפעלה לפי שלבים (מוצג בלוג אחד ובלוח הביצועים של האדמין)
const T0 = performance.now();
const phases = {};
const mark = (k) => (phases[k] = Math.round(performance.now() - T0));
assertProductionSafe();
if (applyPendingRestore(config.dbPath)) console.log("בוצע שחזור מקובץ שהועלה. הקודם נשמר כ-before-restore.");
await restoreIfMissing(config.dbPath);
mark("restore");
const db = openDb();
mark("openDb");
seedIfEmpty(db);
ensureLibrary(db);
ensureAdmin(db);
mark("seed");
timingDummyRounds(); // מחשבים מראש את ההשוואה לחשבון לא קיים, כדי שהכניסה הראשונה אחרי עלייה לא תהיה איטית יותר
const mailer = createMailer(db, config.smtp);
mailer.start();
startBackupSchedule(db, backupDirFor());
const persist = startPersist(db, config.dbPath);
startOps({ db, dbFile: config.dbPath, config, mailer });
// שלב 64: כיבוי מסודר. מפסיקים לקבל חיבורים חדשים, שומרים את הנתונים אחרון, ויוצאים (עד 12 שניות).
let httpServer = null;
let closing = false;
const shutdown = async (code = 0) => {
  if (closing) return;
  closing = true;
  app.locals.closing = true; // שלב 93: /api/ready מחזיר 503 ושרת חדש מקבל את התנועה
  try {
    app.locals.closeStreams?.("restart"); // שלב 93: חיבורי SSE נסגרים בנימוס, והדפדפן מתחבר מחדש
  } catch {
    /* ignore */
  }
  const hard = setTimeout(() => process.exit(code), 12_000);
  hard.unref?.();
  try {
    httpServer?.close();
    httpServer?.closeIdleConnections?.();
    setTimeout(() => httpServer?.closeAllConnections?.(), 4_000).unref?.();
  } catch {
    /* ignore */
  }
  try {
    await persist?.flush();
  } catch {
    /* ignore */
  }
  process.exit(code);
};
process.on("SIGTERM", () => void shutdown(0));
process.on("SIGINT", () => void shutdown(0));
installProcessGuards({ db, mailer, config }, { shutdown });

const web = next({ dev: false, dir: frontendDir });
await web.prepare();
mark("next");
const handle = web.getRequestHandler();

const app = createApp({ db, mailer, serveStatic: false, dbFile: config.dbPath });
app.set("restartOnRestore", true);
// שלב 55: עמוד פעולה שלא קיים מחזיר קוד 404 אמיתי (בלי זה גוגל ירשום "200 עם הודעת שגיאה").
// Next.js כבר שלח "200" כשהוא מגלה זאת בתוך מבנה הטעינה, לכן הקוד נקבע כאן, לפני שהוא מתחיל.
const LIB = /^\/library\/([^/?#]+)(?:\/(?:cards|brief))?\/?(?:[?#].*)?$/;
app.use((req, res) => {
  if (hasBadEncoding(req.url)) return res.status(400).type("text/plain; charset=utf-8").send("כתובת לא תקינה");
  const m = LIB.exec(req.url);
  if (m && m[1] !== "import" && !(/^\d{1,9}$/.test(m[1]) && getActivity(db, Number(m[1])))) res.statusCode = 404;
  if (isUnknownTopicUrl(req.url)) res.statusCode = 404; // שלב 101: גם נושא שלא קיים
  cspNonce(req, res); // שלב 91: CSP עם nonce (רק כש-CSP_NONCE=1)
  return handle(req, res);
});
httpServer = app.listen(config.port, "0.0.0.0", () => {
  mark("listen");
  app.locals.startupMs = phases.listen;
  app.locals.startupPhases = phases;
  console.log(`האתר פועל על פורט ${config.port} (עלה ב-${phases.listen}ms: מסד ${phases.openDb - phases.restore}, זרע ${phases.seed - phases.openDb}, Next ${phases.next - phases.seed})`);
});
