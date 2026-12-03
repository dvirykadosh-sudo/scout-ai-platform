"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { API_URL, ApiError, api, errorMessage, storageGet, storageSet } from "@/lib/api";
import { MONTH_NAMES, dayLabel, israelToday, monthRange, shiftMonth, type CalEvent, type DragPayload } from "@/lib/cal76";
import { clashText, fmtDay, type ScheduleItem } from "@/lib/organizer";
import { RemindersBanner } from "./RemindersBanner";
import { ScheduleModal } from "./ScheduleModal";
import { useAuth, useToast } from "./Providers";
import { Confirm, type ConfirmState } from "./cal76/Confirm";
import { DayModal } from "./cal76/DayModal";
import { Dock } from "./cal76/Dock";
import { Month } from "./cal76/Month";
import { Plan } from "./cal76/Plan";
import { Settings } from "./cal76/Settings";
import { SwapModal } from "./cal76/SwapModal";
import { Tools } from "./cal76/Tools";
import { Week } from "./cal76/Week";
import { Year } from "./cal76/Year";
import { useCalendar } from "./cal76/useCal";
import { Reservations } from "./v21/Reservations";

type Tab = "month" | "year" | "week" | "plan" | "tools" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "month", label: "חודש" },
  { id: "year", label: "שנה" },
  { id: "week", label: "שבוע" },
  { id: "plan", label: "תכנון" },
  { id: "tools", label: "כלים" },
  { id: "settings", label: "הגדרות" },
];
const TAB_KEY = "scout.cal.tab";

/** אירוע מהיומן המורחב -> הצורה שחלון העריכה מכיר */
const toItem = (e: CalEvent): ScheduleItem => ({
  id: e.id,
  activityId: e.activityId,
  title: e.title,
  date: e.date,
  time: e.time,
  durationMin: e.durationMin,
  groupLabel: e.groupLabel,
  note: e.note,
  remindDays: e.remindDays,
  dismissed: e.dismissed,
  room: e.room,
  gear: e.gear,
  gearQty: e.gearQty,
  clashes: e.clashes,
  seriesId: e.seriesId,
  seriesDate: e.seriesDate,
});

/**
 * יומן המדריך (שלבים 20, 71, 76): חודש עם גרירה מהספרייה, שנה, שבוע להדפסה ולנייד,
 * תכנון (פעולות חוזרות, תכנון לאחור, כיסוי ערכים ושיטות), כלים (העתקה, ייבוא CSV, סיכום להורים) והגדרות (תזכורות, חסימות, קישורים).
 */
