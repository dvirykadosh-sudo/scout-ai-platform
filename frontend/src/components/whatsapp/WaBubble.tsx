"use client";

// תצוגת הודעה כמו בוואטסאפ: *מודגש*, _נטוי_, ~קו חוצה~ וקוד, ושורות ריקות כמו שהן. הקישורים מוצגים כקישור אבל לא לחיצים (זו תצוגה מקדימה).
import { Fragment, useMemo } from "react";
import { parseWaFormat, type Span } from "@/lib/wa79";

const URL_RX = /(https?:\/\/[^\s]+)/g;

function Piece({ s }: { s: Span }) {
  const parts = s.t.split(URL_RX).map((t, i) => (i % 2 === 1 ? <span key={i} className="wa79-url">{t}</span> : <Fragment key={i}>{t}</Fragment>));
  let el = <>{parts}</>;
  if (s.m) el = <code>{el}</code>;
  if (s.s) el = <s>{el}</s>;
  if (s.i) el = <i>{el}</i>;
  if (s.b) el = <b>{el}</b>;
  return el;
}

export function WaBubble({ text, dir = "rtl", time = "12:00", label = "תצוגה מקדימה של ההודעה", empty = "כתבו הודעה כדי לראות איך היא תיראה." }: { text: string; dir?: "rtl" | "ltr"; time?: string; label?: string; empty?: string }) {
  const lines = useMemo(() => parseWaFormat(text), [text]);
  const blank = !text.trim();
  return (
    <div className="wa79-phone" role="group" aria-label={label}>
      <div className="wa79-msg" dir={dir} lang={dir === "ltr" ? "en" : undefined}>
        {blank ? (
          <p className="wa79-empty">{empty}</p>
        ) : (
          lines.map((l, i) => (
            <span key={i} className="wa79-line">
              {l.length ? l.map((s, j) => <Piece key={j} s={s} />) : <br />}
            </span>
          ))
        )}
        <time>{time} ✓✓</time>
      </div>
    </div>
  );
}
