"use client";

// שלב 142: "בנו לי חודש". סדרה של 2 עד 8 מפגשים מהמאגר לכיתה אחת: פותחים בערך, בונים לשיא ומכניסים את החג שחל באותו שבוע.
// התוכנית נבנית בשרת ולא נשמרת. אפשר להחליף כל פעולה באחת משלוש חלופות, ורק אחרי האישור המפגשים נכנסים ליומן.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { addDays, dayLabel, israelToday } from "@/lib/cal76";
import { GRADES } from "@/lib/constants";
import { hoursText, shiftText } from "@/lib/hours";
import { useAuth, useToast } from "./Providers";
import { Field } from "./ui";

interface Activity {
  id: number;
  title: string;
  kind: string;
  kindLabel: string | null;
  grade: string | null;
  durationMin: number;
  leadingValue: string | null;
}
interface Slot {
  index: number;
  date: string;
  shiftedDays: number;
  kind: string;
  kindLabel: string | null;
  activity: Activity;
  why: string;
  holiday: string | null;
  adapted: boolean;
  reused: boolean;
  alternatives: Activity[];
}
interface Plan {
  grade: string;
  startDate: string;
  everyDays: number;
  weeks: number;
  variant: number;
  slots: Slot[];
  summary: { count: number; totalMin: number; holidays: string[] };
}
interface Placed {
  date: string;
  title: string;
  shiftedDays: number;
}
interface Skipped {
  title: string;
  date: string;
  detail: string;
}
interface ScheduleResult {
  created: number;
  planned: Placed[];
  skipped: Skipped[];
}

const GRADE_KEY = "maoz.month.grade";
const DEFAULT_GRADE = "ז'";
const VARIANTS = 10;
const MAX_AVOID = 60;
const WEEK_CHOICES = [2, 3, 4, 5, 6, 7, 8];

const optionsOf = (s: Slot): Activity[] => [s.activity, ...s.alternatives];
const rememberedGrade = (): string => {
  try {
    const g = window.localStorage.getItem(GRADE_KEY);
    return g && (GRADES as readonly string[]).includes(g) ? g : DEFAULT_GRADE;
  } catch {
    return DEFAULT_GRADE;
  }
};
const remember = (g: string) => {
  try {
    window.localStorage.setItem(GRADE_KEY, g);
  } catch {
    /* אין אחסון (גלישה פרטית): זה רק נוחות */
  }
};
/** הסבר לפעולה שהמדריך בחר במקום ההצעה. ההסבר המקורי כבר לא נכון. */
const swappedWhy = (a: Activity, grade: string) => `בחרתם את הפעולה הזו במקום ההצעה.${a.grade && a.grade !== grade ? ` היא כתובה לכיתה ${a.grade}, כדאי להתאים אותה.` : ""}`;

