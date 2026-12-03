"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ApiError, api, errorMessage, fieldErrorLines } from "@/lib/api";
import { addDays, israelToday, scoutYearEnd, type CalEvent } from "@/lib/cal76";
import { clashText, type Clash, type ScheduleItem } from "@/lib/organizer";
import type { ListResponse } from "@/lib/types";
import { useAuth, useToast } from "./Providers";
import { Field, Modal } from "./ui";
import { GuidesPanel } from "./cal76/GuidesPanel";

interface Props {
  open: boolean;
  onClose: () => void;
  /** פעולה מהמאגר לשבץ. בלי זה אפשר לחפש פעולה או לכתוב שם חופשי */
  activity?: { id: number; title: string; durationMin: number };
  /** אירוע קיים לעריכה */
  item?: ScheduleItem | null;
  /** תאריך התחלתי (YYYY-MM-DD) */
  date?: string;
  onSaved?: () => void;
  /** שלב 76: מעבר להחלפת פעולה ביום (מוצג רק בעריכה) */
  onSwap?: (item: ScheduleItem) => void;
}

const REMIND: { value: string; label: string }[] = [
  { value: "", label: "בלי תזכורת" },
  { value: "0", label: "ביום הפעולה" },
  { value: "1", label: "יום לפני" },
  { value: "2", label: "יומיים לפני" },
  { value: "3", label: "שלושה ימים לפני" },
  { value: "7", label: "שבוע לפני" },
];

