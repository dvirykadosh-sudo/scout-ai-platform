"use client";

// שלב 78: דף מיקום זמני לצוות. מציג נקודה אחת עם ניווט, ופג כעבור כמה שעות. בלי חשבון, בלי מעקב, בלי היסטוריה.
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { gmapsUrl, wazeUrl } from "@/lib/field78";
import { Skeleton } from "./ui";

interface Loc {
  lat: number;
  lon: number;
  label: string;
  updatedAt: string | number;
  expiresAt: number;
  minutesLeft: number;
}

const left = (m: number): string => {
  if (m < 1) return "פחות מדקה";
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h ? `${h} שעות` : ""}${h && mm ? " ו-" : ""}${mm ? `${mm} דקות` : ""}`;
};

export function LocPage() {
  const { token } = useParams<{ token: string }>();
  const [loc, setLoc] = useState<Loc | null>(null);
  const [gone, setGone] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      setLoc(await api<Loc>(`/api/field78/loc/${encodeURIComponent(token)}`, { cache: "no-store" }));
      setErr("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setGone(true);
      else setErr(errorMessage(e));
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);
  // רענון כל דקה, חוץ ממצב חיסכון בנתונים
  useEffect(() => {
    if (gone || document.documentElement.classList.contains("saver")) return;
    const t = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(t);
  }, [gone, load]);

  if (gone)
    return (
      <div className="card f78-public" role="status">
        <h1>הקישור פג או בוטל</h1>
        <p>קישורי מיקום זמניים נמחקים אחרי כמה שעות. בקשו מהמדריך קישור חדש.</p>
      </div>
    );
  if (err)
    return (
      <div className="card f78-public error-box" role="alert">
        <p>{err}</p>
        <button type="button" className="btn" onClick={() => void load()}>
          ניסיון חוזר
        </button>
      </div>
    );
  if (!loc)
    return (
      <div className="card f78-public">
        <Skeleton lines={3} inline />
      </div>
    );

  const c = { lat: loc.lat, lon: loc.lon };
  return (
    <div className="card f78-public">
      <h1>{loc.label || "נקודת מפגש"}</h1>
      <p className="f78-coords" dir="ltr">
        {loc.lat.toFixed(5)}, {loc.lon.toFixed(5)}
      </p>
      <div className="actions">
        <a className="btn btn-primary field-btn" href={wazeUrl(c)} target="_blank" rel="noopener noreferrer">
          ניווט ב-Waze
        </a>
        <a className="btn field-btn" href={gmapsUrl(c)} target="_blank" rel="noopener noreferrer">
          ניווט ב-Google Maps
        </a>
      </div>
      <p className="hint" role="status">
        הקישור תקף עוד {left(loc.minutesLeft)}. זו נקודה שהמדריך קבע, לא מעקב אחרי אנשים.
      </p>
    </div>
  );
}
