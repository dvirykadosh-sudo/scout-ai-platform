// שלב 96: מדריך מונפש קל (CSS בלבד, בלי וידאו): חמשת שלבי הפעולה מוארים בזה אחר זה. עם פחות תנועה הוא מוצג סטטי.
const STEPS: [string, string, string][] = [
  ["1", "פתיחה", "מושכים תשומת לב ומסבירים על מה הפעולה"],
  ["2", "הסבר", "הרעיון המרכזי בקצרה"],
  ["3", "פעילות", "הלב של הפעולה: עושים ביחד"],
  ["4", "דיון", "מה למדנו ומה זה אומר עלינו"],
  ["5", "סיום", "מעגל סיכום והמשך"],
];

export function AnimatedGuide() {
  return (
    <section className="card glass ag96" aria-labelledby="ag96-h">
      <h2 id="ag96-h" className="section-title">
        איך בנויה פעולה: חמישה שלבים
      </h2>
      <ol className="ag96-row plain-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {STEPS.map(([n, t, d], i) => (
          <li key={n} className="ag96-step" style={{ ["--i" as string]: i }}>
            <b aria-hidden="true">{n}</b>
            <strong>{t}</strong>
            <p className="hint">{d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
