"use client";

// שלב 80: ערכת הצלילים של המשחק. הפעלה, עוצמה ומצב שקט. הכול נשמר במכשיר, וכבוי כברירת מחדל (כמו שאר צלילי האתר).
// מצב שקט משתיק תקתוק, "וווש" ותרועה, ומשאיר רק צלילים רכים בעוצמה נמוכה.
import { useEffect, useId, useState } from "react";
import { correct, getSoundPrefs, setSoundPrefs, unlock, type SoundPrefs } from "@/lib/lux/sound";

export function SoundControl({ compact = false }: { compact?: boolean }) {
  const id = useId();
  const [p, setP] = useState<SoundPrefs>({ on: false, fire: false, haptics: true, volume: 70, quiet: false });
  useEffect(() => {
    const sync = () => setP(getSoundPrefs());
    sync();
    window.addEventListener("scout:sound", sync);
    return () => window.removeEventListener("scout:sound", sync);
  }, []);
  return (
    <div className={`q80-sound ${compact ? "q80-sound-compact" : ""}`} role="group" aria-label="צלילי המשחק">
      <button
        type="button"
        className="q80-btn q80-btn-small"
        aria-pressed={p.on}
        onClick={() => {
          unlock();
          setSoundPrefs({ on: !p.on });
          if (!p.on) window.setTimeout(correct, 30);
        }}
      >
        {p.on ? "צלילים: פועלים" : "צלילים: כבויים"}
      </button>
      <label htmlFor={`${id}-vol`} className="q80-sound-vol">
        <span>עוצמה</span>
        <input id={`${id}-vol`} type="range" min={0} max={100} step={5} value={p.volume} onChange={(e) => setSoundPrefs({ volume: Number(e.target.value) })} aria-valuetext={`${p.volume} אחוז`} disabled={!p.on} />
        <output htmlFor={`${id}-vol`}>{p.volume}%</output>
      </label>
      <label className="q80-check">
        <input type="checkbox" checked={p.quiet} onChange={(e) => setSoundPrefs({ quiet: e.target.checked })} disabled={!p.on} /> מצב שקט
      </label>
    </div>
  );
}
