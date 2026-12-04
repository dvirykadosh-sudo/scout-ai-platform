"use client";
// שלב 144: בריאות התוכן. כרטיס באדמין שמראה על כל המאגר: ציון איכות ופעולות חלשות לפי תחום, מפת חללים של סוג פעולה מול שכבה,
// חגים בלי פעולה, כפילויות, פרטיים אישיים, ומה קורה בפועל עם הפעולות. הכול נקרא מ-GET /api/admin/content-health.
// שלב 145 הוסיף "מה השטח אומר" (h145/AdminFieldSection).
import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { ContentHealth } from "@/lib/types";
import { useAuth } from "../Providers";
import { Field, Skeleton } from "../ui";
import { StatPill } from "../v21/StatPill";
import { StatStrip } from "../v21/StatStrip";
import { AdminFieldSection } from "../h145/AdminFieldSection";

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
const when = (iso: string) => {
  try {
    return new Date(`${iso}T12:00:00`).toLocaleDateString("he-IL", { day: "numeric", month: "long" });
  } catch {
    return iso;
  }
};
const acts = (n: number) => (n === 1 ? "פעולה אחת" : `${n} פעולות`);
const cells = (n: number) => (n === 1 ? "תא אחד" : `${n} תאים`);

/** מי שנבחר בתיבת "הצגה": הציון הכולל או אחד מששת התחומים. */
const OVERALL = "overall";

