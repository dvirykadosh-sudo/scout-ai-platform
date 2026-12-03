// שלב 120: שלבי המתנה ביצירת פעולה. ההתקדמות מוערכת, והשלב הנוכחי נגזר ממנה.
const PHASES = [
  { upTo: 15, label: "חוקר את הנושא", hint: "מחפש רקע וסרטונים" },
  { upTo: 80, label: "כותב את חלקי הפעולה", hint: "בונה עלילה, זמנים וציוד" },
  { upTo: 101, label: "בודק זמנים ומידות", hint: "מוודא שהכול מסתכם נכון" },
];

export function GenerationPhases({ progress }: { progress: number }) {
  const idx = Math.max(0, PHASES.findIndex((p) => progress < p.upTo));
  return (
    <div className="gen-phases" role="status" aria-live="polite">
      <ol className="gen-phase-list">
        {PHASES.map((p, i) => (
          <li key={p.label} className={i < idx ? "done" : i === idx ? "now" : ""} aria-current={i === idx ? "step" : undefined}>
            <span className="gen-dot" aria-hidden="true">{i < idx ? "✓" : i + 1}</span>
            <span>{p.label}</span>
          </li>
        ))}
      </ol>
      <p className="gen-hint">{PHASES[idx].hint}. יצירה עם AI לוקחת כדקה, אפשר להשאיר את העמוד פתוח.</p>
    </div>
  );
}
