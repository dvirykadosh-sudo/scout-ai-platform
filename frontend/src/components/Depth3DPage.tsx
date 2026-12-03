"use client";

// שלב 89: רכיבי העומק של עמודים מסוימים (שלבים מתהפכים, גלגלת, מד). הופרדו מ-Depth3D, שנטען בכל עמוד (הלוגו והרקע).
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Stage } from "@/lib/types";
import { TrailStages } from "./Depth3D2";

const calm = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("hc");

export function FlipStages({ stages }: { stages: Stage[] }) {
  const [on, setOn] = useState(false);
  const [trail, setTrail] = useState(false);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  return (
    <div className="flip-wrap">
      <button type="button" className="btn btn-small" aria-pressed={on} onClick={() => setOn(!on)}>
        {on ? "חזרה לטבלה" : "תצוגת כרטיסים"}
      </button>{" "}
      <button type="button" className="btn btn-small" aria-pressed={trail} onClick={() => setTrail(!trail)}>
        {trail ? "הסתרת השביל" : "תצוגת שביל"}
      </button>
      {trail && <TrailStages stages={stages} />}
      {on && (
        <ul className="flip-grid" aria-label="שלבי הפעולה ככרטיסים">
          {stages.map((s, i) => (
            <li key={i}>
              <button type="button" className={`flip-card${flipped[i] ? " is-flipped" : ""}`} aria-pressed={!!flipped[i]} onClick={() => setFlipped({ ...flipped, [i]: !flipped[i] })}>
                <span className="flip-face flip-front">
                  <strong>{i + 1}. {s.name}</strong>
                  <small>{s.minutes} דקות · {s.layer}</small>
                  <em>לחצו כדי לקרוא</em>
                </span>
                <span className="flip-face flip-back">{s.content}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 306: קרוסלת Coverflow. */
export function Coverflow({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const items = Children.toArray(children);
  const update = useCallback(() => {
    const ul = ref.current;
    if (!ul) return;
    const mid = ul.scrollLeft + ul.clientWidth / 2;
    Array.from(ul.children).forEach((li) => {
      const e = li as HTMLElement;
      const d = (e.offsetLeft + e.offsetWidth / 2 - mid) / (ul.clientWidth / 2);
      const k = Math.max(-1, Math.min(1, d));
      e.style.setProperty("--cf-r", calm() ? "0deg" : `${(-k * 28).toFixed(1)}deg`);
      e.style.setProperty("--cf-s", calm() ? "1" : (1 - Math.abs(k) * 0.12).toFixed(2));
    });
  }, []);
  useEffect(() => { update(); }, [update, items.length]);
  const go = (dir: number) => ref.current?.scrollBy({ left: dir * (ref.current.clientWidth * 0.6), behavior: calm() ? "auto" : "smooth" });
  return (
    <div className="coverflow">
      <button type="button" className="btn btn-small cf-btn" onClick={() => go(1)} aria-label="הקודם">‹</button>
      <ul ref={ref} className="cf-track" aria-label={label} onScroll={update} tabIndex={0}>
        {items.map((c, i) => <li key={i} className="cf-item">{c}</li>)}
      </ul>
      <button type="button" className="btn btn-small cf-btn" onClick={() => go(-1)} aria-label="הבא">›</button>
    </div>
  );
}

/** 322: מד מוכנות אנלוגי. */
export function Gauge({ score }: { score: number }) {
  const s = Math.max(0, Math.min(100, score));
  const ang = -90 + (s / 100) * 180;
  return (
    <svg className="gauge" viewBox="0 0 200 120" role="img" aria-label={`מד מוכנות: ${s} מתוך 100`}>
      <defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" stopColor="#ff9bd1" /><stop offset="0.5" stopColor="#ffd54a" /><stop offset="1" stopColor="#7be0b8" /></linearGradient></defs>
      <path d="M20 100A80 80 0 0 1 180 100" fill="none" stroke="url(#gg)" strokeWidth="14" strokeLinecap="round" />
      {[0, 25, 50, 75, 100].map((t) => { const a = ((-90 + (t / 100) * 180) * Math.PI) / 180; return <line key={t} x1={100 + Math.sin(a) * 66} y1={100 - Math.cos(a) * 66} x2={100 + Math.sin(a) * 74} y2={100 - Math.cos(a) * 74} stroke="currentColor" strokeWidth="2" />; })}
      <g className="gauge-needle" style={{ transform: `rotate(${ang}deg)`, transformOrigin: "100px 100px" }}>
        <path d="M100 100L96 100L100 34L104 100z" fill="currentColor" />
      </g>
      <circle cx="100" cy="100" r="8" fill="currentColor" />
    </svg>
  );
}
