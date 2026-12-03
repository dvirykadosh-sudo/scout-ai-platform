"use client";

// שלב 81: סיכום סוף שנה להדפסה ולשיתוף. מונים, ערכים, מתודות, יעדים, כיסוי ורגעי שיא, בלי שמות של חניכים.
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { type Bucket, type Engagement, type Goal, type Summary, fmtMin, he } from "@/lib/ins81";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";
import { BarList, SimpleTable, TrendBars } from "./Charts";

interface YearData {
  year: { from: string; to: string; label: string };
  asOf: string;
  summary: Summary;
  trend: { unit: "week" | "month"; buckets: Bucket[] };
  coverage: { key: string; target: number; done: number; planned: number; pct: number }[];
  goals: Goal[];
  engagement: Engagement;
  highlights: { title: string; date: string; rating: number | null }[];
  bestWeekday: { name: string; n: number } | null;
  bestMonth: { name: string; n: number } | null;
  bestStreakWeeks: number;
  lowData: boolean;
}

export function YearSummary() {
  const { token, ready } = useAuth();
  const [d, setD] = useState<YearData | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!token) return;
    api<YearData>("/api/ins81/year", { token })
      .then(setD)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  const h1 = <h1 className="sr-only">סיכום שנת הצופים</h1>;
  if (!ready) return <>{h1}<Skeleton lines={4} /></>;
  if (!token)
    return (
      <>
        {h1}
        <p className="card">
          צריך להתחבר. <Link href="/login?next=/insights/year">כניסה</Link>
        </p>
      </>
    );
  if (err) return <>{h1}<p role="alert">{err}</p></>;
  if (!d) return <>{h1}<Skeleton lines={6} /></>;
  const s = d.summary;
  return (
    <article className="i81-year">
      <div className="no-print q80-row q80-wrap">
        <Link href="/insights?tab=reports">חזרה לתובנות</Link>
        <button type="button" className="btn" onClick={() => window.print()}>
          הדפסה או שמירה כ-PDF
        </button>
      </div>
      <h1>סיכום שנת הצופים {d.year.label}</h1>
      <p className="lead">
        עד {he(d.asOf)}. מונים בלבד, בלי שמות של חניכים.
      </p>
      {d.lowData && <p className="i81-warn">יש מעט נתונים השנה, ולכן הסיכום קצר.</p>}
      <div className="i81-stats">
        <div className="card i81-stat">
          <span className="i81-stat-n">{s.count}</span>
          <span className="i81-stat-l">פעולות</span>
        </div>
        <div className="card i81-stat">
          <span className="i81-stat-n">{fmtMin(s.minutes)}</span>
          <span className="i81-stat-l">זמן פעילות</span>
        </div>
        <div className="card i81-stat">
          <span className="i81-stat-n">{s.distinctValues}</span>
          <span className="i81-stat-l">ערכים שונים</span>
        </div>
        <div className="card i81-stat">
          <span className="i81-stat-n">{d.bestStreakWeeks}</span>
          <span className="i81-stat-l">שבועות ברצף (שיא)</span>
        </div>
        {s.avgScore !== null && (
          <div className="card i81-stat">
            <span className="i81-stat-n">{s.avgScore}/5</span>
            <span className="i81-stat-l">ציון ממוצע</span>
          </div>
        )}
        {d.engagement.rate !== null && (
          <div className="card i81-stat">
            <span className="i81-stat-n">{d.engagement.rate}%</span>
            <span className="i81-stat-l">הגעה ממוצעת</span>
          </div>
        )}
      </div>
      <section className="card i81-card">
        <h2>לאורך השנה</h2>
        <TrendBars buckets={d.trend.buckets} unit={d.trend.unit} />
        <SimpleTable caption="פעולות לפי חודש" head={["חודש", "פעולות"]} rows={d.trend.buckets.map((b) => [b.label, b.n])} />
      </section>
      <div className="i81-grid2">
        <section className="card i81-card">
          <h2>ערכים</h2>
          <BarList label="ערכים" items={s.values.slice(0, 8)} />
        </section>
        <section className="card i81-card">
          <h2>מתודות</h2>
          <BarList label="מתודות" items={s.methods.slice(0, 8)} />
        </section>
      </div>
      {(d.goals.length > 0 || d.coverage.length > 0) && (
        <section className="card i81-card">
          <h2>יעדים</h2>
          <SimpleTable
            caption="יעדים"
            head={["יעד", "בוצע", "יעד", "אחוז"]}
            rows={[...d.goals.map((g) => [g.title, g.done, g.target, `${g.pct}%`]), ...d.coverage.map((c) => [`ערך: ${c.key}`, c.done, c.target, `${c.pct}%`])]}
          />
        </section>
      )}
      <section className="card i81-card">
        <h2>רגעים מהשנה</h2>
        {d.highlights.length ? (
          <ul>
            {d.highlights.map((h) => (
              <li key={h.title + h.date}>
                {h.title} · {he(h.date)}
                {h.rating ? ` · ${h.rating}/5` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="i81-empty">אין עדיין פעולות מדורגות השנה.</p>
        )}
        {d.bestWeekday && <p>היום הפעיל ביותר: {d.bestWeekday.name}.</p>}
        {d.bestMonth && <p>החודש הפעיל ביותר: {d.bestMonth.name}.</p>}
      </section>
    </article>
  );
}
