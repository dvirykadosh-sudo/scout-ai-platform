"use client";

import { useState } from "react";
import { RSVP_LABEL, RSVP_MARK, addDays, blockMap, dayLabel, groupByDate, israelToday, weekLabel, weekStart, type CalEvent } from "@/lib/cal76";
import { clashText } from "@/lib/organizer";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";
import { LinkCreator } from "./Links";
import { useCalendar } from "./useCal";

interface Props {
  refreshKey: number;
  onEdit: (ev: CalEvent) => void;
  onSwap: (ev: CalEvent) => void;
  onDay: (date: string) => void;
  onAdd: (date: string) => void;
}

/** תצוגת שבוע: רשימה אנכית (נוחה בנייד, 390px בלי גלילה אופקית) שאפשר גם להדפיס. */
export function Week({ refreshKey, onEdit, onSwap, onDay, onAdd }: Props) {
  const { token } = useAuth();
  const [start, setStart] = useState(() => weekStart(israelToday()));
  const [share, setShare] = useState(false);
  const end = addDays(start, 6);
  const { data, error } = useCalendar(token, start, end);
  void refreshKey;

  const byDate = groupByDate(data?.events ?? []);
  const notes = groupByDate(data?.notes ?? []);
  const hol = groupByDate(data?.holidays ?? []);
  const team = groupByDate(data?.team ?? []);
  const blocks = blockMap(data?.blocks ?? [], start, end);
  const today = data?.today ?? israelToday();

  return (
    <section className="card glass cal76-week printable" aria-labelledby="wk-title">
      <div className="cal-head no-print">
        <button type="button" className="btn" onClick={() => setStart(addDays(start, -7))} aria-label="השבוע הקודם">
          <span aria-hidden="true">›</span> הקודם
        </button>
        <h2 id="wk-title" className="section-title" aria-live="polite">
          השבוע: {weekLabel(start)}
        </h2>
        <button type="button" className="btn" onClick={() => setStart(addDays(start, 7))} aria-label="השבוע הבא">
          הבא <span aria-hidden="true">‹</span>
        </button>
      </div>
      <p className="print-only">
        <strong>השבוע שלי: {weekLabel(start)}</strong>
      </p>
      <p className="actions no-print">
        <button type="button" className="btn" onClick={() => setStart(weekStart(israelToday()))} disabled={start === weekStart(israelToday())}>
          לשבוע הנוכחי
        </button>
        <button type="button" className="btn" onClick={() => window.print()}>
          הדפסת השבוע
        </button>
        <button type="button" className="btn" aria-expanded={share} onClick={() => setShare((s) => !s)}>
          קישור למחליף
        </button>
      </p>
      {share && (
        <div className="cal76-share no-print">
          <p className="hint">למחליף שלא צריך להתחבר: קישור לצפייה בלבד בשיבוץ של שבוע (ושבועות סמוכים), בלי ההערות האישיות שלכם. אפשר לבטל בכל רגע בהגדרות היומן.</p>
          <LinkCreator kind="week" />
        </div>
      )}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <Skeleton lines={4} />}
      {data && (
        <ol className="cal76-agenda">
          {Array.from({ length: 7 }, (_, i) => {
            const date = addDays(start, i);
            const list = byDate.get(date) ?? [];
            const blk = blocks.get(date);
            return (
              <li key={date} className={`cal76-agenda-day${date === today ? " is-today" : ""}${blk ? " is-blocked" : ""}`}>
                <div className="cal76-agenda-head">
                  <h3>
                    <button type="button" className="link-btn" onClick={() => onDay(date)} aria-label={`פרטי ${dayLabel(date)}`}>
                      {dayLabel(date)}
                    </button>
                    {date === today && <span className="chip chip-accent"> היום</span>}
                  </h3>
                  <span className="no-print">
                    <button type="button" className="btn btn-small" onClick={() => onAdd(date)} aria-label={`הוספת אירוע ב${dayLabel(date)}`}>
                      + הוספה
                    </button>
                  </span>
                </div>
                {(hol.get(date) ?? []).map((h) => (
                  <span key={h.name} className="chip">
                    {h.name}
                    {h.rest ? " · יום חופש" : ""}
                  </span>
                ))}
                {(team.get(date) ?? []).map((t) => (
                  <span key={t.id} className="chip">
                    ⚑ אירוע שבט: {t.title}
                  </span>
                ))}
                {blk && <span className="chip">חסום: {blk.label}</span>}
                {list.length === 0 ? (
                  <p className="hint">אין פעולות.</p>
                ) : (
                  <ul className="plain-list cal76-agenda-list">
                    {list.map((e) => (
                      <li key={e.id}>
                        <div className="cal76-agenda-ev">
                          <strong>
                            {e.time ? <span className="cal-time">{e.time} </span> : null}
                            {e.title}
                          </strong>
                          <span className="hint">
                            {[
                              e.mine ? "" : `של ${e.owner}`,
                              e.groupLabel,
                              e.room ? `חדר: ${e.room}` : "",
                              e.gear.length ? `ציוד: ${e.gear.length}` : "",
                              e.durationMin ? `${e.durationMin} דק׳` : "",
                              e.seriesId ? "חוזרת" : "",
                              !e.mine && e.rsvp ? `${RSVP_MARK[e.rsvp]} ${RSVP_LABEL[e.rsvp]}` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {e.guides.length > 0 && <span className="hint">מדריכים: {e.guides.map((g) => `${g.name} ${RSVP_MARK[g.status]}`).join(", ")}</span>}
                          {e.clashes.length > 0 && <span className="warn-text">⚠ {e.clashes.map(clashText).join("; ")}</span>}
                        </div>
                        <span className="actions no-print">
                          {e.mine ? (
                            <>
                              <button type="button" className="btn btn-small" onClick={() => onEdit(e)}>
                                עריכה<span className="sr-only"> של {e.title}</span>
                              </button>
                              <button type="button" className="btn btn-small" onClick={() => onSwap(e)}>
                                החלפה<span className="sr-only"> של {e.title}</span>
                              </button>
                            </>
                          ) : (
                            <button type="button" className="btn btn-small" onClick={() => onDay(date)}>
                              תשובה<span className="sr-only"> על {e.title}</span>
                            </button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {(notes.get(date) ?? []).map((n) => (
                  <p key={n.id} className="cal76-agenda-note">
                    ✎ {n.text}
                  </p>
                ))}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
