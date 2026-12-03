import Link from "next/link";

// שלב 95: 404 שעוזר: חיפוש במאגר והצעות, במקום מבוי סתום.
const SUGGEST: [string, string][] = [["/library", "מאגר הפעולות"], ["/quick", "פעולה מהירה"], ["/topics", "פעולות לפי נושא"], ["/new", "מדריך חדש? מתחילים כאן"], ["/help", "עזרה ושאלות נפוצות"]];

export function NotFoundView({ landmark }: { landmark: boolean }) {
  const Wrap = landmark ? "main" : "div";
  return (
    <Wrap id={landmark ? "main" : undefined} tabIndex={landmark ? -1 : undefined} style={{ maxWidth: 560, margin: "10vh auto", padding: 16, textAlign: "center" }}>
      <h1>הדף לא נמצא</h1>
      <p>ייתכן שהקישור ישן או שנכתב בו משהו לא נכון. אפשר לחפש פעולה:</p>
      <form action="/library" method="get" role="search" style={{ display: "flex", gap: 8, justifyContent: "center", margin: "12px 0" }}>
        <label htmlFor="nf-q" className="sr-only">
          חיפוש פעולה
        </label>
        <input id="nf-q" name="q" type="search" placeholder="למשל: משחק היכרות" style={{ flex: 1, minWidth: 0 }} />
        <button type="submit" className="btn btn-primary">
          חיפוש
        </button>
      </form>
      <ul className="plain-list" style={{ listStyle: "none", padding: 0 }}>
        {SUGGEST.map(([href, label]) => (
          <li key={href}>
            <Link href={href}>{label}</Link>
          </li>
        ))}
      </ul>
      <p>
        <Link className="btn" href="/">
          חזרה לדף הבית
        </Link>
      </p>
    </Wrap>
  );
}