export function CalendarPage() {
  const { token } = useAuth();
  const toast = useToast();
  const t0 = israelToday();
  const [tab, setTab] = useState<Tab>("month");
  const [year, setYear] = useState(Number(t0.slice(0, 4)));
  const [month, setMonth] = useState(Number(t0.slice(5, 7)) - 1);
  const [edit, setEdit] = useState<ScheduleItem | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [swap, setSwap] = useState<CalEvent | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [perm, setPerm] = useState<string>("unsupported");
  const [reloadKey, setReloadKey] = useState(0);

  const { from, to } = monthRange(year, month);
  const { data, error, reload } = useCalendar(token, from, to);
  const today = data?.today ?? t0;

  useEffect(() => {
    const t = storageGet(TAB_KEY);
    if (t && TABS.some((x) => x.id === t)) setTab(t as Tab);
    if (typeof Notification !== "undefined") setPerm(Notification.permission);
  }, []);
  const pick = (t: Tab) => {
    setTab(t);
    storageSet(TAB_KEY, t);
  };

  const refresh = useCallback(() => {
    reload();
    setReloadKey((k) => k + 1);
  }, [reload]);

  const move = (delta: number) => {
    const n = shiftMonth(year, month, delta);
    setYear(n.year);
    setMonth(n.month);
  };

  /* ───── עריכה, הוספה והחלפה: סוגרים את חלון היום לפני שפותחים חלון אחר (חלון אחד פתוח בכל רגע) ───── */
  const openEdit = (e: CalEvent) => {
    setDay(null);
    setEdit(toItem(e));
  };
  const openAdd = (date: string) => {
    setDay(null);
    setAdding(date);
  };
  const openSwap = (e: CalEvent) => {
    setDay(null);
    setEdit(null);
    setSwap(e);
  };

  /* ───── גרירה: פעולה מהספרייה, או העברת אירוע ליום אחר. הגנות השרת (חסימה, התנגשות) דורשות אישור מפורש. ───── */
  const place = useCallback(
    async (call: (o: { force?: boolean; overrideBlock?: boolean }) => Promise<unknown>, what: string, opts: { force?: boolean; overrideBlock?: boolean } = {}): Promise<boolean> => {
      try {
        await call(opts);
        toast(what, { kind: "success" });
        refresh();
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.code === "DATE_BLOCKED") {
          setConfirm({
            title: "התאריך חסום",
            message: `${e.message} לשבץ בכל זאת? העקיפה תירשם.`,
            confirmLabel: "לשבץ בכל זאת",
            run: () => void place(call, what, { ...opts, overrideBlock: true }),
          });
        } else if (e instanceof ApiError && e.code === "RESOURCE_CLASH") {
          setConfirm({
            title: "יש התנגשות שיבוץ",
            message: `${e.message} מי שכבר משובץ יקבל התראה. לשבץ בכל זאת?`,
            confirmLabel: "לשבץ בכל זאת",
            run: () => void place(call, what, { ...opts, force: true }),
          });
        } else toast(errorMessage(e), { kind: "error" });
        return false;
      }
    },
    [toast, refresh],
  );

  const dropActivity = useCallback(
    (a: { id: number; title: string }, date: string, time = "") =>
      place((o) => api("/api/me/schedule", { method: "POST", token, body: { activityId: a.id, date, remindDays: 1, ...(time ? { time } : {}), ...o } }), `"${a.title}" שובצה ב${dayLabel(date)}`),
    [place, token],
  );
  const moveEvent = useCallback(
    (id: number, date: string) => place((o) => api(`/api/me/schedule/${id}`, { method: "PATCH", token, body: { date, ...o } }), `האירוע הועבר ל${dayLabel(date)}`),
    [place, token],
  );
  const onDrop = (date: string, p: DragPayload) => {
    if (p.kind === "activity") void dropActivity({ id: p.id, title: p.title }, date);
    else void moveEvent(p.id, date);
  };

  const downloadIcs = async () => {
    try {
      const res = await fetch(`${API_URL}/api/me/schedule.ics`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("יצירת קובץ היומן נכשלה");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "shevet-maoz-schedule.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast("הקובץ ירד. פתחו אותו כדי להוסיף ליומן בטלפון או בגוגל", { kind: "success" });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };

  const askPermission = async () => {
    try {
      const p = await Notification.requestPermission();
      setPerm(p);
      toast(p === "granted" ? "התראות הופעלו. הן יופיעו כשהאתר פתוח" : "ההתראות לא הופעלו", { kind: p === "granted" ? "success" : "info" });
      setReloadKey((k) => k + 1);
    } catch {
      toast("הדפדפן לא תומך בהתראות", { kind: "error" });
    }
  };

  const mine = useMemo(() => (data?.events ?? []).filter((e) => e.mine), [data]);
  const clashed = mine.filter((e) => e.clashes.length > 0);
  const warnings = data?.warnings ?? [];

  if (!token)
    return (
      <div className="card glass">
        <p>
          היומן שמור לכל מדריך בנפרד. <Link href="/account">התחברו או הירשמו</Link> כדי לשבץ פעולות ולקבל תזכורות.
        </p>
      </div>
    );

  return (
    <>
      <RemindersBanner key={reloadKey} limit={5} showEmpty />

      <nav className="cal76-tabs" aria-label="תצוגות יומן">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`btn${tab === t.id ? " btn-primary" : ""}`} aria-pressed={tab === t.id} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "month" && (
        <>
          {clashed.length > 0 && (
            <section className="warn-box cal71-alert" role="alert" aria-labelledby="cal71-alert">
              <h2 id="cal71-alert" className="section-title">
                יש {clashed.length === 1 ? "שיבוץ אחד" : `${clashed.length} שיבוצים`} בהתנגשות
              </h2>
              <ul>
                {clashed.map((it) => (
                  <li key={it.id}>
                    <button type="button" className="linklike" onClick={() => openEdit(it)}>
                      {fmtDay(it.date)} {it.time} · {it.title}
                    </button>
                    : {it.clashes.map(clashText).join("; ")}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {warnings.length > 0 && (
            <section className="warn-box cal76-warnings" aria-labelledby="cal76-warn">
              <h2 id="cal76-warn" className="section-title">
                שימו לב בתכנון החודש
              </h2>
              <ul>
                {warnings.map((w, i) => (
                  <li key={`${w.code}-${w.date}-${i}`}>
                    <button type="button" className="linklike" onClick={() => setDay(w.date)}>
                      {dayLabel(w.date)}
                    </button>
                    : {w.message}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Dock onPlace={dropActivity} />

          <Month year={year} month={month} data={data} error={error} today={today} onMove={move} onDay={setDay} onEdit={openEdit} onDrop={onDrop} />

          <section className="card glass">
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={() => openAdd(today)}>
                אירוע חדש
              </button>
              <Link className="btn" href="/calendar/print">
                השבוע להדפסה
              </Link>
              <button type="button" className="btn" onClick={downloadIcs}>
                הורדת היומן לטלפון (ICS)
              </button>
              {perm === "default" && (
                <button type="button" className="btn" onClick={askPermission}>
                  הפעלת התראות בדפדפן
                </button>
              )}
            </div>
            {perm === "denied" && <p className="hint">ההתראות חסומות בדפדפן. אפשר לאפשר אותן בהגדרות האתר.</p>}
            <p className="hint">
              התראות הדפדפן מופיעות רק כשהאתר פתוח. כדי לקבל תזכורת גם כשהאתר סגור, הורידו את קובץ היומן ופתחו אותו בטלפון, או הירשמו אליו כמנוי בלשונית "הגדרות": ההתראות יגיעו מיומן הטלפון.
            </p>
          </section>

          <section aria-labelledby="cal-list">
            <h2 id="cal-list" className="section-title">
              הפעולות החודש
            </h2>
            {data && mine.length === 0 ? (
              <p>עוד לא שיבצתם פעולות בחודש הזה.</p>
            ) : (
              <ul className="plain-list">
                {mine.map((it) => (
                  <li key={it.id}>
                    <span>
                      <strong>{fmtDay(it.date)}</strong>
                      {it.time ? ` · ${it.time}` : ""} · {it.activityId ? <Link href={`/library/${it.activityId}`}>{it.title}</Link> : it.title}
                      {it.groupLabel ? ` · ${it.groupLabel}` : ""}
                      {it.room ? ` · חדר: ${it.room}` : ""}
                      {it.seriesId ? " · חוזרת" : ""}
                      {it.guides.length ? ` · ${it.guides.length} מדריכים` : ""}
                      {it.clashes.length ? ` · ⚠ התנגשות` : ""}
                      {it.remindDays != null ? ` · תזכורת ${it.remindDays === 0 ? "ביום עצמו" : it.remindDays === 1 ? "יום לפני" : `${it.remindDays} ימים לפני`}` : ""}
                    </span>
                    <span className="actions">
                      <button type="button" className="btn btn-small" onClick={() => openEdit(it)}>
                        עריכה<span className="sr-only"> של {it.title}</span>
                      </button>
                      <button type="button" className="btn btn-small" onClick={() => openSwap(it)}>
                        החלפה<span className="sr-only"> של {it.title}</span>
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Reservations from={from} to={to} title="תפוסת חדרים וציוד בשבט החודש" />
        </>
      )}

      {tab === "year" && <Year onDay={setDay} refreshKey={reloadKey} />}
      {tab === "week" && <Week refreshKey={reloadKey} onEdit={openEdit} onSwap={openSwap} onDay={setDay} onAdd={openAdd} />}
      {tab === "plan" && <Plan refreshKey={reloadKey} onChanged={refresh} />}
      {tab === "tools" && <Tools onChanged={refresh} />}
      {tab === "settings" && <Settings refreshKey={reloadKey} onChanged={refresh} />}

      <DayModal date={day} onClose={() => setDay(null)} onChanged={refresh} onAdd={openAdd} onEdit={openEdit} onSwap={openSwap} />
      <SwapModal ev={swap} onClose={() => setSwap(null)} onDone={refresh} />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
      {adding && <ScheduleModal open onClose={() => setAdding(null)} date={adding} onSaved={refresh} />}
      {edit && <ScheduleModal open onClose={() => setEdit(null)} item={edit} onSaved={refresh} onSwap={(it) => {
        setEdit(null);
        const ev = data?.events.find((e) => e.id === it.id);
        if (ev) setSwap(ev);
      }} />}
    </>
  );
}
