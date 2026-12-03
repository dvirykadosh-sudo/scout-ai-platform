"use client";

// שלב 81: גרפים נגישים. כל גרף מגיע עם טבלה חלופית (כפתור "הצגה כטבלה"), תיאור טקסטואלי לקורא מסך,
// ופלטת Okabe-Ito שמובחנת גם בעיוורון צבעים. הצבע אף פעם לא נושא מידע לבד: יש מספר ליד כל עמודה.
// הגרפים נטענים רק כשהם נכנסים למסך (IntersectionObserver), כדי שהעמוד הראשון יהיה קל.
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Bucket, Heat } from "@/lib/ins81";

export const OKABE = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7"];

/** מציג את הילדים רק כשהקופסה קרובה למסך. בהדפסה ובדפדפן בלי IntersectionObserver: מיד. */
export function Lazy({ children, minHeight = 160 }: { children: ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (show) return;
    if (typeof IntersectionObserver === "undefined") {
      setShow(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        setShow(true);
        io.disconnect();
      }
    }, { rootMargin: "200px" });
    io.observe(el);
    const onPrint = () => setShow(true);
    window.addEventListener("beforeprint", onPrint);
    return () => {
      io.disconnect();
      window.removeEventListener("beforeprint", onPrint);
    };
  }, [show]);
  return (
    <div ref={ref} style={show ? undefined : { minHeight }} aria-busy={!show}>
      {show ? children : null}
    </div>
  );
}

/** כותרת גרף עם מתג טבלה */
export function ChartCard({ title, explain, table, children, id }: { title: string; explain?: string; table: ReactNode; children: ReactNode; id: string }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card i81-card" aria-labelledby={`${id}-h`}>
      <div className="i81-card-head">
        <h3 id={`${id}-h`}>{title}</h3>
        <button type="button" className="i81-linkbtn" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
          {asTable ? "הצגה כגרף" : "הצגה כטבלה"}
        </button>
      </div>
      <Lazy>{asTable ? <div className="i81-scroll" tabIndex={0}>{table}</div> : children}</Lazy>
      {explain && <p className="i81-explain">איך זה חושב: {explain}</p>}
    </section>
  );
}

/** רשימת עמודות אופקיות עם מספר */
export function BarList({ items, unit = "", max: forcedMax, label }: { items: { label: string; n: number; sub?: string }[]; unit?: string; max?: number; label: string }) {
  if (!items.length) return <p className="i81-empty">אין עדיין נתונים כאן.</p>;
  const max = forcedMax ?? Math.max(1, ...items.map((i) => i.n));
  return (
    <ul className="i81-bars" aria-label={label}>
      {items.map((it, i) => (
        <li key={it.label}>
          <span className="i81-bar-label">{it.label}</span>
          <span className="i81-bar-track" aria-hidden="true">
            <span className="i81-bar-fill" style={{ width: `${Math.max(3, (it.n / max) * 100)}%`, background: OKABE[i % OKABE.length] }} />
          </span>
          <span className="i81-bar-n">
            {it.n}
            {unit}
            {it.sub ? <small> · {it.sub}</small> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function SimpleTable({ head, rows, caption }: { head: string[]; rows: (string | number | null)[][]; caption: string }) {
  return (
    <table className="i81-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length ? (
          rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c ?? "—"}</th> : <td key={j}>{c ?? "—"}</td>))}
            </tr>
          ))
        ) : (
          <tr>
            <td colSpan={head.length}>אין נתונים בתקופה</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** מגמה: עמודות אנכיות ב-SVG, עם תווית מספר מעל כל עמודה */
export function TrendBars({ buckets, unit }: { buckets: Bucket[]; unit: "week" | "month" }) {
  const W = Math.max(320, buckets.length * 46);
  const H = 180;
  const max = Math.max(1, ...buckets.map((b) => b.n));
  const total = buckets.reduce((s, b) => s + b.n, 0);
  const desc = `${buckets.length} ${unit === "week" ? "שבועות" : "חודשים"}, סך הכול ${total} פעולות. הגבוה ביותר: ${max}.`;
  return (
    <div className="i81-scroll">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`מגמה. ${desc}`} className="i81-svg">
        {buckets.map((b, i) => {
          const h = (b.n / max) * (H - 60);
          const x = W - (i + 1) * 46 + 8; // מימין לשמאל
          return (
            <g key={b.key}>
              <rect x={x} y={H - 40 - h} width={30} height={Math.max(h, b.n ? 2 : 0)} rx={5} fill="var(--accent)" />
              <text x={x + 15} y={H - 46 - h} textAnchor="middle" className="i81-svg-n">
                {b.n}
              </text>
              <text x={x + 15} y={H - 22} textAnchor="middle" className="i81-svg-l">
                {unit === "week" ? b.label.replace("שבוע ", "") : b.label.split(" ")[0].slice(0, 3)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const DAYS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];
/** מפת חום: שורה לכל שבוע, עמודה לכל יום. עוצמה לפי כמות + מספר בתוך התא כשיש פעולה. */
export function HeatGrid({ heat }: { heat: Heat }) {
  const level = (n: number) => (n === 0 ? 0 : heat.max <= 1 ? 4 : Math.min(4, Math.ceil((n / heat.max) * 4)));
  return (
    <div className="i81-scroll">
      <table className="i81-heat" aria-label={`מפת חום: ${heat.weeks.length} שבועות. ${heat.byWeekday.map((d) => `${d.day} ${d.n}`).join(", ")}`}>
        <thead>
          <tr>
            <th scope="col">שבוע</th>
            {DAYS.map((d) => (
              <th scope="col" key={d}>
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {heat.weeks.map((w) => (
            <tr key={w.week}>
              <th scope="row">{`${Number(w.week.slice(8))}.${Number(w.week.slice(5, 7))}`}</th>
              {w.days.map((n, d) => (
                <td key={d} className={`i81-h${level(n)}`} title={`${n} פעולות`}>
                  {n ? n : <span className="sr-only">0</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Meter({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="i81-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
      <span style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
    </div>
  );
}
