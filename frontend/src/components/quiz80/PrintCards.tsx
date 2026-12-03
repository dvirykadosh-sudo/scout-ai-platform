"use client";

// שלב 80: כרטיסי משחק להדפסה, למשחק בלי מסך. כרטיס לכל שאלה (שמונה בעמוד), ודף תשובות נפרד למדריך.
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { KIND_LABEL, LETTERS, type QuestionOut } from "@/lib/quiz80";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";

function rightText(q: QuestionOut): string {
  if (q.kind === "mcq" || q.kind === "tf") return `${q.kind === "mcq" ? `${LETTERS[q.answer as number]}. ` : ""}${q.options[q.answer as number] ?? ""}`;
  if (q.kind === "order") return q.options.join(" ← ");
  const a = q.answer as { value: number; tol: number };
  return `${a.value}${a.tol ? ` (טעות מותרת ${a.tol})` : ""}`;
}

export function PrintCards({ selected }: { selected: number[] }) {
  const { token } = useAuth();
  const [all, setAll] = useState<QuestionOut[] | null>(null);
  const [err, setErr] = useState("");
  const [withKey, setWithKey] = useState(true);
  const [useAll, setUseAll] = useState(false);
  useEffect(() => {
    if (!token) return;
    api<{ questions: QuestionOut[] }>("/api/qz80/questions", { token, cache: "no-store" })
      .then((r) => setAll(r.questions))
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  const list = useMemo(() => {
    if (!all) return [];
    const base = !useAll && selected.length ? all.filter((q) => selected.includes(q.id)) : all;
    return base.slice(0, 48);
  }, [all, selected, useAll]);

  if (err)
    return (
      <p className="error-box" role="alert">
        {err}
      </p>
    );
  if (!all) return <Skeleton lines={3} inline />;
  return (
    <section aria-label="כרטיסים להדפסה">
      <div className="card no-print">
        <h3>כרטיסי משחק להדפסה</h3>
        <p className="q80-note">משחק בלי מסכים: קוראים את הכרטיס בקול או מחלקים אותו לקבוצות. התשובות בדף נפרד שנשאר אצלכם. עד 48 כרטיסים בכל הדפסה.</p>
        <label className="q80-check">
          <input type="checkbox" checked={withKey} onChange={(e) => setWithKey(e.target.checked)} /> להוסיף דף תשובות למדריך
        </label>
        {selected.length > 0 && (
          <label className="q80-check">
            <input type="checkbox" checked={useAll} onChange={(e) => setUseAll(e.target.checked)} /> להדפיס את כל הבנק ולא רק את הנבחרות ({selected.length})
          </label>
        )}
        <p role="status">{list.length} כרטיסים.</p>
        <button type="button" className="btn btn-primary" disabled={!list.length} onClick={() => window.print()}>
          הדפסה
        </button>
      </div>
      {list.length === 0 ? (
        <p className="card no-print">אין שאלות להדפסה. הוסיפו שאלות לבנק.</p>
      ) : (
        <>
          <div className="q80-cards" aria-label="הכרטיסים">
            {list.map((q, i) => (
              <article key={q.id} className="q80-gcard">
                <p className="q80-gcard-n">
                  {i + 1} · {KIND_LABEL[q.kind]} · {q.secs} שנ׳
                </p>
                <p className="q80-gcard-q">{q.prompt}</p>
                {(q.kind === "mcq" || q.kind === "tf") && (
                  <ul className="q80-gcard-o">
                    {q.options.map((o, j) => (
                      <li key={j}>
                        <strong>{LETTERS[j]}.</strong> {o}
                      </li>
                    ))}
                  </ul>
                )}
                {q.kind === "order" && <p className="q80-gcard-hint">סדרו: {[...q.options].sort((a, b) => a.localeCompare(b, "he")).join(" · ")}</p>}
                {q.kind === "number" && <p className="q80-gcard-hint">כתבו מספר</p>}
              </article>
            ))}
          </div>
          {withKey && (
            <div className="q80-key">
              <h3>דף תשובות (למדריך בלבד)</h3>
              <ol>
                {list.map((q) => (
                  <li key={q.id}>
                    {rightText(q)}
                    {q.explain ? <span className="q80-note"> · {q.explain}</span> : null}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  );
}
