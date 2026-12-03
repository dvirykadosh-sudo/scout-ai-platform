"use client";

// שלב 85: רישום ה-service worker, אינדיקטור חיבור קבוע, סנכרון תור השינויים כשהקליטה חוזרת, והודעה "יש גרסה חדשה".
// האינדיקטור מופיע כשאין רשת, כשיש שינויים שמחכים, או לרגע כשהחיבור חוזר. במצב רגיל הוא לא תופס מקום.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushOutbox, outbox } from "@/lib/s85/offline";
import { useAuth } from "./Providers";

type Net = "online" | "offline" | "back";

export function PwaSupport() {
  const { token } = useAuth();
  const [net, setNet] = useState<Net>("online");
  const [pending, setPending] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [update, setUpdate] = useState<ServiceWorker | null>(null);
  const [note, setNote] = useState("");
  const backT = useRef<number | undefined>(undefined);
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  const count = useCallback(() => {
    void outbox().then((o) => setPending(o.length));
  }, []);
  const sync = useCallback(async () => {
    if (!navigator.onLine || !tokenRef.current) return;
    if (!(await outbox()).length) return;
    setSyncing(true);
    const r = await flushOutbox(tokenRef.current);
    setSyncing(false);
    setPending(r.left);
    if (r.sent || r.failed) setNote(r.failed ? `נשלחו ${r.sent} שינויים, ${r.failed} נדחו (למשל פריט שנמחק בינתיים)` : `נשלחו ${r.sent} שינויים שנשמרו בלי קליטה`);
  }, []);

  useEffect(() => {
    // service worker: רק בייצור. גרסה חדשה מחכה להסכמה, כדי לא להחליף קוד באמצע פעולה
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          const watch = (w: ServiceWorker | null) => {
            if (!w) return;
            w.addEventListener("statechange", () => {
              if (w.state === "installed" && navigator.serviceWorker.controller) setUpdate(w);
            });
          };
          if (reg.waiting && navigator.serviceWorker.controller) setUpdate(reg.waiting);
          reg.addEventListener("updatefound", () => watch(reg.installing));
          // בדיקה שקטה לעדכון פעם בשעה, ובחזרה ללשונית
          const check = () => void reg.update().catch(() => {});
          const t = window.setInterval(check, 3_600_000);
          document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
          return () => window.clearInterval(t);
        })
        .catch(() => {});
      // רענון רק כשגרסה חדשה החליפה גרסה קודמת (אחרי "רענון לגרסה החדשה"), לא בהתקנה הראשונה
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloaded || !hadController) return;
        reloaded = true;
        window.location.reload();
      });
    }
    const on = () => {
      setNet("back");
      window.clearTimeout(backT.current);
      backT.current = window.setTimeout(() => setNet("online"), 4000);
      void sync();
    };
    const off = () => setNet("offline");
    if (!navigator.onLine) setNet("offline");
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("maoz:outbox", count);
    count();
    void sync();
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("maoz:outbox", count);
      window.clearTimeout(backT.current);
    };
  }, [count, sync]);
  useEffect(() => {
    if (token) void sync();
  }, [token, sync]);
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(""), 6000);
    return () => window.clearTimeout(t);
  }, [note]);

  const show = net !== "online" || pending > 0 || syncing || !!note;
  return (
    <>
      {show && (
        <div className={`s85-net no-print is-${net}`} role="status" aria-live="polite">
          <span className="s85-dot" aria-hidden="true" />
          <span>
            {net === "offline"
              ? `אין חיבור לאינטרנט. פעולות שנשמרו במכשיר עובדות${pending ? `, ו-${pending} שינויים מחכים לקליטה` : ""}.`
              : syncing
                ? `החיבור חזר. שולח ${pending} שינויים...`
                : note
                  ? note
                  : pending
                    ? `${pending} שינויים מחכים לשליחה`
                    : "החיבור חזר"}
          </span>
          <Link href="/device" className="s85-net-link">
            במכשיר
          </Link>
        </div>
      )}
      {update && (
        <div className="s85-update no-print" role="status">
          <span>יש גרסה חדשה של האתר.</span>
          <button type="button" className="btn btn-small btn-primary" onClick={() => update.postMessage("skip-waiting")}>
            רענון לגרסה החדשה
          </button>
          <button type="button" className="btn btn-small ghost" onClick={() => setUpdate(null)}>
            אחר כך
          </button>
        </div>
      )}
    </>
  );
}
