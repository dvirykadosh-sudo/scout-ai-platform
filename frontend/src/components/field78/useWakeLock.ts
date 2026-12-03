"use client";

// שלב 78: מסך דלוק בזמן פעילות (Screen Wake Lock). לא כל דפדפן תומך, והמערכת יכולה לשחרר את הנעילה (סוללה חלשה, מעבר בין לשוניות),
// ולכן הסטטוס אמיתי: `held` נכון רק כשהנעילה פעילה בפועל, ונתפסת מחדש כשחוזרים לדף.
import { useEffect, useRef, useState } from "react";

export function useWakeLock(active: boolean): { supported: boolean; held: boolean } {
  const [supported, setSupported] = useState(false);
  const [held, setHeld] = useState(false);
  const sentinel = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    setSupported(typeof navigator !== "undefined" && "wakeLock" in navigator);
  }, []);

  useEffect(() => {
    if (!active || !supported) {
      setHeld(false);
      return;
    }
    let cancelled = false;
    const acquire = async () => {
      if (sentinel.current) return;
      try {
        const s = await navigator.wakeLock.request("screen");
        if (cancelled) {
          s.release().catch(() => {});
          return;
        }
        sentinel.current = s;
        setHeld(true);
        s.addEventListener("release", () => {
          if (sentinel.current === s) {
            sentinel.current = null;
            setHeld(false);
          }
        });
      } catch {
        setHeld(false);
      }
    };
    void acquire();
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel.current?.release().catch(() => {});
      sentinel.current = null;
      setHeld(false);
    };
  }, [active, supported]);

  return { supported, held };
}
