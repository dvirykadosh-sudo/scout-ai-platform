"use client";

// שלב 80: גלגל מזל עם משקלים והסרה אחרי בחירה. כותבים שורה לכל אפשרות, ו"*3" בסוף השורה מכפיל את הסיכוי (והפלח גדל בהתאם).
// הרשימה מתחת לגלגל כוללת את האחוזים, כדי שהמשקל לא ייגלה רק בגודל הפלח.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { secureRandom } from "@/lib/arena";
import { buzz, fanfare, tick, unlock, whoosh } from "@/lib/lux/sound";
import { WEIGHT_MAX, WHEEL_MAX, landingW, parseWheel, percentOf, pickWeighted, sliceAngles, spinTargetW, withoutItem } from "@/lib/wheel80";

const SPIN_MS = 4200;
// צבעים כהים מספיק כדי שטקסט לבן יהיה קריא עליהם
const COLORS = ["#7c3aed", "#0369a1", "#b45309", "#047857", "#be123c", "#a21caf", "#4d7c0f", "#0f766e"];

export interface Preset {
  label: string;
  text: string;
}

export function WheelPanel({ text, onText, presets = [], reduced, onResult, hint, spaceSpins = false }: { text: string; onText: (t: string) => void; presets?: Preset[]; reduced: boolean; onResult?: (label: string) => void; hint?: string; spaceSpins?: boolean }) {
  const id = useId();
  const items = useMemo(() => parseWheel(text), [text]);
  const slices = useMemo(() => sliceAngles(items), [items]);
  const [drop, setDrop] = useState(false);
  const [rot, setRot] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [won, setWon] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const spin = () => {
    if (spinning || items.length < 2) return;
    unlock();
    const winner = pickWeighted(items, secureRandom);
    const target = Math.ceil(rot / 360) * 360 + spinTargetW(items, winner, 5, (secureRandom() - 0.5) * 0.6);
    const total = target - rot;
    setWon(null);
    setSpinning(true);
    setRot(target);
    whoosh();
    const snapshot = items;
    const finish = () => {
      const at = landingW(target, snapshot);
      const w = snapshot[at];
      setWon(w.label);
      setSpinning(false);
      fanfare();
      buzz([40, 30, 120]);
      onResult?.(w.label);
      if (drop) onText(withoutItem(snapshot, at));
    };
    if (reduced) {
      tick();
      finish();
      return;
    }
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    const crossings = Math.min(60, Math.floor(total / (360 / Math.max(2, snapshot.length))));
    for (let k = 1; k <= crossings; k++) {
      const p = k / crossings;
      timers.current.push(window.setTimeout(() => tick(k), SPIN_MS * (1 - (1 - p) ** (1 / 3))));
    }
    timers.current.push(window.setTimeout(finish, SPIN_MS + 80));
  };

  // מקש רווח מסובב (כשהמוקד לא בשדה טקסט או בכפתור, ששם רווח פועל כרגיל)
  const spinRef = useRef(spin);
  spinRef.current = spin;
  useEffect(() => {
    if (!spaceSpins) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) || t.isContentEditable)) return;
      e.preventDefault();
      spinRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [spaceSpins]);

  return (
    <section className="q80-wheel" aria-label="גלגל מזל">
      <div className="q80-wheel-box">
        <div className="q80-pointer" aria-hidden="true" />
        <svg
          viewBox="-110 -110 220 220"
          className="q80-disc"
          style={{ transform: `rotate(${rot}deg)`, transition: reduced || !spinning ? "none" : `transform ${SPIN_MS}ms cubic-bezier(.12,.7,.1,1)` }}
          role="img"
          aria-label={`גלגל עם ${items.length} אפשרויות. הרשימה המלאה מופיעה בטקסט שלצדו`}
        >
          {items.map((it, i) => {
            const s = slices[i];
            const a0 = (s.start - 90) * (Math.PI / 180);
            const a1 = (s.start + s.size - 90) * (Math.PI / 180);
            const big = s.size > 180 ? 1 : 0;
            const path = items.length === 1 ? "M0 -100 A100 100 0 1 1 -0.01 -100 Z" : `M0 0 L${100 * Math.cos(a0)} ${100 * Math.sin(a0)} A100 100 0 ${big} 1 ${100 * Math.cos(a1)} ${100 * Math.sin(a1)} Z`;
            return (
              <g key={`${it.raw}-${i}`}>
                <path d={path} fill={COLORS[i % COLORS.length]} stroke="#0a0714" strokeWidth="1.5" />
                {s.size > 12 && (
                  <text transform={`rotate(${s.mid - 90}) translate(92 0)`} textAnchor="end" dominantBaseline="middle" fontSize={items.length > 10 ? 7 : 9} fontWeight="700" fill="#fff" direction="rtl">
                    {it.label.length > 14 ? `${it.label.slice(0, 13)}…` : it.label}
                  </text>
                )}
              </g>
            );
          })}
          <circle r="9" fill="#0a0714" />
        </svg>
      </div>
      <div className="q80-wheel-side">
        <p className="q80-won" role="status" aria-live="polite">
          {spinning ? "מסתובב..." : won ? (
            <>
              נבחר: <strong>{won}</strong>
            </>
          ) : items.length < 2 ? "כתבו לפחות שתי אפשרויות" : "לחצו כדי לסובב"}
        </p>
        <button type="button" className="q80-btn q80-btn-main" onClick={spin} disabled={spinning || items.length < 2}>
          סיבוב
        </button>
        {presets.length > 0 && (
          <div className="q80-row q80-wrap">
            {presets.map((p) => (
              <button key={p.label} type="button" className="q80-btn q80-btn-small" onClick={() => (onText(p.text), setWon(null))}>
                {p.label}
              </button>
            ))}
          </div>
        )}
        <label htmlFor={`${id}-t`}>אפשרויות (שורה לכל אחת, עד {WHEEL_MAX}). "*3" בסוף שורה = פי שלושה סיכוי (עד {WEIGHT_MAX})</label>
        <textarea id={`${id}-t`} className="q80-textarea" rows={6} value={text} onChange={(e) => onText(e.target.value)} />
        <label className="q80-check">
          <input type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} /> להסיר את הנבחר אחרי כל סיבוב
        </label>
        {items.length > 0 && (
          <ul className="q80-wheel-list" aria-label="הסיכוי של כל אפשרות">
            {items.map((it, i) => (
              <li key={`${it.raw}-${i}`}>
                <span className="q80-swatch" style={{ background: COLORS[i % COLORS.length] }} aria-hidden="true" />
                {it.label}
                <span className="q80-note"> · {percentOf(items, i)}%{it.weight > 1 ? ` (פי ${it.weight})` : ""}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="q80-note">{hint ?? "הרשימה נשמרת רק בדפדפן הזה. מומלץ לא לכתוב שמות חניכים אם המסך מוצג לכולם."}</p>
      </div>
    </section>
  );
}
