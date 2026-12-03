"use client";

// שלב 80: סקירה חוזרת של מצב המשחק (polling, לא חיבור פתוח, כדי שיעבוד גם מאחורי כל רשת ושרת).
// מאט כשהלשונית מוסתרת, מאט שוב אחרי שגיאות רשת, ונעצר בשגיאה שאין טעם לנסות שוב (חדר לא קיים, הוצאתם מהחדר).
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { clockOffset } from "@/lib/quiz80";

export interface PollState<T> {
  data: T | null;
  error: Error | null;
  /** הפרש השעון בין השרת למכשיר, באלפיות שנייה */
  offset: number;
  /** נכשלו כמה בקשות ברצף: מציגים "החיבור איטי" */
  slow: boolean;
  stopped: boolean;
  refresh: () => void;
  setData: (d: T | null) => void;
}

/**
 * fetcher מחזיר נתון חדש, או null כשלא השתנה כלום (ואז נשאר הנתון הקודם).
 * enabled=false משהה את הסקירה.
 */
export function usePoll<T extends { serverNow?: number }>(fetcher: (signal: AbortSignal) => Promise<T | null>, baseMs: number, enabled = true): PollState<T> {
  const [data, setDataState] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [offset, setOffset] = useState(0);
  const [fails, setFails] = useState(0);
  const [stopped, setStopped] = useState(false);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer = 0;
    let ctl: AbortController | null = null;
    let failCount = 0;
    const run = async () => {
      ctl = new AbortController();
      let next = baseMs;
      try {
        const got = await fetchRef.current(ctl.signal);
        if (!live) return;
        const at = Date.now();
        if (got) {
          setDataState(got);
          if (typeof got.serverNow === "number") setOffset(clockOffset(got.serverNow, at));
        }
        failCount = 0;
        setFails(0);
        setError(null);
      } catch (e) {
        if (!live || (e instanceof DOMException && e.name === "AbortError")) return;
        const status = e instanceof ApiError ? e.status : 0;
        setError(e as Error);
        if (status >= 400 && status < 500 && status !== 429 && status !== 408) {
          setStopped(true);
          return;
        }
        failCount++;
        setFails(failCount);
        next = Math.min(8000, baseMs * 2 ** Math.min(failCount, 4));
      }
      if (typeof document !== "undefined" && document.hidden) next = Math.max(next, 4000);
      timer = window.setTimeout(run, next);
    };
    kick.current = () => {
      window.clearTimeout(timer);
      ctl?.abort();
      void run();
    };
    const onVisible = () => {
      if (!document.hidden) kick.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    void run();
    return () => {
      live = false;
      window.clearTimeout(timer);
      ctl?.abort();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [baseMs, enabled]);

  const refresh = useCallback(() => kick.current(), []);
  return { data, error, offset, slow: fails >= 2, stopped, refresh, setData: setDataState };
}

/** שעון שמתעדכן כמה פעמים בשנייה כל עוד active, לספירה לאחור ולטיימר. */
export function useNow(active: boolean, ms = 200): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
  return now;
}
