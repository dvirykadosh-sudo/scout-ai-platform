"use client";

// שלב 62: "שאלו את מעוז". חלון השיחה של הנשר. התשובות מגיעות משרת האתר: קודם מתוך מה שבאמת קיים (דפי האתר, המתודות,
// הערכים, המאגר והיומן של המדריך), ורק אם הוגדר מפתח גם בניסוח של מודל. כל תשובה מגיעה עם כפתורי "פתח".
// השיחה נשמרת בזיכרון הדפדפן בלבד (נעלמת ברענון) ולא נשלחת לשמירה בשרת.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api } from "@/lib/api";
import { dnaBody } from "@/lib/dna";
import { calmMotion } from "@/lib/lux/motion";

export interface EagleLink {
  label: string;
  href: string;
}
export interface EagleCard {
  title: string;
  meta: string;
  href: string;
  /** שלב 68: קטע קצר מהחומר עצמו (למשל רעיון למצב שטח) */
  text?: string;
}
export interface EagleDraft {
  title: string;
  ageGroup: string;
  minutes: number | null;
  value: string;
}
/** כפתור פעולה בתשובה: קישור (למשל למחולל עם פרטים מולאו) או יצירת טיוטה בעורך */
export interface EagleAction {
  label: string;
  href?: string;
  draft?: EagleDraft;
}
export interface Reply {
  answer: string;
  /** שלב 68: מה מעוז הבין אחרי תיקון שגיאות הקלדה (ריק אם לא תוקן כלום) */
  understood?: string;
  items?: string[];
  actions?: EagleAction[];
  note?: string;
  links?: EagleLink[];
  cards?: EagleCard[];
  suggestions?: string[];
  source?: "local" | "ai";
  capped?: boolean;
  topic?: string;
  /** שלב 84: מאיפה התשובה, תווית למצב בלי AI, וסימון שטקסט חשוד הוסר */
  sources?: { kind: string; title: string; href: string | null }[];
  label?: string;
  guarded?: boolean;
  cached?: boolean;
}
export interface Msg {
  id: number;
  role: "me" | "eagle";
  text: string;
  items?: string[];
  actions?: EagleAction[];
  note?: string;
  links?: EagleLink[];
  cards?: EagleCard[];
  suggestions?: string[];
  ai?: boolean;
  capped?: boolean;
  understood?: string;
  error?: boolean;
  sources?: Reply["sources"];
  label?: string;
  guarded?: boolean;
  topic?: string;
  /** השאלה שעליה ענתה ההודעה (לאגודל) */
  q?: string;
  vote?: 1 | -1;
}
interface Info {
  starters: string[];
  ai: boolean;
  noAi?: boolean;
}

const FALLBACK_STARTERS = ["תכתוב לי פעולה על אחריות לכיתה ו' 45 דקות", "שאלות לדיון על כבוד הדדי", "משחק היכרות קצר בלי ציוד", "איך מפעילים מצב במה?", "יש לך פעולה על אחריות?"];
const MAX = 400;

/** קישורים פנימיים בלבד: מגינים גם אם תשובה כלשהי תכיל כתובת חיצונית */
const safeHref = (h: string) => (/^\/(?!\/)[\w\-./?=&#%+]*$/.test(h) ? h : null);

/** מצב השיחה. נשמר ב-Mascot כדי שלא יאבד כשסוגרים ופותחים את החלון או עוברים עמוד. */
/** שלב 84: העדפות שיחה במכשיר (תשובה קצרה, בלי AI). אם האחסון חסום, ברירת מחדל */
const PREF_KEY = "scout.maoz.prefs";
const readPrefs = (): { short: boolean; local: boolean } => {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}");
    return { short: !!v.short, local: !!v.local };
  } catch {
    return { short: false, local: false };
  }
};
/** הפעולה שבעמוד (אם המדריך צופה בפעולה), כדי שמעוז יבין "כמה זמן זה לוקח?" */
const pageActivity = (): number | undefined => {
  if (typeof window === "undefined") return undefined;
  const m = /^\/library\/(\d+)/.exec(window.location.pathname);
  return m ? Number(m[1]) : undefined;
};

