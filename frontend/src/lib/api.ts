// "same-origin" = האתר וה-API על אותה כתובת (פריסה ציבורית)
const RAW_API = process.env.NEXT_PUBLIC_API_URL;
export const API_URL = RAW_API === "same-origin" ? "" : (RAW_API ?? "http://localhost:4000");

export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string[]>;
  requestId?: string;
  constructor(status: number, code: string, message: string, fields?: Record<string, string[]>, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requestId = requestId;
  }
}

interface Options {
  method?: string;
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
  /** "no-store" כשחייבים נתון עדכני (למשל תצוגת הלוגו מיד אחרי העלאה). בלי זה הדפדפן רשאי להשתמש בעותק עד דקה (Cache-Control של השרת). */
  cache?: RequestCache;
  /** כותרות נוספות (שלב 80: אסימון השחקן במשחק חי) */
  headers?: Record<string, string>;
}

/** שלב 91: מצב עוגייה (COOKIE_AUTH). האסימון בעוגיית HttpOnly, ובקשות כתיבה שולחות X-CSRF-Token מעוגיית maoz_csrf */
export function csrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = /(?:^|;\s*)maoz_csrf=([^;]+)/.exec(document.cookie);
  return m ? decodeURIComponent(m[1]) : null;
}
let refreshing: Promise<boolean> | null = null;
/** חידוש אסימון הגישה הקצר (פעם אחת לכל הבקשות שנכשלו יחד) */
export function refreshCookieSession(): Promise<boolean> {
  refreshing ??= fetch(API_URL + "/api/auth/refresh", { method: "POST", headers: { "X-CSRF-Token": csrfToken() ?? "" } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => window.setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

/** שלב 91: אישור מחדש בסיסמה לפעולה רגישה. רכיב ReauthHost רושם כאן פונקציה שפותחת חלון סיסמה ומחזירה האם אושר */
let reauthAsk: (() => Promise<boolean>) | null = null;
export function setReauthHandler(fn: (() => Promise<boolean>) | null) {
  reauthAsk = fn;
}

// שלב 146: בקשת GET שכבר בדרך לא נשלחת שוב. כמה רכיבים באותו עמוד שואלים את אותו הדבר (קבועי האתר, ההתראות, מצב השרת),
// ועד עכשיו כל אחד שלח בקשה משלו: בכל עמוד 2 עד 5 בקשות כפולות. עכשיו כולם מקבלים את אותה תשובה (כל אחד עותק משלו, כדי שאף רכיב לא ישנה לאחר את הנתונים).
// לא משתפים כשיש signal (ביטול של רכיב אחד לא יפיל את האחרים), cache (מי שמבקש "no-store" רוצה נתון טרי) או כותרות מיוחדות (אסימון שחקן).
const inflight = new Map<string, Promise<unknown>>();
const recent = new Map<string, { at: number; value: unknown }>();
/** תשובות שלא משתנות בזמן שהעמוד פתוח (קבועי האתר): אפשר להשתמש בתשובה שכבר התקבלה, לכמה שניות. הנתיב חייב להיות זהה, בלי פרמטרים. */
const STATIC_TTL_MS: Record<string, number> = { "/api/meta": 30_000, "/api/kinds": 60_000 };

export function api<T>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const shareable = (opts.method ?? "GET") === "GET" && !opts.signal && !opts.cache && !opts.headers && !retried;
  if (!shareable) return send<T>(path, opts, retried);
  const key = `${opts.token ?? ""}\n${path}`;
  const ttl = STATIC_TTL_MS[path];
  if (ttl) {
    const hit = recent.get(key);
    if (hit && Date.now() - hit.at < ttl) return Promise.resolve(structuredClone(hit.value) as T);
  }
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running.then((v) => structuredClone(v));
  const p = send<T>(path, opts, retried);
  inflight.set(key, p);
  const settle = () => {
    if (inflight.get(key) === p) inflight.delete(key);
  };
  p.then((v) => {
    if (ttl) recent.set(key, { at: Date.now(), value: structuredClone(v) });
    settle();
  }, settle);
  return p;
}

async function send<T>(path: string, opts: Options = {}, retried = false): Promise<T> {
  const { method = "GET", body, token, signal, cache, headers } = opts;
  const csrf = method !== "GET" && method !== "HEAD" ? csrfToken() : null;
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      signal,
      ...(cache ? { cache } : {}),
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        // העמוד שבו המבקר נמצא, לסטטיסטיקת המבקרים (נתיב בלבד, בלי פרטים אישיים). לא בדפי משחק חי: הכתובת שם כוללת את קוד החדר
        ...(typeof window !== "undefined" && !window.location.pathname.startsWith("/play") && /^\/[\w\-./%~]*$/.test(window.location.pathname) ? { "X-Page": window.location.pathname.slice(0, 100) } : {}),
        ...(headers ?? {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת. בדקו את האינטרנט ונסו שוב. אם האתר היה לא פעיל זמן מה, הוא מתעורר וייקח כחצי דקה.");
  }
  if (!res.ok) {
    let data: { error?: { code?: string; message?: string; fields?: Record<string, string[]>; requestId?: string } } = {};
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    // מצב עוגייה: אסימון הגישה קצר (15 דקות). מחדשים פעם אחת ומנסים שוב
    if (res.status === 401 && token === "cookie" && !retried && !path.startsWith("/api/auth/") && (await refreshCookieSession())) return send<T>(path, opts, true);
    // פעולה רגישה: מבקשים סיסמה פעם אחת ומנסים שוב
    if (res.status === 403 && data.error?.code === "REAUTH_REQUIRED" && !retried && reauthAsk && (await reauthAsk())) return send<T>(path, opts, true);
    // התחברות שפגה: מודיעים ל-Providers כדי לנקות ולהציג הודעה ברורה
    if (res.status === 401 && token && data.error?.message === "נדרשת התחברות" && typeof window !== "undefined" && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event("scout:session-expired"));
    throw new ApiError(res.status, data.error?.code ?? "ERROR", data.error?.message ?? "אירעה שגיאה", data.error?.fields, data.error?.requestId ?? res.headers.get("x-request-id") ?? undefined);
  }
  return (await res.json()) as T;
}

export async function downloadDocx(id: number, title: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/activities/${id}/export/docx`);
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  if (!res.ok) throw new ApiError(res.status, "EXPORT", "ייצוא הקובץ נכשל");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoking immediately can cancel the download in some browsers
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  try {
    if (!localStorage.getItem("scout.celebrated")) {
      localStorage.setItem("scout.celebrated", "1");
      window.dispatchEvent(new Event("scout:celebrate"));
    }
  } catch {}
}

/** כותרות להעלאת קובץ: מי שמחובר שולח את האסימון, והשרת מאפשר לו קובץ עד 3MB (לאורח עד 400KB). */
function uploadHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/octet-stream" };
  try {
    const raw = window.sessionStorage.getItem("scout.session") ?? window.localStorage.getItem("scout.session");
    const t = raw ? (JSON.parse(raw) as { token?: unknown }).token : null;
    if (typeof t === "string" && t) h.Authorization = `Bearer ${t}`;
  } catch {}
  return h;
}

/** Sends a Word/txt file to the server and gets its plain text back. */
export async function extractStyleFile<T>(file: File): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/style/extract?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: uploadHeaders(), body: file });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "ERROR", data?.error?.message ?? "קריאת הקובץ נכשלה");
  return data as T;
}

/** הודעת שגיאה למשתמש. בתקלת שרת מוסיפים קוד שאפשר להעביר למנהל. */
export const errorMessage = (e: unknown): string => {
  if (e instanceof ApiError && e.status >= 500 && e.requestId) return `${e.message} (קוד תקלה: ${e.requestId})`;
  // שלב 148: בשגיאת אימות מוסיפים גם את מה שצריך לתקן (הודעות השדות בעברית, עד שלוש) —
  // עד עכשיו המשתמש ראה רק "הנתונים שנשלחו אינם תקינים" בלי לדעת איזה שדה.
  if (e instanceof ApiError && e.code === "VALIDATION") {
    const lines = hebrewFieldLines(e);
    if (lines.length) return `${e.message}: ${lines.join("; ")}`;
  }
  return e instanceof Error ? e.message : "אירעה שגיאה";
};

/** הודעות שדה מהשרת שכתובות בעברית (ברירות המחדל של הספרייה באנגלית ולא יועילו לקורא), בלי כפילויות, עד `max`. */
export function hebrewFieldLines(e: unknown, max = 3): string[] {
  if (!(e instanceof ApiError) || !e.fields) return [];
  const out: string[] = [];
  for (const m of Object.values(e.fields).flat()) {
    if (/[\u0590-\u05FF]/.test(m) && !out.includes(m)) out.push(m);
    if (out.length >= max) break;
  }
  return out;
}

/** Flattens server field errors into one list of readable lines. */
export function fieldErrorLines(e: unknown): string[] {
  if (e instanceof ApiError && e.fields) return Object.values(e.fields).flat();
  return [];
}

export const fmtDate = (iso: string): string => new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

export function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

/** Downloads one Word booklet that holds several activities. */
export async function downloadBooklet(ids: number[], title: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/export/booklet`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, title }) });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  if (!res.ok) throw new ApiError(res.status, "EXPORT", "יצירת החוברת נכשלה");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title || "חוברת פעולות"}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export interface ParsedDoc {
  title: string;
  ageGroup: string | null;
  leadingValue: string;
  equipment: string;
  safetyNotes: string;
  stages: { name: string; minutes: number; layer: string; content: string }[];
  durationMin: number;
  warnings: string[];
  /** שלב 74: דוח מוכנות לפרסום (חסר בטיוטות שנוצרו מצילום) */
  report?: import("./lab74").ImportReport;
}

/** Sends one Word or text file to the server and gets a parsed activity draft back. */
export async function parseImportFile(file: File): Promise<ParsedDoc> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/activities/import-file?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: uploadHeaders(), body: file });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "EXTRACT", data?.error?.message ?? "לא הצלחתי לקרוא את הקובץ");
  return data as ParsedDoc;
}

/** POST that returns a file; saves it with the given name. */
export async function postDownload(path: string, token: string | null, body: unknown, filename: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  if (!res.ok) throw new ApiError(res.status, "EXPORT", "יצירת הקובץ נכשלה");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
