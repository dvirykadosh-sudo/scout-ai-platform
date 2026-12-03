"use client";

// שלב 77: כרטיס פריט. כמויות, התאמה, מצב (פגום, תוקן, אבד), השאלה והחזרה, קוד QR והיסטוריה מלאה.
import { qrDataUrl } from "@/lib/qr";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { CONDITION_LABEL, STOCK_LABEL, eventText, expiryText, fmtMoney, itemUrl, type CbEvent, type CbItem } from "@/lib/cb77";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { useToast } from "../Providers";
import { Field, Modal, Skeleton } from "../ui";
import { ItemPhoto } from "./Photo";
import { inDays, toInt, type Cupboard } from "./useCb";

interface DetailLoan {
  id: number;
  borrower: string;
  qty: number;
  outstanding: number;
  mine: boolean;
  takenAt: string;
  dueAt: string | null;
  returnedAt: string | null;
  overdue: boolean;
  damaged: number;
  lost: number;
}
interface Detail {
  item: CbItem;
  history: CbEvent[];
  loans: DetailLoan[];
  kits: { id: number; name: string; qty: number }[];
}

const ADJUST = [
  ["buy", "נקנו או נוספו", 1, "bought"],
  ["use", "נצרכו (נגמרו בשימוש)", -1, "used"],
  ["found", "נמצאו", 1, "found"],
  ["fix", "תיקון כמות (למשל ספירה שגויה)", 0, "other"],
] as const;
const COND = [
  ["damaged", "סימון כפגומות"],
  ["fixed", "תוקנו"],
  ["lost", "אבדו"],
  ["discard", "נזרקו (פגומות)"],
] as const;

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
};

