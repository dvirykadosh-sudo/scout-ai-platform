"use client";

// שלב 80: מצב מקרן. מסך משותף לכיתה: גופן גדול, ניגודיות גבוהה, ובלי מידע שחושף תשובה.
// אותו רכיב משמש את המקרן הציבורי (/play/קוד/screen, בלי התחברות) ואת תצוגת המקרן שבתוך מסוף המדריך.
// התשובות מוצגות כרשימה בלי אותיות, כי בכל טלפון הן מופיעות בסדר אחר (הגנה מהעתקה). הצבע לעולם לא נושא את המשמעות לבד: יש גם צורה, מספר וטקסט.
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { KIND_LABEL, codeSpaced, joinUrl, pct, phaseOf, remainingMs, secsCeil, type HostView, type NumberAnswer } from "@/lib/quiz80";
import { countBeep, fanfare, joined, scoreUp } from "@/lib/lux/sound";
import { Qr } from "./Qr";
import { SoundControl } from "./SoundControl";
import { useNow, usePoll } from "./usePoll";

const PREF = "maoz.q80.screen";
const SIZES = [1, 1.25, 1.5, 1.8, 2.2];
const read = (): { size: number; hc: boolean } => {
  try {
    const j = JSON.parse(localStorage.getItem(PREF) ?? "{}") as { size?: number; hc?: boolean };
    return { size: Math.max(0, Math.min(SIZES.length - 1, Number(j.size) || 0)), hc: !!j.hc };
  } catch {
    return { size: 0, hc: false };
  }
};

function Teams({ view }: { view: HostView }) {
  const max = Math.max(1, ...view.teams.map((t) => t.points));
  return (
    <ol className="q80-teams" aria-label="דירוג הקבוצות">
      {view.teams.map((t) => (
        <li key={t.index} style={{ borderInlineStartColor: t.color }}>
          <span className="q80-place">מקום {t.place}</span>
          <span className="q80-team-name">
            <span aria-hidden="true" style={{ color: t.color }}>{t.shape}</span> {t.name}
          </span>
          <span className="q80-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((t.points / max) * 100)}%`, background: t.color }} />
          </span>
          <strong className="q80-pts" dir="ltr">{t.points}</strong>
          <span className="q80-note">{t.players} שחקנים</span>
        </li>
      ))}
    </ol>
  );
}

function Board({ view, limit }: { view: HostView; limit: number }) {
  const rows = view.players.slice(0, limit);
  if (!rows.length) return null;
  return (
    <ol className="q80-board" aria-label="הטבלה">
      {rows.map((p) => (
        <li key={p.id}>
          <span className="q80-place">מקום {p.place}</span>
          <span className="q80-nick">{p.nick}</span>
          <strong className="q80-pts" dir="ltr">{p.score}</strong>
        </li>
      ))}
    </ol>
  );
}

