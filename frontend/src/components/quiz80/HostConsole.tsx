"use client";

// שלב 80: מסוף המדריך למשחק חי. קוד חדר וקוד QR, שחקנים, התחלה, חשיפה, שאלה הבאה, סיכום, מקרן ומדד כיף.
// המדריך רואה מי ענה (לא מה ענה), והתשובה הנכונה נחשפת לכולם רק בלחיצה או כשהזמן נגמר.
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { KIND_LABEL, codeSpaced, joinUrl, pct, phaseOf, remainingMs, screenUrl, secsCeil, type HostView, type QStats, type TeamRow } from "@/lib/quiz80";
import { useAuth, useToast } from "../Providers";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { Skeleton } from "../ui";
import { Qr } from "./Qr";
import { ScreenView } from "./Screen";
import { SoundControl } from "./SoundControl";
import { useNow, usePoll } from "./usePoll";

interface Summary {
  id: number;
  title: string;
  state: string;
  mode: string;
  endedAt: number | null;
  purgeOn: string | null;
  players: { nick: string; team: number | null; score: number; place: number }[];
  teams: TeamRow[];
  questions: QStats[];
  fun: { n: number; visible: boolean; avg: number | null; dist: number[] | null };
  parentSummary: string;
}
const heDate = (iso: string): string => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
};
const STATE_LABEL: Record<string, string> = { lobby: "חדר המתנה", question: "שאלה פתוחה", reveal: "התשובה נחשפה", end: "המשחק נגמר" };

