"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { DAY_NAMES, MONTH_NAMES, blockMap, dayLabel, groupByDate, heatLevel, israelToday, monthGrid, monthRange, type YearData } from "@/lib/cal76";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";

/** תצוגת שנה: 12 חודשים, חגים ואירועי שבט, צפיפות לכל יום (מספר, לא צבע בלבד), חסימות ושעון קיץ. */
export function Year({ onDay, refreshKey }: { onDay: (date: string) => void; refreshKey: number }) {
  const { token } = useAuth();
  const [year, setYear] = useState(() => Number(israelToday().slice(0, 4)));
  const [data, setData] = useState<YearData | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    if (!token) return;
    api<YearData>(`/api/me/calendar/year?year=${year}`, { token, cache: "no-store" })
      .then((r) => {
        setData(r);
        setError("");
      })
      .catch((e) => setError(errorMessage(e)));
  }, [token, year]);
  useEffect(() => {
    setData(null);
    load();
  }, [load, refreshKey]);

  const holidays = groupByDate(data?.holidays ?? []);
  const team = groupByDate(data?.team ?? []);
  const blocks = data ? blockMap(data.blocks, `${year}-01-01`, `${year}-12-31`) : new Map();
  const ready = data && data.year === year;

  return (
    <section className="card glass cal76-year" aria-labelledby="yr-title">
      <div className="cal-head">
        <button type="button" className="btn" onClick={() => setYear((y) => y - 1)} aria-label="השנה הקודמת">
          <span aria-hidden="true">›</span> {year - 1}
        </button>
        <h2 id="yr-title" className="section-title" aria-live="polite">
          שנת {year}
        </h2>
        <button type="button" className="btn" onClick={() => setYear((y) => y + 1)} aria-label="השנה הבאה">
          {year + 1} <span aria-hidden="true">‹</span>
        </button>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!ready && !error && <Skeleton lines={4} />}
      {ready && data && (
        <>
          <p role="status">
            {data.total === 0 ? "עוד לא שובצו פעולות בשנה הזאת." : `${data.total} פעולות מתוכננות בשנת ${year}.`} מעבר לשעון קיץ: {dayLabel(data.dst.start)}. חזרה לשעון חורף: {dayLabel(data.dst.end)}.
          </p>
          <p className="hint cal76-legend">
            לכל יום עם תוכן יש כפתור. <strong>מספר</strong> = פעולות שלכם, <span aria-hidden="true">+</span> = משובצים אליכם, <span aria-hidden="true">◆</span> = חג, <span aria-hidden="true">⚑</span> = אירוע שבט, <span aria-hidden="true">✕</span> = חסום, <span aria-hidden="true">⚠</span> = התנגשות.
          </p>
          <div className="cal76-year-grid">
            {Array.from({ length: 12 }, (_, m) => {
              const { from, to } = monthRange(year, m);
              const inMonth = Object.entries(data.days).filter(([d]) => d >= from && d <= to).reduce((s, [, v]) => s + v.n, 0);
              return (
                <section key={m} className="cal76-mini" aria-labelledby={`yr-m${m}`}>
                  <h3 id={`yr-m${m}`}>
                    {MONTH_NAMES[m]} <span className="hint">{inMonth ? `${inMonth} פעולות` : ""}</span>
                  </h3>
                  <table className="cal76-mini-grid">
                    <caption className="sr-only">
                      {MONTH_NAMES[m]} {year}
                    </caption>
                    <thead>
                      <tr>
                        {DAY_NAMES.map((d) => (
                          <th key={d} scope="col">
                            {d}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {monthGrid(year, m).map((week, w) => (
                        <tr key={w}>
                          {week.map((key, i) => {
                            if (!key) return <td key={i} />;
                            const d = Number(key.slice(8));
                            const day = data.days[key];
                            const hol = holidays.get(key) ?? [];
                            const tm = team.get(key) ?? [];
                            const blk = blocks.get(key);
                            const extras = [...hol.map((h) => h.name), ...tm.map((t) => `אירוע שבט: ${t.title}`), ...(blk ? [`חסום: ${blk.label}`] : []), ...(key === data.dst.start ? ["מעבר לשעון קיץ"] : []), ...(key === data.dst.end ? ["חזרה לשעון חורף"] : [])];
                            const busy = !!day && (day.n > 0 || day.a > 0 || day.notes > 0);
                            const marks = `${day?.clash ? "⚠" : ""}${hol.length ? "◆" : ""}${tm.length ? "⚑" : ""}${blk ? "✕" : ""}${day?.a ? "+" : ""}`;
                            const level = heatLevel(day?.n ?? 0);
                            const cls = `cal76-ydot lv-${level}${key === data.today ? " is-today" : ""}${blk ? " is-blocked" : ""}${hol.some((h) => h.rest) ? " is-rest" : ""}`;
                            const interesting = busy || extras.length > 0;
                            return (
                              <td key={i}>
                                {interesting ? (
                                  <button
                                    type="button"
                                    className={cls}
                                    onClick={() => onDay(key)}
                                    aria-label={`${d} ב${MONTH_NAMES[m]}${day?.n ? `, ${day.n} פעולות` : ""}${day?.a ? `, ${day.a} משובצים אליכם` : ""}${day?.notes ? `, ${day.notes} הערות` : ""}${day?.clash ? ", יש התנגשות" : ""}${extras.length ? `. ${extras.join(", ")}` : ""}`}
                                  >
                                    <span aria-hidden="true">
                                      {d}
                                      <sup>{marks}</sup>
                                    </span>
                                  </button>
                                ) : (
                                  <span className={cls}>{d}</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
          {data.holidays.length > 0 && (
            <details className="cal76-holidays">
              <summary>רשימת החגים והמועדים של {year}</summary>
              <ul className="plain-list">
                {data.holidays.map((h) => (
                  <li key={h.date + h.name}>
                    <span>
                      <strong>{h.name}</strong> · {dayLabel(h.date)}
                      {h.rest ? " · יום חופש" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
