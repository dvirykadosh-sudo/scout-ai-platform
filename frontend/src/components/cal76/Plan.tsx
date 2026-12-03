"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { DAY_NAMES_LONG, PLAN_STATUS, dayLabel, israelToday, scoutYearEnd, type Coverage, type CoverageRow, type PlanStep, type SeriesInfo, type YearData } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Field, Modal } from "../ui";
import { Confirm, type ConfirmState } from "./Confirm";
import { Skeleton } from "@/components/ui";

interface PreviewResult {
  preview?: boolean;
  conflict?: boolean;
  message?: string;
  wouldCreate?: number;
  created?: number | { index: number }[];
  clashes?: unknown[];
  blocked?: unknown[];
  skipped?: { reason: string }[];
}

const CLASH_OPTIONS = [
  ["block", "לעצור אם יש התנגשות חדר או ציוד"],
  ["skip", "לדלג על המופעים שמתנגשים"],
  ["force", "לשבץ בכל זאת (הבעלים של החדר יקבל הודעה)"],
] as const;
const BLOCK_OPTIONS = [
  ["block", "לעצור אם יש תאריך חסום"],
  ["skip", "לדלג על תאריכים חסומים"],
  ["override", "לשבץ גם בתאריך חסום (עקיפה מפורשת)"],
] as const;

// ───────────────────────── פעולות חוזרות ─────────────────────────

