"use client";

// שלב 84: "מעוז חכם" בלוח הבקרה. מצב ספקי ה-AI והשימוש היום (לפי משתמש), מדד הדיוק על 200 שאלות זהב,
// סגירת פערים (שאלות שלא נענו או קיבלו 👎) בתשובה של צוות השבט, רשימת התשובות, מטמון והגדרות (כולל מצב בלי AI).
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fmtDate } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";

interface Provider {
  id: string;
  configured: boolean;
  model: string;
  state: string;
  usedToday: number;
  rpd: number | null;
  failures: number;
}
interface Overview {
  providers: Provider[];
  nearCap: { id: string; pct: number }[];
  usage: { today: { local: number; cache: number; ai: number }; users: { userId: number; name: string; local: number; cache: number; ai: number; aiLeft: number | null }[] };
  cache: { n: number; hits: number };
  feedback: { up: number; down: number; worst: { q: string; up: number; down: number }[] };
  gaps: number;
  answers: number;
  settings: { noAi: boolean; alertPct: number; aiDaily: number };
  golden: number;
  lastEval: { at: string; accuracy: number; ok: number; total: number } | null;
}
interface Gap {
  id: number;
  q: string;
  count: number;
  lastAt: string;
  fromFeedback: boolean;
}
interface Answer {
  id: number;
  q: string;
  answer: string;
  active: boolean;
  hits: number;
  createdBy: string;
}
interface EvalResult {
  accuracy: number;
  ok: number;
  total: number;
  byCategory: Record<string, { total: number; ok: number; accuracy: number }>;
  misses: { q: string; expected: string; got: string }[];
}
const STATE_HE: Record<string, string> = { ready: "זמין", off: "לא מוגדר", cooling: "בהפסקה אחרי תקלה", "rate-limit": "הגיע למגבלה לדקה", "daily-limit": "הגיע לתקרה היומית", auth: "מפתח לא תקין" };
const CAT_HE: Record<string, string> = { method: "מתודות", value: "ערכים", kind: "סוגי פעולות", site: "ידע האתר", find: "חיפוש במאגר", spelling: "כתיב והקלדה", slang: "סלנג", field: "מצבי שטח", emergency: "חירום", clarify: "שאלות מיקוד", hello: "ברכות", week: "יומן", challenge: "אתגרי הדרכה", write: "עזרה בכתיבה", generate: "צריך פעולה" };

