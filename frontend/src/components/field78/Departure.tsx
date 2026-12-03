"use client";

// שלב 78: רשימת יציאה עם חתימה דיגיטלית של האחראי. אי אפשר לחתום לפני שכל הסעיפים מסומנים. החתימה נרשמת ביומן, והצוות בחדר מקבל הודעה.
// החתימה נשמרת במכשיר בלבד (ולא בשרת), ואפשר להעתיק או להדפיס אותה כראיה.
import { useState } from "react";
import { DEPARTURE_DEFAULT, canSign, type Signoff } from "@/lib/field78";
import { useToast } from "../Providers";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { hhmm, str, useLocal } from "./store";

interface State {
  items: string[];
  checked: boolean[];
  by: string;
  signed: Signoff | null;
}
const INIT: State = { items: DEPARTURE_DEFAULT, checked: DEPARTURE_DEFAULT.map(() => false), by: "", signed: null };

const clean = (raw: unknown): State => {
  const o = (raw ?? {}) as Partial<State>;
  const items = Array.isArray(o.items) ? o.items.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).filter(Boolean).slice(0, 20) : [];
  if (!items.length) return INIT;
  const checked = items.map((_, i) => Array.isArray(o.checked) && o.checked[i] === true);
  const sg = o.signed;
  const signed = sg && typeof sg.by === "string" && typeof sg.at === "number" ? { by: sg.by.slice(0, 40), at: sg.at, checked: Number(sg.checked) || 0, total: Number(sg.total) || 0 } : null;
  return { items, checked, by: str(o.by, 40), signed };
};

export function Departure() {
  const f = useField78();
  const toast = useToast();
  const [s, setS, ready] = useLocal<State>(`scout.f78.depart.${f.activityId}`, INIT, clean);
  const [extra, setExtra] = useState("");
  const done = s.checked.filter(Boolean).length;

  const toggle = (i: number, v: boolean) => setS((p) => ({ ...p, checked: p.checked.map((x, j) => (j === i ? v : x)), signed: null })); // שינוי אחרי חתימה מבטל אותה
  const add = () => {
    const t = extra.trim().slice(0, 120);
    if (!t || s.items.length >= 20) return;
    setS((p) => ({ ...p, items: [...p.items, t], checked: [...p.checked, false], signed: null }));
    setExtra("");
  };
  const sign = () => {
    if (!canSign(s.checked, s.by)) return;
    const sg: Signoff = { by: s.by.trim(), at: Date.now(), checked: done, total: s.items.length };
    setS((p) => ({ ...p, signed: sg }));
    f.log("departure", `אישור יציאה נחתם על ידי ${sg.by} (${sg.checked} מתוך ${sg.total} סעיפים)`);
    void f.sendAlert("departed");
    toast("אישור היציאה נחתם", { kind: "success" });
  };
  const copy = async () => {
    if (!s.signed) return;
    const text = [`אישור יציאה: ${f.title}`, `נחתם על ידי ${s.signed.by} בשעה ${hhmm(s.signed.at)}`, ...s.items.map((x, i) => `${s.checked[i] ? "✓" : "✗"} ${x}`)].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("האישור הועתק", { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק. אפשר לסמן ולהעתיק ידנית", { kind: "error" });
    }
  };

  if (!ready) return null;
  return (
    <div className="f69-body">
      <p className="hint">בודקים כל סעיף לפני שיוצאים. האחראי חותם בשמו, והחתימה נרשמת ביומן ומודיעה לצוות בחדר. כל שינוי בסעיף אחרי החתימה מבטל אותה.</p>
      <ul className="plain-list f78-check" aria-label="סעיפי היציאה">
        {s.items.map((it, i) => (
          <li key={`${i}-${it}`}>
            <label className="check">
              <input type="checkbox" checked={s.checked[i] ?? false} onChange={(e) => toggle(i, e.target.checked)} />
              <span>{it}</span>
            </label>
          </li>
        ))}
      </ul>
      <p role="status">
        סומנו {done} מתוך {s.items.length}.
      </p>
      <div className="f78-inline">
        <label className="f69-field">
          <span>סעיף נוסף של השבט</span>
          <input value={extra} maxLength={120} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        </label>
        <button type="button" className="btn btn-small" disabled={!extra.trim() || s.items.length >= 20} onClick={add}>
          הוספה
        </button>
      </div>

      {s.signed ? (
        <div className="f78-signed" role="status">
          <strong>
            נחתם על ידי {s.signed.by} בשעה {hhmm(s.signed.at)}
          </strong>
          <div className="actions">
            <button type="button" className="btn btn-small" onClick={() => void copy()}>
              העתקת האישור
            </button>
            <button type="button" className="btn btn-small" onClick={() => setS((p) => ({ ...p, signed: null, checked: p.checked.map(() => false) }))}>
              התחלה מחדש
            </button>
          </div>
        </div>
      ) : (
        <>
          <Field label="שם האחראי החותם" htmlFor="dep-by">
            <input id="dep-by" value={s.by} maxLength={40} onChange={(e) => setS((p) => ({ ...p, by: e.target.value }))} autoComplete="off" />
          </Field>
          <div className="actions">
            <button type="button" className="btn btn-primary field-btn" disabled={!canSign(s.checked, s.by)} onClick={sign}>
              חתימה ואישור יציאה
            </button>
          </div>
          {!canSign(s.checked, s.by) && <p className="hint">החתימה נפתחת כשכל הסעיפים מסומנים ויש שם.</p>}
        </>
      )}
    </div>
  );
}