export function ScreenView({ view, offset, onExit }: { view: HostView; offset: number; onExit?: () => void }) {
  const [pref, setPref] = useState({ size: 0, hc: false });
  useEffect(() => setPref(read()), []);
  const save = (p: { size: number; hc: boolean }) => {
    setPref(p);
    try {
      localStorage.setItem(PREF, JSON.stringify(p));
    } catch {
      /* ignore */
    }
  };
  const q = view.question;
  const now = useNow(view.state === "question", 150);
  const phase = q ? phaseOf(q.startsAt, q.endsAt, offset, now) : "over";
  const leadSecs = q ? secsCeil(q.startsAt - (now + offset)) : 0;
  const left = q ? remainingMs(q.endsAt, offset, now) : 0;
  const fullPct = q ? Math.max(0, Math.min(100, (left / (q.secs * 1000)) * 100)) : 0;

  // צלילים (רק אם הפעלתם אותם): כניסת שחקן, ספירה לאחור, חשיפה, סיום
  const last = useRef({ players: view.counts.players, state: view.state, lead: -1 });
  useEffect(() => {
    if (view.counts.players > last.current.players && view.state === "lobby") joined();
    if (view.state !== last.current.state) {
      if (view.state === "reveal") scoreUp(true);
      if (view.state === "end") fanfare();
    }
    last.current.players = view.counts.players;
    last.current.state = view.state;
  }, [view.counts.players, view.state]);
  useEffect(() => {
    if (view.state === "question" && phase === "lead" && leadSecs !== last.current.lead && leadSecs > 0 && leadSecs <= 3) {
      last.current.lead = leadSecs;
      countBeep(leadSecs === 1);
    }
    if (phase !== "lead") last.current.lead = -1;
  }, [view.state, phase, leadSecs]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = joinUrl(origin, view.code);
  const shortUrl = url.replace(/^https?:\/\//, "");
  const ans = view.reveal?.answer;
  const st = view.reveal?.stats;

  return (
    <div className="q80-screen" data-hc={pref.hc ? "1" : "0"} style={{ ["--q80-scale" as string]: String(SIZES[pref.size]) }}>
      <header className="q80-screen-head">
        <h1 className="q80-title">{view.title}</h1>
        <p className="q80-meta">
          {view.state === "lobby" ? "ממתינים לשחקנים" : view.state === "end" ? "המשחק נגמר" : `שאלה ${view.qi + 1} מתוך ${view.total}`}
          {q && view.state !== "lobby" ? ` · ${KIND_LABEL[q.kind]}` : ""}
        </p>
        <div className="q80-screen-tools no-print" role="group" aria-label="הגדרות תצוגה">
          <button type="button" className="q80-btn q80-btn-small" onClick={() => save({ ...pref, size: Math.max(0, pref.size - 1) })} disabled={pref.size === 0} aria-label="הקטנת הגופן">
            א−
          </button>
          <button type="button" className="q80-btn q80-btn-small" onClick={() => save({ ...pref, size: Math.min(SIZES.length - 1, pref.size + 1) })} disabled={pref.size === SIZES.length - 1} aria-label="הגדלת הגופן">
            א+
          </button>
          <button type="button" className="q80-btn q80-btn-small" aria-pressed={pref.hc} onClick={() => save({ ...pref, hc: !pref.hc })}>
            ניגודיות גבוהה
          </button>
          {typeof document !== "undefined" && document.fullscreenEnabled && (
            <button type="button" className="q80-btn q80-btn-small" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen())}>
              מסך מלא
            </button>
          )}
          <SoundControl compact />
          {onExit && (
            <button type="button" className="q80-btn q80-btn-small" onClick={onExit}>
              חזרה למסוף
            </button>
          )}
        </div>
      </header>

      <div id="q80-main" className="q80-screen-main">
        {view.state === "lobby" && (
          <section className="q80-lobby" aria-label="הצטרפות למשחק">
            <h2>מצטרפים מהטלפון</h2>
            <p className="q80-steps">
              1. פותחים את הדפדפן בטלפון <br />
              2. נכנסים לכתובת <strong dir="ltr" className="q80-url">{shortUrl.replace(/\/play\/.*$/, "/play")}</strong> <br />
              3. מקלידים את הקוד, ובוחרים כינוי (לא שם אמיתי)
            </p>
            <p className="q80-code" dir="ltr">
              <span className="sr-only">קוד החדר: </span>
              {codeSpaced(view.code)}
            </p>
            <Qr url={url} size={Math.round(180 * SIZES[pref.size])} label={`קוד QR להצטרפות למשחק ${view.title}`} />
            <p className="q80-count" role="status">
              {view.counts.players} מתוך {view.maxPlayers} שחקנים בחדר
            </p>
            {view.mode === "teams" && (
              <ul className="q80-team-chips" aria-label="הקבוצות">
                {view.teams.map((t) => (
                  <li key={t.index} style={{ borderInlineStartColor: t.color }}>
                    <span aria-hidden="true" style={{ color: t.color }}>{t.shape}</span> {t.name}
                  </li>
                ))}
              </ul>
            )}
            <ul className="q80-nicks" aria-label="השחקנים שהצטרפו">
              {view.players.map((p) => (
                <li key={p.id}>{p.nick}</li>
              ))}
            </ul>
          </section>
        )}

        {view.state === "question" && q && (
          <section className="q80-q" aria-label={`שאלה ${view.qi + 1}`}>
            {phase === "lead" ? (
              <div className="q80-lead" role="status">
                <p>השאלה הבאה מתחילה בעוד</p>
                <strong dir="ltr">{leadSecs}</strong>
              </div>
            ) : (
              <>
                <div className="q80-timer" role="timer" aria-label={`נשארו ${secsCeil(left)} שניות`}>
                  <span className="q80-bar" aria-hidden="true">
                    <i style={{ width: `${fullPct}%` }} />
                  </span>
                  <strong dir="ltr">{secsCeil(left)}</strong>
                </div>
                <p className="q80-answered" role="status">
                  ענו {view.counts.answered} מתוך {view.counts.players}
                </p>
              </>
            )}
            <h2 className="q80-prompt">{q.prompt}</h2>
            {q.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img decoding="async" loading="lazy" className="q80-img f78-keep" src={q.image} alt="תמונה לשאלה" />
            )}
            {q.kind === "number" ? (
              <p className="q80-hint">כותבים מספר בטלפון</p>
            ) : (
              <>
                {q.kind === "order" && <p className="q80-hint">מסדרים בטלפון, מהראשון לאחרון:</p>}
                <ul className="q80-options" data-kind={q.kind}>
                  {q.options.map((o, i) => (
                    <li key={i}>{o}</li>
                  ))}
                </ul>
                {q.kind === "mcq" && <p className="q80-note">התשובות מופיעות בסדר שונה בכל טלפון</p>}
              </>
            )}
          </section>
        )}

        {view.state === "reveal" && q && (
          <section className="q80-q" aria-label="התשובה">
            <h2 className="q80-prompt">{q.prompt}</h2>
            {q.kind === "mcq" || q.kind === "tf" ? (
              <ul className="q80-options" data-kind={q.kind}>
                {q.options.map((o, i) => (
                  <li key={i} data-right={i === ans ? "1" : "0"}>
                    {i === ans ? <><span aria-hidden="true">✓ </span><span className="sr-only">התשובה הנכונה: </span></> : null}
                    {o}
                  </li>
                ))}
              </ul>
            ) : q.kind === "order" ? (
              <ol className="q80-options" data-kind="order" aria-label="הסדר הנכון">
                {q.options.map((o, i) => (
                  <li key={i} data-right="1">{o}</li>
                ))}
              </ol>
            ) : (
              <p className="q80-big-answer">התשובה: <strong dir="ltr">{(ans as NumberAnswer).value}</strong></p>
            )}
            {st && st.answered > 0 && (
              <p className="q80-stat" role="status">
                {st.correct} מתוך {st.answered} ענו נכון ({pct(st.correct, st.answered)}%)
              </p>
            )}
            {view.reveal?.explain && <p className="q80-explain">{view.reveal.explain}</p>}
            {view.mode === "teams" ? <Teams view={view} /> : <Board view={view} limit={5} />}
          </section>
        )}

        {view.state === "end" && (
          <section className="q80-end" aria-label="סיכום המשחק">
            <h2>המשחק נגמר. תודה לכולם!</h2>
            {view.mode === "teams" ? <Teams view={view} /> : <Board view={view} limit={10} />}
          </section>
        )}
      </div>
    </div>
  );
}

export function ScreenPage() {
  const { code } = useParams<{ code: string }>();
  const poll = usePoll<HostView>((signal) => api<HostView>(`/api/qz80/play/${encodeURIComponent(code)}/screen`, { cache: "no-store", signal }), 1000);
  if (poll.stopped)
    return (
      <div className="q80-screen q80-center">
        <h1>החדר לא נמצא</h1>
        <p role="alert">{poll.error ? errorMessage(poll.error) : "בדקו את הקוד"}</p>
      </div>
    );
  if (!poll.data)
    return (
      <div className="q80-screen q80-center" role="status" aria-busy="true">
        <h1>טוען את המשחק...</h1>
        {poll.slow && <p>החיבור איטי. ממשיכים לנסות.</p>}
      </div>
    );
  return (
    <>
      {poll.slow && (
        <p className="q80-slow" role="status">
          החיבור איטי. ממשיכים לנסות...
        </p>
      )}
      <ScreenView view={poll.data} offset={poll.offset} />
    </>
  );
}
