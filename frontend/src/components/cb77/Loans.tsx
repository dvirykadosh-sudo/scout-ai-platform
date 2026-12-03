"use client";

// שלב 77: מי לקח מה, ועד מתי. החזרה (תקין, פגום, אבד) ודחיית מועד.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { CbLoan } from "@/lib/cb77";
import { useToast } from "../Providers";
import { Field, Skeleton } from "../ui";
import { inDays, toInt, type Cupboard } from "./useCb";

const dateHe = (s: string | null) => (s ? new Date(`${s.slice(0, 10)}T12:00:00Z`).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit", timeZone: "UTC" }) : "ללא מועד");

export function Loans({ cb, onOpen }: { cb: Cupboard; onOpen: (id: number) => void }) {
  const toast = useToast();
  const { token } = cb;
  const [loans, setLoans] = useState<CbLoan[] | null>(null);
  const [all, setAll] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ret, setRet] = useState<{ id: number; ok: string; damaged: string; lost: string } | null>(null);
  const [due, setDue] = useState<{ id: number; date: string } | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLoans((await api<{ loans: CbLoan[] }>(`/api/cupboard/loans${all ? "?status=all" : ""}`, { token })).loans);
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token, all]);

  useEffect(() => {
    void load();
  }, [load, cb.items]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      toast(ok, { kind: "success" });
      setRet(null);
      setDue(null);
      await Promise.all([load(), cb.reload()]);
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  if (!loans && !err) return <Skeleton lines={4} label="טוען השאלות" />;
  const shown = (loans ?? []).filter((l) => !onlyMine || l.mine);
  const open = shown.filter((l) => !l.returnedAt);
  const overdue = open.filter((l) => l.overdue).length;

  return (
    <div className="cb77-stack">
      <section className="card glass" aria-label="סינון השאלות">
        <div className="actions">
          <label className="check">
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
            <span>רק השאלות שלי</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            <span>כולל מה שכבר הוחזר</span>
          </label>
        </div>
        <p className="hint" role="status">
          {open.length === 0 ? "אין כרגע השאלות פתוחות." : `${open.length} השאלות פתוחות${overdue ? `, ${overdue} באיחור` : ""}.`} כדי להשאיל, פותחים פריט ברשימת המלאי.
        </p>
      </section>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="plain-list cb77-rows card glass" aria-label="השאלות">
          {shown.map((l) => (
            <li key={l.id} className={l.returnedAt ? "cb77-done" : ""}>
              <div className="cb77-loan">
                <button type="button" className="link-btn" onClick={() => onOpen(l.itemId)}>
                  {l.itemName}
                </button>
                <span>
                  {l.returnedAt ? `${l.borrower} לקח/ה ${l.qty}: חזרו תקינות ${l.returnedQty - l.damaged - l.lost}, פגומות ${l.damaged}, אבדו ${l.lost}` : `${l.outstanding} מתוך ${l.qty} אצל ${l.borrower}`}
                  {!l.returnedAt && <> · עד {dateHe(l.dueAt)}</>} {l.overdue && <span className="chip cb77-warn">באיחור</span>}
                  {l.scope === "mine" && <span className="chip"> אישי</span>}
                </span>
                {l.note && <span className="hint">{l.note}</span>}
              </div>
              {l.canReturn && (
                <div className="actions">
                  <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => setRet({ id: l.id, ok: String(l.outstanding), damaged: "0", lost: "0" })}>
                    רישום החזרה
                  </button>
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => setDue({ id: l.id, date: l.dueAt ?? inDays(cb.me?.today ?? new Date().toISOString().slice(0, 10), 7) })}>
                    דחיית מועד
                  </button>
                </div>
              )}
              {ret?.id === l.id && (
                <form
                  className="cb77-return"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(() => api(`/api/cupboard/loans/${l.id}/return`, { method: "POST", token, body: { ok: toInt(ret.ok), damaged: toInt(ret.damaged), lost: toInt(ret.lost) } }), "ההחזרה נרשמה");
                  }}
                >
                  <Field label="חזרו תקינות" htmlFor={`lr-ok-${l.id}`}>
                    <input id={`lr-ok-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.ok} onChange={(e) => setRet({ ...ret, ok: e.target.value })} />
                  </Field>
                  <Field label="חזרו פגומות" htmlFor={`lr-d-${l.id}`}>
                    <input id={`lr-d-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.damaged} onChange={(e) => setRet({ ...ret, damaged: e.target.value })} />
                  </Field>
                  <Field label="לא חזרו (אבדו)" htmlFor={`lr-l-${l.id}`}>
                    <input id={`lr-l-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.lost} onChange={(e) => setRet({ ...ret, lost: e.target.value })} />
                  </Field>
                  <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
                    אישור
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setRet(null)}>
                    ביטול
                  </button>
                </form>
              )}
              {due?.id === l.id && (
                <form
                  className="cb77-return"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(() => api(`/api/cupboard/loans/${l.id}`, { method: "PATCH", token, body: { dueAt: due.date || null } }), "מועד ההחזרה עודכן");
                  }}
                >
                  <Field label="להחזיר עד" htmlFor={`ld-${l.id}`}>
                    <input id={`ld-${l.id}`} type="date" value={due.date} min={cb.me?.today} onChange={(e) => setDue({ ...due, date: e.target.value })} />
                  </Field>
                  <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
                    שמירה
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setDue(null)}>
                    ביטול
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
