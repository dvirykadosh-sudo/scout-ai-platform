"use client";

// שלב 80: מסך השחקן בטלפון. נכנסים עם קוד חדר וכינוי, בלי הרשמה ובלי שם אמיתי. השרת הוא מקור האמת לזמן, לניקוד ולתשובה הנכונה.
// נגישות: כל תשובה היא כפתור אמיתי עם אות, צורה וטקסט (הצבע לא נושא משמעות לבד), אפשר לענות במקלדת במספרים 1 עד 4, וסידור נעשה בכפתורי למעלה/למטה.
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { LETTERS, SHAPES, announce, moveItem, phaseOf, placeText, remainingMs, secsCeil, type PlayerView, type PublicInfo } from "@/lib/quiz80";
import { buzz, correct as okSound, countBeep, fanfare, wrong as badSound } from "@/lib/lux/sound";
import { SoundControl } from "./SoundControl";
import { useNow, usePoll } from "./usePoll";
import { Skeleton } from "@/components/ui";

const tokKey = (code: string) => `maoz.q80.tok.${code}`;
const getTok = (code: string): string | null => {
  try {
    return sessionStorage.getItem(tokKey(code));
  } catch {
    return null;
  }
};
const setTok = (code: string, v: string | null) => {
  try {
    if (v) sessionStorage.setItem(tokKey(code), v);
    else sessionStorage.removeItem(tokKey(code));
  } catch {
    /* ignore */
  }
};
const RATING = ["בכלל לא כיף", "קצת כיף", "בסדר", "כיף", "הכי כיף"];

function TeamTable({ rows }: { rows: NonNullable<PlayerView["end"]>["teams"] }) {
  if (!rows) return null;
  return (
    <ol className="q80-teams" aria-label="דירוג הקבוצות">
      {rows.map((t) => (
        <li key={t.index} style={{ borderInlineStartColor: t.color }}>
          <span className="q80-place">מקום {t.place}</span>
          <span className="q80-team-name">
            <span aria-hidden="true" style={{ color: t.color }}>{t.shape}</span> {t.name}
          </span>
          <strong className="q80-pts" dir="ltr">{t.points}</strong>
        </li>
      ))}
    </ol>
  );
}
function Top({ rows, me }: { rows: { nick: string; score: number; place: number }[]; me: string }) {
  return (
    <ol className="q80-board" aria-label="הטבלה">
      {rows.map((p) => (
        <li key={p.nick} data-me={p.nick === me ? "1" : "0"}>
          <span className="q80-place">מקום {p.place}</span>
          <span className="q80-nick">{p.nick}{p.nick === me ? " (אתם)" : ""}</span>
          <strong className="q80-pts" dir="ltr">{p.score}</strong>
        </li>
      ))}
    </ol>
  );
}

function JoinForm({ code, info, onJoined, reloadInfo }: { code: string; info: PublicInfo; onJoined: (token: string) => void; reloadInfo: () => void }) {
  const [nick, setNick] = useState("");
  const [team, setTeam] = useState<number | null>(null);
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sugg, setSugg] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ token: string }>(`/api/qz80/play/${code}/join`, { method: "POST", body: { nick, team: info.mode === "teams" ? team : undefined, pass: info.needsPass ? pass : undefined } });
      setTok(code, r.token);
      onJoined(r.token);
    } catch (e2) {
      setErr(errorMessage(e2));
      if (e2 instanceof ApiError && e2.code === "NICK_TAKEN") reloadInfo();
      if (e2 instanceof ApiError && e2.fields?.suggestion?.[0]) setSugg(e2.fields.suggestion[0]);
    } finally {
      setBusy(false);
    }
  };
  const hint = sugg || info.nickHint;
  return (
    <form className="q80-card" onSubmit={submit} noValidate>
      <h2>הצטרפות למשחק</h2>
      <p className="q80-note">
        כינוי בלבד. לא כותבים שם אמיתי, מספר טלפון או כתובת. הכינוי נמחק אוטומטית כמה ימים אחרי המשחק.
      </p>
      <label className="q80-label" htmlFor="q80-nick">
        הכינוי שלכם
      </label>
      <input id="q80-nick" className="q80-input" value={nick} maxLength={16} autoComplete="off" autoCapitalize="off" enterKeyHint="go" onChange={(e) => setNick(e.target.value)} aria-describedby="q80-nick-hint" />
      <p id="q80-nick-hint" className="q80-note">
        אפשר להשתמש בהצעה: <button type="button" className="q80-link" onClick={() => setNick(hint)}>{hint}</button>
      </p>
      {info.mode === "teams" && (
        <fieldset className="q80-fieldset">
          <legend>הקבוצה שלכם</legend>
          {info.teams.map((t) => (
            <label key={t.index} className="q80-radio" style={{ borderInlineStartColor: t.color }}>
              <input type="radio" name="team" checked={team === t.index} onChange={() => setTeam(t.index)} />
              <span aria-hidden="true" style={{ color: t.color }}>{t.shape}</span> {t.name}
            </label>
          ))}
        </fieldset>
      )}
      {info.needsPass && (
        <>
          <label className="q80-label" htmlFor="q80-pass">
            סיסמת הקבוצה (כתובה על הפתק של הקבוצה)
          </label>
          <input id="q80-pass" className="q80-input" dir="ltr" value={pass} maxLength={12} autoComplete="off" autoCapitalize="characters" onChange={(e) => setPass(e.target.value)} />
        </>
      )}
      {err && (
        <p className="q80-error" role="alert">
          {err}
        </p>
      )}
      <button className="q80-btn q80-btn-main" type="submit" disabled={busy || nick.trim().length < 2 || (info.mode === "teams" && team === null)}>
        {busy ? "מצטרפים..." : "כניסה למשחק"}
      </button>
    </form>
  );
}