function Weakest({ d }: { d: ContentHealth }) {
  const [by, setBy] = useState(OVERALL);
  const q = d.quality;
  const dim = q.dimensions.find((x) => x.key === by);
  const rows = by === OVERALL ? q.weakest.map((w) => ({ id: w.id, title: w.title, grade: w.ageGroup, kind: w.kindLabel, score: w.overall, tip: w.tip ? `${w.tip.label}: ${w.tip.text}` : "" })) : (q.weakestBy[by] ?? []).map((w) => ({ id: w.id, title: w.title, grade: w.ageGroup, kind: "", score: w.score, tip: w.tip }));
  const caption = by === OVERALL ? "הפעולות עם הציון הכולל הנמוך ביותר" : `הפעולות החלשות ביותר בתחום ${dim?.label ?? ""}`;
  return (
    <>
      <h3 className="section-subtitle">מה כדאי לשפר קודם</h3>
      <Field label="הצגה לפי" htmlFor="ch144-by">
        <select id="ch144-by" value={by} onChange={(e) => setBy(e.target.value)}>
          <option value={OVERALL}>ציון כולל</option>
          {q.dimensions.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label} (ממוצע {x.average ?? "-"})
            </option>
          ))}
        </select>
      </Field>
      {rows.length === 0 ? (
        <p className="hint">אין פעולות חלשות בתחום הזה. הציון בכולן טוב.</p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label={caption}>
          <table className="data-table">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col">פעולה</th>
                <th scope="col">שכבה</th>
                <th scope="col">ציון</th>
                <th scope="col">מה לשפר</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="פעולה">
                    <Link href={`/library/${r.id}`}>{r.title}</Link>
                    {r.kind && <span className="hint"> ({r.kind})</span>}
                  </td>
                  <td data-label="שכבה">{r.grade}</td>
                  <td data-label="ציון">
                    <strong>{r.score}</strong>
                  </td>
                  <td data-label="מה לשפר">{r.tip || "אין הערה"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function CoverageMap({ d }: { d: ContentHealth }) {
  const c = d.coverage;
  const max = Math.max(1, ...Object.values(c.grid).flatMap((row) => Object.values(row)));
  const cls = (n: number) => (n === 0 ? "cov-zero" : n <= c.thinMax ? "cov-thin" : `cov-l${Math.min(3, Math.ceil((n / max) * 3))}`);
  return (
    <>
      <h3 className="section-subtitle">מפת חללים: סוג פעולה מול שכבה</h3>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="מספר הפעולות בכל סוג לפי כיתה">
        <table className="cov-table">
          <caption className="sr-only">מספר הפעולות בכל סוג פעולה לפי כיתה. תא עם 0 הוא חלל, ותא עם {c.thinMax} הוא דליל.</caption>
          <thead>
            <tr>
              <th scope="col">סוג</th>
              {c.grades.map((g) => (
                <th key={g} scope="col">
                  {g}
                </th>
              ))}
              <th scope="col">סה״כ</th>
            </tr>
          </thead>
          <tbody>
            {c.kinds.map((k) => (
              <tr key={k.id}>
                <th scope="row">{k.label}</th>
                {c.grades.map((g) => {
                  const n = c.grid[k.id]?.[g] ?? 0;
                  return (
                    <td key={g} className={cls(n)} title={`${k.label}, כיתה ${g}: ${n}`}>
                      {n}
                    </td>
                  );
                })}
                <td>
                  <strong>{c.perKind[k.id] ?? 0}</strong>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">סה״כ</th>
              {c.grades.map((g) => (
                <td key={g}>
                  <strong>{c.perGrade[g] ?? 0}</strong>
                </td>
              ))}
              <td>
                <strong>{d.total - c.unplaced}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {c.thin.length === 0 ? (
        <p>אין תא ריק או דליל. בכל סוג יש יותר מפעולה אחת בכל שכבה.</p>
      ) : (
        <>
          <p>
            {[c.empty > 0 && (c.empty === 1 ? "תא אחד ריק" : `${c.empty} תאים ריקים`), c.thin.length - c.empty > 0 && `${cells(c.thin.length - c.empty)} עם פעולה אחת בלבד`].filter(Boolean).join(", ")}. אלה המקומות שהכי כדאי להוסיף בהם פעולה:
          </p>
          <ul className="chip-list" aria-label="תאים ריקים ודלילים">
            {c.thin.slice(0, 10).map((t) => (
              <li key={`${t.kind}${t.grade}`} className="chip">
                {t.kindLabel}, כיתה {t.grade} ({t.count})
              </li>
            ))}
          </ul>
          {c.thin.length > 10 && <p className="hint">ועוד {c.thin.length - 10 === 1 ? "תא דליל אחד" : `${c.thin.length - 10} תאים דלילים`} בטבלה.</p>}
          <p>
            <Link className="btn btn-small" href="/new">
              כתיבת פעולה חדשה
            </Link>
          </p>
        </>
      )}
      {c.unplaced > 0 && <p className="hint">{c.unplaced === 1 ? "פעולה אחת לא נכנסה לטבלה, כי חסר לה סוג או שכבה מוכרת." : `${c.unplaced} פעולות לא נכנסו לטבלה, כי חסר להן סוג או שכבה מוכרת.`}</p>}
      <p className="hint">
        לפי משך:{" "}
        {Object.entries(c.durations).map(([k, n], i, all) => (
          <Fragment key={k}>
            <span className="ch144-nb">
              {k} דקות: {n}
            </span>
            {i < all.length - 1 ? ", " : ". "}
          </Fragment>
        ))}
        פעולות בשטח: {c.outdoor}.
      </p>
    </>
  );
}

export function AdminContentHealth() {
  const { token } = useAuth();
  const [d, setD] = useState<ContentHealth | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setBusy(true);
    api<ContentHealth>("/api/admin/content-health", { token })
      .then((x) => {
        setD(x);
        setErr("");
      })
      .catch((e) => setErr(errorMessage(e)))
      .finally(() => setBusy(false));
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  if (err && !d) {
    return (
      <section className="card glass" aria-labelledby="ch144-title">
        <h2 id="ch144-title" className="section-title">
          בריאות התוכן
        </h2>
        <div className="error-box" role="alert">
          <p>{err}</p>
          <button type="button" className="btn" onClick={load}>
            ניסיון חוזר
          </button>
        </div>
      </section>
    );
  }
  if (!d) {
    return (
      <section className="card glass" aria-labelledby="ch144-title" aria-busy="true">
        <h2 id="ch144-title" className="section-title">
          בריאות התוכן
        </h2>
        <Skeleton lines={4} />
      </section>
    );
  }

  const q = d.quality;
  const good = q.grades.filter((g) => g.label === "מצוינת" || g.label === "טובה").reduce((s, g) => s + g.count, 0);
  const needWork = q.grades.find((g) => g.label === "דורשת עבודה")?.count ?? 0;
  const dupes = d.duplicates;
  return (
    <section className="card glass ch144" aria-labelledby="ch144-title">
      <h2 id="ch144-title" className="section-title">
        בריאות התוכן
      </h2>
      <p className="hint">
        {d.total === 1 ? "נבדקה פעולה אחת" : `נבדקו ${d.total} פעולות`} שבמאגר, עם אותן בדיקות שהמדריך רואה בכל פעולה: מבנה, מעורבות החניכים, בטיחות, זמנים, ניסוח וקשר לערך. הבדיקות מבוססות על מילות מפתח ומספרים, ולכן הן מראות איפה כדאי להסתכל ולא מחליפות שיקול דעת.{" "}
        <button type="button" className="link-btn" onClick={load} disabled={busy}>
          {busy ? "מרענן..." : "רענון"}
        </button>
      </p>
      {err && (
        <div className="error-box" role="alert">
          <p>{err}</p>
        </div>
      )}

      {q.average === null ? (
        <p>עדיין אין פעולות במאגר, ולכן אין מה לבדוק.</p>
      ) : (
        <>
          <StatStrip
            className="stat-tiles"
            label="ציון האיכות של המאגר"
            tiles={[
              { key: "avg", hero: "brand", label: "ציון איכות ממוצע", value: q.average, pill: <StatPill tone="brand" srPrefix="">חציון {q.median}</StatPill>, ring: { value: q.average / 100, label: "ציון האיכות הממוצע מתוך 100" } },
              { key: "good", label: "פעולות טובות או מצוינות", value: good, pill: <StatPill tone="flat" srPrefix="">{pct(good, d.total)}% מהמאגר</StatPill> },
              { key: "work", label: "פעולות שדורשות עבודה", value: needWork, pill: needWork > 0 ? <StatPill tone="down" srPrefix="דורש בדיקה">לפי הציון הכולל</StatPill> : <StatPill tone="up" srPrefix="">אין כאלה</StatPill> },
            ]}
          />
          {q.focus && (
            <p>
              <strong>החלק החלש ביותר במאגר: {q.focus.label}</strong> (ממוצע {q.focus.average} מתוך 100).
            </p>
          )}
          <h3 className="section-subtitle">ציון ממוצע לכל תחום</h3>
          <ul className="bars" aria-label="ציון ממוצע לכל תחום, מתוך 100">
            {q.dimensions.map((x) => (
              <li key={x.key}>
                <span className="bar-label">{x.label}</span>
                <span className="bar-track" aria-hidden="true">
                  <span className="bar-fill" style={{ width: `${x.average ?? 0}%` }} />
                </span>
                <span className="bar-num">{x.average ?? "-"}</span>
              </li>
            ))}
          </ul>
          <p className="hint">בכל תחום מופיע הממוצע מתוך 100. מתחת ל-50 בתחום: {q.dimensions.map((x) => `${x.label} ${x.low}`).join(", ")} (מספר פעולות).</p>
          <Weakest d={d} />
        </>
      )}

      <CoverageMap d={d} />

      <h3 className="section-subtitle">חגים קרובים (עד {d.holidays.days} ימים)</h3>
      {d.holidays.events.length === 0 ? (
        <p className="hint">אין חגים בטווח.</p>
      ) : (
        <>
          <p>{d.holidays.gaps === 0 ? "לכל חג בטווח יש לפחות פעולה אחת." : d.holidays.gaps === 1 ? "חג אחד בלי אף פעולה. כדאי להכין לו פעולה לפני שהוא מגיע." : `${d.holidays.gaps} חגים בלי אף פעולה. כדאי להכין להם פעולות לפני שהם מגיעים.`}</p>
          <ul className="plain-list">
            {d.holidays.events.map((e) => (
              <li key={e.name}>
                <span>
                  <strong>{e.name}</strong>{" "}
                  <span className="hint">
                    {when(e.date)} ({e.inDays === 0 ? "היום" : e.inDays === 1 ? "מחר" : `בעוד ${e.inDays} ימים`})
                  </span>
                </span>
                <span>
                  {e.gap ? <span className="ch144-gap">אין פעולה במאגר</span> : acts(e.have)}
                  {e.gap && e.idea && <span className="hint"> (רעיון: {e.idea.topic}, ערך: {e.idea.value})</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="section-subtitle">כפילויות ופרטיות</h3>
      {dupes.total === 0 ? (
        <p>לא נמצאו פעולות דומות מדי ({acts(dupes.scanned)} נבדקו).</p>
      ) : (
        <>
          <p>
            {dupes.total === 1 ? "נמצא זוג אחד דומה מדי" : `נמצאו ${dupes.total} זוגות דומים מדי`}. כדאי לאחד או להבדיל ביניהם
            {dupes.scanned < dupes.of ? ` (נבדקו ${dupes.scanned} האחרונות מתוך ${dupes.of})` : ""}:
          </p>
          <ul className="plain-list">
            {dupes.pairs.map((p) => (
              <li key={`${p.a.id}-${p.b.id}`}>
                <span>
                  <Link href={`/library/${p.a.id}`}>{p.a.title}</Link> ו<Link href={`/library/${p.b.id}`}>{p.b.title}</Link>
                </span>
                <span className="hint">{p.sameTitle ? "אותו שם" : `דמיון ${Math.round(p.similarity * 100)}%`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.privacy.flagged === 0 ? (
        <p>לא נמצאו פרטים אישיים אפשריים (טלפון, מייל, כתובת או שם חניך) בפעולות.</p>
      ) : (
        <>
          <p>
            <strong>{acts(d.privacy.flagged)} עם פרטים אישיים אפשריים.</strong> כדאי להסיר את הפרטים האלה מהמאגר המשותף:
          </p>
          <ul className="plain-list">
            {d.privacy.items.map((p) => (
              <li key={p.id}>
                <Link href={`/library/${p.id}`}>{p.title}</Link> <span className="hint">(ממצאים: {p.count}{p.high > 0 ? `, רגישים: ${p.high}` : ""})</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="section-subtitle">מה קורה בפועל</h3>
      <p>
        {d.total === 0 ? "אין פעולות." : `הופעלו לפחות פעם אחת: ${d.usage.ranShare}% מהפעולות. עוד לא הופעלו: ${acts(d.usage.neverRun)}.`}
      </p>
      {d.usage.lowRated.length > 0 && (
        <>
          <p>פעולות שדורגו נמוך (לפחות 3 דירוגים, ממוצע מתחת ל-3):</p>
          <ul className="plain-list">
            {d.usage.lowRated.map((r) => (
              <li key={r.id}>
                <Link href={`/library/${r.id}`}>{r.title}</Link> <span className="hint">(ממוצע {r.average} מתוך {r.ratings} דירוגים)</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <AdminFieldSection d={d} onChanged={load} />

      <p className="hint">
        ממתינות לאישור: {d.queue.pending}. מחוץ למאגר (נוצרו על ידי אורחים): {d.queue.unlisted}. בארכיון: {d.queue.archived}.
      </p>
    </section>
  );
}
