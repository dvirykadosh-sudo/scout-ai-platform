"use client";

// שלב 77: ערכות ציוד (למשל "ערכת עזרה ראשונה" או "ערכת מחנה") עם בדיקת שלמות בלחיצה אחת מול המלאי הנוכחי.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fieldErrorLines } from "@/lib/api";
import type { Scope } from "@/lib/cb77";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { useToast } from "../Providers";
import { Field, Modal, Skeleton } from "../ui";
import { toInt, type Cupboard } from "./useCb";

interface KitLine {
  itemId: number;
  name: string;
  need: number;
  available: number;
  short: number;
  expiry: "expired" | "soon" | null;
  location?: string;
  ok: boolean;
  missing?: boolean;
}
interface Kit {
  id: number;
  scope: Scope;
  name: string;
  note: string;
  lastCheckedAt: string | null;
  lastCheckedBy: string;
  lastOk: boolean | null;
  can: { edit: boolean };
  lines: KitLine[];
  complete: boolean;
}
interface EditLine {
  itemId: string;
  qty: string;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" }) : "");

export function Kits({ cb, onOpen }: { cb: Cupboard; onOpen: (id: number) => void }) {
  const toast = useToast();
  const { token, me, items } = cb;
  const [kits, setKits] = useState<Kit[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Kit | "new" | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // טופס עריכה
  const [scope, setScope] = useState<Scope>("mine");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<EditLine[]>([{ itemId: "", qty: "1" }]);
  const [errs, setErrs] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setKits((await api<{ kits: Kit[] }>("/api/cupboard/kits", { token })).kits);
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, items]);

  const openEditor = (k: Kit | "new") => {
    setErrs([]);
    setEditing(k);
    if (k === "new") {
      setScope(me?.can.editTribe ? "tribe" : "mine");
      setName("");
      setNote("");
      setLines([{ itemId: "", qty: "1" }]);
    } else {
      setScope(k.scope);
      setName(k.name);
      setNote(k.note);
      setLines(k.lines.filter((l) => !l.missing).map((l) => ({ itemId: String(l.itemId), qty: String(l.need) })));
    }
  };

  const options = items.filter((i) => !i.archived && (scope === "mine" || i.scope === "tribe"));

  const save = async () => {
    if (!token) return;
    setBusy(true);
    setErrs([]);
    const clean = lines.filter((l) => l.itemId).map((l) => ({ itemId: Number(l.itemId), qty: Math.max(1, toInt(l.qty, 1)) }));
    try {
      if (editing === "new") await api("/api/cupboard/kits", { method: "POST", token, body: { scope, name: name.trim(), ...(note.trim() ? { note: note.trim() } : {}), lines: clean } });
      else if (editing) await api(`/api/cupboard/kits/${editing.id}`, { method: "PUT", token, body: { name: name.trim(), note: note.trim(), lines: clean } });
      toast("הערכה נשמרה", { kind: "success" });
      setEditing(null);
      await load();
    } catch (e) {
      const f = fieldErrorLines(e);
      setErrs(f.length ? f : [errorMessage(e)]);
    }
    setBusy(false);
  };

  const check = async (k: Kit) => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<Kit>(`/api/cupboard/kits/${k.id}/check`, { method: "POST", token });
      setKits((all) => (all ?? []).map((x) => (x.id === r.id ? r : x)));
      toast(r.complete ? `"${r.name}" שלמה` : `ב"${r.name}" חסר ציוד`, { kind: r.complete ? "success" : "error" });
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  if (!kits && !err) return <Skeleton lines={4} label="טוען ערכות" />;

  return (
    <div className="cb77-stack">
      <section className="card glass">
        <p className="hint">ערכה היא רשימה קבועה של ציוד שיוצאת יחד (עזרה ראשונה, מחנה, אומנות). בלחיצה אחת בודקים אם יש בארון כל מה שצריך, ומי בדק ומתי.</p>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => openEditor("new")}>
            ערכה חדשה
          </button>
        </div>
      </section>

      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      {kits && kits.length === 0 && (
        <section className="card glass">
          <p className="hint">עוד אין ערכות. צרו את הראשונה: בחרו פריטים מהארון וכמה מכל אחד.</p>
        </section>
      )}

