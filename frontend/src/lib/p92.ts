// שלב 92: העדפות פרטיות מקומיות (במכשיר) והורדה מאובטחת
import { API_URL, ApiError } from "./api";

export const NO_NAMES_KEY = "maoz-no-names";
export const NO_TELEMETRY_KEY = "maoz-no-telemetry";
export function readFlag(k: string): boolean {
  try {
    return window.localStorage.getItem(k) === "1";
  } catch {
    return false;
  }
}
export function writeFlag(k: string, on: boolean) {
  try {
    if (on) window.localStorage.setItem(k, "1");
    else window.localStorage.removeItem(k);
  } catch {
    /* אחסון חסום */
  }
}
/** האם לשלוח מדדי ביצועים ודיווחי שגיאות (המשתמש יכול לכבות) */
export const telemetryAllowed = () => typeof window !== "undefined" && !readFlag(NO_TELEMETRY_KEY);

/** הורדת קובץ מנתיב מוגן (GET עם אסימון) */
export async function getDownload(path: string, token: string | null, filename: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, { headers: token && token !== "cookie" ? { Authorization: `Bearer ${token}` } : {}, cache: "no-store" });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  if (!res.ok) throw new ApiError(res.status, "EXPORT", "ההורדה נכשלה");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