function Question({ code, token, view, offset, onSent }: { code: string; token: string; view: PlayerView; offset: number; onSent: () => void }) {
  const q = view.question!;
  const now = useNow(view.state === "question", 150);
  const phase = phaseOf(q.startsAt, q.endsAt, offset, now);
  const left = remainingMs(q.endsAt, offset, now);
  const leadSecs = secsCeil(q.startsAt - (now + offset));
  const [sent, setSent] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<number[]>(() => q.options.map((_, i) => i));
  const [num, setNum] = useState("");
  const done = q.answered || sent === view.qi;
  const open = phase === "open" && !done && !busy;

  // מאפסים רק כשעוברים לשאלה אחרת. הצטרפות של שחקן באמצע שאלה מחליפה את אובייקט התצוגה, ואסור שזה ימחק מספר שהקלדתם או סדר שבניתם
  const optKey = q.options.join("\u0001");
  useEffect(() => {
    setSent(null);
    setErr("");
    setNum("");
    setOrder(optKey.split("\u0001").map((_, i) => i));
  }, [view.qi, optKey]);
  const lastBeep = useRef(-1);
  useEffect(() => {
    if (phase === "lead" && leadSecs > 0 && leadSecs <= 3 && leadSecs !== lastBeep.current) {
      lastBeep.current = leadSecs;
      countBeep(leadSecs === 1);
    }
    if (phase !== "lead") lastBeep.current = -1;
  }, [phase, leadSecs]);

  const send = useCallback(
    async (answer: number | number[] | string) => {
      if (!open) return;
      setBusy(true);
      setErr("");
      try {
        await api(`/api/qz80/play/${code}/answer`, { method: "POST", body: { qi: view.qi, answer }, headers: { "X-Play-Token": token } });
        setSent(view.qi);
        buzz(40);
        onSent();
      } catch (e) {
        setErr(errorMessage(e));
        if (e instanceof ApiError && (e.code === "ALREADY" || e.code === "CLOSED")) setSent(view.qi);
      } finally {
        setBusy(false);
      }
    },
    [open, code, view.qi, token, onSent],
  );

  // מקלדת: 1 עד 4 בוחרים תשובה (רב-ברירה, נכון/לא נכון)
  useEffect(() => {
    if (!open || (q.kind !== "mcq" && q.kind !== "tf")) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= q.options.length) {
        e.preventDefault();
        void send(n - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, q.kind, q.options.length, send]);

  return (
    <section className="q80-card" aria-label={`שאלה ${view.qi + 1} מתוך ${view.total}`}>
      <p className="q80-meta">
        שאלה {view.qi + 1} מתוך {view.total}
      </p>
      {phase === "lead" ? (
        <p className="q80-lead-small" role="status">
          הכפתורים נפתחים בעוד <strong dir="ltr">{leadSecs}</strong>
        </p>
      ) : done ? (
        <p className="q80-sent" role="status">
          התשובה נקלטה. ממתינים לחשיפה...
        </p>
      ) : phase === "open" ? (
        <p className="q80-timer-small" role="timer" aria-label={`נשארו ${secsCeil(left)} שניות`}>
          נשארו <strong dir="ltr">{secsCeil(left)}</strong> שניות
        </p>
      ) : (
        <p className="q80-sent" role="status">
          הזמן נגמר. ממתינים לחשיפה...
        </p>
      )}
      <h2 className="q80-prompt-small">{q.prompt}</h2>
      {q.image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img decoding="async" loading="lazy" className="q80-img f78-keep" src={q.image} alt="תמונה לשאלה" />
      )}
      {(q.kind === "mcq" || q.kind === "tf") && (
        <div className="q80-opts" role="group" aria-label="התשובות. אפשר ללחוץ גם על המספרים במקלדת">
          {q.options.map((o, i) => (
            <button key={`${view.qi}-${i}`} type="button" className="q80-opt" data-i={i} disabled={!open} onClick={() => void send(i)} aria-label={`תשובה ${LETTERS[i]}: ${o}`}>
              <span className="q80-opt-mark" aria-hidden="true">{SHAPES[i]} {LETTERS[i]}</span>
              <span>{o}</span>
            </button>
          ))}
        </div>
      )}
      {q.kind === "order" && (
        <>
          <p className="q80-note">סדרו מהראשון לאחרון בעזרת החצים, ואז לחצו שליחה.</p>
          <ol className="q80-order" aria-label="הסדר שבחרתם">
            {order.map((idx, pos) => (
              <li key={idx}>
                <span className="q80-order-n" aria-hidden="true">{pos + 1}</span>
                <span className="q80-order-text">{q.options[idx]}</span>
                <button type="button" className="q80-btn q80-btn-small" disabled={!open || pos === 0} onClick={() => setOrder(moveItem(order, pos, -1))} aria-label={`הזזת ${q.options[idx]} למעלה`}>
                  ▲
                </button>
                <button type="button" className="q80-btn q80-btn-small" disabled={!open || pos === order.length - 1} onClick={() => setOrder(moveItem(order, pos, 1))} aria-label={`הזזת ${q.options[idx]} למטה`}>
                  ▼
                </button>
              </li>
            ))}
          </ol>
          <button type="button" className="q80-btn q80-btn-main" disabled={!open} onClick={() => void send(order)}>
            שליחת הסדר
          </button>
        </>
      )}
      {q.kind === "number" && (
        <form
          className="q80-num"
          onSubmit={(e) => {
            e.preventDefault();
            if (num.trim()) void send(num.trim());
          }}
        >
          <label className="q80-label" htmlFor="q80-num">
            המספר שלכם
          </label>
          <input id="q80-num" className="q80-input" dir="ltr" inputMode="decimal" value={num} disabled={!open} onChange={(e) => setNum(e.target.value.replace(/[^\d.,-]/g, "").replace(",", "."))} />
          <button type="submit" className="q80-btn q80-btn-main" disabled={!open || !num.trim()}>
            שליחה
          </button>
        </form>
      )}
      {err && (
        <p className="q80-error" role="alert">
          {err}
        </p>
      )}
    </section>
  );
}