export function AdminMaoz() {
  const { token } = useAuth();
  const toast = useToast();
  const [o, setO] = useState<Overview | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [ev, setEv] = useState<EvalResult | null>(null);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const load = useCallback(() => {
    api<Overview>("/api/admin/n84/overview", { token }).then(setO).catch((e) => toast(errorMessage(e), { kind: "error" }));
    api<{ items: Gap[] }>("/api/admin/n84/gaps", { token }).then((r) => setGaps(r.items)).catch(() => undefined);
    api<Answer[]>("/api/admin/n84/answers", { token }).then(setAnswers).catch(() => undefined);
  }, [token, toast]);
  useEffect(load, [load]);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const runEval = async () => {
    setRunning(true);
    try {
      setEv(await api<EvalResult>("/api/admin/n84/eval", { method: "POST", token }));
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    } finally {
      setRunning(false);
    }
  };
  const startAnswer = (target: number | "new", question = "") => {
    setOpen(target);
    setQ(question);
    setA("");
  };
  const saveAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    void run(() => api("/api/admin/n84/answers", { method: "POST", token, body: { q, answer: a, ...(typeof open === "number" ? { gapId: open } : {}) } }), "התשובה נשמרה. מעוז יענה ממנה מעכשיו").then(() => setOpen(null));
  };
  const answerForm = (
    <form className="n84-form" onSubmit={saveAnswer}>
      <label htmlFor="n84-q">השאלה</label>
      <input id="n84-q" value={q} onChange={(e) => setQ(e.target.value)} minLength={3} maxLength={200} required />
      <label htmlFor="n84-a">התשובה (תוצג למדריכים כ&quot;תשובה שצוות השבט כתב&quot;)</label>
      <textarea id="n84-a" className="q80-textarea" rows={3} value={a} onChange={(e) => setA(e.target.value)} minLength={5} maxLength={1500} required />
      <div className="q80-row q80-wrap">
        <button type="submit" className="btn btn-primary">
          שמירת תשובה
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(null)}>
          ביטול
        </button>
      </div>
    </form>
  );

  return (
    <section id="maoz" className="card n84-admin" aria-labelledby="n84-h">
      <h2 id="n84-h">מעוז חכם</h2>
      {!o ? (
        <Skeleton lines={4} />
      ) : (
        <>
          <ul className="n84-stats" aria-label="שימוש היום">
            <li>
              <strong>{o.usage.today.local}</strong> תשובות מהמאגר
            </li>
            <li>
              <strong>{o.usage.today.ai}</strong> ניסוחי AI
            </li>
            <li>
              <strong>{o.usage.today.cache}</strong> מהמטמון
            </li>
            <li>
              <strong>{o.feedback.up}</strong> 👍 · <strong>{o.feedback.down}</strong> 👎 <span className="muted">(30 יום)</span>
            </li>
          </ul>
          {o.nearCap.length > 0 && (
            <p className="n84-warn" role="status">
              {o.nearCap.map((p) => `${p.id}: ${p.pct}% מהתקרה היומית`).join(" · ")}
            </p>
          )}

          <h3>ספקי AI</h3>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="ספקי AI">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">ספק</th>
                  <th scope="col">מצב</th>
                  <th scope="col">היום</th>
                  <th scope="col">תקלות</th>
                </tr>
              </thead>
              <tbody>
                {o.providers.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.id}</th>
                    <td>{STATE_HE[p.state] ?? p.state}</td>
                    <td>{p.configured ? `${p.usedToday}${p.rpd ? ` / ${p.rpd}` : ""}` : "—"}</td>
                    <td>{p.failures}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">מפתחות נשמרים רק ב-Render. בלי מפתח, מעוז עונה מהמאגר המקומי בלבד. מכסה לכל מדריך: {o.settings.aiDaily} ניסוחי AI ביום.</p>

          {o.usage.users.length > 0 && (
            <>
              <h3>שימוש היום לפי משתמש</h3>
              <div className="table-wrap" tabIndex={0} role="region" aria-label="שימוש לפי משתמש">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">משתמש</th>
                      <th scope="col">מאגר</th>
                      <th scope="col">AI</th>
                      <th scope="col">מטמון</th>
                      <th scope="col">נשאר</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.usage.users.map((u) => (
                      <tr key={u.userId}>
                        <th scope="row">{u.name}</th>
                        <td>{u.local}</td>
                        <td>{u.ai}</td>
                        <td>{u.cache}</td>
                        <td>{u.aiLeft ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h3>מדד הדיוק</h3>
          <p>
            {o.golden} שאלות זהב בעברית. {o.lastEval ? `בהרצה האחרונה (${fmtDate(o.lastEval.at)}): ${o.lastEval.accuracy}% (${o.lastEval.ok} מתוך ${o.lastEval.total}).` : "עוד לא הורץ מכאן."}
          </p>
          <button type="button" className="btn" onClick={runEval} disabled={running} aria-busy={running}>
            {running ? "מריץ..." : "הרצת מדד הדיוק"}
          </button>
          {ev && (
            <div className="n84-eval" role="status">
              <p>
                <strong>{ev.accuracy}%</strong> ({ev.ok} מתוך {ev.total})
              </p>
              <ul className="n84-cats">
                {Object.entries(ev.byCategory).map(([k, c]) => (
                  <li key={k} className={c.accuracy < 100 ? "miss" : ""}>
                    {CAT_HE[k] ?? k}: {c.accuracy}%
                  </li>
                ))}
              </ul>
              {ev.misses.length > 0 && (
                <details>
                  <summary>{ev.misses.length} שאלות שלא נענו כמצופה</summary>
                  <ul className="n84-plain">
                    {ev.misses.map((m) => (
                      <li key={m.q}>
                        {m.q} <span className="muted">(ציפינו: {m.expected}, התקבל: {m.got})</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <h3>פערים לסגירה ({gaps.length})</h3>
          <p className="muted">שאלות שמעוז לא ידע לענות עליהן, או שקיבלו 👎. כותבים תשובה פעם אחת, ומעוז עונה ממנה מעכשיו (גם בניסוח קרוב).</p>
          {gaps.length === 0 ? (
            <p className="muted">אין פערים פתוחים.</p>
          ) : (
            <ul className="n84-plain">
              {gaps.map((g) => (
                <li key={g.id} className="n84-row">
                  <span>
                    {g.q} <span className="muted">({g.count}×{g.fromFeedback ? ", 👎" : ""})</span>
                  </span>
                  <button type="button" className="btn btn-small" onClick={() => startAnswer(g.id, g.q)} aria-expanded={open === g.id}>
                    כתיבת תשובה<span className="sr-only"> לשאלה: {g.q}</span>
                  </button>
                  <button type="button" className="btn btn-small ghost" onClick={() => run(() => api(`/api/admin/n84/gaps/${g.id}`, { method: "DELETE", token }), "הוסר")}>
                    הסרה<span className="sr-only"> של השאלה: {g.q}</span>
                  </button>
                  {open === g.id && answerForm}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn ghost" onClick={() => startAnswer("new")} aria-expanded={open === "new"}>
            תשובה חדשה לשאלה נפוצה
          </button>
          {open === "new" && answerForm}

          <h3>תשובות שצוות השבט כתב ({answers.length})</h3>
          {answers.length === 0 ? (
            <p className="muted">אין עדיין.</p>
          ) : (
            <ul className="n84-plain">
              {answers.map((x) => (
                <li key={x.id} className="n84-row">
                  <span>
                    <strong>{x.q}</strong> · {x.answer} <span className="muted">({x.hits} פעמים{x.active ? "" : ", מושבתת"})</span>
                  </span>
                  <button type="button" className="btn btn-small ghost" onClick={() => run(() => api(`/api/admin/n84/answers/${x.id}`, { method: "PUT", token, body: { active: !x.active } }), x.active ? "הושבתה" : "הופעלה")}>
                    {x.active ? "השבתה" : "הפעלה"}
                    <span className="sr-only"> של התשובה: {x.q}</span>
                  </button>
                  <button type="button" className="btn btn-small btn-danger" onClick={() => run(() => api(`/api/admin/n84/answers/${x.id}`, { method: "DELETE", token }), "נמחקה")}>
                    מחיקה<span className="sr-only"> של התשובה: {x.q}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h3>הגדרות</h3>
          <label className="n84-check">
            <input type="checkbox" checked={o.settings.noAi} onChange={(e) => run(() => api("/api/admin/n84/settings", { method: "PUT", token, body: { noAi: e.target.checked } }), e.target.checked ? "מעוז עונה עכשיו רק מהמאגר" : "ניסוח AI הופעל")} />
            מצב בלי AI לכל האתר (רק המאגר המקומי, עם תווית ברורה)
          </label>
          <label htmlFor="n84-pct">התראה כשספק מגיע ל-</label>
          <select id="n84-pct" value={String(o.settings.alertPct)} onChange={(e) => run(() => api("/api/admin/n84/settings", { method: "PUT", token, body: { alertPct: Number(e.target.value) } }), "נשמר")}>
            {[0.7, 0.8, 0.9].map((p) => (
              <option key={p} value={String(p)}>
                {Math.round(p * 100)}% מהתקרה היומית
              </option>
            ))}
          </select>
          <p>
            מטמון: {o.cache.n} תשובות שמורות, {o.cache.hits} שימושים חוזרים (כל אחד חסך קריאה לספק).{" "}
            <button type="button" className="btn btn-small ghost" onClick={() => run(() => api("/api/admin/n84/cache", { method: "DELETE", token }), "המטמון נוקה")}>
              ניקוי מטמון
            </button>
          </p>
        </>
      )}
    </section>
  );
}
