"use client";

// שלב 141: ערכות מוכנות. סדרות של 5 עד 6 פעולות מהמאגר, אחת אחרי השנייה, ששומרים כאוסף או משבצים ביומן בלחיצה אחת.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { addDays, dayLabel, israelToday } from "@/lib/cal76";
import { GRADES } from "@/lib/constants";
import { useAuth, useToast } from "./Providers";
import { Field, Modal, Skeleton } from "./ui";

interface KitItem {
  id: number;
  title: string;
  kindLabel: string | null;
  grade: string | null;
  durationMin: number;
  why: string;
}
interface Kit {
  slug: string;
  title: string;
  summary: string;
  pocket: boolean;
  count: number;
  totalMin: number;
  grades: string;
  gradeFrom: string | null;
  gradeTo: string | null;
  kinds: string[];
  items: KitItem[];
}
interface Planned {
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
  preview: boolean;
  created: number;
  planned: Planned[];
  skipped: Skipped[];
}

const gradeIndex = (g: string | null) => (g ? (GRADES as readonly string[]).indexOf(g) : -1);
const hoursText = (min: number) => {
  if (min < 90) return `${min} דקות`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  const hours = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
  return m ? `${hours} ו-${m} דקות` : hours;
};

export function KitsPage() {
  const { token, user } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [kits, setKits] = useState<Kit[] | null>(null);
  const [error, setError] = useState("");
  const [grade, setGrade] = useState("");
  const [busy, setBusy] = useState("");
  const [plan, setPlan] = useState<Kit | null>(null);

  useEffect(() => {
    api<{ items: Kit[] }>("/api/kits")
      .then((r) => setKits(r.items))
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const shown = useMemo(() => {
    if (!kits || !grade) return kits;
    const g = gradeIndex(grade);
    return kits.filter((k) => gradeIndex(k.gradeFrom) <= g && g <= gradeIndex(k.gradeTo));
  }, [kits, grade]);

  const needLogin = () => toast("כדי לשמור ערכה או לשבץ אותה ביומן צריך להתחבר לחשבון", { kind: "error" });

  const save = async (k: Kit) => {
    if (!user) return needLogin();
    setBusy(k.slug);
    try {
      const r = await api<{ id: number; name: string; count: number }>(`/api/kits/${k.slug}/collection`, { method: "POST", token, body: {} });
      toast(`נשמר האוסף "${r.name}" עם ${r.count} פעולות`, { kind: "success", action: { label: "לאוספים שלי", onClick: () => router.push("/account") } });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    } finally {
      setBusy("");
    }
  };

  const openPlan = (k: Kit) => (user ? setPlan(k) : needLogin());

  return (
    <>
      {!user && (
        <p className="hint kit-login">
          אפשר לעיין בכל הערכות בלי חשבון. כדי לשמור ערכה כאוסף או לשבץ אותה ביומן צריך <Link href="/account">להתחבר</Link>.
        </p>
      )}
      <div className="card glass kit-filter">
        <Field label="הצגת ערכות לכיתה" htmlFor="kit-grade">
          <select id="kit-grade" value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value="">כל הכיתות</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                כיתה {g}
              </option>
            ))}
          </select>
        </Field>
        {shown && (
          <p className="hint" role="status">
            {shown.length === 1 ? "ערכה אחת" : `${shown.length} ערכות`}
          </p>
        )}
      </div>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {!kits && !error && <Skeleton lines={6} label="טוען ערכות..." />}
      {shown && shown.length === 0 && <p>אין ערכה לכיתה הזו. נסו כיתה אחרת, או <Link href="/library">עברו למאגר הפעולות</Link>.</p>}

      <div className="grid-list kit-grid">
        {shown?.map((k) => (
          <section key={k.slug} className="card kit-card" aria-labelledby={`kit-${k.slug}`}>
            <h2 id={`kit-${k.slug}`} className="kit-title">
              {k.title}
            </h2>
            <ul className="chips" aria-label="פרטי הערכה">
              <li className="chip chip-accent">{k.grades}</li>
              <li className="chip">{k.count} פעולות</li>
              <li className="chip">{hoursText(k.totalMin)}</li>
              {k.pocket && <li className="chip">ערכת כיס</li>}
            </ul>
            <p className="hint kit-summary">{k.summary}</p>
            <ol className="kit-items">
              {k.items.map((i) => (
                <li key={i.id}>
                  <span className="kit-item-head">
                    <Link href={`/library/${i.id}`}>{i.title}</Link>
                    <span className="kit-dur">{i.durationMin} דקות</span>
                  </span>
                  <span className="kit-why">{i.why}</span>
                </li>
              ))}
            </ol>
            <div className="actions kit-actions">
              <button type="button" className="btn btn-small" disabled={busy === k.slug} onClick={() => void save(k)}>
                {busy === k.slug ? "שומר..." : "שמירה כאוסף"}
              </button>
              {!k.pocket && (
                <button type="button" className="btn btn-small btn-primary" onClick={() => openPlan(k)}>
                  שיבוץ ביומן
                </button>
              )}
            </div>
          </section>
        ))}
      </div>

      {plan && <ScheduleKit kit={plan} token={token} onClose={() => setPlan(null)} />}
    </>
  );
}

