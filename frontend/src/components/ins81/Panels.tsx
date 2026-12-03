"use client";

// שלב 81: הלשוניות של עמוד התובנות. כל מדד עם "איך זה חושב", וכל גרף עם טבלה חלופית.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import {
  type CompareRes, type CoverageRow, type Dashboard, type Goal, type Insight, type Preset, type Report, type TribeRow, type Works,
  PRESET_LABELS, downloadCsv, fmtMin, periodQuery,
} from "@/lib/ins81";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";
import { BarList, ChartCard, HeatGrid, Meter, SimpleTable, TrendBars } from "./Charts";

type PState = { preset: Preset; from: string; to: string };
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
const daysAgo = (n: number) => {
  const d = new Date(`${todayIso()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** בחירת תקופה: שבוע, חודש, רבעון, שנה, שנת צופים או טווח חופשי */
export function PeriodPicker({ value, onChange, idPrefix }: { value: PState; onChange: (p: PState) => void; idPrefix: string }) {
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  return (
    <fieldset className="i81-period no-print">
      <legend>תקופה</legend>
      <div className="i81-chips" role="radiogroup" aria-label="תקופה">
        {PRESET_LABELS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={value.preset === p.id} className="i81-chip" onClick={() => onChange({ ...value, preset: p.id, from, to })}>
            {p.label}
          </button>
        ))}
      </div>
      {value.preset === "custom" && (
        <div className="i81-range">
          <label htmlFor={`${idPrefix}-from`}>מתאריך</label>
          <input id={`${idPrefix}-from`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <label htmlFor={`${idPrefix}-to`}>עד תאריך</label>
          <input id={`${idPrefix}-to`} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" className="btn" onClick={() => onChange({ preset: "custom", from, to })}>
            הצגה
          </button>
        </div>
      )}
    </fieldset>
  );
}

function useFetch<T>(path: string | null) {
  const { token } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path || !token) return;
    const ac = new AbortController();
    setErr("");
    api<T>(path, { token, signal: ac.signal })
      .then(setData)
      .catch((e) => {
        if (!(e instanceof DOMException)) setErr(errorMessage(e));
      });
    return () => ac.abort();
  }, [path, token, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, err, reload, setData };
}

const Explain = ({ children }: { children: string }) => <p className="i81-explain">איך זה חושב: {children}</p>;
const LowData = () => (
  <p className="i81-warn" role="status">
    יש מעט נתונים בתקופה הזו, ולכן המדדים כאן חלשים. סמנו פעולות כ״הורצו״ ודרגו אותן כדי לחזק אותם.
  </p>
);

function Stat({ label, value, explain }: { label: string; value: string; explain?: string }) {
  return (
    <div className="card i81-stat">
      <span className="i81-stat-n">{value}</span>
      <span className="i81-stat-l">{label}</span>
      {explain && (
        <details className="i81-why">
          <summary>איך זה חושב?</summary>
          <p>{explain}</p>
        </details>
      )}
    </div>
  );
}

const LOAD_HE = { low: "נמוך", mid: "בינוני", high: "גבוה" } as const;

export function Overview() {
  const [p, setP] = useState<PState>({ preset: "month", from: daysAgo(29), to: todayIso() });
  const { data, err } = useFetch<Dashboard>(`/api/ins81/dashboard?${periodQuery(p)}`);
  const { data: tribe } = useFetch<{ hidden: boolean; guides: number | null; rows?: TribeRow[]; explain: string; minGuides?: number }>(`/api/ins81/tribe?${periodQuery(p)}`);
  return (
    <div className="i81-stack">
      <PeriodPicker value={p} onChange={setP} idPrefix="ov" />
      {err && <p role="alert" className="i81-err">{err}</p>}
      {!data ? (
        <Skeleton lines={4} />
      ) : (
        <>
          <p className="i81-period-label">
            {data.period.label} ({data.period.days} ימים)
          </p>
          {data.lowData && <LowData />}
          <div className="i81-stats">
            <Stat label="פעולות" value={String(data.summary.count)} explain={data.explain.count} />
            <Stat label="זמן פעילות" value={fmtMin(data.summary.minutes)} explain={data.explain.minutes} />
            <Stat label="ערכים שונים" value={String(data.summary.distinctValues)} explain={data.explain.distinctValues} />
            <Stat label="מתודות שונות" value={String(data.summary.distinctMethods)} explain={data.explain.distinctMethods} />
            <Stat label="ציון ממוצע" value={data.summary.avgScore === null ? "—" : `${data.summary.avgScore}/5`} explain={data.explain.avgScore} />
            <Stat label="עומס שבועי" value={`${LOAD_HE[data.load.level]} · ${fmtMin(data.load.perWeekMinutes)}`} explain={data.explain.load} />
          </div>
          <ChartCard
            id="i81-trend"
            title={data.trend.unit === "week" ? "מגמה לפי שבוע" : "מגמה לפי חודש"}
            explain={data.explain.count}
            table={<SimpleTable caption="מגמה" head={["תקופה", "פעולות", "דקות"]} rows={data.trend.buckets.map((b) => [b.label, b.n, b.minutes])} />}
          >
            <TrendBars buckets={data.trend.buckets} unit={data.trend.unit} />
          </ChartCard>
          <div className="i81-grid2">
            <ChartCard id="i81-values" title="ערכים" explain={data.explain.distinctValues} table={<SimpleTable caption="ערכים" head={["ערך", "פעולות"]} rows={data.summary.values.map((v) => [v.label, v.n])} />}>
              <BarList label="ערכים" items={data.summary.values.slice(0, 8)} />
            </ChartCard>
            <ChartCard id="i81-methods" title="מתודות" explain={data.explain.distinctMethods} table={<SimpleTable caption="מתודות" head={["מתודה", "פעולות", "דקות"]} rows={data.summary.methods.map((v) => [v.label, v.n, v.minutes])} />}>
              <BarList label="מתודות" items={data.summary.methods.slice(0, 8)} />
            </ChartCard>
          </div>
          <ChartCard
            id="i81-heat"
            title="מפת חום: ימים ושבועות"
            explain={data.explain.heat}
            table={<SimpleTable caption="לפי יום בשבוע" head={["יום", "פעולות"]} rows={data.heat.byWeekday.map((d) => [d.day, d.n])} />}
          >
            <HeatGrid heat={data.heat} />
          </ChartCard>
          <div className="i81-grid2">
            <section className="card i81-card" aria-labelledby="i81-load-h">
              <h3 id="i81-load-h">עומס מדריך</h3>
              <p>
                הרצה: <b>{fmtMin(data.load.runMinutes)}</b> · הכנה מוערכת: <b>{fmtMin(data.load.prepMinutes)}</b>
              </p>
              <p>
                בממוצע לשבוע: <b>{fmtMin(data.load.perWeekMinutes)}</b> ({LOAD_HE[data.load.level]})
              </p>
              <Explain>{data.explain.load}</Explain>
            </section>
            <section className="card i81-card" aria-labelledby="i81-eng-h">
              <h3 id="i81-eng-h">מעורבות לפי נוכחות</h3>
              {data.engagement.rate === null ? (
                <p className="i81-empty">אין רשימות נוכחות בתקופה. אפשר לסמן נוכחות בעורך, בתוך הפעולה.</p>
              ) : (
                <>
                  <p>
                    אחוז הגעה ממוצע: <b>{data.engagement.rate}%</b> ({data.engagement.sessions} מפגשים)
                  </p>
                  <BarList label="אחוז הגעה לפי חודש" unit="%" max={100} items={data.engagement.series.map((s) => ({ label: s.label, n: s.rate, sub: `${s.sessions} מפגשים` }))} />
                  {data.engagement.lowData && <p className="i81-warn">פחות משלושה מפגשים: המדד חלש.</p>}
                </>
              )}
              <Explain>{data.explain.engagement}</Explain>
            </section>
          </div>
          <TribeBox tribe={tribe} />
        </>
      )}
    </div>
  );
}

const POS = { above: "מעל הממוצע", below: "מתחת לממוצע", same: "דומה לממוצע", na: "אין מספיק נתונים" } as const;
function TribeBox({ tribe }: { tribe: { hidden: boolean; guides: number | null; rows?: TribeRow[]; explain: string; minGuides?: number } | null }) {
  if (!tribe) return null;
  return (
    <section className="card i81-card" aria-labelledby="i81-tribe-h">
      <h3 id="i81-tribe-h">השוואה לממוצע השבט</h3>
      {tribe.hidden ? (
        <p className="i81-empty">ההשוואה מוצגת רק כשיש לפחות {tribe.minGuides ?? 3} מדריכים נוספים פעילים בתקופה, כדי שאי אפשר יהיה לזהות אף אחד.</p>
      ) : (
        <SimpleTable caption="השוואה לשבט" head={["מדד", "אצלך", "ממוצע השבט", "איפה אתה"]} rows={(tribe.rows ?? []).map((r) => [r.label, r.mine, r.tribe, POS[r.pos]])} />
      )}
      <Explain>{tribe.explain}</Explain>
    </section>
  );
}

const TONE = { good: "i81-good", tip: "i81-tip", warn: "i81-warnbox" } as const;
const TONE_HE = { good: "כל הכבוד", tip: "רעיון", warn: "לשים לב" } as const;
export function Weekly() {
  const { data, err } = useFetch<{ asOf: string; insights: Insight[]; basedOn: { last30: number; last90: number } }>("/api/ins81/weekly");
  const [group, setGroup] = useState("");
  const { data: dna } = useFetch<{ dna: { ready: boolean; rated: number; confidence: string; hint: string }; changes: string[]; groups: { label: string; runs: number }[] }>(`/api/ins81/dna?group=${encodeURIComponent(group)}`);
  const { data: rep } = useFetch<{ items: { kind: string; label: string; n: number; share?: number }[]; explain: string }>("/api/ins81/repeated");
  return (
    <div className="i81-stack">
      {err && <p role="alert" className="i81-err">{err}</p>}
      <section aria-labelledby="i81-week-h">
        <h2 id="i81-week-h">התובנות של השבוע</h2>
        {!data ? (
          <Skeleton lines={3} inline />
        ) : (
          <ul className="i81-insights">
            {data.insights.map((i) => (
              <li key={i.id} className={`card ${TONE[i.tone]}`}>
                <span className="i81-tone">{TONE_HE[i.tone]}</span>
                <p className="i81-ins-text">{i.text}</p>
                <p className="i81-explain">למה: {i.why}</p>
              </li>
            ))}
          </ul>
        )}
        {data && <p className="i81-note">מבוסס על {data.basedOn.last30} פעולות ב-30 הימים האחרונים ו-{data.basedOn.last90} ב-90.</p>}
      </section>
      <section className="card i81-card" aria-labelledby="i81-dna-h">
        <h2 id="i81-dna-h">DNA הקבוצה: מה השתנה החודש</h2>
        {dna && dna.groups.length > 0 && (
          <div className="i81-range">
            <label htmlFor="i81-dna-group">קבוצה</label>
            <select id="i81-dna-group" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">כל ההפעלות</option>
              {dna.groups.map((g) => (
                <option key={g.label} value={g.label}>
                  {g.label} ({g.runs})
                </option>
              ))}
            </select>
          </div>
        )}
        {!dna ? (
          <Skeleton lines={2} />
        ) : !dna.dna.ready ? (
          <p className="i81-empty">עוד אין פרופיל: צריך לפחות שלוש הפעלות עם דירוג השתתפות ביומן ההפעלות.</p>
        ) : (
          <>
            <p>{dna.dna.hint}</p>
            {dna.changes.length ? (
              <ul>
                {dna.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="i81-note">לא היו שינויים בפרופיל ב-30 הימים האחרונים.</p>
            )}
            <p className="i81-note">
              מבוסס על {dna.dna.rated} הפעלות מדורגות. ביטחון: {{ low: "נמוך", medium: "בינוני", high: "גבוה" }[dna.dna.confidence as "low"] ?? dna.dna.confidence}.
            </p>
          </>
        )}
      </section>
      <section className="card i81-card" aria-labelledby="i81-rep-h">
        <h2 id="i81-rep-h">נושאים שחוזרים</h2>
        {!rep ? (
          <Skeleton lines={2} />
        ) : rep.items.length === 0 ? (
          <p className="i81-empty">אין נושא שחוזר יותר מדי ב-90 הימים האחרונים.</p>
        ) : (
          <ul>
            {rep.items.map((r) => (
              <li key={r.kind + r.label}>{r.kind === "title" ? `"${r.label}" הורצה ${r.n} פעמים` : `הערך "${r.label}" הוא ${r.share}% מהפעולות`}</li>
            ))}
          </ul>
        )}
        {rep && <Explain>{rep.explain}</Explain>}
      </section>
    </div>
  );
}

export function WorksPanel() {
  const [p, setP] = useState<PState>({ preset: "scout", from: daysAgo(90), to: todayIso() });
  const { data, err } = useFetch<Works>(`/api/ins81/works?${periodQuery(p)}`);
  const block = (title: string, id: string, items: { label: string; n: number; avg: number }[]) => (
    <ChartCard id={id} title={title} table={<SimpleTable caption={title} head={["", "ציון ממוצע", "פעולות מדורגות"]} rows={items.map((x) => [x.label, x.avg, x.n])} />}>
      <BarList label={title} max={5} items={items.slice(0, 8).map((x) => ({ label: x.label, n: x.avg, sub: `${x.n} פעולות` }))} />
    </ChartCard>
  );
  return (
    <div className="i81-stack">
      <PeriodPicker value={p} onChange={setP} idPrefix="wk" />
      {err && <p role="alert" className="i81-err">{err}</p>}
      {!data ? (
        <Skeleton lines={4} />
      ) : (
        <>
          <p>
            {data.rated} פעולות מדורגות: {data.bases.rating} עם דירוג שלך, {data.bases.engagement} עם השתתפות מיומן ההפעלות, {data.bases.kids} עם משוב חניכים.
          </p>
          {data.lowData && <LowData />}
          <div className="i81-grid2">
            {block("מתודות", "i81-w-m", data.methods)}
            {block("ערכים", "i81-w-v", data.values)}
            {block("ימים בשבוע", "i81-w-d", data.weekdays)}
            {block("שעות ביום", "i81-w-s", data.slots)}
          </div>
          <Explain>{data.explain}</Explain>
        </>
      )}
    </div>
  );
}

export function Compare() {
  const { token } = useAuth();
  const [mode, setMode] = useState<"periods" | "groups">("periods");
  const [aFrom, setAFrom] = useState(daysAgo(59));
  const [aTo, setATo] = useState(daysAgo(30));
  const [bFrom, setBFrom] = useState(daysAgo(29));
  const [bTo, setBTo] = useState(todayIso());
  const [ga, setGa] = useState("");
  const [gb, setGb] = useState("");
  const { data: meta } = useFetch<{ groups: { label: string; runs: number }[] }>("/api/ins81/meta");
  const [res, setRes] = useState<CompareRes | null>(null);
  const [err, setErr] = useState("");
  const run = async () => {
    setErr("");
    try {
      const q = mode === "periods" ? `aFrom=${aFrom}&aTo=${aTo}&bFrom=${bFrom}&bTo=${bTo}` : `mode=groups&preset=year&a=${encodeURIComponent(ga)}&b=${encodeURIComponent(gb)}`;
      setRes(await api<CompareRes>(`/api/ins81/compare?${q}`, { token }));
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const fmt = (v: number | null) => (v === null ? "—" : String(v));
  return (
    <div className="i81-stack">
      <fieldset className="i81-period">
        <legend>מה להשוות</legend>
        <div className="i81-chips" role="radiogroup" aria-label="סוג השוואה">
          <button type="button" role="radio" aria-checked={mode === "periods"} className="i81-chip" onClick={() => setMode("periods")}>
            שתי תקופות
          </button>
          <button type="button" role="radio" aria-checked={mode === "groups"} className="i81-chip" onClick={() => setMode("groups")}>
            שתי קבוצות
          </button>
        </div>
        {mode === "periods" ? (
          <div className="i81-compare-in">
            <div className="i81-range">
              <span className="i81-tag">א</span>
              <label htmlFor="c-af">מ-</label>
              <input id="c-af" type="date" value={aFrom} onChange={(e) => setAFrom(e.target.value)} />
              <label htmlFor="c-at">עד</label>
              <input id="c-at" type="date" value={aTo} onChange={(e) => setATo(e.target.value)} />
            </div>
            <div className="i81-range">
              <span className="i81-tag">ב</span>
              <label htmlFor="c-bf">מ-</label>
              <input id="c-bf" type="date" value={bFrom} onChange={(e) => setBFrom(e.target.value)} />
              <label htmlFor="c-bt">עד</label>
              <input id="c-bt" type="date" value={bTo} onChange={(e) => setBTo(e.target.value)} />
            </div>
          </div>
        ) : !meta?.groups.length ? (
          <p className="i81-empty">אין עדיין קבוצות ביומן ההפעלות. רשמו קבוצה כשמסמנים פעולה כ״הורצה״.</p>
        ) : (
          <div className="i81-range">
            <label htmlFor="c-ga">קבוצה א</label>
            <select id="c-ga" value={ga} onChange={(e) => setGa(e.target.value)}>
              <option value="">בחרו</option>
              {meta.groups.map((g) => (
                <option key={g.label}>{g.label}</option>
              ))}
            </select>
            <label htmlFor="c-gb">קבוצה ב</label>
            <select id="c-gb" value={gb} onChange={(e) => setGb(e.target.value)}>
              <option value="">בחרו</option>
              {meta.groups.map((g) => (
                <option key={g.label}>{g.label}</option>
              ))}
            </select>
          </div>
        )}
        <button type="button" className="btn" onClick={run}>
          השוואה
        </button>
      </fieldset>
      {err && <p role="alert" className="i81-err">{err}</p>}
      {res && (
        <section className="card i81-card" aria-labelledby="i81-cmp-h" aria-live="polite">
          <h3 id="i81-cmp-h">
            {res.labels[0]} מול {res.labels[1]}
          </h3>
          <SimpleTable caption="השוואה" head={["מדד", `א: ${res.labels[0]}`, `ב: ${res.labels[1]}`, "שינוי"]} rows={res.metrics.map((m) => [m.label, fmt(m.a), fmt(m.b), m.diff === null ? "—" : m.diff > 0 ? `+${m.diff}` : String(m.diff)])} />
          {(res.onlyA.length > 0 || res.onlyB.length > 0) && (
            <p>
              {res.onlyA.length > 0 && <>ערכים רק ב-א: {res.onlyA.join(", ")}. </>}
              {res.onlyB.length > 0 && <>ערכים רק ב-ב: {res.onlyB.join(", ")}.</>}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function Goals() {
  const { token } = useAuth();
  const toast = useToast();
  const { data, err, reload } = useFetch<{ year: { label: string }; goals: Goal[]; explain: string }>("/api/ins81/goals");
  const { data: cov } = useFetch<{ rows: CoverageRow[]; explain: string; values: { label: string; n: number }[] }>("/api/ins81/coverage");
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [target, setTarget] = useState(5);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/ins81/goals", { method: "POST", token, body: { title, value: value || undefined, target } });
      setTitle("");
      setValue("");
      toast("היעד נוסף");
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const step = async (g: Goal, delta: number) => {
    try {
      await api(`/api/ins81/goals/${g.id}/progress`, { method: "POST", token, body: { delta } });
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const remove = async (g: Goal) => {
    try {
      await api(`/api/ins81/goals/${g.id}`, { method: "DELETE", token });
      toast(`היעד "${g.title}" נמחק`);
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  return (
    <div className="i81-stack">
      <section className="card i81-card" aria-labelledby="i81-goals-h">
        <h2 id="i81-goals-h">יעדים חינוכיים {data ? `לשנת ${data.year.label}` : ""}</h2>
        {err && <p role="alert" className="i81-err">{err}</p>}
        {!data ? (
          <Skeleton lines={3} inline />
        ) : data.goals.length === 0 ? (
          <p className="i81-empty">עוד אין יעדים. הוסיפו יעד אחד או שניים לשנה, למשל ״שלוש פעולות על אחריות״.</p>
        ) : (
          <ul className="i81-goals">
            {data.goals.map((g) => (
              <li key={g.id} className="i81-goal">
                <div className="q80-row q80-between q80-wrap">
                  <b>{g.title}</b>
                  <span>
                    {g.done} מתוך {g.target} {g.met ? "· הושג" : ""}
                  </span>
                </div>
                <Meter pct={g.pct} label={`${g.title}: ${g.pct}%`} />
                <div className="q80-row q80-wrap">
                  {g.value ? (
                    <span className="i81-note">נספר אוטומטית מפעולות עם הערך ״{g.value}״</span>
                  ) : (
                    <>
                      <button type="button" className="btn ghost" onClick={() => step(g, 1)} aria-label={`הוספת התקדמות ל${g.title}`}>
                        +1
                      </button>
                      <button type="button" className="btn ghost" onClick={() => step(g, -1)} aria-label={`הורדת התקדמות מ${g.title}`} disabled={g.manualDone === 0}>
                        −1
                      </button>
                    </>
                  )}
                  <button type="button" className="i81-linkbtn" onClick={() => remove(g)}>
                    מחיקה
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="i81-goal-form" onSubmit={add}>
          <label htmlFor="g-title">יעד חדש</label>
          <input id="g-title" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={120} placeholder="למשל: לחזק שייכות בקבוצה" />
          <label htmlFor="g-value">ערך מקושר (לא חובה, לספירה אוטומטית)</label>
          <input id="g-value" list="g-values" value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} />
          <datalist id="g-values">
            {cov?.values.map((v) => (
              <option key={v.label} value={v.label} />
            ))}
          </datalist>
          <label htmlFor="g-target">כמה פעמים</label>
          <input id="g-target" type="number" min={1} max={200} value={target} onChange={(e) => setTarget(Number(e.target.value) || 1)} />
          <button type="submit" className="btn">
            הוספת יעד
          </button>
        </form>
        {data && <Explain>{data.explain}</Explain>}
      </section>
      <section className="card i81-card" aria-labelledby="i81-cov-h">
        <h2 id="i81-cov-h">כיסוי ערכים מול היעד השנתי</h2>
        {!cov ? (
          <Skeleton lines={2} />
        ) : cov.rows.length === 0 ? (
          <p className="i81-empty">
            אין יעדי כיסוי לערכים. אפשר להגדיר אותם בעמוד <Link href="/coverage">כיסוי</Link>.
          </p>
        ) : (
          <>
            <ul className="i81-goals">
              {cov.rows.map((r) => (
                <li key={r.key} className="i81-goal">
                  <div className="q80-row q80-between q80-wrap">
                    <b>{r.key}</b>
                    <span>
                      בוצעו {r.done}, משובצים {r.planned}, יעד {r.target}
                    </span>
                  </div>
                  <Meter pct={r.pct} label={`${r.key}: ${r.pct}%`} />
                </li>
              ))}
            </ul>
            <details>
              <summary>הצגה כטבלה</summary>
              <SimpleTable caption="כיסוי ערכים" head={["ערך", "בוצעו", "משובצים", "יעד", "חסר"]} rows={cov.rows.map((r) => [r.key, r.done, r.planned, r.target, r.missing])} />
            </details>
          </>
        )}
        {cov && <Explain>{cov.explain}</Explain>}
      </section>
    </div>
  );
}

const STATUS_HE = { draft: "טיוטה", approved: "אושר" } as const;
export function Reports() {
  const { token, user } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch<{ reports: Report[]; canTribe: boolean }>("/api/ins81/reports");
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [scope, setScope] = useState<"personal" | "tribe">("personal");
  const [open, setOpen] = useState<Report | null>(null);
  const [body, setBody] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [csvP, setCsvP] = useState<PState>({ preset: "scout", from: daysAgo(90), to: todayIso() });
  const draft = async () => {
    try {
      const r = await api<Report>("/api/ins81/reports/draft", { method: "POST", token, body: { month, scope } });
      setOpen(r);
      setBody(r.body);
      setIssues([]);
      reload();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const save = async () => {
    if (!open) return;
    try {
      const r = await api<Report>(`/api/ins81/reports/${open.id}`, { method: "PUT", token, body: { body } });
      setIssues(r.issues ?? []);
      toast("הטיוטה נשמרה");
      reload();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const approve = async (confirm = false) => {
    if (!open) return;
    try {
      await api(`/api/ins81/reports/${open.id}`, { method: "PUT", token, body: { body } });
      const r = await api<Report>(`/api/ins81/reports/${open.id}/approve`, { method: "POST", token, body: confirm ? { confirm: true } : {} });
      setOpen(r);
      setIssues([]);
      toast("הדוח אושר. אפשר להעתיק ולשלוח לרכז.");
      reload();
    } catch (e) {
      const f = (e as { fields?: { issues?: string[] } }).fields;
      setIssues(f?.issues ?? [errorMessage(e)]);
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(open?.body ?? body);
      toast("הדוח הועתק");
    } catch {
      toast("ההעתקה נכשלה. סמנו את הטקסט והעתיקו ידנית.", { kind: "error" });
    }
  };
  return (
    <div className="i81-stack">
      <section className="card i81-card" aria-labelledby="i81-csv-h">
        <h2 id="i81-csv-h">הורדת הנתונים שלי</h2>
        <PeriodPicker value={csvP} onChange={setCsvP} idPrefix="csv" />
        <button
          type="button"
          className="btn"
          onClick={() => token && downloadCsv(`/api/ins81/export.csv?${periodQuery(csvP)}`, token, `insights-${todayIso()}.csv`).catch((e) => toast(errorMessage(e), { kind: "error" }))}
        >
          הורדה כ-CSV
        </button>
        <p className="i81-note">הקובץ כולל תאריך, פעולה, ערך, מתודות, דקות וציון. אין בו שמות של חניכים.</p>
      </section>
      <section className="card i81-card" aria-labelledby="i81-year-h">
        <h2 id="i81-year-h">סיכום סוף שנה</h2>
        <p>עמוד להדפסה ולשיתוף: מונים, ערכים, יעדים ורגעי שיא של השנה, בלי שמות חניכים.</p>
        <Link className="btn" href="/insights/year">
          פתיחת סיכום השנה
        </Link>
      </section>
      <section className="card i81-card" aria-labelledby="i81-rep-h2">
        <h2 id="i81-rep-h2">דוח חודשי לרכז</h2>
        <p>טיוטה שנבנית מהנתונים. אפשר לערוך, ורק אחרי האישור שלך היא מוכנה להעתקה ולשליחה. האתר לא שולח את הדוח לבד.</p>
        <div className="i81-range">
          <label htmlFor="r-month">חודש</label>
          <input id="r-month" type="month" value={month} max={todayIso().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
          {data?.canTribe && (
            <>
              <label htmlFor="r-scope">סוג</label>
              <select id="r-scope" value={scope} onChange={(e) => setScope(e.target.value as "personal" | "tribe")}>
                <option value="personal">הדוח שלי</option>
                <option value="tribe">שבטי (מונים, בלי שמות)</option>
              </select>
            </>
          )}
          <button type="button" className="btn" onClick={draft}>
            בניית טיוטה
          </button>
        </div>
        {open && (
          <div className="i81-report">
            <p>
              <b>{open.label}</b> · {STATUS_HE[open.status]} {open.scope === "tribe" ? "· שבטי" : ""}
            </p>
            <label htmlFor="r-body">נוסח הדוח</label>
            <textarea id="r-body" className="q80-textarea" rows={12} value={open.status === "approved" ? open.body : body} readOnly={open.status === "approved"} onChange={(e) => setBody(e.target.value)} />
            {issues.length > 0 && (
              <div role="alert" className="i81-warn">
                <p>לפני אישור:</p>
                <ul>
                  {issues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
                {!issues.some((i) => i.includes("שמות")) && (
                  <button type="button" className="btn ghost" onClick={() => approve(true)}>
                    זה בכוונה, לאשר בכל זאת
                  </button>
                )}
              </div>
            )}
            <div className="q80-row q80-wrap">
              {open.status === "draft" ? (
                <>
                  <button type="button" className="btn ghost" onClick={save}>
                    שמירת טיוטה
                  </button>
                  <button type="button" className="btn" onClick={() => approve(false)}>
                    אישור הדוח
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn" onClick={copy}>
                    העתקה
                  </button>
                  <a className="btn ghost" href={`mailto:?subject=${encodeURIComponent(open.label)}&body=${encodeURIComponent(open.body)}`}>
                    פתיחה במייל
                  </a>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={async () => {
                      await api(`/api/ins81/reports/${open.id}/reopen`, { method: "POST", token, body: {} });
                      setOpen({ ...open, status: "draft" });
                      setBody(open.body);
                      reload();
                    }}
                  >
                    פתיחה לעריכה
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {data && data.reports.length > 0 && (
          <details>
            <summary>דוחות קודמים ({data.reports.length})</summary>
            <ul>
              {data.reports.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="i81-linkbtn"
                    onClick={() => {
                      setOpen(r);
                      setBody(r.body);
                      setIssues([]);
                    }}
                  >
                    {r.label} {r.scope === "tribe" ? "(שבטי)" : ""} · {STATUS_HE[r.status]}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {user && <p className="i81-note">הדוח נבדק לפני אישור: שמות מרשימות הנוכחות חוסמים, ומספר טלפון או מייל דורשים אישור מפורש.</p>}
      </section>
    </div>
  );
}
