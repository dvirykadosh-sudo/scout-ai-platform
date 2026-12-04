"use client";
// שלב 147: מצב הנתונים. כרטיס באדמין (לאדמין הראשי) שעונה בעברית פשוטה על השאלה "אם השרת ייעלם מחר, אפשר להחזיר את האתר?":
// איפה הנתונים נשמרים, מתי נשמרו לאחרונה, מה תרגיל השחזור האחרון מצא, ומה לעשות כשיש בעיה. נקרא מ-GET /api/admin/data-status.
// הכפתור מריץ תרגיל שחזור על עותק זמני (POST /api/admin/data-status/drill), והמסד החי לא נפגע. המצב מובע באייקון ובמילים, לא בצבע בלבד.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fmtDate } from "@/lib/api";
import { CHECK_WORD, COUNT_LABEL, LEVEL_GLYPH, LEVEL_WORD, SOURCE_LABEL, bytesHe, countHe, drillLine, failedText, integrityLine, localLine, msHe, nextDrillText, resultMessage, storageLine, summaryLine, DRILL_WORD } from "@/lib/data-status147";
import type { DataStatus, DrillResult } from "@/lib/types";
import { useAuth } from "../Providers";
import { Field, Skeleton } from "../ui";

type Pick = "auto" | "github" | "local" | "snapshot";