export function ItemDetail({ id, onClose, cb, onEdit }: { id: number | null; onClose: () => void; cb: Cupboard; onEdit: (i: CbItem) => void }) {
  const toast = useToast();
  const { token } = cb;
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // טפסים
  const [adjKind, setAdjKind] = useState<(typeof ADJUST)[number][0]>("buy");
  const [adjN, setAdjN] = useState("1");
  const [adjNote, setAdjNote] = useState("");
  const [cond, setCond] = useState<(typeof COND)[number][0]>("damaged");
  const [condN, setCondN] = useState("1");
  const [condNote, setCondNote] = useState("");
  const [loanN, setLoanN] = useState("1");
  const [loanDue, setLoanDue] = useState("");
  const [loanWho, setLoanWho] = useState("");
  const [loanNote, setLoanNote] = useState("");
  const [ret, setRet] = useState<{ id: number; ok: string; damaged: string; lost: string } | null>(null);

  const load = useCallback(async () => {
    if (!token || id === null) return;
    try {
      setD(await api<Detail>(`/api/cupboard/items/${id}`, { token }));
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token, id]);

  useEffect(() => {
    setD(null);
    setErr("");
    setRet(null);
    setAdjN("1");
    setCondN("1");
    setLoanN("1");
    setLoanWho("");
    setLoanNote("");
    setLoanDue(cb.me ? inDays(cb.me.today, 7) : "");
    if (id !== null) void load();
  }, [id, load, cb.me]);

  useEffect(() => {
    if (id === null) return;
    qrDataUrl(itemUrl(window.location.origin, id), { width: 180, margin: 1, errorCorrectionLevel: "M" })
      .then(setQr)
      .catch(() => setQr(""));
  }, [id]);

  /** מריץ פעולה, מרענן את הכרטיס ואת הרשימה, ומציג הודעה. */
  const act = async (run: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setErr("");
    try {
      await run();
      toast(ok, { kind: "success" });
      await cb.reload(); // אחרי הרענון הרשימה משתנה, וזה מרענן גם את הכרטיס (האפקט שלמטה)
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  // כשהרשימה מתרעננת (אחרי פעולה, או עריכה במסך אחר) מרעננים גם את הכרטיס הפתוח
  useEffect(() => {
    if (id !== null && d) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cb.items]);

  const it = d?.item;
  const post = (path: string, body: unknown, method = "POST") => api(path, { method, token, body });

  const adjust = () => {
    const kind = ADJUST.find((a) => a[0] === adjKind)!;
    const n = toInt(adjN, 0);
    const delta = kind[2] === 0 ? n : kind[2] * Math.abs(n);
    void act(() => post(`/api/cupboard/items/${id}/adjust`, { delta, reason: kind[3], ...(adjNote.trim() ? { note: adjNote.trim() } : {}) }), "הכמות עודכנה").then(() => setAdjNote(""));
  };

  const open = id !== null;
  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title={it ? it.name : "פריט בארון"}
      wide
      footer={
        <>
          {it?.can.edit && (
            <button type="button" className="btn" onClick={() => onEdit(it)}>
              עריכת פרטים
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            סגירה
          </button>
        </>
      }
    >
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!d && !err && <Skeleton lines={5} label="טוען את הפריט" />}
      {d && it && (
        <div className="cb77-detail">
          <section className="cb77-head" aria-label="פרטי הפריט">
            <ItemPhoto id={it.id} v={it.photoV} token={token} size={96} alt={`תמונה של ${it.name}`} />
            <div>
              <ul className="chips" aria-label="מצב הפריט">
                <li className={`chip ${it.stock === "ok" ? "chip-accent" : "cb77-warn"}`}>{STOCK_LABEL[it.stock]}</li>
                {it.condition !== "ok" && <li className="chip cb77-warn">{CONDITION_LABEL[it.condition]}</li>}
                {it.expiry && <li className="chip cb77-warn">{expiryText(it)}</li>}
                <li className="chip">{it.scope === "tribe" ? "ארון השבט" : "ארון אישי"}</li>
                {it.groupLabel && <li className="chip">{it.groupLabel}</li>}
                {it.consumable && <li className="chip">מתכלה</li>}
                {it.archived && <li className="chip">בארכיון</li>}
              </ul>
              {it.location && (
                <p>
                  <strong>איפה:</strong> {it.location}
                </p>
              )}
              {it.price !== null && (
                <p>
                  <strong>מחיר ליחידה:</strong> {fmtMoney(it.price)}
                </p>
              )}
              {it.note && <p className="hint">{it.note}</p>}
            </div>
            {qr && (
              <figure className="cb77-qr">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img decoding="async" src={qr} alt={`קוד QR של ${it.name}`} width={96} height={96} />
                <figcaption className="hint">להדפסה: הטאב "תוויות"</figcaption>
              </figure>
            )}
          </section>

          <dl className="cb77-nums" aria-label="כמויות">
            <div>
              <dt>סך הכול</dt>
              <dd>{it.qty}</dd>
            </div>
            <div>
              <dt>פנויות</dt>
              <dd>{it.available}</dd>
            </div>
            <div>
              <dt>מושאלות</dt>
              <dd>{it.onLoan}</dd>
            </div>
            <div>
              <dt>פגומות</dt>
              <dd>{it.damaged}</dd>
            </div>
            <div>
              <dt>מינימום</dt>
              <dd>{it.min || "—"}</dd>
            </div>
          </dl>

          {it.can.borrow && !it.archived && (
            <form
              className="card glass cb77-form"
              aria-label="השאלה"
              onSubmit={(e) => {
                e.preventDefault();
                void act(
                  () => post("/api/cupboard/loans", { itemId: it.id, qty: toInt(loanN, 1), ...(loanDue ? { dueAt: loanDue } : {}), ...(loanWho.trim() ? { borrower: loanWho.trim() } : {}), ...(loanNote.trim() ? { note: loanNote.trim() } : {}) }),
                  "ההשאלה נרשמה",
                );
              }}
            >
              <h3 className="section-title">השאלה</h3>
              {it.available === 0 ? (
                <p className="hint">אין עכשיו יחידות פנויות להשאלה.</p>
              ) : (
                <div className="form-grid">
                  <Field label="כמה יחידות" htmlFor="cbd-ln" hint={`פנויות: ${it.available}`}>
                    <input id="cbd-ln" type="number" inputMode="numeric" min={1} max={it.available} value={loanN} onChange={(e) => setLoanN(e.target.value)} />
                  </Field>
                  <Field label="להחזיר עד" htmlFor="cbd-ld">
                    <input id="cbd-ld" type="date" value={loanDue} min={cb.me?.today} onChange={(e) => setLoanDue(e.target.value)} />
                  </Field>
                  {it.can.edit && (
                    <Field label="על שם (אם לא עליכם)" htmlFor="cbd-lw" hint="למשל: שישיית הנמרים">
                      <input id="cbd-lw" value={loanWho} maxLength={60} onChange={(e) => setLoanWho(e.target.value)} />
                    </Field>
                  )}
                  <Field label="הערה" htmlFor="cbd-lnote">
                    <input id="cbd-lnote" value={loanNote} maxLength={200} onChange={(e) => setLoanNote(e.target.value)} />
                  </Field>
                </div>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy || it.available === 0}>
                רישום השאלה
              </button>
            </form>
          )}

          {d.loans.some((l) => !l.returnedAt) && (
            <section className="card glass" aria-label="השאלות פתוחות">
              <h3 className="section-title">אצל מי זה עכשיו</h3>
              <ul className="plain-list cb77-rows">
                {d.loans
                  .filter((l) => !l.returnedAt)
                  .map((l) => (
                    <li key={l.id}>
                      <span>
                        <strong>{l.borrower}</strong>: {l.outstanding} יחידות{l.dueAt ? `, עד ${l.dueAt}` : ""} {l.overdue && <span className="chip cb77-warn">באיחור</span>}
                      </span>
                      {(l.mine || it.can.edit) && (
                        <button type="button" className="btn btn-small" onClick={() => setRet({ id: l.id, ok: String(l.outstanding), damaged: "0", lost: "0" })}>
                          רישום החזרה
                        </button>
                      )}
                      {ret?.id === l.id && (
                        <form
                          className="cb77-return"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void act(() => post(`/api/cupboard/loans/${l.id}/return`, { ok: toInt(ret.ok), damaged: toInt(ret.damaged), lost: toInt(ret.lost) }), "ההחזרה נרשמה").then(() => setRet(null));
                          }}
                        >
                          <Field label="חזרו תקינות" htmlFor={`cbd-r-ok-${l.id}`}>
                            <input id={`cbd-r-ok-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.ok} onChange={(e) => setRet({ ...ret, ok: e.target.value })} />
                          </Field>
                          <Field label="חזרו פגומות" htmlFor={`cbd-r-d-${l.id}`}>
                            <input id={`cbd-r-d-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.damaged} onChange={(e) => setRet({ ...ret, damaged: e.target.value })} />
                          </Field>
                          <Field label="לא חזרו (אבדו)" htmlFor={`cbd-r-l-${l.id}`}>
                            <input id={`cbd-r-l-${l.id}`} type="number" inputMode="numeric" min={0} value={ret.lost} onChange={(e) => setRet({ ...ret, lost: e.target.value })} />
                          </Field>
                          <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
                            אישור החזרה
                          </button>
                        </form>
                      )}
                    </li>
                  ))}
              </ul>
            </section>
          )}

          {it.can.edit && (
            <div className="cb77-two">
              <form
                className="card glass cb77-form"
                aria-label="התאמת כמות"
                onSubmit={(e) => {
                  e.preventDefault();
                  adjust();
                }}
              >
                <h3 className="section-title">התאמת כמות</h3>
                <Field label="מה קרה" htmlFor="cbd-ak">
                  <select id="cbd-ak" value={adjKind} onChange={(e) => setAdjKind(e.target.value as typeof adjKind)}>
                    {ADJUST.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={adjKind === "fix" ? "שינוי (אפשר מינוס)" : "כמה יחידות"} htmlFor="cbd-an">
                  <input id="cbd-an" type="number" inputMode="numeric" value={adjN} onChange={(e) => setAdjN(e.target.value)} />
                </Field>
                <Field label="הערה" htmlFor="cbd-anote">
                  <input id="cbd-anote" value={adjNote} maxLength={200} onChange={(e) => setAdjNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-small" disabled={busy || !toInt(adjN)}>
                  עדכון כמות
                </button>
              </form>
              <form
                className="card glass cb77-form"
                aria-label="מצב הפריט"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(() => post(`/api/cupboard/items/${id}/condition`, { action: cond, qty: Math.max(1, toInt(condN, 1)), ...(condNote.trim() ? { note: condNote.trim() } : {}) }), "המצב עודכן").then(() => setCondNote(""));
                }}
              >
                <h3 className="section-title">מצב הציוד</h3>
                <Field label="דיווח" htmlFor="cbd-ck">
                  <select id="cbd-ck" value={cond} onChange={(e) => setCond(e.target.value as typeof cond)}>
                    {COND.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="כמה יחידות" htmlFor="cbd-cn">
                  <input id="cbd-cn" type="number" inputMode="numeric" min={1} value={condN} onChange={(e) => setCondN(e.target.value)} />
                </Field>
                <Field label="הערה" htmlFor="cbd-cnote">
                  <input id="cbd-cnote" value={condNote} maxLength={200} onChange={(e) => setCondNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-small" disabled={busy}>
                  רישום
                </button>
              </form>
            </div>
          )}

          {d.kits.length > 0 && (
            <p className="hint">
              נמצא בערכות: {d.kits.map((k) => `${k.name} (${k.qty})`).join(", ")}
            </p>
          )}

          <section aria-label="היסטוריה" className="card glass">
            <h3 className="section-title">היסטוריה</h3>
            <ol className="plain-list cb77-history">
              {d.history.map((h) => (
                <li key={h.id}>
                  <span>
                    <strong>{eventText(h)}</strong>
                    {h.note ? `. ${h.note}` : ""}
                  </span>
                  <span className="hint">
                    {h.by ?? "—"} · {when(h.at)} · נשארו {h.qtyAfter}
                    {h.damagedAfter ? `, פגומות ${h.damagedAfter}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </section>

          {it.can.edit && (
            <div className="actions cb77-danger-zone">
              <button
                type="button"
                className="btn btn-small"
                disabled={busy}
                onClick={() => void act(() => post(`/api/cupboard/items/${it.id}`, { archived: !it.archived }, "PATCH"), it.archived ? "הפריט הוחזר מהארכיון" : "הפריט הועבר לארכיון")}
              >
                {it.archived ? "החזרה מהארכיון" : "העברה לארכיון"}
              </button>
              <button
                type="button"
                className="btn btn-small btn-danger"
                disabled={busy}
                onClick={() =>
                  setConfirm({
                    title: "מחיקת פריט",
                    message: `למחוק את "${it.name}" לצמיתות, כולל ההיסטוריה והתמונה שלו? אם רק אזל, עדיף להעביר לארכיון.`,
                    confirmLabel: "מחיקה",
                    danger: true,
                    run: async () => {
                      try {
                        await api(`/api/cupboard/items/${it.id}`, { method: "DELETE", token });
                        toast("הפריט נמחק", { kind: "success" });
                        await cb.reload();
                        onClose();
                      } catch (e) {
                        setErr(errorMessage(e));
                      }
                    },
                  })
                }
              >
                מחיקה
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
    <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