export function useEagleChat(token: string | null) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [prefs, setPrefsState] = useState(() => (typeof window === "undefined" ? { short: false, local: false } : readPrefs()));
  const setPrefs = useCallback((p: { short: boolean; local: boolean }) => {
    setPrefsState(p);
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify(p));
    } catch {
      /* אחסון חסום: ההעדפה נשמרת רק לשיחה הזו */
    }
  }, []);
  const msgsRef = useRef<Msg[]>([]);
  useEffect(() => {
    msgsRef.current = msgs;
  }, [msgs]);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const id = useRef(0);
  const asked = useRef(false);
  const abort = useRef<AbortController | null>(null);

  // שאלות הפתיחה מהשרת (ונופלים לברירת מחדל אם אין חיבור)
  const loadInfo = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    api<Info>("/api/lux/eagle/info", { token: token ?? undefined })
      .then(setInfo)
      .catch(() => setInfo({ starters: FALLBACK_STARTERS, ai: false }));
  }, [token]);

  const ask = useCallback(
    async (raw: string) => {
      const q = raw.replace(/\s+/g, " ").trim().slice(0, MAX);
      if (q.length < 2 || busy) return;
      setMsgs((m) => [...m, { id: ++id.current, role: "me", text: q }]);
      setBusy(true);
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      try {
        // שלב 84: השאלות הקודמות בלבד (עד 10), אורך התשובה, מצב בלי AI והפעולה שבעמוד
        const history = msgsRef.current
          .filter((m) => m.role === "me")
          .slice(-10)
          .map((m) => ({ q: m.text }));
        const page = pageActivity();
        const body = { q, ...dnaBody(), length: prefs.short ? "short" : "long", ...(prefs.local ? { mode: "local" } : {}), ...(history.length ? { history } : {}), ...(page ? { page } : {}) };
        const r = await api<Reply>("/api/lux/eagle/ask", { method: "POST", body, token: token ?? undefined, signal: ac.signal });
        setMsgs((m) => [
          ...m,
          { id: ++id.current, role: "eagle", text: r.answer, items: r.items, actions: r.actions, note: r.note, links: r.links, cards: r.cards, suggestions: r.suggestions?.slice(0, 3), ai: r.source === "ai", capped: r.capped, understood: r.understood, sources: r.sources, label: r.label, guarded: r.guarded, topic: r.topic, q },
        ]);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const text = e instanceof ApiError && e.status === 429 ? "שאלתם הרבה בזמן קצר. נסו שוב בעוד דקה." : e instanceof ApiError && e.status === 0 ? e.message : "לא הצלחתי לענות כרגע. נסו שוב בעוד רגע.";
        setMsgs((m) => [...m, { id: ++id.current, role: "eagle", text, error: true }]);
      } finally {
        setBusy(false);
      }
    },
    [busy, token, prefs],
  );

  /** שלב 84: אגודל לתשובה. נשלח פעם אחת לכל הודעה (אפשר לשנות), והשרת לומד ממנו */
  const vote = useCallback(
    async (m: Msg, v: 1 | -1) => {
      if (!m.q) return;
      setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, vote: v } : x)));
      try {
        await api("/api/n84/feedback", { method: "POST", token: token ?? undefined, body: { q: m.q, topic: m.topic ?? "", source: m.ai ? "ai" : "local", vote: v } });
      } catch {
        /* אגודל הוא בונוס */
      }
    },
    [token],
  );

  /** יצירת טיוטה בעורך מתוך תשובה. מחזיר את הכתובת של המסמך החדש, או null (וההודעה מוצגת בשיחה). */
  const createDraft = useCallback(
    async (d: EagleDraft): Promise<string | null> => {
      try {
        const r = await api<{ href: string }>("/api/lux/eagle/draft", { method: "POST", body: { ...d, ...dnaBody() }, token: token ?? undefined });
        return r.href;
      } catch (e) {
        const text = e instanceof ApiError && e.status === 409 ? e.message : e instanceof ApiError && e.status === 401 ? "כדי ליצור טיוטה צריך להתחבר." : "לא הצלחתי ליצור את הטיוטה. אפשר לנסות שוב.";
        setMsgs((m) => [...m, { id: ++id.current, role: "eagle", text, error: true }]);
        return null;
      }
    },
    [token],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setMsgs([]);
    setBusy(false);
  }, []);

  // התנתקות או החלפת משתמש: לא משאירים שיחה (למשל תכנון אישי) על המסך
  useEffect(() => {
    return () => abort.current?.abort();
  }, []);
  const lastToken = useRef(token);
  useEffect(() => {
    if (lastToken.current !== token) {
      lastToken.current = token;
      reset();
      asked.current = false;
      setInfo(null);
    }
  }, [token, reset]);

  return { msgs, busy, info, ask, reset, loadInfo, createDraft, vote, prefs, setPrefs };
}