function ScheduleKit({ kit, token, onClose }: { kit: Kit; token: string | null; onClose: () => void }) {
  const today = israelToday();
  const [start, setStart] = useState(addDays(today, 7));
  const [every, setEvery] = useState("7");
  const [time, setTime] = useState("");
  const [group, setGroup] = useState("");
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // כל שינוי בטופס מבטל את התצוגה המקדימה, כדי שלא יישאר אישור על תאריכים שכבר לא נכונים
  const reset = () => {
    setResult(null);
    setError("");
  };

  const run = async (preview: boolean) => {
    setBusy(true);
    setError("");
    try {
      const r = await api<ScheduleResult>(`/api/kits/${kit.slug}/schedule`, { method: "POST", token, body: { startDate: start, everyDays: Number(every), time, groupLabel: group, preview } });
      setResult(r);
    } catch (e) {
      setResult(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const done = result && !result.preview;
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`שיבוץ ביומן: ${kit.title}`}
      footer={
        <>
          {done ? (
            <Link className="btn btn-primary" href="/calendar">
              פתיחת היומן
            </Link>
          ) : (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void run(true)}>
                תצוגה מקדימה
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(false)}>
                {busy ? "משבץ..." : `שיבוץ ${kit.count} מפגשים`}
              </button>
            </>
          )}
          <button type="button" className="btn" onClick={onClose}>
            סגירה
          </button>
        </>
      }
    >
      <p className="hint">מפגש לכל פעולה, לפי הסדר של הערכה. תאריך שחסום ביומן שלכם (חופשה, חג, מחנה) מוזז קדימה אוטומטית.</p>
      <div className="form-grid">
        <Field label="תאריך המפגש הראשון" htmlFor="kit-start">
          <input id="kit-start" type="date" min={today} value={start} onChange={(e) => (setStart(e.target.value), reset())} required />
        </Field>
        <Field label="כל כמה זמן" htmlFor="kit-every">
          <select id="kit-every" value={every} onChange={(e) => (setEvery(e.target.value), reset())}>
            <option value="7">אחת לשבוע</option>
            <option value="14">אחת לשבועיים</option>
          </select>
        </Field>
        <Field label="שעה (לא חובה)" htmlFor="kit-time">
          <input id="kit-time" type="time" value={time} onChange={(e) => (setTime(e.target.value), reset())} />
        </Field>
        <Field label="קבוצה (לא חובה)" htmlFor="kit-group">
          <input id="kit-group" type="text" maxLength={60} value={group} onChange={(e) => (setGroup(e.target.value), reset())} placeholder="למשל: שכבת ז'" />
        </Field>
      </div>

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="kit-result">
          <h3 className="sub-title">{result.preview ? "כך זה ייראה ביומן (עדיין לא נשמר)" : `שובצו ${result.created} מפגשים ביומן`}</h3>
          <ol className="kit-dates">
            {result.planned.map((p) => (
              <li key={`${p.date}-${p.title}`}>
                <strong>{dayLabel(p.date)}</strong> {p.title}
                {p.shiftedDays > 0 && <span className="chip kit-shift">הוזז ב-{p.shiftedDays === 7 ? "שבוע" : `${p.shiftedDays / 7} שבועות`} בגלל חסימה</span>}
              </li>
            ))}
          </ol>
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
        </div>
      )}
    </Modal>
  );
}
