"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { RSVP_LABEL, RSVP_MARK, dayLabel, type CalEvent } from "@/lib/cal76";
import { clashText } from "@/lib/organizer";
import { useAuth, useToast } from "../Providers";
import { Field, Modal } from "../ui";
import { GuidesPanel } from "./GuidesPanel";
import { AddToCalendar } from "../x90/AddToCalendar";
import { useCalendar } from "./useCal";

interface Props {
  date: string | null;
  onClose: () => void;
  onChanged: () => void;
  onAdd: (date: string) => void;
  onEdit: (ev: CalEvent) => void;
  onSwap: (ev: CalEvent) => void;
}

/** חלון יום: חגים, חסימה, אירועי שבט, האירועים עם שיבוץ מדריכים, אישור הגעה, והערות ליום. */
export function DayModal({ date, onClose, onChanged, onAdd, onEdit, onSwap }: Props) {
  const { token } = useAuth();
  const toast = useToast();
  const { data, reload } = useCalendar(date ? token : null, date ?? "2000-01-01", date ?? "2000-01-01");
  const [note, setNote] = useState("");
  const [blockLabel, setBlockLabel] = useState("");
  const [guidesFor, setGuidesFor] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [rsvpNote, setRsvpNote] = useState<Record<number, string>>({});

  useEffect(() => {
    setNote("");
    setBlockLabel("");
    setGuidesFor(null);
    setErr("");
  }, [date]);

  const done = () => {
    reload();
    onChanged();
  };
  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setErr("");
    try {
      await fn();
      if (okMsg) toast(okMsg, { kind: "success" });
      done();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const mine = data?.events.filter((e) => e.mine) ?? [];
  const theirs = data?.events.filter((e) => !e.mine) ?? [];

  return (
    <Modal
      open={!!date}
      onClose={onClose}
      title={date ? dayLabel(date) : ""}
      wide
      footer={
        <>
          <button type="button" className="btn btn-primary" onClick={() => date && onAdd(date)}>
            הוספת אירוע ליום
          </button>
          <button type="button" className="btn" onClick={onClose}>
            סגירה
          </button>
        </>
      }
    >
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!data && <p role="status">טוען את היום...</p>}
      {data && (
        <div className="cal76-day">
          {data.holidays.length > 0 && (
            <p>
              {data.holidays.map((h) => (
                <span key={h.name} className="chip chip-accent">
                  {h.name}
                  {h.rest ? " · יום חופש" : ""}
                </span>
              ))}
            </p>
          )}
          {data.blocks.length > 0 && (
            <div className="warn-box" role="status">
              <strong>תאריך חסום:</strong> {data.blocks.map((b) => `${b.label}${b.scope === "tribe" ? " (של כל השבט)" : ""}`).join(", ")}. שיבוץ ביום הזה ידרוש אישור מפורש.
            </div>
          )}
          {data.team.length > 0 && (
            <p>
              {data.team.map((t) => (
                <span key={t.id} className="chip">
                  ⚑ אירוע שבט: {t.title}
                </span>
              ))}
            </p>
          )}

          <h3>הפעולות שלכם</h3>
          {mine.length === 0 ? (
            <p className="hint">אין פעולות ביום הזה.</p>
          ) : (
            <ul className="suggest-list">
              {mine.map((e) => (
                <li key={e.id}>
                  <div className="cal76-day-main">
                    <strong>
                      {e.time ? `${e.time} · ` : ""}
                      {e.title}
                    </strong>
                    <span className="hint">
                      {[e.groupLabel, e.room ? `חדר: ${e.room}` : "", e.seriesId ? "פעולה חוזרת" : "", e.durationMin ? `${e.durationMin} דק׳` : ""].filter(Boolean).join(" · ")}
                    </span>
                    {e.clashes.length > 0 && <span className="warn-text">⚠ {e.clashes.map(clashText).join("; ")}</span>}
                    {e.guides.length > 0 && (
                      <span className="hint">
                        מדריכים: {e.guides.map((g) => `${g.name} (${RSVP_MARK[g.status]} ${RSVP_LABEL[g.status]})`).join(", ")}
                      </span>
                    )}
                  </div>
                  <span className="actions">
                    <button type="button" className="btn btn-small" onClick={() => onEdit(e)}>
                      עריכה<span className="sr-only"> של {e.title}</span>
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => onSwap(e)}>
                      החלפת פעולה<span className="sr-only"> ל{e.title}</span>
                    </button>
                    <button type="button" className="btn btn-small" aria-expanded={guidesFor === e.id} onClick={() => setGuidesFor(guidesFor === e.id ? null : e.id)}>
                      מדריכים<span className="sr-only"> ל{e.title}</span>
                    </button>
                    {typeof e.id === "number" && <AddToCalendar scheduleId={e.id} title={e.title} />}
                  </span>
                  {guidesFor === e.id && <GuidesPanel ev={e} onChanged={done} />}
                </li>
              ))}
            </ul>
          )}

          {theirs.length > 0 && (
            <>
              <h3>משובצים אליכם</h3>
              <ul className="suggest-list">
                {theirs.map((e) => (
                  <li key={e.id}>
                    <div className="cal76-day-main">
                      <strong>
                        {e.time ? `${e.time} · ` : ""}
                        {e.title}
                      </strong>
                      <span className="hint">
                        של {e.owner}
                        {e.room ? ` · חדר: ${e.room}` : ""} · התשובה שלכם: {RSVP_MARK[e.rsvp ?? "pending"]} {RSVP_LABEL[e.rsvp ?? "pending"]}
                      </span>
                      {(e.guideClashes?.length ?? 0) > 0 && <span className="warn-text">⚠ כבר משובצים באותן שעות: {e.guideClashes?.map((c) => `${c.title} (${c.time})`).join(", ")}</span>}
                    </div>
                    <div className="cal76-rsvp-row" role="group" aria-label={`אישור הגעה ל${e.title}`}>
                      {(["yes", "maybe", "no"] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          className="btn btn-small"
                          aria-pressed={e.rsvp === s}
                          onClick={() => run(() => api(`/api/me/assignments/${e.id}/rsvp`, { method: "POST", token, body: { status: s, ...(rsvpNote[e.id] ? { note: rsvpNote[e.id] } : {}) } }), "התשובה נשלחה למדריך")}
                        >
                          {RSVP_MARK[s]} {RSVP_LABEL[s]}
                        </button>
                      ))}
                      <input aria-label={`הערה למדריך על ${e.title} (לא חובה)`} placeholder="הערה (לא חובה)" maxLength={120} value={rsvpNote[e.id] ?? ""} onChange={(ev) => setRsvpNote((n) => ({ ...n, [e.id]: ev.target.value }))} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3>הערות ליום</h3>
          {data.notes.length === 0 ? (
            <p className="hint">אין הערות. אפשר לרשום כאן דברים כמו "מבחן בבית הספר" או "יום הולדת של מדריך". ההערות אישיות ולא מוצגות בקישור למחליף.</p>
          ) : (
            <ul className="plain-list">
              {data.notes.map((n) => (
                <li key={n.id}>
                  <span>{n.text}</span>
                  <button type="button" className="btn btn-small" onClick={() => run(() => api(`/api/me/day-notes/${n.id}`, { method: "DELETE", token }))} aria-label={`מחיקת ההערה: ${n.text}`}>
                    מחיקה
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim() || !date) return;
              void run(() => api("/api/me/day-notes", { method: "POST", token, body: { date, text: note.trim() } }), "ההערה נוספה").then(() => setNote(""));
            }}
          >
            <Field label="הערה חדשה ליום" htmlFor="day-note">
              <input id="day-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <button type="submit" className="btn" disabled={!note.trim()}>
              הוספת הערה
            </button>
          </form>

          {data.blocks.every((b) => b.scope !== "mine") && (
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (blockLabel.trim().length < 2 || !date) return;
                void run(() => api("/api/me/blocks", { method: "POST", token, body: { dateFrom: date, label: blockLabel.trim(), kind: "other" } }), "היום נחסם לשיבוץ").then(() => setBlockLabel(""));
              }}
            >
              <Field label="חסימת היום לשיבוץ (למשל: חופשה, מבחנים)" htmlFor="day-block" hint="פעולות לא ישובצו ליום חסום בלי אישור מפורש.">
                <input id="day-block" value={blockLabel} maxLength={60} onChange={(e) => setBlockLabel(e.target.value)} />
              </Field>
              <button type="submit" className="btn" disabled={blockLabel.trim().length < 2}>
                חסימת היום
              </button>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
}