export type EagleChatState = ReturnType<typeof useEagleChat>;

export function EagleChat({ chat, loggedIn, onBack, onClose }: { chat: EagleChatState; loggedIn: boolean; onBack: () => void; onClose: () => void }) {
  const { msgs, busy, info, ask, reset, loadInfo, createDraft, vote, prefs, setPrefs } = chat;
  const [proof, setProof] = useState(false);
  const router = useRouter();
  const [drafting, setDrafting] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadInfo();
    input.current?.focus();
  }, [loadInfo]);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: calmMotion() ? "auto" : "smooth" });
  }, [msgs.length, busy]);

  const starters = (info?.starters ?? FALLBACK_STARTERS).filter((s) => loggedIn || !/מתוכנן לי/.test(s)).slice(0, 5);
  const copy = async (m: Msg) => {
    const txt = (m.items ?? []).join("\n");
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      // דפדפן בלי הרשאת לוח: בוחרים ומעתיקים דרך שדה זמני
      const ta = document.createElement("textarea");
      ta.value = txt;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* ignore */
      }
      ta.remove();
    }
    setCopied(m.id);
    window.setTimeout(() => setCopied((c) => (c === m.id ? null : c)), 2000);
  };
  const makeDraft = async (d: EagleDraft) => {
    if (drafting) return;
    setDrafting(true);
    const href = await createDraft(d);
    setDrafting(false);
    if (href && safeHref(href)) router.push(href);
  };
  const send = (q: string) => {
    if (!q.trim() || busy) return;
    setText("");
    void ask(q);
    input.current?.focus();
  };

  return (
    <div className="eg">
      <div className="eg-head">
        <button type="button" className="eg-link" onClick={onBack}>
          <span aria-hidden="true">→</span> חזרה
        </button>
        <strong id="eg-title">{proof ? "תיקון ניסוח" : "שאלו את מעוז"}</strong>
        <button type="button" className="eg-link" aria-pressed={proof} onClick={() => setProof(!proof)}>
          {proof ? "חזרה לשיחה" : "תיקון ניסוח"}
        </button>
        {msgs.length > 0 && (
          <button type="button" className="eg-link" onClick={reset}>
            שיחה חדשה
          </button>
        )}
        <button type="button" className="eg-x" onClick={onClose} aria-label="סגירת החלון">
          <span aria-hidden="true">✕</span>
        </button>
      </div>

      {proof ? (
        <Proofread />
      ) : (
      <>
      <div className="eg-prefs" role="group" aria-label="העדפות תשובה">
        <label className="eg-pref">
          <input type="checkbox" checked={prefs.short} onChange={(e) => setPrefs({ ...prefs, short: e.target.checked })} />
          תשובות קצרות
        </label>
        <label className="eg-pref">
          <input type="checkbox" checked={prefs.local || !!info?.noAi} disabled={!!info?.noAi} onChange={(e) => setPrefs({ ...prefs, local: e.target.checked })} />
          בלי AI (רק מהמאגר)
        </label>
      </div>
      <div ref={list} className="eg-list" role="log" aria-live="polite" aria-relevant="additions" aria-labelledby="eg-title" tabIndex={0}>
        {msgs.length === 0 && (
          <div className="eg-hello">
            <p>אני עונה על שאלות על האתר, על מתודות וערכים, מחפש פעולות במאגר{loggedIn ? ", אומר מה מתוכנן לכם" : ""} ועוזר לכתוב פעולה: פרטים למחולל, שאלות לדיון, משחקי פתיחה וסיפורים. נסו:</p>
            <div className="eg-chips">
              {starters.map((s) => (
                <button key={s} type="button" className="eg-chip" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`eg-msg ${m.role === "me" ? "is-me" : "is-eagle"} ${m.error ? "is-error" : ""}`}>
            <span className="sr-only">{m.role === "me" ? "אתם: " : "מעוז: "}</span>
            <p className="eg-text">{m.text}</p>
            {m.understood && <p className="eg-note">הבנתי: «{m.understood}»</p>}
            {m.guarded && <p className="eg-note">הסרתי מהשאלה משפט שנראה כמו הוראה למערכת, ועניתי על השאר.</p>}
            {m.items && m.items.length > 0 && (
              <>
                <ol className="eg-items">
                  {m.items.map((it, i) => (
                    <li key={i}>{it}</li>
                  ))}
                </ol>
                <button type="button" className="eg-chip eg-copy" onClick={() => void copy(m)}>
                  {copied === m.id ? "הועתק" : "העתקת הכול"}
                </button>
                <span className="sr-only" role="status">
                  {copied === m.id ? "הטקסט הועתק" : ""}
                </span>
              </>
            )}
            {m.note && <p className="eg-note">{m.note}</p>}
            {m.ai && <p className="eg-note">נוסח בעזרת בינה מלאכותית. כדאי לבדוק מול הנהלים שלכם.</p>}
            {m.capped && <p className="eg-note">הגעתם למכסה היומית של ניסוח חופשי, אז אני עונה מתוך מה שיש באתר.</p>}
            {m.cards && m.cards.length > 0 && (
              <ul className="eg-cards">
                {m.cards.map((c) => {
                  const h = safeHref(c.href);
                  return h ? (
                    <li key={c.href + c.title}>
                      <Link href={h} className="eg-card">
                        <strong>{c.title}</strong>
                        {c.meta && <span>{c.meta}</span>}
                        {c.text && <span className="eg-snip">{c.text}</span>}
                      </Link>
                    </li>
                  ) : null;
                })}
              </ul>
            )}
            {m.actions && m.actions.length > 0 && (
              <div className="eg-links eg-actions">
                {m.actions.map((a) => {
                  if (a.draft) {
                    const d = a.draft;
                    return (
                      <button key={a.label} type="button" className="eg-open is-primary" disabled={drafting} onClick={() => void makeDraft(d)}>
                        {drafting ? "יוצר טיוטה..." : a.label}
                      </button>
                    );
                  }
                  const h = a.href ? safeHref(a.href) : null;
                  return h ? (
                    <Link key={a.label} href={h} className="eg-open is-primary">
                      {a.label} <span aria-hidden="true">←</span>
                    </Link>
                  ) : null;
                })}
              </div>
            )}
            {m.links && m.links.length > 0 && (
              <div className="eg-links">
                {m.links.map((l) => {
                  const h = safeHref(l.href);
                  return h ? (
                    <Link key={l.href + l.label} href={h} className="eg-open">
                      {l.label} <span aria-hidden="true">←</span>
                    </Link>
                  ) : null;
                })}
              </div>
            )}
            {m.sources && m.sources.length > 0 && (
              <p className="eg-sources">
                <span>מקורות: </span>
                {m.sources.map((src, i) => {
                  const h = src.href ? safeHref(src.href) : null;
                  return (
                    <span key={i}>
                      {i > 0 && " · "}
                      {h ? <Link href={h}>{src.title}</Link> : src.title}
                    </span>
                  );
                })}
              </p>
            )}
            {m.role === "eagle" && m.label && <p className="eg-note eg-label">{m.label}</p>}
            {m.role === "eagle" && m.q && !m.error && (
              <div className="eg-votes" role="group" aria-label="האם התשובה עזרה?">
                <button type="button" className="eg-vote" aria-pressed={m.vote === 1} aria-label="התשובה עזרה" onClick={() => void vote(m, 1)}>
                  <span aria-hidden="true">👍</span>
                </button>
                <button type="button" className="eg-vote" aria-pressed={m.vote === -1} aria-label="התשובה לא עזרה" onClick={() => void vote(m, -1)}>
                  <span aria-hidden="true">👎</span>
                </button>
                {m.vote && (
                  <span className="eg-note" role="status">
                    {m.vote === 1 ? "תודה!" : "תודה. השאלה תגיע לצוות כדי לשפר את התשובה."}
                  </span>
                )}
              </div>
            )}
            {m.suggestions && m.suggestions.length > 0 && m.id === msgs[msgs.length - 1]?.id && (
              <div className="eg-chips">
                {m.suggestions.map((s) => (
                  <button key={s} type="button" className="eg-chip" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <p className="eg-msg is-eagle eg-typing" role="status">
            מעוז בודק<span className="eg-dots" aria-hidden="true"><i /><i /><i /></span>
          </p>
        )}
      </div>

      <form
        className="eg-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <input
          ref={input}
          className="eg-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX}
          placeholder="מה תרצו לדעת?"
          aria-label="שאלה למעוז"
          autoComplete="off"
          enterKeyHint="send"
          dir="auto"
        />
        <button type="submit" className="btn btn-small btn-primary" disabled={busy || text.trim().length < 2}>
          שליחה
        </button>
      </form>
      </>
      )}
      <p className="eg-privacy">אל תכתבו שמות או פרטים מזהים של חניכים. השיחה לא נשמרת ונעלמת ברענון. שאלה שמעוז לא ידע לענות עליה נרשמת בלי שם ובלי פרטים אישיים, כדי שנוסיף תשובה.</p>
    </div>
  );
}

/** שלב 84: תיקון ניסוח בעברית (כתיב ופיסוק) בפעולה אחת. מקומי בשרת, בלי AI, והטקסט לא נשמר. */
function Proofread() {
  const [text, setText] = useState("");
  const [out, setOut] = useState<{ text: string; changes: string[] } | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      setOut(await api<{ text: string; changes: string[] }>("/api/n84/proofread", { method: "POST", body: { text } }));
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : "לא הצלחתי לתקן כרגע");
    }
  };
  return (
    <div className="eg-list eg-proof">
      <form onSubmit={run} className="eg-proof-form">
        <label htmlFor="eg-proof-in">הדביקו טקסט (עד 5,000 תווים)</label>
        <textarea id="eg-proof-in" rows={5} value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} dir="auto" />
        <button type="submit" className="btn btn-small btn-primary" disabled={text.trim().length < 2}>
          תיקון כתיב ופיסוק
        </button>
      </form>
      {err && (
        <p className="eg-note" role="alert">
          {err}
        </p>
      )}
      {out && (
        <div className="eg-proof-out" role="status">
          <p className="eg-note">{out.changes.length ? `תוקן: ${out.changes.join(" · ")}` : "לא מצאתי מה לתקן."}</p>
          <p className="eg-text eg-proof-text">{out.text}</p>
          <button
            type="button"
            className="eg-chip"
            onClick={() => {
              void navigator.clipboard?.writeText(out.text).then(() => setCopied(true));
              window.setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? "הועתק" : "העתקת הטקסט המתוקן"}
          </button>
        </div>
      )}
    </div>
  );
}