export function MonthPlanner() {
  const { token, user, ready } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [today, setToday] = useState("");
  const [grade, setGrade] = useState(DEFAULT_GRADE);
  const [weeks, setWeeks] = useState("4");
  const [start, setStart] = useState("");
  const [every, setEvery] = useState("7");
  const [time, setTime] = useState("");
  const [group, setGroup] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [choice, setChoice] = useState<number[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "plan" | "schedule">("");
  const [error, setError] = useState("");
  const [startErr, setStartErr] = useState(""); // שלב 148: שגיאת התאריך ליד השדה, מקושרת אליו
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [live, setLive] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const focusAfterBuild = useRef(false);
  const refocus = useRef<number | null>(null);
  // כל הפעולות שהוצגו עד עכשיו ב"תכנון אחר", כדי שהתוכנית הבאה תהיה חדשה
  const shown = useRef<number[]>([]);

  // התאריך וכיתת ברירת המחדל נקבעים אחרי הטעינה, כדי שה-HTML מהשרת והדפדפן יהיו זהים
  useEffect(() => {
    const t = israelToday();
    setToday(t);
    setStart((s) => s || addDays(t, 7));
    setGrade(rememberedGrade());
  }, []);

  // אחרי בניית תוכנית עוברים לכותרת התוצאה, כדי שגם מי שלא רואה את המסך יגיע אליה
  useEffect(() => {
    if (plan && focusAfterBuild.current) {
      focusAfterBuild.current = false;
      head.current?.focus();
    }
  }, [plan]);

  // אחרי בחירת חלופה החלון נסגר והכפתור שנלחץ נעלם, אז המיקוד חוזר לכפתור ההחלפה של אותו מפגש
  useEffect(() => {
    if (refocus.current !== null) {
      document.getElementById(`month-swap-${refocus.current}`)?.focus();
      refocus.current = null;
    }
  }, [choice, open]);

  // שלב 148: מי שלא מחובר מקבל הודעה, והמיקוד עובר לקישור ההתחברות שבעמוד (במקום להישאר על כפתור שלא יעבוד)
  const needLogin = () => {
    toast("כדי לבנות חודש ולשבץ אותו ביומן צריך להתחבר לחשבון", { kind: "error" });
    document.getElementById("month-login")?.focus();
  };

  // שינוי בכיתה, במספר המפגשים או בתאריכים הופך את התוכנית שנבנתה ללא נכונה
  const reset = () => {
    setPlan(null);
    setChoice([]);
    setOpen(null);
    setResult(null);
    setError("");
  };

  const build = async (variant: number) => {
    if (!user) return needLogin();
    if (!start) {
      setStartErr("בחרו תאריך למפגש הראשון");
      document.getElementById("month-start")?.focus();
      return;
    }
    setStartErr("");
    setBusy("plan");
    setError("");
    setResult(null);
    try {
      const avoid = variant === 0 ? [] : shown.current;
      const p = await api<Plan>("/api/plan/month", { method: "POST", token, body: { grade, startDate: start, weeks: Number(weeks), everyDays: Number(every), variant, avoid } });
      const ids = p.slots.map((s) => s.activity.id);
      shown.current = [...new Set([...avoid, ...ids])].slice(-MAX_AVOID);
      focusAfterBuild.current = variant === 0;
      setPlan(p);
      setChoice(ids);
      setOpen(null);
      setLive(variant === 0 ? `נבנה חודש של ${p.slots.length} מפגשים` : `נבנה תכנון אחר, ${p.slots.length} מפגשים`);
      remember(grade);
    } catch (e) {
      setPlan(null);
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const swap = (i: number, a: Activity) => {
    setChoice((c) => c.map((id, k) => (k === i ? a.id : id)));
    setOpen(null);
    setLive(`במפגש ${i + 1} נבחרה הפעולה ${a.title}`);
    refocus.current = i;
  };

  const schedule = async () => {
    if (!plan) return;
    setBusy("schedule");
    setError("");
    try {
      const r = await api<ScheduleResult>("/api/plan/month/schedule", { method: "POST", token, body: { activityIds: choice, startDate: plan.startDate, everyDays: plan.everyDays, time, groupLabel: group } });
      setResult(r);
      if (r.created > 0) toast(r.created === 1 ? "שובץ מפגש אחד ביומן" : `שובצו ${r.created} מפגשים ביומן`, { kind: "success", action: { label: "ליומן", onClick: () => router.push("/calendar") } });
      else toast("לא שובץ אף מפגש. פרטים מתחת לתוכנית", { kind: "error" });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const picked = plan ? plan.slots.map((s, i) => optionsOf(s).find((o) => o.id === choice[i]) ?? s.activity) : [];
  const totalMin = picked.reduce((t, a) => t + a.durationMin, 0);
  const locked = !!result && result.created > 0;

  return (
    <section id="month" className="month-planner" aria-labelledby="month-title">
      <h2 id="month-title" className="section-title">
        בנו לי חודש
      </h2>
      <p className="hint">בוחרים כיתה ותאריך, והאתר מרכיב חודש של מפגשים מהמאגר: פותחים בערך, בונים לשיא, ומכניסים את החג שחל באותו שבוע. אפשר להחליף כל פעולה לפני השיבוץ.</p>
      {ready && !user && (
        <p className="hint kit-login">
          כדי לבנות חודש צריך <Link id="month-login" href="/account">להתחבר</Link>, כי התוכנית מתחשבת ביומן שלכם ובפעולות שכבר העברתם.
        </p>
      )}

      <form
        className="card glass no-print"
        aria-label="פרטי החודש"
        onSubmit={(e) => {
          e.preventDefault();
          void build(0);
        }}
      >
        <div className="form-grid month-fields">
          <Field label="כיתה" htmlFor="month-grade">
            <select
              id="month-grade"
              value={grade}
              onChange={(e) => {
                setGrade(e.target.value);
                reset();
              }}
            >
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  כיתה {g}
                </option>
              ))}
            </select>
          </Field>
          <Field label="כמה מפגשים" htmlFor="month-weeks">
            <select
              id="month-weeks"
              value={weeks}
              onChange={(e) => {
                setWeeks(e.target.value);
                reset();
              }}
            >
              {WEEK_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {n === 4 ? "4 מפגשים (חודש)" : `${n} מפגשים`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="תאריך המפגש הראשון" htmlFor="month-start" error={startErr}>
            <input
              id="month-start"
              type="date"
              min={today || undefined}
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                setStartErr("");
                reset();
              }}
              required
            />
          </Field>
          <Field label="כל כמה זמן" htmlFor="month-every">
            <select
              id="month-every"
              value={every}
              onChange={(e) => {
                setEvery(e.target.value);
                reset();
              }}
            >
              <option value="7">אחת לשבוע</option>
              <option value="14">אחת לשבועיים</option>
            </select>
          </Field>
        </div>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy !== ""}>
            {busy === "plan" ? "בונה..." : plan ? "בנו מחדש" : "בנו לי חודש"}
          </button>
        </div>
      </form>

      <p className="sr-only" role="status">
        {live}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}

      {plan && (
        <div className="month-result" role="region" aria-labelledby="month-result-title">
          <div className="month-summary">
            <div>
              <h3 id="month-result-title" className="sub-title" ref={head} tabIndex={-1}>
                {plan.slots.length === 1 ? "מפגש אחד" : `${plan.slots.length} מפגשים לכיתה ${plan.grade}`}
              </h3>
              <p className="hint">
                {hoursText(totalMin)} בסך הכול
                {plan.summary.holidays.length > 0 && `. חג בתוכנית: ${plan.summary.holidays.join(", ")}`}
              </p>
            </div>
            {!locked && (
              <button type="button" className="btn btn-small no-print" disabled={busy !== ""} onClick={() => void build((plan.variant + 1) % VARIANTS)}>
                {busy === "plan" ? "בונה..." : "תכנון אחר"}
              </button>
            )}
          </div>

          <ol className="month-slots" aria-label="מפגשי החודש">
            {plan.slots.map((s, i) => {
              const a = picked[i];
              const swapped = a.id !== s.activity.id;
              const elsewhere = new Set(choice.filter((_, k) => k !== i));
              return (
                <li key={s.index} className="card month-slot">
                  <div className="month-slot-head">
                    <strong className="month-date">{`מפגש ${i + 1}: ${dayLabel(s.date)}`}</strong>
                    {a.kindLabel && <span className="chip">{a.kindLabel}</span>}
                    {s.holiday && <span className="chip chip-accent">{s.holiday}</span>}
                    {s.shiftedDays > 0 && <span className="chip">{`${shiftText(s.shiftedDays)} בגלל חג או חסימה`}</span>}
                  </div>
                  <p className="month-pick">
                    <Link href={`/library/${a.id}`} target="_blank" rel="noopener noreferrer">
                      {a.title}
                      <span className="sr-only"> (נפתח בלשונית חדשה)</span>
                    </Link>
                    <span className="kit-dur">{a.durationMin} דקות</span>
                  </p>
                  <p className="month-why">{swapped ? swappedWhy(a, plan.grade) : s.why}</p>
                  {!locked && (
                    <button
                      type="button"
                      id={`month-swap-${i}`}
                      className="btn btn-small no-print"
                      aria-expanded={open === i}
                      aria-controls={`month-alts-${i}`}
                      onClick={() => setOpen(open === i ? null : i)}
                    >
                      {open === i ? "סגירה" : "החלפה"}
                    </button>
                  )}
                  {open === i && !locked && (
                    <ul id={`month-alts-${i}`} className="month-alts" aria-label={`פעולות אפשריות למפגש ${i + 1}`}>
                      {optionsOf(s).map((o) => {
                        const current = o.id === a.id;
                        const taken = !current && elsewhere.has(o.id);
                        const note = [o.kindLabel, o.grade && o.grade !== plan.grade ? `כיתה ${o.grade}` : null, `${o.durationMin} דקות`].filter(Boolean).join(", ");
                        return (
                          <li key={o.id} className="month-alt">
                            <span className="month-alt-text">
                              <Link href={`/library/${o.id}`} target="_blank" rel="noopener noreferrer">
                                {o.title}
                                <span className="sr-only"> (נפתח בלשונית חדשה)</span>
                              </Link>
                              <span className="kit-dur">{note}</span>
                            </span>
                            {current ? (
                              <span className="chip chip-accent">נבחרה</span>
                            ) : (
                              <button type="button" className="btn btn-small" disabled={taken} onClick={() => swap(i, o)}>
                                {taken ? "כבר בחודש" : o.id === s.activity.id ? "חזרה להצעה" : "בחירה"}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>

          {!locked && (
            <div className="card glass month-confirm no-print">
              <h3 className="sub-title">שיבוץ ביומן</h3>
              <p className="hint">מפגש לכל פעולה, בתאריכים שמופיעים למעלה. תאריך שחסום ביומן שלכם (חופשה, מחנה, חג) מוזז קדימה אוטומטית.</p>
              <div className="form-grid">
                <Field label="שעה (לא חובה)" htmlFor="month-time">
                  <input id="month-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </Field>
                <Field label="קבוצה (לא חובה)" htmlFor="month-group">
                  <input id="month-group" type="text" maxLength={60} value={group} onChange={(e) => setGroup(e.target.value)} placeholder={`למשל: שכבת ${plan.grade}`} />
                </Field>
              </div>
              <div className="actions">
                <button type="button" className="btn btn-primary" disabled={busy !== ""} onClick={() => void schedule()}>
                  {busy === "schedule" ? "משבץ..." : `שיבוץ ${plan.slots.length} מפגשים ביומן`}
                </button>
              </div>
            </div>
          )}

          {result && (
            <div role="status" className="kit-result">
              <h3 className="sub-title">{result.created > 0 ? (result.created === 1 ? "שובץ מפגש אחד ביומן" : `שובצו ${result.created} מפגשים ביומן`) : "לא שובץ אף מפגש"}</h3>
              {result.planned.length > 0 && (
                <ol className="kit-dates">
                  {result.planned.map((p) => (
                    <li key={`${p.date}-${p.title}`}>
                      <strong>{dayLabel(p.date)}</strong> {p.title}
                      {p.shiftedDays > 0 && <span className="chip kit-shift">{`${shiftText(p.shiftedDays)} בגלל חג או חסימה`}</span>}
                    </li>
                  ))}
                </ol>
              )}
              {result.skipped.length > 0 && (
                <>
                  <p className="error-text">לא שובצו:</p>
                  <ul>
                    {result.skipped.map((s) => (
                      <li key={`${s.date}-${s.title}`}>
                        {s.title}: {s.detail}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {locked && (
                <div className="actions no-print">
                  <Link className="btn btn-primary" href="/calendar">
                    פתיחת היומן
                  </Link>
                  <button type="button" className="btn" onClick={reset}>
                    חודש נוסף
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
