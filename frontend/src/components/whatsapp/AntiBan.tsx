"use client";

// לוח Anti-Ban (שלב 79): כמה אפשר לשלוח עכשיו, למה הודעות מחכות, הרצה יבשה לפני שליחה גדולה, הודעות תקועות וסטטיסטיקה בלי שמות.
// כל המספרים כאן מקטינים סיכון לחסימה ואינם מבטיחים שלא תהיה חסימה: וואטסאפ עשוי לחסום מספר ששולח הודעות אוטומטיות, ושליחה ידנית נשארת הבטוחה ביותר.
import { useState } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { waApi, type AnswerStats, type DryRun, type StuckItem } from "@/lib/wa-api";
import { DryRunCard } from "./Parents";
import { Alert, Check, Field, fmtTime, useAct, useLoad } from "./wa-ui";

const KIND_LABEL: Record<StuckItem["kind"], { label: string; cls: string }> = {
  overdue: { label: "באיחור", cls: "ask" },
  retry: { label: "ניסיון חוזר", cls: "" },
  lease: { label: "נעולה בגשר", cls: "bad" },
  failed: { label: "נכשלה", cls: "bad" },
};
const SOURCE_LABEL: Record<string, string> = { manual: "שליחה ידנית", broadcast: "שידור", weekly: "הודעה שבועית", bot: "בוט", rule: "כלל אוטומטי", "rsvp-remind": "תזכורת למי שלא ענה", reply: "תשובה לפנייה", "bot-optout": "אישור הסרה" };
const nextText = (ms: number) => (ms <= 0 ? "מיד" : ms < 90_000 ? `בעוד ${Math.ceil(ms / 1000)} שניות` : `בעוד ${Math.round(ms / 60_000)} דקות`);

function Gauge1({ label, used, cap, sub }: { label: string; used: number; cap: number; sub?: string }) {
  return (
    <div className="wa79-gauge">
      <dl style={{ margin: 0 }}>
        <dt>{label}</dt>
        <dd>{used}<small> מתוך {cap}</small></dd>
      </dl>
      <progress value={Math.min(used, cap)} max={Math.max(cap, 1)} aria-label={`${label}: ${used} מתוך ${cap}`} />
      {sub && <small className="wa-muted">{sub}</small>}
    </div>
  );
}