/** שיבוץ פעולה ביומן (או עריכה של אירוע קיים), עם תזכורת הכנה. */
export function ScheduleModal({ open, onClose, activity, item, date, onSaved, onSwap }: Props) {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState(israelToday());
  const [time, setTime] = useState("");
  const [group, setGroup] = useState("");
  const [note, setNote] = useState("");
  const [remind, setRemind] = useState("1");
  const [title, setTitle] = useState("");
  const [actId, setActId] = useState<number | null>(null);
  const [found, setFound] = useState<{ id: number; title: string }[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // שלב 71: חדר וציוד, ובדיקת התנגשות חיה מול שאר המדריכים בשבט
  const [room, setRoom] = useState("");
  const [gear, setGear] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<{ id: string; label: string }[]>([]);
  // שלב 77: כמה יחידות מכל קבוצת ציוד, וכמה יש בארון השבט (רק לקבוצות שיש להן מלאי)
  const [gearQty, setGearQty] = useState<Record<string, number>>({});
  const [capacity, setCapacity] = useState<Record<string, number>>({});
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [serverClash, setServerClash] = useState("");
  // שלב 76: תאריך חסום (עקיפה מפורשת) ופעולה חוזרת שבועית
  const [blocked, setBlocked] = useState("");
  const [repeat, setRepeat] = useState(false);
  const [until, setUntil] = useState("");

  useEffect(() => setBlocked(""), [d, open]);
  useEffect(() => {
    if (!open) return;
    setServerClash("");
    api<{ id: string; label: string }[]>("/api/gear")
      .then(setCatalog)
      .catch(() => {});
    if (token)
      api<{ groups: { id: string; have: number }[] }>("/api/cupboard/capacity", { token })
        .then((r) => setCapacity(Object.fromEntries(r.groups.map((g) => [g.id, g.have]))))
        .catch(() => setCapacity({}));
  }, [open, token]);

  useEffect(() => {
    if (!open) return;
    setErrors([]);
    setFound([]);
    if (item) {
      setD(item.date);
      setTime(item.time);
      setGroup(item.groupLabel);
      setNote(item.note);
      setRemind(item.remindDays == null ? "" : String(item.remindDays));
      setTitle(item.activityId ? "" : item.title);
      setActId(item.activityId);
      setRoom(item.room ?? "");
      setGear(item.gear ?? []);
      setGearQty(item.gearQty ?? {});
      setRepeat(false);
    } else {
      setRepeat(false);
      setUntil("");
      setD(date ?? israelToday());
      setTime("");
      setGroup("");
      setNote("");
      setRemind("1");
      setTitle("");
      setActId(activity?.id ?? null);
      setRoom("");
      setGear([]);
      setGearQty({});
    }
    setClashes([]);
  }, [open, item, activity, date]);

  // בדיקת התנגשות חיה: כל שינוי בתאריך, שעה, חדר או ציוד נבדק מול היומנים של השבט (בלי לשמור כלום)
  // רק קבוצות שנבחרו וגדולות מ-1 (1 הוא ברירת המחדל בשרת)
  const qtyBody = useMemo(() => {
    const o = Object.fromEntries(gear.filter((g) => (gearQty[g] ?? 1) > 1).map((g) => [g, gearQty[g]]));
    return Object.keys(o).length ? o : undefined;
  }, [gear, gearQty]);
  const wantsCheck = open && !!token && !!time && (room.trim().length > 0 || gear.length > 0);
  useEffect(() => {
    setServerClash("");
    if (!wantsCheck) {
      setClashes([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      api<{ clashes: Clash[] }>("/api/me/schedule/check", {
        method: "POST",
        token,
        body: { date: d, time, room: room.trim(), gear, ...(qtyBody ? { gearQty: qtyBody } : {}), ...(item ? { excludeId: item.id, durationMin: item.durationMin } : {}), ...((actId ?? activity?.id) ? { activityId: actId ?? activity?.id } : {}) },
      })
        .then((r) => live && setClashes(r.clashes))
        .catch(() => live && setClashes([]));
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [wantsCheck, token, d, time, room, gear, qtyBody, item, actId, activity]);
  const toggleGear = (id: string) => setGear((g) => (g.includes(id) ? g.filter((x) => x !== id) : [...g, id]));
  const clashing = clashes.length > 0 || !!serverClash;

  // חיפוש פעולה מהמאגר כשכותבים שם
  useEffect(() => {
    if (!open || activity || actId || title.trim().length < 2) {
      setFound([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(() => {
      api<ListResponse>(`/api/activities?q=${encodeURIComponent(title.trim())}&pageSize=5&fields=summary`)
        .then((r) => live && setFound(r.items.map((x) => ({ id: x.id, title: x.title }))))
        .catch(() => {});
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [open, title, activity, actId]);

  const linkedTitle = activity?.title ?? (item?.activityId ? item.title : "");

  const save = async (force = false, override = false) => {
    setBusy(true);
    setErrors([]);
    const body = {
      activityId: actId,
      title: actId ? undefined : title.trim() || undefined,
      date: d,
      time: time || "",
      groupLabel: group.trim(),
      note: note.trim(),
      remindDays: remind === "" ? null : Number(remind),
      room: room.trim(),
      gear,
      // בעריכה שולחים גם {} כדי שאפשר יהיה לחזור לכמות 1
      ...(qtyBody ? { gearQty: qtyBody } : item ? { gearQty: {} } : {}),
      ...(force ? { force: true } : {}),
      ...(override ? { overrideBlock: true } : {}),
    };
    try {
      if (item) await api(`/api/me/schedule/${item.id}`, { method: "PATCH", token, body });
      else if (repeat) {
        // פעולה חוזרת: סדרה שבועית באותו יום ושעה, עד התאריך שנבחר. סכמת הסדרה קפדנית: בלי date/force/overrideBlock
        const { date: _d, force: _f, overrideBlock: _o, ...rest } = body;
        void _d;
        void _f;
        void _o;
        const r = await api<{ created: number }>("/api/me/series", { method: "POST", token, body: { ...rest, startDate: d, untilDate: until || addDays(d, 56), ...(force ? { onClash: "force" } : {}), ...(override ? { onBlocked: "override" } : {}) } });
        toast(`נוצרה סדרה של ${r.created} פעולות`, { kind: "success" });
        onSaved?.();
        onClose();
        setBusy(false);
        return;
      } else await api("/api/me/schedule", { method: "POST", token, body });
      toast(item ? "האירוע עודכן" : "הפעולה נוספה ליומן", { kind: "success" });
      onSaved?.();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "RESOURCE_CLASH") setServerClash(e.message);
      else if (e instanceof ApiError && e.code === "DATE_BLOCKED") setBlocked(e.message);
      else if (e instanceof ApiError && e.code === "BATCH_CONFLICTS") {
        setServerClash(e.message);
        setBlocked(e.message);
      } else {
        const lines = fieldErrorLines(e);
        setErrors(lines.length ? lines : [errorMessage(e)]);
      }
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!item) return;
    setBusy(true);
    try {
      await api(`/api/me/schedule/${item.id}`, { method: "DELETE", token });
      toast("האירוע נמחק מהיומן", { kind: "success" });
      onSaved?.();
      onClose();
    } catch (e) {
      setErrors([errorMessage(e)]);
    }
    setBusy(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={item ? "עריכת אירוע ביומן" : "שיבוץ ביומן"}
      footer={
        token ? (
          <>
            <button type="button" className="btn btn-primary" onClick={() => save(false)} disabled={busy || clashing || !!blocked} aria-describedby={clashing ? "sc-clash" : blocked ? "sc-blocked" : undefined}>
              {busy ? "שומר..." : "שמירה"}
            </button>
            {(clashing || !!blocked) && (
              <button type="button" className="btn" onClick={() => save(clashing, !!blocked)} disabled={busy}>
                לשבץ בכל זאת
              </button>
            )}
            {item && onSwap && (
              <button type="button" className="btn" onClick={() => onSwap(item)} disabled={busy}>
                החלפת פעולה
              </button>
            )}
            {item && (
              <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
                מחיקה
              </button>
            )}
            <button type="button" className="btn" onClick={onClose}>
              ביטול
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onClose}>
            סגירה
          </button>
        )
      }
    >
      {!token ? (
        <p>
          כדי לשבץ פעולות ביומן ולקבל תזכורות צריך להתחבר. <Link href="/account">להתחברות או הרשמה</Link>
        </p>
      ) : (
        <>
          {errors.length > 0 && (
            <div className="error-box" role="alert">
              <ul>
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}
          {linkedTitle ? (
            <p>
              הפעולה: <strong>{linkedTitle}</strong>
            </p>
          ) : (
            <Field label="שם האירוע, או חיפוש פעולה מהמאגר" htmlFor="sc-title" hint="אפשר לכתוב שם חופשי (למשל: טיול שבט) או להתחיל לכתוב שם של פעולה ולבחור.">
              <input id="sc-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          )}
          {!linkedTitle && found.length > 0 && (
            <ul className="chip-list" aria-label="פעולות מהמאגר">
              {found.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setActId(f.id);
                      setTitle(f.title);
                      setFound([]);
                    }}
                  >
                    {f.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!linkedTitle && actId && (
            <p>
              נבחרה פעולה מהמאגר: <strong>{title}</strong>{" "}
              <button type="button" className="btn btn-small" onClick={() => setActId(null)}>
                ביטול הבחירה
              </button>
            </p>
          )}
          <div className="form-grid">
            <Field label="תאריך" htmlFor="sc-date">
              <input id="sc-date" type="date" value={d} onChange={(e) => setD(e.target.value)} />
            </Field>
            <Field label="שעה (לא חובה)" htmlFor="sc-time">
              <input id="sc-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field label="קבוצה (לא חובה)" htmlFor="sc-group">
              <input id="sc-group" value={group} maxLength={60} onChange={(e) => setGroup(e.target.value)} />
            </Field>
            <Field label="תזכורת" htmlFor="sc-remind" hint="תזכורת הכנה: מה להכין לפני הפעולה.">
              <select id="sc-remind" value={remind} onChange={(e) => setRemind(e.target.value)}>
                {REMIND.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="חדר או מקום (לא חובה)" htmlFor="sc-room" hint="אם מישהו אחר בשבט משבץ את אותו חדר באותה שעה, תראו כאן התראה.">
              <input id="sc-room" value={room} maxLength={60} onChange={(e) => setRoom(e.target.value)} autoComplete="off" />
            </Field>
            <Field label="הערה לעצמכם (לא חובה)" htmlFor="sc-note">
              <input id="sc-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          {!item && (
            <>
              <label className="check check-inline">
                <input
                  type="checkbox"
                  checked={repeat}
                  onChange={(e) => {
                    setRepeat(e.target.checked);
                    if (e.target.checked && !until) setUntil(scoutYearEnd(d) < addDays(d, 7) ? addDays(d, 56) : scoutYearEnd(d));
                  }}
                />
                <span>פעולה חוזרת כל שבוע (באותו יום ובאותה שעה)</span>
              </label>
              {repeat && (
                <Field label="חוזרת עד" htmlFor="sc-until" hint="עד 60 פעמים ועד 400 יום. אפשר למחוק מופע אחד בלי לפגוע בשאר.">
                  <input id="sc-until" type="date" min={d} value={until} onChange={(e) => setUntil(e.target.value)} />
                </Field>
              )}
            </>
          )}
          {item?.seriesId ? <p className="hint">זהו מופע בסדרה שבועית. עריכה משפיעה על המופע הזה בלבד, ומחיקה רושמת אותו כחריג (שאר המופעים נשארים). לעריכת כל הסדרה: לשונית "תכנון".</p> : null}
          {catalog.length > 0 && (
            <fieldset className="grade-picker sc71-gear">
              <legend>ציוד מהארון שתצטרכו (לא חובה)</legend>
              <div className="grade-options">
                {catalog.map((g) => (
                  <label key={g.id} className="check">
                    <input type="checkbox" checked={gear.includes(g.id)} onChange={() => toggleGear(g.id)} />
                    <span>
                      {g.label}
                      {capacity[g.id] !== undefined ? ` (בארון: ${capacity[g.id]})` : ""}
                    </span>
                  </label>
                ))}
              </div>
              {gear.filter((g) => capacity[g] !== undefined).length > 0 && (
                <div className="cb77-qty-grid">
                  {gear
                    .filter((g) => capacity[g] !== undefined)
                    .map((g) => (
                      <Field key={g} label={`כמה יחידות: ${catalog.find((c) => c.id === g)?.label ?? g}`} htmlFor={`sc-qty-${g}`} hint={`בארון השבט יש ${capacity[g]}`}>
                        <input id={`sc-qty-${g}`} type="number" inputMode="numeric" min={1} max={9999} value={gearQty[g] ?? 1} onChange={(e) => setGearQty((q) => ({ ...q, [g]: Math.max(1, Math.min(9999, Math.floor(Number(e.target.value) || 1))) }))} />
                      </Field>
                    ))}
                </div>
              )}
            </fieldset>
          )}
          {!time && (room.trim() || gear.length > 0) && <p className="hint">הוסיפו שעה כדי שנוכל לבדוק התנגשויות עם שאר המדריכים.</p>}
          {clashing && (
            <div id="sc-clash" className="warn-box sc71-clash" role="alert">
              <strong>יש התנגשות שיבוץ</strong>
              <ul>
                {clashes.map((c) => (
                  <li key={`${c.id}-${c.kind}-${c.what}`}>{clashText(c)}</li>
                ))}
                {clashes.length === 0 && serverClash && <li>{serverClash}</li>}
              </ul>
              <p className="hint">שנו שעה, חדר או ציוד, או שבצו בכל זאת אחרי שתיאמתם. מי שכבר משובץ יקבל התראה.</p>
            </div>
          )}
          {blocked && (
            <div id="sc-blocked" className="warn-box" role="alert">
              <strong>התאריך חסום</strong>
              <p>{blocked}</p>
              <p className="hint">אפשר לבחור תאריך אחר, או ללחוץ "לשבץ בכל זאת". העקיפה תירשם.</p>
            </div>
          )}
          {item && "guides" in item && (item as unknown as CalEvent).mine !== false && <GuidesPanel ev={item as unknown as CalEvent} onChanged={() => onSaved?.()} />}
        </>
      )}
    </Modal>
  );
}
