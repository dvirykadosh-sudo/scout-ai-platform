"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import type { CalendarData } from "@/lib/cal76";

/** נתוני יומן לטווח (עד 100 יום), עם רענון כל 45 שניות כשהלשונית פתוחה (התראת התנגשות חיה של שלב 71). */
export function useCalendar(token: string | null, from: string, to: string) {
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState("");
  const seq = useRef(0);

  const load = useCallback(() => {
    if (!token) return;
    const n = ++seq.current;
    api<CalendarData>(`/api/me/calendar?from=${from}&to=${to}`, { token, cache: "no-store" })
      .then((r) => {
        if (n !== seq.current) return; // תשובה ישנה שהגיעה אחרי בקשה חדשה יותר
        setData(r);
        setError("");
      })
      .catch((e) => {
        if (n !== seq.current) return;
        setError(e instanceof ApiError && e.status === 401 ? "ההתחברות פגה. התחברו מחדש באזור האישי" : errorMessage(e));
      });
  }, [token, from, to]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && load();
    const t = window.setInterval(tick, 45_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  return { data, error, reload: load };
}
