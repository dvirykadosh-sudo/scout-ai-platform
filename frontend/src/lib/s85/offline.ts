"use client";

// שלב 85: עבודה בלי קליטה בצד המכשיר.
//  • פעולות שנפתחו לאחרונה (עד 30) ומועדפות נשמרות במכשיר, ועמוד הפעולה ומצב השטח נפתחים מהן כשאין רשת.
//  • תור שינויים: כתיבה שנכשלה בגלל רשת נשמרת עם מפתח כפילות (Idempotency-Key), ונשלחת כשהקליטה חוזרת. השרת מבצע כל שינוי פעם אחת.
import { API_URL, ApiError, api } from "@/lib/api";
import type { Activity } from "@/lib/types";
import { idbAll, idbDel, idbGet, idbPut } from "./idb";

const RECENT_MAX = 30;
export interface Saved {
  id: number;
  activity: Activity;
  savedAt: number;
  pinned: boolean;
}
export interface OutItem {
  key: string;
  method: "POST" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  label: string;
  at: number;
  tries: number;
  lastError?: string;
}

const emit = () => {
  try {
    window.dispatchEvent(new Event("maoz:outbox"));
  } catch {
    /* ignore */
  }
};

export async function saveActivity(a: Activity, pinned = false) {
  const prev = await idbGet<Saved>("activities", a.id);
  await idbPut("activities", { id: a.id, activity: a, savedAt: Date.now(), pinned: pinned || !!prev?.pinned });
  // שומרים רק 30 אחרונות שאינן מועדפות
  const all = (await idbAll<Saved>("activities")).filter((x) => !x.pinned).sort((x, y) => y.savedAt - x.savedAt);
  for (const old of all.slice(RECENT_MAX)) await idbDel("activities", old.id);
}
export const savedActivity = (id: number) => idbGet<Saved>("activities", id);
export const savedList = async () => (await idbAll<Saved>("activities")).sort((x, y) => Number(y.pinned) - Number(x.pinned) || y.savedAt - x.savedAt);
export async function unpin(id: number) {
  const s = await idbGet<Saved>("activities", id);
  if (s) await idbPut("activities", { ...s, pinned: false });
}

/** שמירת כל המועדפות במכשיר (פעולה אחת לכל מועדפת) */
export async function pinFavorites(ids: number[]) {
  let ok = 0;
  for (const id of ids.slice(0, 60)) {
    try {
      const a = await api<Activity>(`/api/activities/${id}`);
      await saveActivity(a, true);
      ok++;
    } catch {
      /* פעולה שנמחקה */
    }
  }
  return ok;
}

export const newKey = () => {
  try {
    return crypto.randomUUID().replace(/-/g, "");
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  }
};
export const outbox = async () => (await idbAll<OutItem>("outbox")).sort((a, b) => a.at - b.at);

/** כתיבה עם תור: מנסה עכשיו; אם אין רשת, שומר בתור ומחזיר {queued:true}. שגיאת קלט מהשרת נזרקת כרגיל. */
export async function sendOrQueue<T>(o: { method: OutItem["method"]; path: string; body?: unknown; token: string | null | undefined; label: string }): Promise<T | { queued: true }> {
  const key = newKey();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    await idbPut("outbox", { key, method: o.method, path: o.path, body: o.body, label: o.label, at: Date.now(), tries: 0 } satisfies OutItem);
    emit();
    return { queued: true };
  }
  try {
    return await api<T>(o.path, { method: o.method, body: o.body, token: o.token ?? undefined, headers: { "Idempotency-Key": key } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) {
      await idbPut("outbox", { key, method: o.method, path: o.path, body: o.body, label: o.label, at: Date.now(), tries: 1 } satisfies OutItem);
      emit();
      return { queued: true };
    }
    throw e;
  }
}

let flushing = false;
/** שולח את התור לפי הסדר. כל פריט עם אותו מפתח, כך שגם אם נשלח פעמיים, השרת מבצע אותו פעם אחת. */
export async function flushOutbox(token: string | null | undefined): Promise<{ sent: number; failed: number; left: number }> {
  if (flushing || !token) return { sent: 0, failed: 0, left: (await outbox()).length };
  flushing = true;
  let sent = 0;
  let failed = 0;
  try {
    for (const it of await outbox()) {
      try {
        const r = await fetch(API_URL + it.path, { method: it.method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "Idempotency-Key": it.key }, body: it.body === undefined ? undefined : JSON.stringify(it.body) });
        if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 408 && r.status !== 429)) {
          // הצליח, או נדחה סופית (למשל פעולה שנמחקה): יוצא מהתור. שגיאה סופית נרשמת להודעה
          await idbDel("outbox", it.key);
          if (r.ok) sent++;
          else failed++;
        } else {
          await idbPut("outbox", { ...it, tries: it.tries + 1, lastError: `HTTP ${r.status}` });
          break; // השרת לא זמין: עוצרים ומנסים אחר כך, כדי לשמור על הסדר
        }
      } catch {
        await idbPut("outbox", { ...it, tries: it.tries + 1, lastError: "network" });
        break;
      }
    }
  } finally {
    flushing = false;
    emit();
  }
  return { sent, failed, left: (await outbox()).length };
}
export const dropOut = async (key: string) => {
  await idbDel("outbox", key);
  emit();
};
