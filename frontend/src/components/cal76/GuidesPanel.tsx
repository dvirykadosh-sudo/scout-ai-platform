"use client";

import { useEffect, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { RSVP_LABEL, RSVP_MARK, type CalEvent, type CalGuide } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";

/** שיבוץ מדריכים לפעולה, עם בדיקת התנגשות מדריך ("כבר משובץ באותן שעות") ואישור מפורש לשבץ בכל זאת. */
export function GuidesPanel({ ev, onChanged }: { ev: CalEvent; onChanged: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [people, setPeople] = useState<{ id: number; name: string }[]>([]);
  const [guides, setGuides] = useState<CalGuide[]>(ev.guides);
  const [pick, setPick] = useState("");
  const [clash, setClash] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setGuides(ev.guides), [ev.guides]);
  useEffect(() => {
    api<{ id: number; name: string }[]>("/api/guides", { token })
      .then(setPeople)
      .catch(() => setPeople([]));
  }, [token]);

  const free = people.filter((p) => !guides.some((g) => g.userId === p.id));

  const add = async (force: boolean) => {
    if (!pick) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ guides: CalGuide[] }>(`/api/me/schedule/${ev.id}/guides`, { method: "POST", token, body: { userId: Number(pick), ...(force ? { force: true } : {}) } });
      setGuides(r.guides);
      setPick("");
      setClash("");
      toast("המדריך שובץ וקיבל הודעה", { kind: "success" });
      onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === "GUIDE_CLASH") setClash(e.message);
      else setErr(errorMessage(e));
    }
    setBusy(false);
  };

  const remove = async (g: CalGuide) => {
    setBusy(true);
    try {
      const r = await api<{ guides: CalGuide[] }>(`/api/me/schedule/${ev.id}/guides/${g.userId}`, { method: "DELETE", token });
      setGuides(r.guides);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <div className="cal76-guides">
      <h4>מדריכים משובצים</h4>
      {guides.length === 0 ? (
        <p className="hint">עוד לא שובצו מדריכים נוספים לפעולה הזאת.</p>
      ) : (
        <ul className="plain-list">
          {guides.map((g) => (
            <li key={g.userId}>
              <span>
                <strong>{g.name}</strong> · <span className={`cal76-rsvp cal76-rsvp-${g.status}`}>{RSVP_MARK[g.status]} {RSVP_LABEL[g.status]}</span>
                {g.note ? ` · ${g.note}` : ""}
              </span>
              <button type="button" className="btn btn-small" onClick={() => remove(g)} disabled={busy} aria-label={`הסרת ${g.name} מהפעולה`}>
                הסרה
              </button>
            </li>
          ))}
        </ul>
      )}
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {clash && (
        <div className="warn-box" role="alert">
          <p>{clash}</p>
          <button type="button" className="btn" onClick={() => add(true)} disabled={busy}>
            לשבץ בכל זאת
          </button>
        </div>
      )}
      {free.length > 0 && (
        <div className="inline-form">
          <Field label="שיבוץ מדריך נוסף" htmlFor={`gp-${ev.id}`}>
            <select id={`gp-${ev.id}`} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">בחרו מדריך</option>
              {free.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <button type="button" className="btn btn-primary" onClick={() => add(false)} disabled={busy || !pick}>
            שיבוץ
          </button>
        </div>
      )}
    </div>
  );
}
