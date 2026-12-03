// שלב 79 – ספר טלפונים מקומי. מספרי הטלפון של ההורים לא נשמרים באתר: האתר מחזיק רק כינוי אקראי ("local:k3m9x2ab"),
// והגשר, שרץ על המחשב שלכם, מתרגם כינוי למספר אמיתי ברגע השליחה. הקובץ phonebook.json נמצא בתיקיית הנתונים של הגשר.
// הודעות נכנסות עוברות את הכיוון ההפוך: מספר שידוע בספר נשלח לאתר ככינוי, ומספר שלא ידוע (במצב LOCAL_NUMBERS_ONLY)
// נשלח כקיצור לא הפיך, כך שהאתר לא רואה מספר אמיתי. הגבלה: אין הגנה על קובץ הספר עצמו, והוא נשמר במחשב כקובץ רגיל.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ALIAS = /^local:[a-z0-9]{8,24}$/;
const PHONE = /^\d{8,15}@c\.us$/;
export const isAlias = (v) => ALIAS.test(String(v ?? ""));
const MAX_ENTRIES = 2000;

/** קובץ הספר: { "version": 1, "entries": { "local:abc12345": "972521234567@c.us" } }. שורות לא תקינות מדולגות. */
export function parseBook(text) {
  let data;
  try { data = JSON.parse(String(text ?? "")); } catch { return null; }
  const raw = data && typeof data === "object" ? data.entries ?? data : null;
  if (!raw || typeof raw !== "object") return null;
  const out = new Map();
  for (const [k, v] of Object.entries(raw)) {
    if (out.size >= MAX_ENTRIES) break;
    if (isAlias(k) && PHONE.test(String(v))) out.set(k, String(v));
  }
  return out;
}

export function createPhonebook(file, { localOnly = false, readFile = (f) => fs.readFileSync(f, "utf8"), statFile = (f) => fs.statSync(f) } = {}) {
  let book = new Map();
  let rev = new Map();
  let stamp = -1;
  let salt = null;

  function reload() {
    let st;
    try { st = statFile(file); } catch { book = new Map(); rev = new Map(); stamp = -1; return; }
    if (st.mtimeMs === stamp) return;
    let parsed = null;
    try { parsed = parseBook(readFile(file)); } catch { /* קובץ נעול או חסר זמנית */ }
    if (!parsed) return; // קובץ פגום: ממשיכים עם הספר שכבר נטען
    stamp = st.mtimeMs;
    book = parsed;
    rev = new Map([...parsed].map(([a, p]) => [p, a]));
  }

  /** מלח קבוע להתקנה (נשמר ליד הספר), כדי שקיצור של אותו מספר יהיה תמיד זהה אבל לא ניתן לשחזור מבחוץ. */
  function getSalt() {
    if (salt) return salt;
    const f = path.join(path.dirname(file), "phonebook.salt");
    try { salt = fs.readFileSync(f, "utf8").trim(); } catch { /* ייווצר עכשיו */ }
    if (!salt || salt.length < 16) {
      salt = crypto.randomBytes(16).toString("hex");
      try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, salt, { mode: 0o600 }); } catch { /* בלי כתיבה: מלח לריצה הזו בלבד */ }
    }
    return salt;
  }

  return {
    size: () => { reload(); return book.size; },
    /** כינוי -> מספר אמיתי, או null אם הכינוי לא בספר. */
    resolve(alias) { reload(); return book.get(String(alias)) ?? null; },
    /** מספר אמיתי -> מה שנשלח לאתר: הכינוי אם ידוע; במצב localOnly קיצור לא הפיך; אחרת המספר עצמו (התנהגות קודמת). */
    toWire(from) {
      reload();
      const id = String(from ?? "");
      if (rev.has(id)) return rev.get(id);
      if (!localOnly || /@g\.us$/.test(id)) return id;
      return `unknown:${crypto.createHash("sha256").update(getSalt() + id).digest("hex").slice(0, 16)}`;
    },
  };
}

/** מיזוג קובץ ספר חדש לתוך הקיים (בלי למחוק רשומות). משמש את שורת הפקודה: node src/phonebook.js merge <קובץ> */
export function mergeBooks(targetFile, sourceFile) {
  const add = parseBook(fs.readFileSync(sourceFile, "utf8"));
  if (!add) throw new Error("הקובץ לא נראה כמו ספר טלפונים של הגשר");
  let cur = new Map();
  try { cur = parseBook(fs.readFileSync(targetFile, "utf8")) ?? new Map(); } catch { /* אין ספר עדיין */ }
  let added = 0;
  for (const [k, v] of add) { if (cur.get(k) !== v) added++; cur.set(k, v); }
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, JSON.stringify({ version: 1, entries: Object.fromEntries(cur) }, null, 2), { mode: 0o600 });
  return { total: cur.size, added };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === "merge") {
  const { loadConfig } = await import("./config.js");
  const cfg = loadConfig({ bridgeDir: path.dirname(path.dirname(fileURLToPath(import.meta.url))) });
  const r = mergeBooks(cfg.phonebookFile, path.resolve(process.argv[3] ?? ""));
  console.log(`הספר עודכן: ${r.total} מספרים (${r.added} חדשים או מעודכנים)`);
}
