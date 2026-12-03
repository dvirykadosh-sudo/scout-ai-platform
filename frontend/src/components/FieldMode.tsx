"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, errorMessage, storageGet, storageSet } from "@/lib/api";
import { TIMER_KEY, makeSaved, restoreTimer } from "@/lib/field78";
import type { Activity } from "@/lib/types";
import { FieldToolbox, type TeamSnap } from "./field/FieldToolbox";
import { Field78Provider } from "./field78/Field78Provider";
import { Field78Panel } from "./field78/Field78Panel";
import { IncidentButton, IncomingBanner } from "./field78/Incident";
import { removeLocal, useHtmlClass } from "./field78/store";
import { useWakeLock } from "./field78/useWakeLock";
import { Walkie } from "./maoz/Walkie";
import { useA11y } from "./Providers";
import { Skeleton } from "./ui";
import { saveActivity, savedActivity } from "@/lib/s85/offline";

const fmt = (sec: number): string => {
  const a = Math.abs(sec);
  const m = Math.floor(a / 60);
  const s = a % 60;
  return `${sec < 0 ? "+" : ""}${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

type AudioCtor = typeof AudioContext;

export function FieldMode() {
  // שלב 85: גם /field?id=5 (העמוד שנשמר מראש במכשיר), כדי שמצב השטח ייפתח בלי קליטה לכל פעולה שמורה
  const params = useParams<{ id?: string }>();
  const sp = useSearchParams();
  const id = params?.id ?? sp.get("id") ?? "";
  const { highContrast, largeText, toggleContrast, toggleLarge } = useA11y();

  const [a, setA] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [idx, setIdx] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [running, setRunning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [big, setBig] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [walkie, setWalkie] = useState(false);
  const [keepAwake, setKeepAwake] = useState(false);
  const [red, toggleRed] = useHtmlClass("f78-red", "scout.f78.red", true);
  const [saver, toggleSaver] = useHtmlClass("saver", "scout.saver", false);

  const endAt = useRef(0);
  const alarmed = useRef(false);
  const audio = useRef<AudioContext | null>(null);
  const restored = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // ───────── load ─────────
  const load = useCallback(() => {
    api<Activity>(`/api/activities/${id}`)
      .then((d) => {
        setA(d);
        setRemaining(d.stages[0].minutes * 60);
        setError("");
        void saveActivity(d);
        // שלב 78: הטיימר שורד רענון וסגירת דפדפן. מחזירים את המצב השמור רק פעם אחת, ורק לאותה פעולה.
        if (!restored.current) {
          restored.current = true;
          const r = restoreTimer(storageGet(TIMER_KEY), { activityId: d.id, stages: d.stages.length, now: Date.now() });
          if (r) {
            setIdx(r.idx);
            setRemaining(r.remaining);
            endAt.current = Date.now() + r.remaining * 1000;
            setRunning(r.running);
            if (r.overdue) {
              alarmed.current = true; // בלי צלצול: הזמן נגמר בזמן שהדף היה סגור
              setTimeUp(true);
              setAnnounce("הטיימר המשיך לרוץ בזמן שהדף היה סגור, והזמן לשלב הסתיים");
            } else {
              setAnnounce(`הטיימר שוחזר: שלב ${r.idx + 1}${r.running ? ", רץ" : ", מושהה"}`);
            }
          }
        }
      })
      .catch(async (e) => {
        if (e instanceof ApiError && e.status === 404) return setNotFound(true);
        // שלב 85: בלי קליטה, הגרסה ששמורה במכשיר
        if (e instanceof ApiError && e.status === 0) {
          const sv = await savedActivity(Number(id));
          if (sv) {
            setA(sv.activity);
            setFromDevice(true);
            setRemaining((r) => r || sv.activity.stages[0].minutes * 60);
            setError("");
            return;
          }
        }
        setError(errorMessage(e));
      });
  }, [id]);
  useEffect(load, [load]);
  const [fromDevice, setFromDevice] = useState(false);
  const [sun, toggleSun] = useHtmlClass("s85-sun", "scout.s85.sun", true);
  // החלקה בין שלבים: ימינה ושמאלה (בעברית: החלקה שמאלה = השלב הבא). רק תנועה אופקית ברורה, כדי לא להפריע לגלילה
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const st = touch.current;
    touch.current = null;
    if (!st || !a) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - st.t > 800) return;
    if (dx < 0 && idx < a.stages.length - 1) goTo(idx + 1);
    else if (dx > 0 && idx > 0) goTo(idx - 1);
  };

  // ───────── sound / vibration ─────────
  const ensureAudio = () => {
    try {
      if (!audio.current) {
        const AC: AudioCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
        if (AC) audio.current = new AC();
      }
      void audio.current?.resume();
    } catch {
      /* sound unavailable */
    }
  };
  const alarm = useCallback(() => {
    try {
      navigator.vibrate?.([300, 150, 300, 150, 300]);
    } catch {
      /* ignore */
    }
    const ctx = audio.current;
    if (!ctx || mutedRef.current) return;
    try {
      [0, 0.4, 0.8].forEach((d) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        const t = ctx.currentTime + d;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.4, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(t);
        o.stop(t + 0.32);
      });
    } catch {
      /* ignore */
    }
  }, []);

  // ───────── timer (timestamp based, so it does not drift when the tab is throttled) ─────────
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      setRemaining(Math.round((endAt.current - Date.now()) / 1000));
    }, 250);
    return () => window.clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (!running || !a) return;
    const stage = a.stages[idx];
    if (remaining <= 0 && !alarmed.current) {
      alarmed.current = true;
      setTimeUp(true);
      alarm();
    } else if (remaining > 0 && remaining % 60 === 0 && remaining !== stage.minutes * 60) {
      setAnnounce(`נותרו ${remaining / 60} דקות בשלב`);
    }
  }, [remaining, running, a, idx, alarm]);

  // ───────── שלב 78: מסך דלוק (בזמן שהטיימר רץ, או לפי בקשה) עם סטטוס אמיתי ─────────
  const wl = useWakeLock(running || keepAwake);
  useEffect(() => {
    setKeepAwake(storageGet("scout.f78.keepawake") === "1");
  }, []);

  // ───────── שלב 78: שמירת מצב הטיימר במכשיר, כדי ששורד רענון ───────────
  const live = useRef({ a, idx, running, remaining });
  live.current = { a, idx, running, remaining };
  const persist = useCallback(() => {
    const c = live.current;
    if (!c.a || !restored.current) return;
    const now = Date.now();
    const rem = c.running ? (endAt.current - now) / 1000 : c.remaining;
    storageSet(TIMER_KEY, JSON.stringify(makeSaved({ activityId: c.a.id, idx: c.idx, running: c.running, remaining: rem, now })));
  }, []);
  const pausedRem = running ? 0 : remaining;
  useEffect(() => {
    persist();
  }, [a, idx, running, pausedRem, persist]);
  useEffect(() => {
    const onHide = () => persist();
    const onVis = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [persist]);

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // ───────── actions ─────────
  const goTo = (i: number) => {
    if (!a) return;
    const st = a.stages[i];
    const secs = st.minutes * 60;
    setIdx(i);
    setRemaining(secs);
    setTimeUp(false);
    alarmed.current = false;
    endAt.current = Date.now() + secs * 1000; // continues automatically if the timer is already running
    setAnnounce(`שלב ${i + 1} מתוך ${a.stages.length}: ${st.name}, ${st.minutes} דקות`);
  };

  // שלב 69: מצב שהגיע מחדר צוות (מדריך אחר הזיז שלב או הפעיל/השהה טיימר)
  const applyRemote = (s: TeamSnap) => {
    if (!a) return;
    const i = Math.min(Math.max(0, s.idx), a.stages.length - 1);
    setIdx(i);
    setRemaining(s.remaining);
    setTimeUp(false);
    alarmed.current = false;
    endAt.current = Date.now() + s.remaining * 1000;
    setRunning(s.running);
    setAnnounce(`סנכרון צוות: שלב ${i + 1}, ${s.running ? "הטיימר פועל" : "הטיימר מושהה"}`);
  };

  const toggle = () => {
    ensureAudio();
    if (running) {
      setRunning(false);
      setAnnounce("הטיימר הושהה");
    } else {
      endAt.current = Date.now() + remaining * 1000;
      setRunning(true);
      setAnnounce("הטיימר הופעל");
    }
  };

  const speak = (text: string) => {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      if (synth.speaking) {
        synth.cancel();
        setSpeaking(false);
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "he-IL";
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      synth.speak(u);
    } catch {
      setSpeaking(false);
    }
  };
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* not supported */
    }
  };

  useEffect(() => {
    if (!a) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      const onButton = t?.tagName === "BUTTON" || t?.tagName === "A";
      if (e.key === "n" && idx < a.stages.length - 1) goTo(idx + 1);
      else if (e.key === "p" && idx > 0) goTo(idx - 1);
      else if (e.key === " " && !onButton) {
        e.preventDefault();
        toggle();
      } else if (e.key === "r") speak(a.stages[idx].content);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ───────── שלב 68: פקודות בקול ממכשיר הקשר. רק משפטים קצרים וברורים; כל מה שאינו פקודה עובר למעוז כשאלה. ─────────
  const voiceCmd = (raw: string): string | null => {
    if (!a) return null;
    const t = raw.replace(/[.,!?״"׳'־-]/g, " ").replace(/\s+/g, " ").trim();
    if (!t || t.split(" ").length > 5) return null;
    const st = a.stages[idx];
    const last = idx === a.stages.length - 1;
    if (/^(?:ל?שלב )?(?:הבא|קדימה)$|^(?:תעבור|עבור)(?: לשלב הבא)?$/.test(t)) {
      if (last) return "זה השלב האחרון. אפשר לסיים את הפעולה.";
      goTo(idx + 1);
      const n = a.stages[idx + 1];
      return `שלב ${idx + 2}: ${n.name}, ${n.minutes} דקות.`;
    }
    if (/^(?:ל?שלב )?(?:קודם|הקודם|אחורה)$|^חזור(?: לשלב הקודם)?$/.test(t)) {
      if (idx === 0) return "זה השלב הראשון.";
      goTo(idx - 1);
      const n = a.stages[idx - 1];
      return `חזרנו לשלב ${idx}: ${n.name}, ${n.minutes} דקות.`;
    }
    if (/^(?:תתחיל|התחל|תפעיל|הפעל|המשך|תמשיך)(?: את)?(?: הטיימר| טיימר)?$/.test(t)) {
      if (running) return "הטיימר כבר רץ.";
      toggle();
      return "הטיימר הופעל.";
    }
    if (/^(?:עצור|תעצור|השהה|תשהה|פאוזה|הפסק|תפסיק)(?: את)?(?: הטיימר| טיימר)?$/.test(t)) {
      if (!running) return "הטיימר כבר מושהה.";
      toggle();
      return "הטיימר הושהה.";
    }
    if (/^(?:איפוס|אפס|תאפס)(?: את)?(?: השלב| שלב)?$/.test(t)) {
      goTo(idx);
      return "השלב אופס.";
    }
    if (/^(?:הקרא|תקריא|תקרא)(?: את)?(?: השלב| שלב)?$/.test(t)) return `שלב ${idx + 1}: ${st.name}. ${st.content}`;
    if (/^(?:כמה זמן(?: נשאר)?|כמה נשאר|מה הזמן)$/.test(t)) {
      const left = Math.max(0, remaining);
      const m = Math.floor(left / 60);
      const sec = left % 60;
      return left === 0 ? "הזמן לשלב הסתיים." : `נותרו ${m ? `${m} דקות` : ""}${m && sec ? " ו-" : ""}${sec ? `${sec} שניות` : ""} בשלב.`;
    }
    return null;
  };

  // ───────── render ─────────
  if (notFound)
    return (
      <div className="field-center card">
        <h1>הפעולה לא נמצאה</h1>
        <Link className="btn btn-primary" href="/library">
          חזרה למאגר
        </Link>
      </div>
    );
  if (error)
    return (
      <div className="field-center error-box" role="alert">
        <p>{error}</p>
        <button type="button" className="btn" onClick={load}>
          ניסיון חוזר
        </button>
      </div>
    );
  if (!a)
    return (
      <div className="field-center">
        <Skeleton lines={4} />
      </div>
    );

  const stage = a.stages[idx];
  const last = idx === a.stages.length - 1;
  const laterMin = a.stages.slice(idx + 1).reduce((s, x) => s + x.minutes, 0);
  const leftMin = Math.ceil(laterMin + Math.max(0, remaining) / 60);
  const pct = Math.min(100, Math.max(0, (1 - Math.max(0, remaining) / (stage.minutes * 60)) * 100));

  return (
    <Field78Provider activityId={a.id} title={a.title} ring={alarm}>
    <div className={`field-mode ${timeUp ? "time-up" : ""} ${big ? "field-big" : ""}`}>
      <IncomingBanner />
      <header className="field-top">
        <Link className="btn btn-small" href={`/library/${a.id}`}>
          יציאה ממצב שטח
        </Link>
        <h1 className="field-title">{a.title}</h1>
        <div className="field-tools" role="group" aria-label="הגדרות תצוגה">
          <button type="button" className="a11y-btn" aria-pressed={muted} onClick={() => setMuted(!muted)}>
            השתקת צלצול
          </button>
          <button type="button" className="a11y-btn" aria-pressed={fullscreen} onClick={toggleFullscreen}>
            מסך מלא
          </button>
          <button type="button" className="a11y-btn" aria-pressed={big} onClick={() => setBig(!big)}>
            כפתורים ענקיים
          </button>
          <button type="button" className="a11y-btn" aria-pressed={highContrast} onClick={toggleContrast}>
            ניגודיות גבוהה
          </button>
          <button type="button" className="a11y-btn" aria-pressed={largeText} onClick={toggleLarge}>
            הגדלת טקסט
          </button>
          <button type="button" className="a11y-btn" aria-pressed={red} onClick={toggleRed}>
            מצב לילה אדום
          </button>
          <button type="button" className="a11y-btn" aria-pressed={sun} onClick={toggleSun}>
            מצב שמש חזקה
          </button>
          <button type="button" className="a11y-btn" aria-pressed={saver} onClick={toggleSaver}>
            חיסכון בנתונים
          </button>
          <button
            type="button"
            className="a11y-btn"
            aria-pressed={keepAwake}
            onClick={() => {
              setKeepAwake(!keepAwake);
              storageSet("scout.f78.keepawake", keepAwake ? "0" : "1");
            }}
          >
            השארת המסך דלוק
          </button>
        </div>
        {(running || keepAwake) && (
          <p className="hint" role="status">
            {!wl.supported ? "הדפדפן הזה לא תומך בהשארת המסך דלוק. כבו נעילה אוטומטית בהגדרות המכשיר." : wl.held ? "המסך נשאר דלוק." : "המסך עשוי להינעל: הדפדפן לא אישר כרגע השארת מסך דלוק."}
          </p>
        )}
      </header>

      <nav aria-label="שלבי הפעולה">
        <ol className="field-steps">
          {a.stages.map((s, i) => (
            <li key={s.name} className={`${i < idx ? "done" : ""} ${i === idx ? "current" : ""}`}>
              <button type="button" aria-current={i === idx ? "step" : undefined} onClick={() => goTo(i)}>
                <span className="step-num" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  {s.name}
                  <small>{s.minutes} דקות</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {fromDevice && (
        <p className="field-alert s85-copy" role="status">
          אין קליטה: הפעולה נפתחה מהגרסה ששמורה במכשיר.
        </p>
      )}
      <section className="field-main" aria-labelledby="field-stage" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <h2 id="field-stage">
          שלב {idx + 1}: {stage.name}
        </h2>
        <p className="field-layer">{stage.layer}</p>

        <div className="field-timer" role="timer" aria-label="זמן שנותר בשלב">
          <span dir="ltr" className={remaining < 0 ? "over" : ""}>
            {fmt(remaining)}
          </span>
        </div>
        <div className="field-bar" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
        {timeUp && (
          <p className="field-alert" role="alert">
            {last ? "הזמן לשלב האחרון הסתיים. אפשר לסיים את הפעולה." : "הזמן לשלב הסתיים. אפשר לעבור לשלב הבא."}
          </p>
        )}

        <div className="field-controls">
          <button type="button" className="btn btn-primary field-btn" onClick={toggle}>
            {running ? "השהיה" : remaining < stage.minutes * 60 ? "המשך" : "התחלה"}
          </button>
          <button type="button" className="btn field-btn" onClick={() => goTo(idx)}>
            איפוס שלב
          </button>
          <button type="button" className="btn field-btn" aria-pressed={speaking} onClick={() => speak(stage.content)}>
            {speaking ? "עצירת ההקראה" : "הקראת השלב"}
          </button>
          <button type="button" className="btn field-btn" onClick={() => goTo(idx - 1)} disabled={idx === 0}>
            שלב קודם
          </button>
          {last ? (
            <Link className="btn btn-primary field-btn" href={`/library/${a.id}#ratings`} onClick={() => removeLocal(TIMER_KEY)}>
              סיום ודירוג הפעולה
            </Link>
          ) : (
            <button type="button" className="btn btn-primary field-btn" onClick={() => goTo(idx + 1)}>
              שלב הבא
            </button>
          )}
        </div>

        <div className="field-content">{stage.content}</div>
      </section>

      <section className="field-walkie" aria-labelledby="field-walkie-h">
        <h2 id="field-walkie-h" className="field-walkie-h">
          <button type="button" className="btn field-btn" aria-expanded={walkie} aria-controls="field-walkie-body" onClick={() => setWalkie(!walkie)}>
            מכשיר קשר מעוז {walkie ? "(סגירה)" : "(שאלה בקול)"}
          </button>
        </h2>
        {walkie && (
          <div id="field-walkie-body">
            <p className="hint">פקודות בקול: ״שלב הבא״, ״שלב קודם״, ״התחל״, ״עצור״, ״הקרא״, ״כמה זמן נשאר״. כל משפט אחר נשאל את מעוז, למשל ״ירד גשם״ או ״נשאר לי 10 דקות״.</p>
            <Walkie variant="field" onCommand={voiceCmd} />
          </div>
        )}
      </section>

      <Field78Panel />

      <FieldToolbox activityId={a.id} snapshot={{ idx, running, remaining }} onRemote={applyRemote} onUnlock={ensureAudio} />

      <details className="field-keys">
        <summary>קיצורי מקלדת</summary>
        <p>רווח: התחלה והשהיה · N: שלב הבא · P: שלב קודם · R: הקראת השלב</p>
        <p>בטלפון: החלקה שמאלה לשלב הבא, וימינה לשלב הקודם.</p>
      </details>
      <p className="field-foot">
        נותרו בפעולה כ-{leftMin} דקות מתוך {a.durationMin}
      </p>
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      <IncidentButton />
    </div>
    </Field78Provider>
  );
}
