"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { dayLabel, type CalEvent } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Modal } from "../ui";

interface Suggestion {
  id: number;
  title: string;
  durationMin: number;
  ageGroup: string;
  leadingValue: string;
  missing: string[];
  reasons: string[];
}

/** החלפת פעולה ביום בלחיצה: הצעות שנכנסות בזמן, לפי הציוד שיש בארון. השעה, החדר והציוד שנקבעו נשארים. */
export function SwapModal({ ev, onClose, onDone }: { ev: CalEvent | null; onClose: () => void; onDone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<Suggestion[] | null>(null);
  const [win, setWin] = useState(0);
  const [catalog, setCatalog] = useState<{ id: string; label: string }[]>([]);
  const [have, setHave] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [clash, setClash] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ev) return;
    setHave([]);
    setErr("");
    setClash(null);
    api<{ id: string; label: string }[]>("/api/gear")
      .then(setCatalog)
      .catch(() => setCatalog([]));
  }, [ev]);

  const load = useCallback(() => {
    if (!ev) return;
    setList(null);
    api<{ window: number; suggestions: Suggestion[] }>(`/api/me/schedule/${ev.id}/swap${have.length ? `?have=${have.join(",")}` : ""}`, { token, cache: "no-store" })
      .then((r) => {
        setList(r.suggestions);
        setWin(r.window);
      })
      .catch((e) => {
        setErr(errorMessage(e));
        setList([]);
      });
  }, [ev, token, have]);
  useEffect(load, [load]);

  const swap = async (s: Suggestion, force = false) => {
    if (!ev) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/me/schedule/${ev.id}/swap`, { method: "POST", token, body: { activityId: s.id, ...(force ? { force: true } : {}) } });
      toast(`הפעולה הוחלפה ל"${s.title}"`, { kind: "success" });
      onDone();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === "RESOURCE_CLASH") setClash({ id: s.id, text: e.message });
      else setErr(errorMessage(e));
    }
    setBusy(false);
  };

  return (
    <Modal open={!!ev} onClose={onClose} title={ev ? `החלפת פעולה: ${ev.title}` : "החלפת פעולה"} wide footer={<button type="button" className="btn" onClick={onClose}>סגירה</button>}>
      {ev && (
        <>
          <p>
            {dayLabel(ev.date)}
            {ev.time ? ` · ${ev.time}` : ""} · חלון של {win || ev.durationMin || 60} דקות. ההצעות נכנסות בזמן, ומסודרות לפי התאמה לשכבה ולציוד.
          </p>
          {catalog.length > 0 && (
            <fieldset className="grade-picker">
              <legend>מה יש לכם בארון עכשיו? (לא חובה)</legend>
              <div className="grade-options">
                {catalog.map((g) => (
                  <label key={g.id} className="check">
                    <input type="checkbox" checked={have.includes(g.id)} onChange={() => setHave((h) => (h.includes(g.id) ? h.filter((x) => x !== g.id) : [...h, g.id]))} />
                    <span>{g.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {err && (
            <p className="error-box" role="alert">
              {err}
            </p>
          )}
          {clash && (
            <div className="warn-box" role="alert">
              <p>{clash.text}</p>
              <button type="button" className="btn" disabled={busy} onClick={() => list && swap(list.find((x) => x.id === clash.id)!, true)}>
                להחליף בכל זאת
              </button>
            </div>
          )}
          {!list && <p role="status">מחפש פעולות מתאימות...</p>}
          {list && list.length === 0 && !err && <p>לא נמצאו פעולות שנכנסות בחלון הזמן הזה.</p>}
          <ul className="suggest-list cal76-swap">
            {list?.map((s) => (
              <li key={s.id}>
                <div className="cal76-swap-main">
                  <strong>
                    <Link href={`/library/${s.id}`}>{s.title}</Link>
                  </strong>
                  <span className="hint">
                    {s.durationMin} דק׳ · {s.ageGroup}
                    {s.leadingValue ? ` · ${s.leadingValue}` : ""}
                  </span>
                  <ul className="cal76-reasons">
                    {s.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
                <button type="button" className="btn btn-primary" onClick={() => swap(s)} disabled={busy}>
                  החלפה<span className="sr-only"> ל{s.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