function SeriesForm({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const today = israelToday();
  const [f, setF] = useState({ title: "", startDate: today, untilDate: scoutYearEnd(today), everyWeeks: 1, time: "", durationMin: "", groupLabel: "", room: "", onClash: "block", onBlocked: "block" });
  const [res, setRes] = useState<PreviewResult | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | number) => {
    setF((x) => ({ ...x, [k]: v }));
    setRes(null);
  };

  const body = (preview: boolean) => ({
    title: f.title.trim(),
    startDate: f.startDate,
    untilDate: f.untilDate,
    everyWeeks: Number(f.everyWeeks),
    ...(f.time ? { time: f.time } : {}),
    ...(f.durationMin ? { durationMin: Number(f.durationMin) } : {}),
    ...(f.groupLabel.trim() ? { groupLabel: f.groupLabel.trim() } : {}),
    ...(f.room.trim() ? { room: f.room.trim() } : {}),
    onClash: f.onClash,
    onBlocked: f.onBlocked,
    ...(preview ? { preview: true } : {}),
  });

  const go = async (preview: boolean) => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<PreviewResult>("/api/me/series", { method: "POST", token, body: body(preview) });
      if (preview) setRes(r);
      else {
        toast(`נוצרה סדרה של ${typeof r.created === "number" ? r.created : 0} פעולות`, { kind: "success" });
        onDone();
        onClose();
      }
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="פעולה חוזרת (שבועית)"
      wide
      footer={
        <>
          <button type="button" className="btn" onClick={() => go(true)} disabled={busy || f.title.trim().length < 2}>
            בדיקה מראש
          </button>
          <button type="button" className="btn btn-primary" onClick={() => go(false)} disabled={busy || f.title.trim().length < 2}>
            {busy ? "יוצר..." : "יצירת הסדרה"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
        </>
      }
    >
      <p className="hint">פעולה שחוזרת כל שבוע (או כל כמה שבועות) באותו יום ובאותה שעה על הקיר, גם אחרי מעבר שעון קיץ. אפשר למחוק מופע אחד (חריג) בלי לפגוע בשאר.</p>
      <div className="form-grid">
        <Field label="שם הפעולה" htmlFor="sr-title">
          <input id="sr-title" value={f.title} maxLength={120} onChange={(e) => set("title", e.target.value)} required />
        </Field>
        <Field label="קבוצה (לא חובה)" htmlFor="sr-group">
          <input id="sr-group" value={f.groupLabel} maxLength={40} onChange={(e) => set("groupLabel", e.target.value)} />
        </Field>
        <Field label="תאריך הפעם הראשונה" htmlFor="sr-start">
          <input id="sr-start" type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
        <Field label="חוזרת עד" htmlFor="sr-until" hint="עד 60 פעמים ועד 400 יום">
          <input id="sr-until" type="date" value={f.untilDate} onChange={(e) => set("untilDate", e.target.value)} />
        </Field>
        <Field label="כל כמה שבועות" htmlFor="sr-every">
          <select id="sr-every" value={f.everyWeeks} onChange={(e) => set("everyWeeks", Number(e.target.value))}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "כל שבוע" : `כל ${n} שבועות`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="שעה" htmlFor="sr-time">
          <input id="sr-time" type="time" value={f.time} onChange={(e) => set("time", e.target.value)} />
        </Field>
        <Field label="משך בדקות (לא חובה)" htmlFor="sr-dur">
          <input id="sr-dur" type="number" min={5} max={480} value={f.durationMin} onChange={(e) => set("durationMin", e.target.value)} />
        </Field>
        <Field label="חדר (לא חובה)" htmlFor="sr-room">
          <input id="sr-room" value={f.room} maxLength={60} onChange={(e) => set("room", e.target.value)} />
        </Field>
        <Field label="אם יש התנגשות" htmlFor="sr-clash">
          <select id="sr-clash" value={f.onClash} onChange={(e) => set("onClash", e.target.value)}>
            {CLASH_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="אם התאריך חסום" htmlFor="sr-block">
          <select id="sr-block" value={f.onBlocked} onChange={(e) => set("onBlocked", e.target.value)}>
            {BLOCK_OPTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {res && <PreviewBox r={res} noun="פעולות" />}
    </Modal>
  );
}

/** סיכום תצוגה מקדימה: כמה ייווצרו, ומה מתנגש או חסום. */
function PreviewBox({ r, noun }: { r: PreviewResult; noun: string }) {
  const n = r.conflict ? 0 : typeof r.created === "number" && r.created > 0 ? r.created : (r.wouldCreate ?? (Array.isArray(r.created) ? r.created.length : 0));
  return (
    <div className={r.conflict ? "warn-box" : "card"} role="status">
      {r.conflict ? <p>{r.message}</p> : <p>ייווצרו {n} {noun}.</p>}
      {(r.clashes?.length ?? 0) > 0 && <p>התנגשויות חדר או ציוד: {r.clashes?.length}</p>}
      {(r.blocked?.length ?? 0) > 0 && <p>תאריכים חסומים: {r.blocked?.length}</p>}
      {(r.skipped?.length ?? 0) > 0 && <p>ידולגו: {r.skipped?.length}</p>}
      {r.conflict && <p className="hint">בחרו "לדלג" או "לשבץ בכל זאת" כדי להמשיך, או שנו תאריכים.</p>}
    </div>
  );
}

function SeriesPanel({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<SeriesInfo[] | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const load = useCallback(() => {
    api<SeriesInfo[]>("/api/me/series", { token, cache: "no-store" })
      .then(setList)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(load, [load, refreshKey]);

  const remove = (s: SeriesInfo) =>
    setConfirm({
      title: "מחיקת סדרה",
      message: `למחוק את הסדרה "${s.title}"? המופעים מהיום והלאה יימחקו. מופעים שכבר עברו נשארים ביומן.`,
      confirmLabel: "מחיקת הסדרה",
      danger: true,
      run: async () => {
        try {
          await api(`/api/me/series/${s.id}`, { method: "DELETE", token });
          toast("הסדרה נמחקה", { kind: "success" });
          load();
          onChanged();
        } catch (e) {
          setErr(errorMessage(e));
        }
      },
    });
  const shorten = async (s: SeriesInfo) => {
    const today = israelToday();
    try {
      await api(`/api/me/series/${s.id}`, { method: "PATCH", token, body: { untilDate: today > s.startDate ? today : s.startDate } });
      toast("הסדרה קוצרה עד היום", { kind: "success" });
      load();
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <section className="card glass" aria-labelledby="ser-title">
      <h2 id="ser-title" className="section-title">
        פעולות חוזרות
      </h2>
      <p className="hint">שבצו פעולה קבועה (למשל מפגש שבועי) בבת אחת. מחיקת מופע אחד ביומן נרשמת כחריג, והשאר נשארים.</p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {list && list.length === 0 && <p>אין סדרות פעילות.</p>}
      {list && list.length > 0 && (
        <ul className="suggest-list">
          {list.map((s) => (
            <li key={s.id}>
              <div>
                <strong>{s.title}</strong>
                <span className="hint">
                  {" "}
                  כל {s.everyWeeks === 1 ? "" : `${s.everyWeeks} `}
                  {DAY_NAMES_LONG[new Date(`${s.startDate}T12:00:00Z`).getUTCDay()]}
                  {s.time ? ` ב-${s.time}` : ""} · {dayLabel(s.startDate)} עד {dayLabel(s.untilDate)}
                  {s.skips.length ? ` · ${s.skips.length} חריגים` : ""}
                </span>
              </div>
              <span className="actions">
                <button type="button" className="btn btn-small" onClick={() => shorten(s)}>
                  עצירה מהיום<span className="sr-only"> של {s.title}</span>
                </button>
                <button type="button" className="btn btn-small btn-danger" onClick={() => remove(s)}>
                  מחיקה<span className="sr-only"> של {s.title}</span>
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
          + סדרה חדשה
        </button>
      </p>
      <SeriesForm
        open={open}
        onClose={() => setOpen(false)}
        onDone={() => {
          load();
          onChanged();
        }}
      />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}

// ───────────────────────── תכנון אחורה ─────────────────────────

function BackwardPlanner({ onChanged }: { onChanged: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ eventDate: "", title: "", kind: "camp", weekday: "2" });
  const [steps, setSteps] = useState<PlanStep[] | null>(null);
  const [warns, setWarns] = useState<string[]>([]);
  const [on, setOn] = useState<Record<number, boolean>>({});
  const [pickAct, setPickAct] = useState<Record<number, string>>({});
  const [onBlocked, setOnBlocked] = useState("block");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const plan = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ steps: PlanStep[]; warnings: string[] }>("/api/me/plan-backward", { method: "POST", token, body: { eventDate: f.eventDate, kind: f.kind, weekday: Number(f.weekday), ...(f.title.trim() ? { title: f.title.trim() } : {}) } });
      setSteps(r.steps);
      setWarns(r.warnings);
      setOn(Object.fromEntries(r.steps.map((s, i) => [i, s.status !== "no-time"])));
      setPickAct({});
    } catch (e) {
      setErr(errorMessage(e));
      setSteps(null);
    }
    setBusy(false);
  };

  const apply = async () => {
    if (!steps) return;
    const items = steps
      .map((s, i) => ({ s, i }))
      .filter(({ i }) => on[i])
      .map(({ s, i }) => {
        const act = s.suggestions.find((x) => String(x.id) === pickAct[i]);
        return { title: act ? act.title : s.title, date: s.date, note: s.hint.slice(0, 500), ...(act ? { activityId: act.id } : {}) };
      });
    if (!items.length) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ created: unknown[]; skipped: unknown[] }>("/api/me/schedule/batch", { method: "POST", token, body: { items, onBlocked } });
      toast(`שובצו ${r.created.length} שלבי הכנה ביומן`, { kind: "success" });
      onChanged();
      setSteps(null);
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <section className="card glass" aria-labelledby="plan-title">
      <h2 id="plan-title" className="section-title">
        תכנון אחורה מאירוע מרכזי
      </h2>
      <p className="hint">בחרו מחנה, טיול או אירוע, ונחשב לכם שבועות הכנה אחורה, ביום קבוע בשבוע, תוך התחשבות בתאריכים חסומים.</p>
      <div className="form-grid">
        <Field label="תאריך האירוע" htmlFor="pl-date">
          <input id="pl-date" type="date" value={f.eventDate} onChange={(e) => setF({ ...f, eventDate: e.target.value })} />
        </Field>
        <Field label="שם האירוע (לא חובה)" htmlFor="pl-title">
          <input id="pl-title" value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
        <Field label="סוג האירוע" htmlFor="pl-kind">
          <select id="pl-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="camp">מחנה (8 שבועות)</option>
            <option value="trip">טיול (5 שבועות)</option>
            <option value="general">אירוע כללי (4 שבועות)</option>
          </select>
        </Field>
        <Field label="יום הכנה קבוע" htmlFor="pl-day">
          <select id="pl-day" value={f.weekday} onChange={(e) => setF({ ...f, weekday: e.target.value })}>
            {DAY_NAMES_LONG.map((d, i) => (
              <option key={d} value={i}>
                יום {d}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p>
        <button type="button" className="btn btn-primary" onClick={plan} disabled={busy || !f.eventDate}>
          חישוב שלבי ההכנה
        </button>
      </p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {warns.map((w) => (
        <p key={w} className="warn-box" role="status">
          {w}
        </p>
      ))}
      {steps && (
        <>
          <ol className="cal76-plan">
            {steps.map((s, i) => (
              <li key={i} className={s.main ? "is-main" : ""}>
                <label className="check">
                  <input type="checkbox" checked={!!on[i]} onChange={() => setOn((o) => ({ ...o, [i]: !o[i] }))} disabled={s.status === "no-time"} />
                  <span>
                    <strong>{dayLabel(s.date)}</strong> · {s.title}
                    {s.main ? " (האירוע)" : ` · ${s.weeksBefore} שבועות לפני`}
                  </span>
                </label>
                <span className="hint">
                  {s.hint}
                  {PLAN_STATUS[s.status] ? ` · ${PLAN_STATUS[s.status]}` : ""}
                </span>
                {s.suggestions.length > 0 && (
                  <Field label={`פעולה מהמאגר לשלב: ${s.title} (לא חובה)`} htmlFor={`pl-sg-${i}`}>
                    <select id={`pl-sg-${i}`} value={pickAct[i] ?? ""} onChange={(e) => setPickAct((p) => ({ ...p, [i]: e.target.value }))}>
                      <option value="">בלי פעולה מהמאגר</option>
                      {s.suggestions.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
              </li>
            ))}
          </ol>
          <div className="inline-form">
            <Field label="אם תאריך חסום" htmlFor="pl-block">
              <select id="pl-block" value={onBlocked} onChange={(e) => setOnBlocked(e.target.value)}>
                {BLOCK_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <button type="button" className="btn btn-primary" onClick={apply} disabled={busy}>
              שיבוץ השלבים שנבחרו ביומן
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// ───────────────────────── מד כיסוי ─────────────────────────

const STATUS_TEXT: Record<CoverageRow["status"], string> = { met: "הושג", open: "בדרך", impossible: "לא ריאלי בזמן שנשאר", missed: "לא הושג" };

function CoveragePanel({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<Coverage | null>(null);
  const [edit, setEdit] = useState<{ dim: "value" | "method"; key: string; target: string }[] | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    api<Coverage>("/api/me/coverage", { token, cache: "no-store" })
      .then(setData)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(load, [load, refreshKey]);

  const save = async () => {
    if (!edit) return;
    try {
      await api("/api/me/coverage/targets", { method: "PUT", token, body: { targets: edit.filter((t) => t.key.trim()).map((t) => ({ dim: t.dim, key: t.key.trim(), target: Math.max(0, Math.min(100, Number(t.target) || 0)) })) } });
      toast("היעדים נשמרו", { kind: "success" });
      setEdit(null);
      load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <section className="card glass" aria-labelledby="cov-title">
      <h2 id="cov-title" className="section-title">
        מד כיסוי: ערכים ומתודות עד סוף השנה
      </h2>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!data && !err && <Skeleton lines={3} inline />}
      {data && !edit && (
        <>
          <p className="hint">נותרו {data.weeksLeft} שבועות עד {dayLabel(data.end)}. נספרות פעולות שתועדו כהופעלו ופעולות מהמאגר ששובצו ביומן.</p>
          {data.rows.length === 0 && <p>עוד לא הגדרתם יעדים. למשל: "5 פעולות בערך אחריות".</p>}
          <ul className="cal76-cov">
            {data.rows.map((r) => (
              <li key={`${r.dim}-${r.key}`}>
                <div>
                  <strong>{r.dim === "value" ? "ערך" : "מתודה"}: {r.key}</strong> · {STATUS_TEXT[r.status]}
                </div>
                <progress className="cal76-bar" max={r.target} value={Math.min(r.target, r.done + r.planned)} aria-label={`${r.key}: ${r.done + r.planned} מתוך ${r.target}`} />
                <span className="hint">
                  יעד {r.target} · הופעלו {r.done} · מתוכננות {r.planned}
                  {r.missing > 0 ? ` · חסרות ${r.missing} (בערך ${r.perWeek} בשבוע)` : ""}
                </span>
              </li>
            ))}
          </ul>
          {data.untargeted.length > 0 && (
            <p className="hint">
              בלי יעד אבל כבר מתוכננים: {data.untargeted.map((u) => `${u.key} (${u.have})`).join(", ")}
            </p>
          )}
          <p>
            <button type="button" className="btn" onClick={() => setEdit(data.rows.map((r) => ({ dim: r.dim, key: r.key, target: String(r.target) })).concat(data.rows.length ? [] : [{ dim: "value", key: "", target: "3" }]))}>
              עריכת יעדים
            </button>
          </p>
        </>
      )}
      {data && edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <datalist id="cov-values">
            {data.catalog.value.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="cov-methods">
            {data.catalog.method.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          {edit.map((t, i) => (
            <div key={i} className="inline-form">
              <Field label="סוג" htmlFor={`cv-d${i}`}>
                <select id={`cv-d${i}`} value={t.dim} onChange={(e) => setEdit(edit.map((x, j) => (j === i ? { ...x, dim: e.target.value as "value" | "method" } : x)))}>
                  <option value="value">ערך</option>
                  <option value="method">מתודה</option>
                </select>
              </Field>
              <Field label="שם" htmlFor={`cv-k${i}`}>
                <input id={`cv-k${i}`} list={t.dim === "value" ? "cov-values" : "cov-methods"} value={t.key} maxLength={40} onChange={(e) => setEdit(edit.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))} />
              </Field>
              <Field label="יעד (0 = הסרה)" htmlFor={`cv-t${i}`}>
                <input id={`cv-t${i}`} type="number" min={0} max={100} value={t.target} onChange={(e) => setEdit(edit.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))} />
              </Field>
            </div>
          ))}
          <p className="actions">
            <button type="button" className="btn" onClick={() => setEdit([...edit, { dim: "value", key: "", target: "3" }])} disabled={edit.length >= 60}>
              + יעד נוסף
            </button>
            <button type="submit" className="btn btn-primary">
              שמירת יעדים
            </button>
            <button type="button" className="btn" onClick={() => setEdit(null)}>
              ביטול
            </button>
          </p>
        </form>
      )}
    </section>
  );
}

// ───────────────────────── איזון עומס ─────────────────────────

function LoadWarnings({ refreshKey }: { refreshKey: number }) {
  const { token } = useAuth();
  const [data, setData] = useState<YearData | null>(null);
  useEffect(() => {
    const y = Number(israelToday().slice(0, 4));
    api<YearData>(`/api/me/calendar/year?year=${y}`, { token, cache: "no-store" })
      .then(setData)
      .catch(() => setData(null));
  }, [token, refreshKey]);
  const warns = data?.warnings.filter((w) => w.code === "energy-streak" || w.code === "no-central-value") ?? [];
  return (
    <section className="card glass" aria-labelledby="load-title">
      <h2 id="load-title" className="section-title">
        איזון עומס
      </h2>
      {!data && <p role="status">בודק...</p>}
      {data && warns.length === 0 && <p>לא נמצאו בעיות: אין רצף פעולות אנרגטיות, ובכל חודש יש ערך מרכזי.</p>}
      {warns.length > 0 && (
        <ul className="plain-list">
          {warns.map((w, i) => (
            <li key={i}>
              <span>⚠ {w.message}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="hint">
        אזהרות על שלוש פעולות אנרגטיות ברצף (בפער של עד שלושה שבועות), וחודש שבו יש לפחות שלוש פעולות עם ערך ואין ערך שחוזר פעמיים. <Link href="/library">למאגר</Link>
      </p>
    </section>
  );
}

export function Plan({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  return (
    <div className="cal76-stack">
      <LoadWarnings refreshKey={refreshKey} />
      <SeriesPanel refreshKey={refreshKey} onChanged={onChanged} />
      <BackwardPlanner onChanged={onChanged} />
      <CoveragePanel refreshKey={refreshKey} />
    </div>
  );
}
