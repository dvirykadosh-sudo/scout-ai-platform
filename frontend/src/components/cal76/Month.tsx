"use client";

import { useState, type DragEvent } from "react";
import { DAY_NAMES, DRAG_MIME, MONTH_NAMES, blockMap, decodeDrag, encodeDrag, groupByDate, monthGrid, monthRange, type CalEvent, type CalendarData, type DragPayload } from "@/lib/cal76";
import { Skeleton } from "../ui";

interface Props {
  year: number;
  month: number;
  data: CalendarData | null;
  error: string;
  today: string;
  onMove: (delta: number) => void;
  onDay: (date: string) => void;
  onEdit: (ev: CalEvent) => void;
  onDrop: (date: string, p: DragPayload) => void;
}

const hasDrag = (e: DragEvent) => Array.from(e.dataTransfer.types).includes(DRAG_MIME);

/** לוח חודשי: חגים, חסימות, אירועי שבט, הערות, פעולות חוזרות ומדריכים משובצים. תאים הם יעדי גרירה. */
export function Month({ year, month, data, error, today, onMove, onDay, onEdit, onDrop }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const grid = monthGrid(year, month);
  const { from, to } = monthRange(year, month);
  const byDate = groupByDate(data?.events ?? []);
  const holidays = groupByDate(data?.holidays ?? []);
  const team = groupByDate(data?.team ?? []);
  const notes = groupByDate(data?.notes ?? []);
  const blocks = blockMap(data?.blocks ?? [], from, to);

  return (
    <section className="card glass" aria-labelledby="cal-title">
      <div className="cal-head">
        <button type="button" className="btn" onClick={() => onMove(-1)} aria-label="החודש הקודם">
          <span aria-hidden="true">›</span> הקודם
        </button>
        <h2 id="cal-title" className="section-title" aria-live="polite">
          {MONTH_NAMES[month]} {year}
        </h2>
        <button type="button" className="btn" onClick={() => onMove(1)} aria-label="החודש הבא">
          הבא <span aria-hidden="true">‹</span>
        </button>
      </div>
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <Skeleton lines={3} inline />}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="לוח השנה החודשי">
        <table className="cal-grid cal76-grid">
          <caption className="sr-only">
            {MONTH_NAMES[month]} {year}. בכל יום מופיעות הפעולות, החגים והחסימות. אפשר לגרור לכאן פעולה מהמאגר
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
            {grid.map((week, w) => (
              <tr key={w}>
                {week.map((key, i) => {
                  if (!key) return <td key={i} className="cal-empty" />;
                  const d = Number(key.slice(8));
                  const list = byDate.get(key) ?? [];
                  const hol = holidays.get(key) ?? [];
                  const tm = team.get(key) ?? [];
                  const nt = notes.get(key) ?? [];
                  const blk = blocks.get(key);
                  const spoken = [
                    ...hol.map((h) => h.name),
                    ...(blk ? [`חסום: ${blk.label}`] : []),
                    ...tm.map((t) => `אירוע שבט: ${t.title}`),
                    list.length ? `${list.length} אירועים` : "",
                    nt.length ? `${nt.length} הערות` : "",
                  ].filter(Boolean);
                  const cls = [key === today ? "cal-today" : "", hover === key ? "cal76-drop" : "", blk ? "cal76-blocked" : "", hol.some((h) => h.rest) ? "cal76-rest" : ""].filter(Boolean).join(" ");
                  return (
                    <td
                      key={i}
                      className={cls}
                      data-date={key}
                      onDragOver={(e) => {
                        if (!hasDrag(e)) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (hover !== key) setHover(key);
                      }}
                      onDragLeave={() => hover === key && setHover(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setHover(null);
                        const p = decodeDrag(e.dataTransfer.getData(DRAG_MIME));
                        if (p) onDrop(key, p);
                      }}
                    >
                      <button type="button" className="cal-day" onClick={() => onDay(key)} aria-label={`פרטי היום ${d} ב${MONTH_NAMES[month]}${spoken.length ? `. ${spoken.join(". ")}` : ""}`}>
                        {d}
                      </button>
                      {hol.map((h) => (
                        <span key={h.name} className="cal76-tag cal76-hol" aria-hidden="true">
                          {h.name}
                        </span>
                      ))}
                      {blk && (
                        <span className="cal76-tag cal76-blk" aria-hidden="true">
                          חסום: {blk.label}
                        </span>
                      )}
                      {tm.map((t) => (
                        <span key={t.id} className="cal76-tag cal76-team" aria-hidden="true">
                          ⚑ {t.title}
                        </span>
                      ))}
                      {list.map((it) =>
                        it.mine ? (
                          <button
                            key={it.id}
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData(DRAG_MIME, encodeDrag({ kind: "event", id: it.id }));
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            className={`cal-event${it.clashes.length ? " cal71-clash" : ""}`}
                            onClick={() => onEdit(it)}
                            aria-label={`${it.time ? `${it.time} ` : ""}${it.title}${it.seriesId ? ", פעולה חוזרת" : ""}${it.guides.length ? `, ${it.guides.length} מדריכים משובצים` : ""}${it.clashes.length ? ", יש התנגשות" : ""}. עריכה`}
                          >
                            {it.clashes.length ? <span aria-hidden="true">⚠ </span> : null}
                            {it.seriesId ? <span aria-hidden="true">↻ </span> : null}
                            {it.time && <span className="cal-time">{it.time} </span>}
                            {it.title}
                          </button>
                        ) : (
                          <button key={it.id} type="button" className="cal-event cal76-assigned" onClick={() => onDay(key)} aria-label={`משובצים אליכם: ${it.time ? `${it.time} ` : ""}${it.title}, של ${it.owner}. תשובה: ${it.rsvp === "yes" ? "מגיע" : it.rsvp === "no" ? "לא מגיע" : it.rsvp === "maybe" ? "אולי" : "ממתין"}. פרטים`}>
                            <span aria-hidden="true">👥 </span>
                            {it.time && <span className="cal-time">{it.time} </span>}
                            {it.title}
                          </button>
                        ),
                      )}
                      {nt.length > 0 && (
                        <span className="cal76-tag cal76-note" aria-hidden="true">
                          ✎ {nt.length}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint cal76-legend">
        <span aria-hidden="true">⚠</span> התנגשות · <span aria-hidden="true">↻</span> פעולה חוזרת · <span aria-hidden="true">👥</span> משובצים אליכם · <span aria-hidden="true">⚑</span> אירוע שבט · <span aria-hidden="true">✎</span> הערות ליום · &quot;חסום&quot; = תאריך שחסמתם
      </p>
    </section>
  );
}