      {kits?.map((k) => (
        <section key={k.id} className="card glass" aria-labelledby={`kit-${k.id}`}>
          <div className="cb77-kit-head">
            <h2 id={`kit-${k.id}`} className="section-title">
              {k.name}
            </h2>
            <span className="chip">{k.scope === "tribe" ? "של השבט" : "אישית"}</span>
            {k.lastOk !== null && <span className={`chip ${k.lastOk ? "chip-accent" : "cb77-warn"}`}>{k.lastOk ? "נבדקה: שלמה" : "נבדקה: חסר"}</span>}
          </div>
          {k.note && <p className="hint">{k.note}</p>}
          <p className={k.complete ? "" : "cb77-short"} role="status">
            <strong>{k.complete ? "הערכה שלמה לפי המלאי עכשיו." : `חסר ציוד: ${k.lines.filter((l) => !l.ok).length} שורות.`}</strong>
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label={`תוכן הערכה ${k.name}`}>
            <table>
              <caption className="sr-only">{`תוכן הערכה ${k.name}`}</caption>
              <thead>
                <tr>
                  <th scope="col">פריט</th>
                  <th scope="col">צריך</th>
                  <th scope="col">פנוי</th>
                  <th scope="col">מצב</th>
                </tr>
              </thead>
              <tbody>
                {k.lines.map((l) => (
                  <tr key={l.itemId}>
                    <th scope="row">
                      {l.missing ? (
                        l.name
                      ) : (
                        <button type="button" className="link-btn" onClick={() => onOpen(l.itemId)}>
                          {l.name}
                        </button>
                      )}
                      {l.location && <div className="hint">{l.location}</div>}
                    </th>
                    <td>{l.need}</td>
                    <td>{l.available}</td>
                    <td>{l.ok ? "תקין" : l.expiry === "expired" ? "פג תוקף" : `חסרות ${l.short}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {k.lastCheckedAt && (
            <p className="hint">
              נבדקה לאחרונה {when(k.lastCheckedAt)}
              {k.lastCheckedBy ? ` על ידי ${k.lastCheckedBy}` : ""}.
            </p>
          )}
          <div className="actions">
            <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => void check(k)}>
              בדיקת שלמות
            </button>
            {k.can.edit && (
              <>
                <button type="button" className="btn btn-small" onClick={() => openEditor(k)}>
                  עריכה
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() =>
                    setConfirm({
                      title: "מחיקת ערכה",
                      message: `למחוק את הערכה "${k.name}"? הפריטים עצמם נשארים בארון.`,
                      confirmLabel: "מחיקה",
                      danger: true,
                      run: async () => {
                        try {
                          await api(`/api/cupboard/kits/${k.id}`, { method: "DELETE", token });
                          await load();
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
          </div>
        </section>
      ))}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "ערכה חדשה" : "עריכת ערכה"}
        wide
        footer={
          <>
            <button type="button" className="btn btn-primary" disabled={busy || name.trim().length < 2 || lines.every((l) => !l.itemId)} onClick={() => void save()}>
              {busy ? "שומר..." : "שמירה"}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              ביטול
            </button>
          </>
        }
      >
        {errs.length > 0 && (
          <div className="error-box" role="alert">
            <ul className="plain-list">
              {errs.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="form-grid">
          {editing === "new" && (
            <Field label="של מי" htmlFor="kit-scope" hint={scope === "tribe" ? "ערכה של השבט יכולה להכיל רק פריטי שבט" : "רק אתם רואים"} className="span-2">
              <select
                id="kit-scope"
                value={scope}
                disabled={!me?.can.editTribe}
                onChange={(e) => {
                  setScope(e.target.value as Scope);
                  setLines([{ itemId: "", qty: "1" }]);
                }}
              >
                {me?.can.editTribe && <option value="tribe">ערכה של השבט</option>}
                <option value="mine">ערכה אישית</option>
              </select>
            </Field>
          )}
          <Field label="שם הערכה" htmlFor="kit-name" className="span-2">
            <input id="kit-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </Field>
          <Field label="הערה" htmlFor="kit-note" className="span-2">
            <input id="kit-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <fieldset className="cb77-fieldset">
          <legend>מה בערכה</legend>
          {lines.map((l, i) => (
            <div key={i} className="cb77-kit-line">
              <Field label={`פריט ${i + 1}`} htmlFor={`kl-i-${i}`}>
                <select id={`kl-i-${i}`} value={l.itemId} onChange={(e) => setLines((all) => all.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
                  <option value="">בחרו פריט</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id} disabled={lines.some((x, j) => j !== i && x.itemId === String(o.id))}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="כמות" htmlFor={`kl-q-${i}`}>
                <input id={`kl-q-${i}`} type="number" inputMode="numeric" min={1} value={l.qty} onChange={(e) => setLines((all) => all.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
              </Field>
              {lines.length > 1 && (
                <button type="button" className="btn btn-small" onClick={() => setLines((all) => all.filter((_, j) => j !== i))} aria-label={`הסרת שורה ${i + 1}`}>
                  הסרה
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn btn-small" disabled={lines.length >= 60} onClick={() => setLines((all) => [...all, { itemId: "", qty: "1" }])}>
            הוספת שורה
          </button>
        </fieldset>
      </Modal>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
