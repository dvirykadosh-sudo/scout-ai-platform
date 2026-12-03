"use client";

// שלב 89: פס המצב (אין חיבור, עודכן, תחזוקה). הועבר מ-SystemParts, שבו יושבים גם כלי האדמין הכבדים.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export function StatusBanners() {
  const [offline, setOffline] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [maint, setMaint] = useState("");
  const first = useRef<string | null>(null);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    setOffline(!navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const h = await api<{ boot?: string; startedAt?: string; maintenance?: string }>("/api/health");
        const bootId = h.boot ?? h.startedAt;
        if (stop || !bootId) return;
        setMaint(h.maintenance ?? "");
        if (first.current === null) first.current = bootId;
        else if (first.current !== bootId) setUpdated(true);
      } catch {
        /* ignore */
      }
    };
    void poll();
    const id = window.setInterval(poll, 2 * 60 * 1000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, []);
  // שלב 82: הודעה מוקדמת על תחזוקה מתוזמנת (עד 72 שעות לפני)
  const [notice, setNotice] = useState<{ state: string; startsAt?: string; endsAt?: string; message?: string } | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () =>
      api<{ state: string; startsAt?: string; endsAt?: string; message?: string }>("/api/t82/maintenance-notice")
        .then((n) => !stop && setNotice(n))
        .catch(() => {});
    void load();
    const id = window.setInterval(load, 10 * 60 * 1000);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, []);
  const when = (s?: string) => (s ? new Date(s).toLocaleString("he-IL", { weekday: "long", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" }) : "");
  if (!offline && !updated && !maint && notice?.state === "before")
    return (
      <div className="status-banner" role="status">
        תחזוקה מתוזמנת: {when(notice.startsAt)} עד {when(notice.endsAt)}. בזמן הזה אפשר לקרוא, אבל לא לשמור.{notice.message ? ` ${notice.message}` : ""}
      </div>
    );
  if (!offline && !updated && !maint) return null;
  return (
    <div className="status-banner" role="status">
      {maint ? `האתר בתחזוקה: ${maint}. אפשר לקרוא, אבל לא לשמור שינויים.` : offline ? "אין חיבור לאינטרנט. מה שכבר נטען עדיין זמין, אבל שמירה וחיפוש יחכו לחיבור." : (
        <>
          האתר עודכן או הופעל מחדש. <button className="btn btn-small" type="button" onClick={() => location.reload()}>רענון</button>
        </>
      )}
    </div>
  );
}