function SummaryPanel({ id, token }: { id: number; token: string }) {
  const toast = useToast();
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<Summary>(`/api/qz80/games/${id}/summary`, { token, cache: "no-store" })
      .then(setS)
      .catch((e) => setErr(errorMessage(e)));
  }, [id, token]);
  if (err)
    return (
      <p className="error-box" role="alert">
        {err}
      </p>
    );
  if (!s) return <Skeleton lines={4} />;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(s.parentSummary);
      toast("הסיכום הועתק");
    } catch {
      toast("לא הצלחנו להעתיק. סמנו את הטקסט והעתיקו ידנית");
    }
  };
  return (
    <div className="q80-sum">
      <h2>סיכום המשחק</h2>
      <div className="q80-grid">
        <section className="card">
          <h3>הטבלה</h3>
          <div tabIndex={0} role="region" aria-label="טבלת השחקנים" className="q80-scroll">
            <table className="q80-table">
              <thead>
                <tr>
                  <th scope="col">מקום</th>
                  <th scope="col">כינוי</th>
                  {s.mode === "teams" && <th scope="col">קבוצה</th>}
                  <th scope="col">נקודות</th>
                </tr>
              </thead>
              <tbody>
                {s.players.map((p) => (
                  <tr key={p.nick}>
                    <td>{p.place}</td>
                    <td>{p.nick}</td>
                    {s.mode === "teams" && <td>{s.teams.find((t) => t.index === p.team)?.name ?? ""}</td>}
                    <td dir="ltr">{p.score}</td>
                  </tr>
                ))}
                {!s.players.length && (
                  <tr>
                    <td colSpan={4}>אין שחקנים. הכינויים והניקוד נמחקו אוטומטית.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section className="card">
          <h3>מדד כיף</h3>
          {s.fun.visible ? (
            <>
              <p>
                ממוצע <strong>{s.fun.avg}</strong> מתוך 5, מתוך {s.fun.n} הצבעות אנונימיות.
              </p>
              <ul className="q80-dist" aria-label="התפלגות הדירוגים">
                {s.fun.dist?.map((c, i) => (
                  <li key={i}>
                    דירוג {i + 1}: {c}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              עד כה {s.fun.n} הצבעות. הסיכום מוצג מ-3 הצבעות, כדי שאי אפשר יהיה לדעת מי דירג.
            </p>
          )}
          {s.teams.length > 0 && (
            <>
              <h3>קבוצות</h3>
              <ol>
                {s.teams.map((t) => (
                  <li key={t.index}>
                    {t.shape} {t.name}: <strong dir="ltr">{t.points}</strong> נקודות ({t.players} שחקנים)
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
      </div>
      <section className="card">
        <h3>איך הלך בכל שאלה</h3>
        <div tabIndex={0} role="region" aria-label="סטטיסטיקה לפי שאלה" className="q80-scroll">
          <table className="q80-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">שאלה</th>
                <th scope="col">ענו</th>
                <th scope="col">נכון</th>
                <th scope="col">זמן חציוני</th>
              </tr>
            </thead>
            <tbody>
              {s.questions.map((q) => (
                <tr key={q.qi}>
                  <td>{q.qi + 1}</td>
                  <td>
                    {q.prompt} <span className="q80-note">({KIND_LABEL[q.kind]})</span>
                  </td>
                  <td>{q.answered}</td>
                  <td>
                    {q.correct} ({pct(q.correct, q.answered)}%)
                  </td>
                  <td>{q.medianMs !== null ? `${(q.medianMs / 1000).toFixed(1)} שנ׳` : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h3>סיכום להורים</h3>
        <p className="q80-note">מספרים כלליים בלבד: בלי כינויים ובלי ניקוד של ילד או ילדה. אפשר לשלוח כמו שהוא.</p>
        <label htmlFor="q80-parents" className="sr-only">
          נוסח הסיכום להורים
        </label>
        <textarea id="q80-parents" className="q80-textarea" rows={9} readOnly value={s.parentSummary} />
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>
          העתקת הסיכום
        </button>
        {s.purgeOn && (
          <p className="q80-note">
            הכינויים, התשובות והדירוגים של החניכים יימחקו אוטומטית ב-{heDate(s.purgeOn)}. נשמרים רק הסיכומים לפי שאלה ותוצאות קבוצות לליגה.
          </p>
        )}
      </section>
    </div>
  );
}

export function HostConsole() {
  const { id: idParam } = useParams<{ id: string }>();
  const id = Number(idParam);
  const { token, ready } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [projector, setProjector] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const poll = usePoll<HostView>((signal) => api<HostView>(`/api/qz80/games/${id}`, { token, cache: "no-store", signal }), 1000, !!token && Number.isInteger(id));
  const v = poll.data;
  const now = useNow(v?.state === "question", 250);

  const act = useCallback(
    async (what: "start" | "reveal" | "next" | "end") => {
      setBusy(true);
      setErr("");
      try {
        const r = await api<HostView>(`/api/qz80/games/${id}/${what}`, { method: "POST", token, body: {} });
        poll.setData(r);
        poll.refresh();
      } catch (e) {
        setErr(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [id, token, poll],
  );

  const vState = v?.state, vQi = v?.qi, vTotal = v?.total;
  const primary = useMemo(() => vState === "lobby" ? { what: "start" as const, label: "התחלת המשחק" } : vState === "question" ? { what: "reveal" as const, label: "חשיפת התשובה" } : vState === "reveal" ? { what: "next" as const, label: (vQi ?? 0) + 1 >= (vTotal ?? 0) ? "סיום ותוצאות" : "השאלה הבאה" } : null, [vState, vQi, vTotal]);

  // קיצורים: רווח או Enter מתקדמים, P מקרן. לא כשמקלידים או כשכפתור ממוקד (שיפעל כרגיל)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || busy) return;
      if ((e.key === " " || e.key === "Enter") && primary && !(primary.what === "start" && !v?.counts.players)) {
        e.preventDefault();
        void act(primary.what);
      } else if (e.key.toLowerCase() === "p") {
        e.preventDefault();
        setProjector((x) => !x);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [primary, busy, act, v?.counts.players]);

  if (!ready) return <Skeleton lines={3} inline />;
  if (!token)
    return (
      <p className="card">
        צריך להתחבר כדי לנהל משחק. <Link href={`/login?next=/quiz/host/${id}`}>כניסה</Link>
      </p>
    );
  if (poll.stopped)
    return (
      <div className="card">
        <p role="alert">{poll.error ? errorMessage(poll.error) : "המשחק לא נמצא"}</p>
        <Link className="btn" href="/quiz?tab=games">
          חזרה למשחקים
        </Link>
      </div>
    );
  if (!v) return <Skeleton lines={5} label="טוען את המשחק..." />;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = joinUrl(origin, v.code);
  const q = v.question;
  const left = q ? remainingMs(q.endsAt, poll.offset, now) : 0;
  const phase = q ? phaseOf(q.startsAt, q.endsAt, poll.offset, now) : "over";
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} הועתק`);
    } catch {
      toast("לא הצלחנו להעתיק");
    }
  };

  if (projector)
    return (
      <div className="q80-fixed">
        <ScreenView view={v} offset={poll.offset} onExit={() => setProjector(false)} />
        {primary && (
          <div className="q80-host-float no-print">
            <button type="button" className="q80-btn q80-btn-main" disabled={busy || (primary.what === "start" && !v.counts.players)} onClick={() => void act(primary.what)}>
              {primary.label}
            </button>
          </div>
        )}
      </div>
    );

  return (
    <div className="q80-host">
      <div className="q80-head card">
        <div>
          <h2 className="q80-h2">{v.title}</h2>
          <p className="q80-status" role="status">
            {STATE_LABEL[v.state]}
            {v.state === "question" || v.state === "reveal" ? ` · שאלה ${v.qi + 1} מתוך ${v.total}` : ""}
            {v.mode === "teams" ? ` · קבוצות מול קבוצות (${v.teamScoring === "avg" ? "ממוצע" : "סכום"})` : " · כל אחד לעצמו"}
          </p>
          {poll.slow && <p className="q80-note" role="status">החיבור איטי. ממשיכים לנסות...</p>}
        </div>
        <div className="q80-join">
          <p className="q80-code-small">
            קוד: <strong dir="ltr">{codeSpaced(v.code)}</strong>
          </p>
          <p className="q80-note" dir="ltr">
            {url.replace(/^https?:\/\//, "")}
          </p>
          <div className="q80-row">
            <button type="button" className="btn btn-small" onClick={() => void copy(url, "הקישור")}>
              העתקת קישור לחניכים
            </button>
            <button type="button" className="btn btn-small" onClick={() => void copy(v.code, "הקוד")}>
              העתקת הקוד
            </button>
          </div>
        </div>
        {v.state === "lobby" && <Qr url={url} size={150} label="קוד QR להצטרפות לחדר" />}
      </div>

      <div className="q80-row q80-actions no-print">
        {primary && (
          <button type="button" className="btn btn-primary q80-primary" disabled={busy || (primary.what === "start" && !v.counts.players)} onClick={() => void act(primary.what)}>
            {primary.label}
          </button>
        )}
        <button type="button" className="btn" onClick={() => setProjector(true)}>
          מצב מקרן כאן
        </button>
        <a className="btn" href={screenUrl("", v.code)} target="_blank" rel="noopener noreferrer">
          מקרן בחלון חדש (בלי התחברות)
        </a>
        {v.state !== "end" && (
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() => setConfirm({ title: "לסיים את המשחק עכשיו?", message: "השחקנים יראו את הטבלה הסופית ולא תהיה אפשרות להמשיך.", confirmLabel: "סיום המשחק", danger: true, run: () => act("end") })}
          >
            סיום המשחק
          </button>
        )}
      </div>
      <p className="q80-note no-print">קיצורים במקלדת: רווח או Enter = ההמשך, P = מקרן.</p>
      {v.state === "lobby" && !v.counts.players && <p className="q80-note">עוד אין שחקנים. מקרינים את הקוד, ומחכים שיצטרפו.</p>}
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      {q && v.state === "question" && (
        <section className="card q80-live" aria-label="השאלה הפתוחה">
          <h3>{q.prompt}</h3>
          <p role="timer" aria-label={`נשארו ${secsCeil(left)} שניות`}>
            {phase === "lead" ? `מתחילים בעוד ${secsCeil(q.startsAt - (now + poll.offset))}` : `נשארו ${secsCeil(left)} שניות`} · ענו {v.counts.answered} מתוך {v.counts.players}
          </p>
          <p className="q80-note">{KIND_LABEL[q.kind]}. השאלה נחשפת אוטומטית כשכולם עונים או כשהזמן נגמר.</p>
        </section>
      )}
      {q && v.state === "reveal" && v.reveal && (
        <section className="card q80-live" aria-label="תוצאת השאלה">
          <h3>{q.prompt}</h3>
          <p>
            {v.reveal.stats.correct} מתוך {v.reveal.stats.answered} ענו נכון ({pct(v.reveal.stats.correct, v.reveal.stats.answered)}%)
            {v.reveal.stats.medianMs !== null ? `. זמן חציוני ${(v.reveal.stats.medianMs / 1000).toFixed(1)} שניות` : ""}.
          </p>
          {v.reveal.stats.dist && (
            <ul className="q80-dist" aria-label="כמה בחרו בכל תשובה">
              {q.options.map((o, i) => (
                <li key={i} data-right={i === v.reveal!.answer ? "1" : "0"}>
                  {i === v.reveal!.answer ? "✓ " : ""}
                  {o}: {v.reveal!.stats.dist![i]}
                </li>
              ))}
            </ul>
          )}
          {v.reveal.explain && <p className="q80-explain">{v.reveal.explain}</p>}
        </section>
      )}

      {v.mode === "teams" && v.teamPass && v.teamPass.length > 0 && v.state !== "end" && (
        <section className="card" aria-label="סיסמאות הקבוצות">
          <h3>סיסמאות הקבוצות</h3>
          <p className="q80-note">כל קבוצה מקבלת את הסיסמה שלה (למשל על פתק), ובעזרתה החניכים מצטרפים לקבוצה הנכונה. הסיסמאות לא מוצגות על המקרן.</p>
          <ul className="q80-passes">
            {v.teams.map((t) => (
              <li key={t.index}>
                <span aria-hidden="true" style={{ color: t.color }}>{t.shape}</span> {t.name}: <strong dir="ltr">{v.teamPass![t.index]}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" aria-label="השחקנים">
        <h3>
          שחקנים ({v.counts.players} מתוך {v.maxPlayers})
        </h3>
        {v.players.length ? (
          <ul className="q80-players">
            {v.players.map((p) => (
              <li key={p.id}>
                <span className="q80-nick">{p.nick}</span>
                {v.mode === "teams" && p.team !== null && (
                  <span className="q80-note">
                    {v.teams.find((t) => t.index === p.team)?.shape} {v.teams.find((t) => t.index === p.team)?.name}
                  </span>
                )}
                <span className="q80-pts" dir="ltr">{p.score}</span>
                {v.state === "question" && <span className="q80-note">{p.answered ? "ענה" : "ממתין"}</span>}
                {v.state !== "end" && (
                  <button
                    type="button"
                    className="btn btn-small"
                    aria-label={`הוצאת ${p.nick} מהחדר`}
                    onClick={() =>
                      setConfirm({
                        title: `להוציא את "${p.nick}"?`,
                        message: "השחקן ינותק ויוכל להצטרף שוב עם כינוי אחר.",
                        confirmLabel: "הוצאה מהחדר",
                        danger: true,
                        run: async () => {
                          try {
                            await api(`/api/qz80/games/${id}/players/${p.id}`, { method: "DELETE", token });
                            poll.refresh();
                          } catch (e) {
                            setErr(errorMessage(e));
                          }
                        },
                      })
                    }
                  >
                    הוצאה
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>אין עדיין שחקנים.</p>
        )}
      </section>

      <section className="card no-print" aria-label="צלילים">
        <h3>צלילים</h3>
        <SoundControl />
      </section>

      {v.state === "end" && <SummaryPanel id={id} token={token} />}

      <div className="q80-row no-print">
        <Link className="btn" href="/quiz?tab=games">
          חזרה למשחקים
        </Link>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() =>
            setConfirm({
              title: "למחוק את המשחק?",
              message: "המשחק, הכינויים והתשובות יימחקו מיד. תוצאות שכבר נכנסו לליגה יימחקו איתו.",
              confirmLabel: "מחיקה",
              danger: true,
              run: async () => {
                try {
                  await api(`/api/qz80/games/${id}`, { method: "DELETE", token });
                  router.push("/quiz?tab=games");
                } catch (e) {
                  setErr(errorMessage(e));
                }
              },
            })
          }
        >
          מחיקת המשחק
        </button>
      </div>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
