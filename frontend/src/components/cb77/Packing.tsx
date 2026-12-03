"use client";

// שלב 77: רשימת אריזה לטיול או מחנה, מהפעולות שבטווח ומערכות שנבחרו, ורשימות שמורות עם סימון.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { useToast } from "../Providers";
import { Field } from "../ui";
import { inDays, toInt, type Cupboard } from "./useCb";

interface PackLine {
  text: string;
  qty: number;
  activities: string[];
  inStock: boolean;
  short?: number;
  location: string;
  source: "activity" | "kit";
}
interface Pack {
  from: string;
  to: string;
  groupSize: number;
  events: number;
  lines: PackLine[];
}
interface ListItem {
  id: string;
  text: string;
  qty?: number;
  done?: boolean;
  note?: string;
}
interface Checklist {
  id: number;
  name: string;
  from: string | null;
  to: string | null;
  items: ListItem[];
  done: number;
  total: number;
}
interface KitLite {
  id: number;
  name: string;
}

export function Packing({ cb }: { cb: Cupboard }) {
  const toast = useToast();
  const { token, me } = cb;
  const today = me?.today ?? "";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [size, setSize] = useState("20");
  const [kits, setKits] = useState<KitLite[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [pack, setPack] = useState<Pack | null>(null);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<Checklist[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  useEffect(() => {
    if (today && !from) {
      setFrom(today);
      setTo(inDays(today, 2));
    }
  }, [today, from]);

  const loadSaved = useCallback(async () => {
    if (!token) return;
    try {
      setSaved((await api<{ checklists: Checklist[] }>("/api/cupboard/checklists", { token })).checklists);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token]);

  useEffect(() => {
    void loadSaved();
    if (token) api<{ kits: KitLite[] }>("/api/cupboard/kits", { token }).then((r) => setKits(r.kits)).catch(() => undefined);
  }, [token, loadSaved]);

  const build = async () => {
    if (!token) return;
    setBusy(true);
    setErr("");
    try {
      const p = new URLSearchParams({ from, to, groupSize: String(Math.min(300, Math.max(1, toInt(size, 20)))) });
      if (picked.length) p.set("kits", picked.join(","));
      setPack(await api<Pack>(`/api/cupboard/packing?${p.toString()}`, { token }));
      setTicks({});
      setName(`אריזה ${from}`);
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  const save = async () => {
    if (!token || !pack) return;
    setBusy(true);
    setErr("");
    try {
      const items: ListItem[] = pack.lines.slice(0, 150).map((l, i) => ({
        id: `p${i}`,
        text: l.text.slice(0, 120),
        qty: Math.max(1, l.qty),
        done: !!ticks[`${l.source}:${l.text}`],
        ...(l.location ? { note: l.location.slice(0, 120) } : {}),
      }));
      await api("/api/cupboard/checklists", { method: "POST", token, body: { name: name.trim() || `אריזה ${from}`, from: pack.from, to: pack.to, items } });
      toast("הרשימה נשמרה", { kind: "success" });
      await loadSaved();
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  const toggleSaved = async (c: Checklist, itemId: string) => {
    const items = c.items.map((i) => (i.id === itemId ? { ...i, done: !i.done } : i));
    // מעדכנים מיד במסך, ומחזירים אם השרת סירב
    setSaved((s) => s.map((x) => (x.id === c.id ? { ...x, items, done: items.filter((i) => i.done).length } : x)));
    try {
      await api(`/api/cupboard/checklists/${c.id}`, { method: "PUT", token, body: { items } });
    } catch (e) {
      setErr(errorMessage(e));
      void loadSaved();
    }
  };

  return (
    <div className="cb77-stack">
      <form
        className="card glass cb77-form"
        aria-label="רשימת אריזה חדשה"
        onSubmit={(e) => {
          e.preventDefault();
          void build();
        }}
      >
        <h2 className="section-title">רשימת אריזה חדשה</h2>
        <p className="hint">בחרו את ימי הטיול או המחנה. הרשימה נבנית מהפעולות ששיבצתם ביומן בימים האלה, ומערכות שתבחרו.</p>
        <div className="form-grid">
          <Field label="מתאריך" htmlFor="pk-from">
            <input id="pk-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="עד תאריך" htmlFor="pk-to">
            <input id="pk-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="כמה חניכים" htmlFor="pk-size">
            <input id="pk-size" type="number" inputMode="numeric" min={1} max={300} value={size} onChange={(e) => setSize(e.target.value)} />
          </Field>
        </div>
        {kits.length > 0 && (
          <fieldset className="cb77-fieldset">
            <legend>להוסיף ערכות</legend>
            {kits.map((k) => (
              <label key={k.id} className="check">
                <input type="checkbox" checked={picked.includes(k.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, k.id] : p.filter((x) => x !== k.id)))} />
                <span>{k.name}</span>
              </label>
            ))}
          </fieldset>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || !from || !to}>
          בניית הרשימה
        </button>
      </form>

      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      {pack && (
        <section className="card glass printable" aria-labelledby="pk-h">
          <h2 id="pk-h" className="section-title">
            לאריזה: {pack.from} עד {pack.to}
          </h2>
          <p className="hint" role="status">
            {pack.lines.length === 0 ? (pack.events === 0 ? "אין פעולות ביומן בטווח הזה, ולא נבחרו ערכות." : "לפעולות בטווח אין רשימת ציוד. הוסיפו אחת או בחרו ערכה.") : `${pack.lines.length} פריטים מ-${pack.events} פעולות.`}
          </p>
          {pack.lines.length > 0 && (
            <ul className="plain-list cb77-pack">
              {pack.lines.map((l) => {
                const key = `${l.source}:${l.text}`;
                return (
                  <li key={key}>
                    <label className="check">
                      <input type="checkbox" checked={!!ticks[key]} onChange={(e) => setTicks((t) => ({ ...t, [key]: e.target.checked }))} />
                      <span>
                        <strong>{l.text}</strong> × {l.qty}
                        {!l.inStock && <span className="chip cb77-warn"> חסר {l.short}</span>}
                        {l.location && <span className="hint"> · {l.location}</span>}
                        {l.activities.length > 0 && <span className="hint"> · {l.activities.join(", ")}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {pack.lines.length > 0 && (
            <div className="actions no-print">
              <Field label="שם לרשימה השמורה" htmlFor="pk-name">
                <input id="pk-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              </Field>
              <button type="button" className="btn btn-primary" disabled={busy || name.trim().length < 2} onClick={() => void save()}>
                שמירה כרשימה
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                הדפסה
              </button>
            </div>
          )}
        </section>
      )}

      <section className="card glass" aria-labelledby="pk-saved">
        <h2 id="pk-saved" className="section-title">
          רשימות שמורות
        </h2>
        {saved.length === 0 ? (
          <p className="hint">עוד לא שמרתם רשימה. אחרי שתבנו רשימה אפשר לשמור אותה ולסמן בה בזמן האריזה, גם מהטלפון.</p>
        ) : (
          <ul className="plain-list cb77-rows">
            {saved.map((c) => (
              <li key={c.id}>
                <div className="cb77-loan">
                  <button type="button" className="link-btn" aria-expanded={openId === c.id} onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                    {c.name}
                  </button>
                  <span className="hint">
                    {c.done} מתוך {c.total} נארזו{c.from ? ` · ${c.from}${c.to && c.to !== c.from ? ` עד ${c.to}` : ""}` : ""}
                  </span>
                </div>
                {openId === c.id && (
                  <>
                    <ul className="plain-list cb77-pack">
                      {c.items.map((i) => (
                        <li key={i.id}>
                          <label className="check">
                            <input type="checkbox" checked={!!i.done} onChange={() => void toggleSaved(c, i.id)} />
                            <span className={i.done ? "cb77-struck" : ""}>
                              {i.text}
                              {i.qty ? ` × ${i.qty}` : ""}
                              {i.note ? <span className="hint"> · {i.note}</span> : null}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      className="btn btn-small btn-danger"
                      onClick={() =>
                        setConfirm({
                          title: "מחיקת רשימה",
                          message: `למחוק את הרשימה "${c.name}"?`,
                          confirmLabel: "מחיקה",
                          danger: true,
                          run: async () => {
                            try {
                              await api(`/api/cupboard/checklists/${c.id}`, { method: "DELETE", token });
                              setOpenId(null);
                              await loadSaved();
                            } catch (e) {
                              setErr(errorMessage(e));
                            }
                          },
                        })
                      }
                    >
                      מחיקה
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
