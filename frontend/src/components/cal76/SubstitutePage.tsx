"use client";

import { useEffect, useState } from "react";
import { ApiError, api, errorMessage, fmtDate } from "@/lib/api";
import { weekLabel } from "@/lib/cal76";
import { Skeleton } from "../ui";

interface Share {
  owner: string;
  label: string;
  weekStart: string;
  weekEnd: string;
  prev: string;
  next: string;
  expiresAt: string | null;
  days: { date: string; label: string; events: { title: string; time: string; durationMin: number | null; groupLabel: string; room: string; gear: string[]; activityId: number | null }[] }[];
}

/** עמוד המחליף: צפייה בלבד בשיבוץ שבוע, בלי התחברות ובלי הערות אישיות. נפתח בקישור סודי שהמדריך יצר. */
export function SubstitutePage({ token }: { token: string }) {
  const [date, setDate] = useState("");
  const [data, setData] = useState<Share | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setError("");
    api<Share>(`/api/share/week/${encodeURIComponent(token)}${date ? `?date=${date}` : ""}`, { cache: "no-store" })
      .then((r) => live && setData(r))
      .catch((e) => live && setError(e instanceof ApiError && e.status === 404 ? "הקישור לא תקין או שפג תוקפו. בקשו מהמדריך קישור חדש." : errorMessage(e)));
    return () => {
      live = false;
    };
  }, [token, date]);

  return (
    <div className="sub76 printable">
      <h1>שיבוץ השבוע{data ? ` של ${data.owner}` : ""}</h1>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <Skeleton lines={4} />}
      {data && (
        <>
          <p className="hint">
            {data.label ? `${data.label} · ` : ""}צפייה בלבד. {data.expiresAt ? `הקישור תקף עד ${fmtDate(data.expiresAt)}.` : ""}
          </p>
          <div className="sub76-nav no-print">
            <button type="button" className="btn" onClick={() => setDate(data.prev)} aria-label="השבוע הקודם">
              <span aria-hidden="true">›</span> הקודם
            </button>
            <h2 className="section-title" aria-live="polite">
              {weekLabel(data.weekStart)}
            </h2>
            <button type="button" className="btn" onClick={() => setDate(data.next)} aria-label="השבוע הבא">
              הבא <span aria-hidden="true">‹</span>
            </button>
          </div>
          <p className="print-only">
            <strong>{weekLabel(data.weekStart)}</strong>
          </p>
          <p className="actions no-print">
            <button type="button" className="btn" onClick={() => window.print()}>
              הדפסה
            </button>
          </p>
          <ol className="cal76-agenda">
            {data.days.map((d) => (
              <li key={d.date} className="cal76-agenda-day">
                <div className="cal76-agenda-head">
                  <h3>{d.label}</h3>
                </div>
                {d.events.length === 0 ? (
                  <p className="hint">אין פעולות.</p>
                ) : (
                  <ul className="plain-list cal76-agenda-list">
                    {d.events.map((e, i) => (
                      <li key={i}>
                        <div className="cal76-agenda-ev">
                          <strong>
                            {e.time ? <span className="cal-time">{e.time} </span> : null}
                            {e.title}
                          </strong>
                          <span className="hint">{[e.groupLabel, e.room ? `חדר: ${e.room}` : "", e.durationMin ? `${e.durationMin} דק׳` : ""].filter(Boolean).join(" · ")}</span>
                          {e.gear.length > 0 && <span className="hint">ציוד: {e.gear.join(", ")}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