export function AdminDataStatus() {
  const { token } = useAuth();
  const [d, setD] = useState<DataStatus | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [pick, setPick] = useState<Pick>("auto");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api<DataStatus>("/api/admin/data-status", { token })
      .then((x) => {
        setD(x);
        setErr("");
      })
      .catch((e) => setErr(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ result: DrillResult; status: DataStatus }>("/api/admin/data-status/drill", { method: "POST", token, body: { source: pick } });
      setD(r.status);
      setMsg(resultMessage(r.result));
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    }
    setBusy(false);
  };

  if (err && !d) {
    return (
      <section className="card glass" aria-labelledby="ds147-title">
        <h2 id="ds147-title" className="section-title">
          מצב הנתונים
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
      <section className="card glass" aria-labelledby="ds147-title" aria-busy="true">
        <h2 id="ds147-title" className="section-title">
          מצב הנתונים
        </h2>
        <Skeleton lines={3} />
      </section>
    );
  }

  const now = Date.now();
  const last = d.drill.last;
  const autoLabel = d.storage.mode === "github" ? SOURCE_LABEL.github : d.localBackup.count > 0 ? SOURCE_LABEL.local : SOURCE_LABEL.snapshot;
  const countRows = last ? Object.keys(COUNT_LABEL).filter((t) => last.counts?.[t]) : [];
  const history = d.drill.history.slice(0, 10);

  return (
    <section className="card glass h147" aria-labelledby="ds147-title">
      <h2 id="ds147-title" className="section-title">
        מצב הנתונים
      </h2>

      <div className={`h147-banner h147-${d.level}`}>
        <span className="h147-glyph" aria-hidden="true">
          {LEVEL_GLYPH[d.level]}
        </span>
        <div>
          <p className="h147-headline">{d.headline}</p>
          <p className="h147-sub">{summaryLine(d, now)}</p>
        </div>
      </div>

      {d.issues.length > 0 && (
        <>
          <h3 className="section-subtitle" id="ds147-issues">
            מה כדאי לטפל בו
          </h3>
          <ul className="h147-issues" aria-labelledby="ds147-issues">
            {d.issues.map((i) => (
              <li key={i.id} className={`h147-issue h147-${i.level}`}>
                <span className="h147-glyph" aria-hidden="true">
                  {LEVEL_GLYPH[i.level]}
                </span>
                <div>
                  <p>
                    <span className="sr-only">{LEVEL_WORD[i.level]}: </span>
                    {i.text}
                  </p>
                  {i.action && (
                    <p className="h147-action">
                      <strong>מה עושים:</strong> {i.action}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <dl className="h147-facts">
        <dt>איפה הנתונים נשמרים</dt>
        <dd>{storageLine(d.storage, now)}</dd>
        <dt>המסד החי</dt>
        <dd>{integrityLine(d.live, now)}</dd>
        <dt>גיבוי מקומי</dt>
        <dd>{localLine(d.localBackup, now)}</dd>
        <dt>תרגיל שחזור אחרון</dt>
        <dd>{drillLine(last, now)}</dd>
        <dt>התרגיל הבא</dt>
        <dd>{nextDrillText(d.drill, now)}</dd>
      </dl>

      <div className="h147-run">
        <Field label="איזה גיבוי לבדוק" htmlFor="ds147-source">
          <select id="ds147-source" value={pick} onChange={(e) => setPick(e.target.value as Pick)} disabled={busy}>
            <option value="auto">אוטומטי: {autoLabel}</option>
            <option value="github" disabled={d.storage.mode !== "github"}>
              {SOURCE_LABEL.github}
            </option>
            <option value="local" disabled={d.localBackup.count === 0}>
              {SOURCE_LABEL.local}
            </option>
            <option value="snapshot">{SOURCE_LABEL.snapshot}</option>
          </select>
        </Field>
        <button type="button" className="btn btn-primary" onClick={run} disabled={busy} aria-busy={busy}>
          {busy ? "מתרגל שחזור..." : "הפעל תרגיל שחזור עכשיו"}
        </button>
        <button type="button" className="link-btn" onClick={load} disabled={loading || busy}>
          {loading ? "מרענן..." : "רענון"}
        </button>
      </div>
      <p className="hint">התרגיל משחזר את הגיבוי לעותק זמני ובודק שאפשר באמת לעבוד איתו: שהקובץ תקין, שיש אדמין שאפשר להתחבר איתו, שכל הפעולות נקראות, שלא חסר בו הרבה לעומת המסד החי, ושהשרת עולה ממנו. המסד החי לא נפגע.</p>
      <p className="h147-msg" role={msg && !msg.ok ? "alert" : "status"}>
        {msg?.text ?? ""}
      </p>

      {last && (
        <details className="h147-details">
          <summary>פירוט התרגיל האחרון</summary>
          <p className="hint">
            נבדק: {SOURCE_LABEL[last.source] ?? last.source}, {fmtDate(last.at)}. גודל הגיבוי {bytesHe(last.bytes)}, והתרגיל לקח {msHe(last.ms)}.
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="הבדיקות של תרגיל השחזור האחרון">
            <table className="data-table">
              <caption className="sr-only">הבדיקות של תרגיל השחזור האחרון ותוצאתן</caption>
              <thead>
                <tr>
                  <th scope="col">בדיקה</th>
                  <th scope="col">תוצאה</th>
                  <th scope="col">פירוט</th>
                </tr>
              </thead>
              <tbody>
                {last.checks.map((c) => (
                  <tr key={c.id}>
                    <td data-label="בדיקה">{c.label}</td>
                    <td data-label="תוצאה">
                      <span className={`h147-res h147-${c.level}`}>
                        <span aria-hidden="true">{LEVEL_GLYPH[c.level]}</span> {CHECK_WORD[c.level]}
                      </span>
                    </td>
                    <td data-label="פירוט">{c.detail || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {countRows.length > 0 && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="כמה יש בגיבוי וכמה במסד החי">
              <table className="data-table">
                <caption className="sr-only">כמה שורות יש בכל טבלה בגיבוי ובמסד החי</caption>
                <thead>
                  <tr>
                    <th scope="col">מה</th>
                    <th scope="col">בגיבוי</th>
                    <th scope="col">במסד החי</th>
                  </tr>
                </thead>
                <tbody>
                  {countRows.map((t) => (
                    <tr key={t}>
                      <th scope="row" data-label="מה">
                        {COUNT_LABEL[t]}
                      </th>
                      <td data-label="בגיבוי">{countHe(last.counts[t].backup)}</td>
                      <td data-label="במסד החי">{countHe(last.counts[t].live)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {history.length > 0 && (
            <>
              <h3 className="section-subtitle">תרגילים אחרונים</h3>
              <ul className="plain-list">
                {history.map((h) => (
                  <li key={h.at}>
                    <span>
                      {fmtDate(h.at)} · <strong>{DRILL_WORD[h.level]}</strong> · {SOURCE_LABEL[h.source] ?? h.source}
                    </span>
                    <span className="hint">{h.failed.length > 0 ? `מה לא תקין: ${failedText(h.failed)}` : msHe(h.ms)}</span>
                  </li>
                ))}
              </ul>
              {d.drill.history.length > history.length && <p className="hint">ועוד {d.drill.history.length - history.length} תרגילים ישנים יותר.</p>}
            </>
          )}
        </details>
      )}
    </section>
  );
}
