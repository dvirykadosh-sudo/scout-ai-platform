"use client";

// שלב 80: חידון "בלי אינטרנט" על מכשיר המדריך. אחרי ששמרו שאלות במכשיר (פעם אחת, עם חיבור), אפשר להפעיל חידון בין קבוצות בלי רשת ובלי טלפונים:
// המדריך מציג את השאלה, הקבוצות עונות בקול או על דף, והוא מסמן מי צדק. הניקוד נשמר במכשיר וחוזר גם אחרי רענון.
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { QuestionOut } from "@/lib/quiz80";
import {
  CACHE_MAX,
  loadCache,
  loadLocalGame,
  newLocalGame,
  nextLocal,
  revealLocal,
  saveCache,
  saveLocalGame,
  standings,
  startLocal,
  toLocal,
  toggleMark,
  undoMark,
  type LocalGame,
  type LocalQ,
} from "@/lib/offline80";
import { useAuth, useToast } from "../Providers";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { Field } from "../ui";

const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const heTime = (ms: number): string => new Date(ms).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

export function OfflineQuiz({ selected }: { selected: number[] }) {
  const { token } = useAuth();
  const toast = useToast();
  const [cache, setCache] = useState<{ at: number; questions: LocalQ[] } | null>(null);
  const [game, setGame] = useState<LocalGame | null>(null);
  const [online, setOnline] = useState(true);
  const [names, setNames] = useState<string[]>(["קבוצה א", "קבוצה ב"]);
  const [worth, setWorth] = useState(100);
  const [title, setTitle] = useState("חידון");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  useEffect(() => {
    const s = store();
    if (s) {
      setCache(loadCache(s));
      setGame(loadLocalGame(s));
    }
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const update = useCallback((g: LocalGame | null) => {
    setGame(g);
    const s = store();
    if (s) saveLocalGame(s, g);
  }, []);

  const download = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ questions: QuestionOut[] }>("/api/qz80/questions", { token, cache: "no-store" });
      const pick = selected.length ? r.questions.filter((q) => selected.includes(q.id)) : r.questions;
      if (!pick.length) throw new Error("אין שאלות לשמירה. הוסיפו שאלות לבנק");
      const s = store();
      if (!s) throw new Error("הדפדפן חוסם שמירה במכשיר (מצב גלישה פרטית?)");
      const n = saveCache(s, pick.map(toLocal));
      setCache(loadCache(s));
      toast(`נשמרו ${n} שאלות במכשיר`);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (!cache) return;
    const r = newLocalGame(title, cache.questions, names, worth);
    if ("error" in r) {
      setErr(r.error);
      return;
    }
    setErr("");
    update(startLocal(r));
  };

  const board = useMemo(() => (game ? standings(game) : []), [game]);
  const q = game && game.phase !== "ready" && game.phase !== "end" ? game.questions[game.qi] : null;

  if (game) {
    return (
      <section className="card q80-offline" aria-label="חידון בלי אינטרנט">
        <div className="q80-row q80-wrap q80-between">
          <h3>{game.title}</h3>
          <button
            type="button"
            className="btn btn-small"
            onClick={() => setConfirm({ title: "לצאת מהחידון?", message: "הניקוד של החידון המקומי יימחק מהמכשיר.", confirmLabel: "יציאה ומחיקה", danger: true, run: () => update(null) })}
          >
            יציאה מהחידון
          </button>
        </div>
        {game.phase !== "end" && q && (
          <>
            <p className="q80-note" role="status">
              שאלה {game.qi + 1} מתוך {game.questions.length}
              {q.topic ? ` · ${q.topic}` : ""} · {online ? "יש חיבור" : "אין חיבור, והכול ממשיך לעבוד"}
            </p>
            <p className="q80-prompt-offline">{q.prompt}</p>
            {q.options.length > 0 && (
              <ol className="q80-offline-opts">
                {q.options.map((o, i) => (
                  <li key={i} data-right={game.phase === "reveal" && i === q.right ? "1" : "0"}>
                    {game.phase === "reveal" && i === q.right ? "✓ " : ""}
                    {o}
                  </li>
                ))}
              </ol>
            )}
            {game.phase === "reveal" && (
              <div className="q80-reveal-offline">
                <p>
                  <strong>התשובה:</strong> {q.answerText}
                </p>
                {q.explain && <p className="q80-explain">{q.explain}</p>}
                <p className="q80-note">סמנו את הקבוצות שצדקו (לחיצה נוספת מבטלת):</p>
                <div className="q80-row q80-wrap">
                  {game.teams.map((t, i) => (
                    <button key={t.name} type="button" className="btn" aria-pressed={game.marked.includes(i)} onClick={() => update(toggleMark(game, i))}>
                      {game.marked.includes(i) ? "✓ " : ""}
                      {t.name}
                    </button>
                  ))}
                  <button type="button" className="btn btn-small" onClick={() => update(undoMark(game))} disabled={!game.undo.length || game.undo[game.undo.length - 1].qi !== game.qi}>
                    ביטול הסימון האחרון
                  </button>
                </div>
              </div>
            )}
            <div className="q80-row">
              {game.phase === "question" && (
                <button type="button" className="btn btn-primary" onClick={() => update(revealLocal(game))}>
                  חשיפת התשובה
                </button>
              )}
              {game.phase === "reveal" && (
                <button type="button" className="btn btn-primary" onClick={() => update(nextLocal(game))}>
                  {game.qi + 1 >= game.questions.length ? "סיום ותוצאות" : "השאלה הבאה"}
                </button>
              )}
            </div>
            <p className="q80-note">זמן מומלץ לשאלה: {q.secs} שניות (המדריך שומר את הזמן).</p>
          </>
        )}
        {game.phase === "end" && <p role="status"><strong>החידון נגמר.</strong></p>}
        <h4>הטבלה</h4>
        <ol className="q80-offline-board">
          {board.map((t) => (
            <li key={t.name}>
              <span className="q80-place">{t.place}</span> {t.name}: <strong dir="ltr">{t.points}</strong>
            </li>
          ))}
        </ol>
        <Confirm state={confirm} onClose={() => setConfirm(null)} />
      </section>
    );
  }

  return (
    <section className="card q80-offline" aria-label="חידון בלי אינטרנט">
      <h3>חידון בלי אינטרנט</h3>
      <p className="q80-note">
        שומרים שאלות במכשיר, ואז אפשר להפעיל חידון בין קבוצות גם בלי רשת וללא טלפונים: אתם מציגים את השאלה, הקבוצות עונות בקול, ואתם מסמנים מי צדק. כדי שהעמוד ייפתח בלי חיבור, פתחו אותו פעם אחת במכשיר הזה כשיש רשת.
      </p>
      <p role="status">
        {cache ? `שמורות במכשיר ${cache.questions.length} שאלות (עד ${CACHE_MAX}), נשמרו ב-${heTime(cache.at)}.` : "עוד לא נשמרו שאלות במכשיר."} {online ? "" : "אין חיבור כרגע."}
      </p>
      <div className="q80-row q80-wrap">
        <button type="button" className="btn" disabled={busy || !online || !token} onClick={() => void download()}>
          {selected.length ? `שמירת ${selected.length} השאלות שנבחרו במכשיר` : "שמירת שאלות מהבנק במכשיר"}
        </button>
      </div>
      {cache && (
        <div className="q80-offline-setup">
          <Field label="שם החידון" htmlFor="of-title">
            <input id="of-title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <fieldset className="q80-fieldset">
            <legend>הקבוצות (2 עד 6)</legend>
            {names.map((n, i) => (
              <div key={i} className="q80-opt-row">
                <label htmlFor={`of-t-${i}`} className="sr-only">
                  שם קבוצה {i + 1}
                </label>
                <input id={`of-t-${i}`} maxLength={24} value={n} onChange={(e) => setNames((c) => c.map((x, j) => (j === i ? e.target.value : x)))} />
                {names.length > 2 && (
                  <button type="button" className="btn btn-small" aria-label={`הסרת קבוצה ${i + 1}`} onClick={() => setNames((c) => c.filter((_, j) => j !== i))}>
                    הסרה
                  </button>
                )}
              </div>
            ))}
            {names.length < 6 && (
              <button type="button" className="btn btn-small" onClick={() => setNames((c) => [...c, `קבוצה ${c.length + 1}`])}>
                הוספת קבוצה
              </button>
            )}
          </fieldset>
          <Field label="נקודות על תשובה נכונה" htmlFor="of-worth">
            <input id="of-worth" type="number" min={10} max={1000} step={10} value={worth} onChange={(e) => setWorth(Number(e.target.value))} />
          </Field>
          <button type="button" className="btn btn-primary" onClick={start}>
            התחלת חידון עם {cache.questions.length} שאלות
          </button>
        </div>
      )}
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
    </section>
  );
}