export function PlayerApp() {
  const params = useParams<{ code: string }>();
  const code = String(params.code ?? "").toUpperCase();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [missing, setMissing] = useState("");
  const dataRef = useRef<PlayerView | null>(null);

  useEffect(() => {
    setToken(getTok(code));
    setReady(true);
  }, [code]);
  const loadInfo = useCallback(() => {
    api<PublicInfo>(`/api/qz80/play/${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(setInfo)
      .catch((e) => setMissing(errorMessage(e)));
  }, [code]);
  useEffect(loadInfo, [loadInfo]);

  const poll = usePoll<PlayerView>(
    async (signal) => {
      const v = dataRef.current?.v;
      const r = await api<PlayerView | { unchanged: true; v: number; serverNow: number }>(`/api/qz80/play/${code}/state${v ? `?v=${v}` : ""}`, { cache: "no-store", signal, headers: { "X-Play-Token": token ?? "" } });
      if ("unchanged" in r) return dataRef.current ? { ...dataRef.current, serverNow: r.serverNow } : null;
      dataRef.current = r;
      return r;
    },
    1500,
    !!token,
  );
  const view = poll.data;
  // הוצאה מהחדר או פקיעה: חוזרים לטופס ההצטרפות
  useEffect(() => {
    if (poll.stopped && token) {
      setTok(code, null);
      setToken(null);
      dataRef.current = null;
      loadInfo();
    }
  }, [poll.stopped, token, code, loadInfo]);

  // צליל וקול קורא מסך במעבר מצב
  const [say, setSay] = useState("");
  const prev = useRef({ state: "", qi: -1 });
  useEffect(() => {
    if (!view) return;
    if (view.state !== prev.current.state || view.qi !== prev.current.qi) {
      setSay(announce(view.state, view.qi, view.total));
      if (view.state === "reveal" && view.reveal) {
        if (view.reveal.correct) {
          okSound();
          buzz([30, 30, 60]);
        } else if (view.reveal.answered) badSound();
      }
      if (view.state === "end") fanfare();
    }
    prev.current = { state: view.state, qi: view.qi };
  }, [view]);

  const leave = async () => {
    try {
      await api(`/api/qz80/play/${code}/leave`, { method: "POST", body: {}, headers: { "X-Play-Token": token ?? "" } });
    } catch {
      /* ignore */
    }
    setTok(code, null);
    setToken(null);
    dataRef.current = null;
    poll.setData(null);
    loadInfo();
  };
  const [rated, setRated] = useState<number | null>(null);
  const rate = async (n: number) => {
    try {
      await api(`/api/qz80/play/${code}/fun`, { method: "POST", body: { rating: n }, headers: { "X-Play-Token": token ?? "" } });
      setRated(n);
    } catch (e) {
      setSay(errorMessage(e));
    }
  };

  const title = view?.title ?? info?.title ?? "משחק";
  const body = useMemo(() => {
    if (missing)
      return (
        <section className="q80-card">
          <h2>לא מצאנו את החדר</h2>
          <p role="alert">{missing}</p>
          <a className="q80-btn q80-btn-main" href="/play">
            להקלדת קוד אחר
          </a>
        </section>
      );
    if (!ready || (!info && !token)) return <Skeleton lines={3} inline />;
    if (!token) {
      if (!info) return <Skeleton lines={3} inline />;
      if (info.state === "end")
        return (
          <section className="q80-card">
            <h2>המשחק הזה כבר נגמר</h2>
            <a className="q80-btn q80-btn-main" href="/play">
              להקלדת קוד אחר
            </a>
          </section>
        );
      if (!info.joinable)
        return (
          <section className="q80-card">
            <h2>החדר מלא</h2>
            <p>יש {info.players} שחקנים, וזה המקסימום. אפשר לבקש מהמדריך להגדיל.</p>
          </section>
        );
      return <JoinForm code={code} info={info} onJoined={(t) => setToken(t)} reloadInfo={loadInfo} />;
    }
    if (!view) return <p role="status">מתחברים לחדר...{poll.slow ? " החיבור איטי, ממשיכים לנסות." : ""}</p>;
    if (view.state === "lobby")
      return (
        <section className="q80-card" aria-label="חדר המתנה">
          <h2>אתם בפנים, {view.me.nick}!</h2>
          {view.mode === "teams" && view.me.team !== null && (
            <p className="q80-team-name">
              הקבוצה שלכם:{" "}
              <strong>
                <span aria-hidden="true" style={{ color: view.teams[view.me.team]?.color }}>{view.teams[view.me.team]?.shape}</span> {view.teams[view.me.team]?.name}
              </strong>
            </p>
          )}
          <p role="status">ממתינים שהמדריך יתחיל. {view.players ?? 0} שחקנים בחדר.</p>
        </section>
      );
    if (view.state === "question" && view.question) return <Question code={code} token={token} view={view} offset={poll.offset} onSent={poll.refresh} />;
    if (view.state === "reveal" && view.reveal && view.question) {
      const r = view.reveal;
      const q = view.question;
      return (
        <section className="q80-card" aria-label="התשובה">
          <h2 className="q80-verdict" data-ok={r.correct ? "1" : "0"}>
            {r.correct ? "✓ צדקתם!" : r.answered ? "✗ לא הפעם" : "לא הספקתם לענות"}
          </h2>
          <p className="q80-pts-line" role="status">
            {r.points > 0 ? `קיבלתם ${r.points} נקודות. ` : ""}
            סך הכול <strong dir="ltr">{r.score}</strong> · {placeText(r.place, r.of)}
          </p>
          <p className="q80-prompt-small">{q.prompt}</p>
          {(q.kind === "mcq" || q.kind === "tf") && r.rightView !== null && (
            <p className="q80-right">
              התשובה הנכונה: <strong>{q.options[r.rightView]}</strong>
            </p>
          )}
          {q.kind === "order" && r.rightOrder && (
            <ol className="q80-order-right" aria-label="הסדר הנכון">
              {r.rightOrder.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ol>
          )}
          {q.kind === "number" && r.rightNumber !== null && (
            <p className="q80-right">
              המספר הנכון: <strong dir="ltr">{r.rightNumber}</strong>
            </p>
          )}
          {r.explain && <p className="q80-explain">{r.explain}</p>}
          {r.teams ? <TeamTable rows={r.teams} /> : <Top rows={r.top} me={view.me.nick} />}
          <p className="q80-note">ממתינים למדריך...</p>
        </section>
      );
    }
    if (view.state === "end" && view.end) {
      const e = view.end;
      return (
        <section className="q80-card" aria-label="סיכום">
          <h2>המשחק נגמר!</h2>
          <p className="q80-pts-line">
            {placeText(e.place, e.of)} · <strong dir="ltr">{e.score}</strong> נקודות
          </p>
          {e.teams ? <TeamTable rows={e.teams} /> : <Top rows={e.top} me={view.me.nick} />}
          <fieldset className="q80-fieldset">
            <legend>כמה היה כיף? (הדירוג אנונימי)</legend>
            <div className="q80-rate">
              {RATING.map((label, i) => (
                <button key={label} type="button" className="q80-btn" aria-pressed={(rated ?? (view.fun?.rated ? 0 : null)) === i + 1} onClick={() => void rate(i + 1)} aria-label={`${i + 1} מתוך 5: ${label}`}>
                  <span aria-hidden="true">{i + 1}</span> {label}
                </button>
              ))}
            </div>
            {(rated || view.fun?.rated) && <p role="status">תודה! הדירוג נשמר בלי הכינוי שלכם.</p>}
          </fieldset>
        </section>
      );
    }
    return <Skeleton lines={3} inline />;
    // rate נוצרת מחדש בכל רינדור; התצוגה מתעדכנת לפי rated והמצב
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, ready, info, token, view, poll.offset, poll.slow, poll.refresh, code, loadInfo, rated]);

  return (
    <div className="q80-player">
      <header className="q80-player-head">
        <h1 className="q80-title">{title}</h1>
        {view && token && (
          <p className="q80-meta">
            {view.me.nick} · <strong dir="ltr">{view.me.score}</strong> נקודות
          </p>
        )}
      </header>
      {poll.slow && token && (
        <p className="q80-slow" role="status">
          החיבור איטי. ממשיכים לנסות...
        </p>
      )}
      <div className="q80-sr" role="status" aria-live="polite">{say}</div>
      {body}
      <footer className="q80-player-foot">
        <SoundControl compact />
        {token && (
          <button type="button" className="q80-btn q80-btn-small" onClick={() => void leave()}>
            יציאה מהמשחק
          </button>
        )}
      </footer>
    </div>
  );
}

export function JoinPage() {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.length !== 6) {
      setErr("הקוד הוא 6 תווים: אותיות באנגלית ומספרים");
      document.getElementById("q80-code")?.focus(); // שלב 148: המיקוד עובר לשדה שצריך לתקן
      return;
    }
    window.location.href = `/play/${c}`;
  };
  return (
    <div className="q80-player">
      <h1 className="q80-title">הצטרפות למשחק</h1>
      <form className="q80-card" onSubmit={go} noValidate>
        <label className="q80-label" htmlFor="q80-code">
          קוד החדר (מופיע על המסך)
        </label>
        <input id="q80-code" className="q80-input q80-code-input" dir="ltr" value={code} maxLength={7} autoComplete="off" autoCapitalize="characters" onChange={(e) => {
            setCode(e.target.value);
            if (err) setErr("");
          }}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? "q80-code-err" : undefined}
        />
        {err && (
          <p id="q80-code-err" className="q80-error" role="alert">
            {err}
          </p>
        )}
        <button className="q80-btn q80-btn-main" type="submit">
          המשך
        </button>
      </form>
    </div>
  );
}
