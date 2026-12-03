"use client";

// שלב 78: אחסון מקומי בטוח (localStorage) עם ניקוי קלט. כל הנתונים הרגישים של מצב שטח (ספירות, חתימות, קשר חירום)
// נשארים כאן, במכשיר, ולא עוברים לשרת. כשהאחסון חסום, הכול ממשיך לעבוד בזיכרון.
import { useCallback, useEffect, useRef, useState } from "react";
import { storageGet, storageSet } from "@/lib/api";

export function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* אחסון חסום */
  }
}

/** state שנשמר ב-localStorage. `sanitize` מנקה מה שנקרא (אחסון הוא קלט לא אמין). מחזיר גם `ready` אחרי הקריאה הראשונה. */
export function useLocal<T>(key: string, initial: T, sanitize?: (raw: unknown) => T): [T, (v: T | ((p: T) => T)) => void, boolean] {
  const [val, setVal] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  const keyRef = useRef(key);
  const initRef = useRef(initial);
  const cleanRef = useRef(sanitize);
  cleanRef.current = sanitize;
  keyRef.current = key;

  useEffect(() => {
    let next = initRef.current;
    try {
      const raw = storageGet(key);
      if (raw) next = cleanRef.current ? cleanRef.current(JSON.parse(raw)) : (JSON.parse(raw) as T);
    } catch {
      next = initRef.current;
    }
    setVal(next);
    setReady(true);
  }, [key]);

  const set = useCallback((v: T | ((p: T) => T)) => {
    setVal((prev) => {
      const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
      storageSet(keyRef.current, JSON.stringify(next));
      return next;
    });
  }, []);
  return [val, set, ready];
}

export const num = (x: unknown, min: number, max: number, dflt: number): number => {
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : dflt;
};
export const str = (x: unknown, max: number): string => (typeof x === "string" ? x.slice(0, max) : "");

/** מחרוזת קצרה לשעה "HH:MM" לפי שעון ישראל, לתצוגה. */
export const hhmm = (ms: number): string => new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Jerusalem" }).format(new Date(ms));

/** רטט קצר: לא כל מכשיר תומך, ולכן בלי שגיאות. */
export const buzz = (pattern: number | number[] = [250, 120, 250]): void => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ללא תמיכה */
  }
};

/** מזהה אקראי קצר לרשומות מקומיות. */
export const uid = (): string => `${Date.now().toString(36)}${Math.floor(Math.random() * 1679616).toString(36)}`;

/**
 * הדפסה של גיליון נפרד (קשר חירום, רשימת הצהרות): מציגים את הגיליון רק בזמן ההדפסה, וה-CSS מסתיר את שאר הדף (html.f78-printing).
 * מחזיר [printing, start]. מרנדרים את הגיליון כש-printing נכון.
 */
export function usePrint(): [boolean, () => void] {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const root = document.documentElement;
    root.classList.add("f78-printing");
    const done = () => {
      root.classList.remove("f78-printing");
      setPrinting(false);
    };
    window.addEventListener("afterprint", done, { once: true });
    const t = window.setTimeout(() => {
      try {
        window.print();
      } catch {
        done();
      }
    }, 80);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", done);
      root.classList.remove("f78-printing");
    };
  }, [printing]);
  return [printing, () => setPrinting(true)];
}

/**
 * מחלקה על <html> שנשמרת במכשיר (למשל מצב לילה אדום או חיסכון בנתונים).
 * resetOnUnmount: מוריד את המחלקה כשעוזבים את המסך (מצב לילה אדום לא נשאר בשאר האתר).
 */
export function useHtmlClass(cls: string, key: string, resetOnUnmount: boolean): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    if (resetOnUnmount) {
      let saved = false;
      try {
        saved = window.localStorage.getItem(key) === "1";
      } catch {
        /* אין אחסון: כבוי */
      }
      root.classList.toggle(cls, saved);
      setOn(saved);
      return () => root.classList.remove(cls);
    }
    const sync = () => setOn(root.classList.contains(cls));
    sync();
    window.addEventListener("scout:appearance", sync);
    return () => window.removeEventListener("scout:appearance", sync);
  }, [cls, key, resetOnUnmount]);
  const toggle = useCallback(() => {
    setOn((v) => {
      document.documentElement.classList.toggle(cls, !v);
      try {
        window.localStorage.setItem(key, v ? "0" : "1");
      } catch {
        /* לא נשמר */
      }
      return !v;
    });
  }, [cls, key]);
  return [on, toggle];
}