function Stats({ data }: { data: AnswerStats }) {
  const o = data.overall;
  return (
    <>
      <p className="wa-muted">ב-{data.days} הימים האחרונים: נשלחו {o.sent} הודעות עם בקשת תשובה, ו-{o.answered} נענו{o.rate != null ? ` (${o.rate}%)` : ""}{o.medianMinutes != null ? `. זמן תגובה טיפוסי: ${o.medianMinutes < 90 ? `${o.medianMinutes} דקות` : `${Math.round(o.medianMinutes / 60)} שעות`}` : ""}. אין כאן שמות או מספרים, רק ספירות.</p>
      {data.byEvent.length === 0 ? <p className="wa-muted">עוד אין אירועים עם בקשת תשובה.</p> : (
        <div className="wa-table-wrap" role="region" aria-label="שיעורי מענה לפי אירוע" tabIndex={0}>
          <table className="wa-table">
            <caption className="sh-only-sr">שיעורי מענה לפי אירוע</caption>
            <thead><tr><th scope="col">אירוע</th><th scope="col">סוג</th><th scope="col">נשלחו</th><th scope="col">כן</th><th scope="col">לא</th><th scope="col">אולי</th><th scope="col">שיעור מענה</th><th scope="col">מסומנים ידנית</th></tr></thead>
            <tbody>
              {data.byEvent.map((e) => (
                <tr key={e.key}>
                  <td>{e.title}</td><td>{e.kind === "approval" ? "אישור הורים" : "אישור הגעה"}</td><td>{e.sent}</td><td>{e.yes}</td><td>{e.no}</td><td>{e.maybe}</td>
                  <td>{e.rate != null ? `${e.rate}%` : "—"}</td><td>{e.manual}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.bySource.length > 0 && (
        <ul className="wa79-list" aria-label="הודעות לפי סוג">
          {data.bySource.map((s) => (
            <li key={s.source}><span className="grow"><b>{SOURCE_LABEL[s.source] ?? s.source}</b></span><span>{s.total} הודעות · {s.sent} נשלחו{s.failed ? ` · ${s.failed} נכשלו` : ""}{s.urgent ? ` · ${s.urgent} דחופות` : ""}</span></li>
          ))}
        </ul>
      )}
    </>
  );
}

export function AntiBan({ token }: { token: string }) {
  const api = waApi(token);
  const board = useLoad(() => api.antiban(), [token], 8000);
  const stuck = useLoad(() => api.stuck(), [token], 10000);
  const stats = useLoad(() => api.answerStats(60), [token]);
  const { act, busy } = useAct();
  const [count, setCount] = useState(20);
  const [same, setSame] = useState(true);
  const [urg, setUrg] = useState(false);
  const [dry, setDry] = useState<DryRun | null>(null);
  const b = board.data;

  const run = async () => { setDry(await act(() => api.dryRun({ count, sameText: same, urgent: urg, text: same ? "הודעה זהה לכולם" : "" }))); };
  const cancel = async (id: number) => { if (await act(() => api.cancelJob(id), "ההודעה בוטלה.")) { void stuck.reload(); void board.reload(); } };
  const retry = async (id: number) => { if (await act(() => api.retryJob(id), "ההודעה חזרה לתור.")) { void stuck.reload(); } };
  const retryAll = async () => { const r = await act(() => api.retryFailed()); if (r) { void stuck.reload(); } };

  return (
    <div className="wa-stack">
      <section className="wa-card" aria-label="לוח Anti-Ban">
        <h2><Gauge size={22} aria-hidden="true" style={{ verticalAlign: "-4px", marginInlineEnd: 8 }} />לוח Anti-Ban</h2>
        <Alert info>השליטה בקצב מקטינה סיכון לחסימה, אבל לא מבטלת אותו. וואטסאפ עשוי לחסום מספר ששולח הודעות אוטומטיות, ושליחה ידנית מהטלפון נשארת הבטוחה ביותר. השתמשו במספר ייעודי ורק באנשים שהסכימו לקבל הודעות.</Alert>
        {board.error && <Alert>{board.error}</Alert>}
        {b && (
          <>
            <p role="status" className={b.state.allowed ? "wa-ok" : "wa-warn"} style={{ margin: "12px 0" }}>{b.state.allowed ? "אפשר לשלוח עכשיו." : b.state.text}{b.delays.nextAllowedInMs > 0 && ` ההודעה הבאה: ${nextText(b.delays.nextAllowedInMs)}.`}</p>
            <div className="wa79-gauges">
              <Gauge1 label="השעה האחרונה" used={b.quota.hour.used} cap={b.quota.hour.cap} />
              <Gauge1 label="היום" used={b.quota.day.used} cap={b.quota.day.cap} sub={b.quota.day.cap < b.quota.day.base ? `מכסת חימום (הרגילה ${b.quota.day.base})` : undefined} />
              <Gauge1 label="הדקה האחרונה" used={b.quota.minute.used} cap={b.quota.minute.cap} />
              <Gauge1 label="הודעות דחופות היום" used={b.urgent.used} cap={b.urgent.cap} sub="דחוף עוקף השהיות, ולכן מוגבל" />
            </div>
            <ul className="wa79-list" aria-label="מצב הקצב">
              <li><span className="grow">הפרש בין הודעות</span><b>{b.delays.minGapSec}–{b.delays.maxGapSec} שניות</b></li>
              <li><span className="grow">שעות שקט</span><b>{b.quiet.from === b.quiet.to ? "כבויות" : `${b.quiet.from}–${b.quiet.to}${b.quiet.active ? " (עכשיו)" : ""}`}</b></li>
              <li><span className="grow">הפסקת שבת</span><b>{b.shabbat.pause ? (b.shabbat.active ? "פעילה עכשיו" : "מופעלת") : "כבויה"}</b></li>
              <li><span className="grow">חימום המספר</span><b>{b.warmup.on ? (b.warmup.day ? `יום ${b.warmup.day} מתוך 4` : "הסתיים") : "כבוי"}</b></li>
              <li><span className="grow">עצירה אוטומטית</span><b>{b.breaker.until ? `פעילה עד ${fmtTime(b.breaker.until)}` : `אחרי ${b.breaker.limit} כשלונות רצופים`}</b></li>
              <li><span className="grow">הודעות בתור</span><b>{b.queued}</b></li>
            </ul>
            {b.tips.length > 0 && <ul style={{ margin: "10px 0 0", paddingInlineStart: 20 }} aria-label="הצעות">{b.tips.map((t) => <li key={t} className="wa-muted">{t}</li>)}</ul>}
          </>
        )}
      </section>

      <section className="wa-card" aria-label="הרצה יבשה">
        <h3>הרצה יבשה</h3>
        <p className="wa-muted">בדיקה מה יקרה אם תשלחו הרבה הודעות: מתי הן יצאו, על כמה ימים יתפרסו, ומה מסוכן. לא נשלחת שום הודעה.</p>
        <div className="wa-row" style={{ alignItems: "flex-end" }}>
          <Field label="כמה נמענים">{(id) => <input id={id} type="number" min={1} max={500} value={count} onChange={(e) => { setCount(Math.min(500, Math.max(1, Math.round(Number(e.target.value) || 1)))); setDry(null); }} />}</Field>
          <Check checked={same} onChange={(v) => { setSame(v); setDry(null); }}>אותו טקסט לכולם</Check>
          <Check checked={urg} onChange={(v) => { setUrg(v); setDry(null); }}>דחוף</Check>
          <button type="button" className="wa-btn" disabled={busy} onClick={run}>הרצה יבשה</button>
        </div>
        {dry && <DryRunCard dry={dry} />}
      </section>

      <section className="wa-card" aria-label="הודעות תקועות">
        <div className="wa-row" style={{ justifyContent: "space-between" }}>
          <h3 style={{ margin: 0 }}>הודעות תקועות</h3>
          <button type="button" className="wa-btn soft small" onClick={() => void stuck.reload()}><RefreshCw size={16} aria-hidden="true" />רענון</button>
        </div>
        {stuck.error && <Alert>{stuck.error}</Alert>}
        {stuck.data && (
          <>
            <p className="wa-muted" role="status">{stuck.data.items.length === 0 ? "אין הודעות תקועות. הכול זורם." : `באיחור: ${stuck.data.counts.overdue} · בניסיון חוזר: ${stuck.data.counts.retry} · נעולות בגשר: ${stuck.data.counts.lease} · נכשלו ב-3 הימים האחרונים: ${stuck.data.counts.failed}`}</p>
            {stuck.data.counts.failed > 0 && <button type="button" className="wa-btn soft small" disabled={busy} onClick={retryAll}>ניסיון חוזר לכל מי שנכשלו</button>}
            <ul className="wa79-list" aria-label="רשימת הודעות תקועות">
              {stuck.data.items.map((i) => (
                <li key={i.id}>
                  <span className={`wa79-tag ${KIND_LABEL[i.kind].cls}`}>{KIND_LABEL[i.kind].label}</span>
                  <span className="grow"><b>{i.contactName ?? "—"}</b>{i.urgent ? " · דחוף" : ""}<br /><small className="wa-muted">{i.why}</small></span>
                  <span className="wa-muted">{i.kind === "overdue" || i.kind === "lease" ? `ממתינה ${i.waitedMin} דקות` : i.kind === "retry" ? `ניסיון הבא בעוד ${i.nextInMin ?? 0} דקות` : fmtTime(i.createdAt)}</span>
                  {(i.kind === "failed") && <button type="button" className="wa-btn soft small" disabled={busy} onClick={() => retry(i.id)}>ניסיון חוזר</button>}
                  {(i.kind === "overdue" || i.kind === "retry" || i.kind === "failed") && <button type="button" className="wa-btn danger small" disabled={busy} onClick={() => cancel(i.id)}>ביטול</button>}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="wa-card" aria-label="סטטיסטיקת מענה">
        <h3>כמה הורים עונים</h3>
        {stats.error && <Alert>{stats.error}</Alert>}
        {stats.data && <Stats data={stats.data} />}
      </section>
    </div>
  );
}
