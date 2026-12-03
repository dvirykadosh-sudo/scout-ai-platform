"use client";

import { useEffect, useState } from "react";
import { api, storageGet, storageSet } from "@/lib/api";
import { DRAG_MIME, encodeDrag, israelToday } from "@/lib/cal76";
import type { ListResponse } from "@/lib/types";
import { Field } from "../ui";

interface Item {
  id: number;
  title: string;
  durationMin: number;
  leadingValue: string;
}

/**
 * מגירת הספרייה: גוררים פעולה מהמאגר ליום בלוח החודשי. לכל מי שלא גורר (מקלדת, קורא מסך, מגע)
 * יש חלופה מלאה: בוחרים פעולה, תאריך ושעה בטופס, ולוחצים "שיבוץ".
 */
export function Dock({ onPlace }: { onPlace: (a: { id: number; title: string }, date: string, time: string) => Promise<boolean> }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Item[] | null>(null);
  const [pick, setPick] = useState<Item | null>(null);
  const [date, setDate] = useState(israelToday());
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (storageGet("scout.cal.dock") === "0") setOpen(false);
  }, []);
  const toggle = () => {
    setOpen(!open);
    storageSet("scout.cal.dock", open ? "0" : "1");
  };

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      api<ListResponse>(`/api/activities?q=${encodeURIComponent(q.trim())}&pageSize=12&fields=summary`)
        .then((r) => live && setItems(r.items.map((x) => ({ id: x.id, title: x.title, durationMin: x.durationMin, leadingValue: x.leadingValue }))))
        .catch(() => live && setItems([]));
    }, q ? 250 : 0);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  const place = async () => {
    if (!pick || !date) return;
    setBusy(true);
    const ok = await onPlace({ id: pick.id, title: pick.title }, date, time);
    setBusy(false);
    if (ok) setPick(null);
  };

  return (
    <section className="card glass cal76-dock" aria-labelledby="dock-title">
      <div className="cal-head">
        <h2 id="dock-title" className="section-title">
          מאגר הפעולות
        </h2>
        <button type="button" className="btn btn-small" aria-expanded={open} aria-controls="dock-body" onClick={toggle}>
          {open ? "הסתרת המגירה" : "הצגת המגירה"}
        </button>
      </div>
      <div id="dock-body" hidden={!open}>
      <div className="cal76-dock-top">
        <p className="hint">גררו פעולה ליום בלוח החודשי. בלי עכבר, או בטלפון? לחצו "שיבוץ…" ליד הפעולה ובחרו תאריך.</p>
        <Field label="חיפוש פעולה במאגר" htmlFor="dock-q">
          <input id="dock-q" type="search" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </Field>
      </div>
      {!items && <p role="status">טוען פעולות...</p>}
      {items && items.length === 0 && <p role="status">לא נמצאו פעולות.</p>}
      <ul className="cal76-dock-list" aria-label="פעולות מהמאגר">
        {items?.map((it) => (
          <li
            key={it.id}
            draggable
            className={pick?.id === it.id ? "is-picked" : ""}
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_MIME, encodeDrag({ kind: "activity", id: it.id, title: it.title }));
              e.dataTransfer.setData("text/plain", it.title);
              e.dataTransfer.effectAllowed = "copyMove"; // חייב להתאים ל-dropEffect="move" בלוח, אחרת הדפדפן דוחה את הגרירה
            }}
          >
            <span className="cal76-grip" aria-hidden="true">
              ⠿
            </span>
            <span className="cal76-dock-text">
              <strong>{it.title}</strong>
              <span className="hint">
                {it.durationMin} דק׳{it.leadingValue ? ` · ${it.leadingValue}` : ""}
              </span>
            </span>
            <button type="button" className="btn btn-small" aria-pressed={pick?.id === it.id} onClick={() => setPick(pick?.id === it.id ? null : it)}>
              שיבוץ…<span className="sr-only"> של {it.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {pick && (
        <form
          className="cal76-dock-form"
          onSubmit={(e) => {
            e.preventDefault();
            void place();
          }}
        >
          <p>
            שיבוץ: <strong>{pick.title}</strong>
          </p>
          <div className="form-grid">
            <Field label="תאריך לשיבוץ" htmlFor="dock-date">
              <input id="dock-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </Field>
            <Field label="שעה לשיבוץ (לא חובה)" htmlFor="dock-time">
              <input id="dock-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !date}>
            {busy ? "משבץ..." : "שיבוץ ביומן"}
          </button>
        </form>
      )}
      </div>
    </section>
  );
}
