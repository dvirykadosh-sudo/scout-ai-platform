"use client";

import Link from "next/link";
import { useRef, useState } from "react";

/** שלב 125: שער הבית "מחנה לילה". הנושא שנכתב כאן מועבר לטופס היצירה שמתחתיו. */
const EXAMPLES = ["טיסה ליפן", "בריונות", "ל\"ג בעומר", "עזרה ראשונה"];

// חמשת השלבים ככוכבים בקבוצת כוכבים אחת. הסדר מימין לשמאל, כמו הקריאה.
const STARS = [
  { x: 372, y: 268, name: "פתיחה" },
  { x: 282, y: 148, name: "ציר זמן" },
  { x: 196, y: 236, name: "צופיות" },
  { x: 112, y: 96, name: "דיון" },
  { x: 38, y: 176, name: "סיכום" },
];

export function NightHero() {
  const input = useRef<HTMLInputElement>(null);
  const [topic, setTopic] = useState("");
  const [hint, setHint] = useState("");

  const go = (value: string) => {
    const t = value.trim();
    if (t.length < 2) {
      setHint("כתבו נושא של לפחות שתי אותיות, או בחרו אחת מהדוגמאות.");
      input.current?.focus();
      return;
    }
    setHint("");
    window.dispatchEvent(new CustomEvent("maoz-topic", { detail: { topic: t } }));
    window.setTimeout(() => {
      const el = document.getElementById("topic");
      el?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      el?.focus({ preventScroll: true });
    }, 120);
  };

  const path = STARS.map((s, i) => `${i ? "L" : "M"}${s.x} ${s.y}`).join(" ");

  return (
    <section className="night" aria-labelledby="night-title">
      <div className="night-copy">
        <h1 id="night-title" className="night-title">
          הפעולה של מחר,
          <br />
          מוכנה הערב
        </h1>
        <p className="night-lead">כותבים נושא אחד ומקבלים פעולה בחמישה שלבים, עם זמן וציוד לכל חלק וסרטוני הדרכה. אין זמן לחכות? במאגר מחכות למעלה מ-200 פעולות מוכנות, מרבע שעה ועד מסע של שעתיים.</p>
        <form
          className="night-form"
          onSubmit={(e) => {
            e.preventDefault();
            go(topic);
          }}
        >
          <label htmlFor="night-topic" className="sr-only">
            נושא הפעולה
          </label>
          <input id="night-topic" ref={input} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="על מה הפעולה?" maxLength={120} autoComplete="off" aria-describedby="night-hint" />
          <button type="submit">בונים פעולה</button>
        </form>
        <p id="night-hint" className="night-hint" role="status">
          {hint}
        </p>
        <ul className="night-examples" aria-label="דוגמאות לנושאים">
          {EXAMPLES.map((x) => (
            <li key={x}>
              <button type="button" onClick={() => { setTopic(x); setHint(""); input.current?.focus(); }}>
                {x}
              </button>
            </li>
          ))}
          <li>
            <Link href="/library" className="night-library">
              לעבור על המאגר
            </Link>
          </li>
        </ul>
      </div>
      <figure className="night-map" aria-label="חמשת שלבי הפעולה: פתיחה, ציר זמן, צופיות, דיון וסיכום">
        <svg viewBox="0 0 420 330" role="img" aria-hidden="true">
          <path className="night-line" d={path} pathLength={1} />
          {STARS.map((s, i) => (
            <g key={s.name} className="night-star" style={{ animationDelay: `${0.35 + i * 0.42}s` }}>
              <circle className="night-halo" cx={s.x} cy={s.y} r={17} />
              <circle className="night-core" cx={s.x} cy={s.y} r={6.5} />
              <text x={s.x} y={s.y + (i % 2 ? -26 : 34)} textAnchor="middle">
                {`${i + 1}. ${s.name}`}
              </text>
            </g>
          ))}
        </svg>
      </figure>
    </section>
  );
}
