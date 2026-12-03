"use client";

// שלב 77: רשימת קניות אוטומטית מהפעולות המתוכננות ביומן, תחליפים כשחסר, ותקציב לפעולה ולחודש.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { fmtMoney } from "@/lib/cb77";
import { useToast } from "../Providers";
import { Field, Skeleton } from "../ui";
import { inDays, toInt, type Cupboard } from "./useCb";

interface ShopLine {
  text: string;
  qty: number;
  have: number;
  toBuy: number;
  unitPrice: number | null;
  total: number | null;
  activities: string[];
  source: string;
}
interface Shopping {
  from: string;
  to: string;
  groupSize: number;
  events: number;
  withEquipment: number;
  lines: ShopLine[];
  toBuy: number;
  total: number;
  unknown: string[];
  note: string;
}
interface BudgetRow {
  id: number;
  date: string;
  title: string;
  total: number;
  perParticipant: number;
  unknown: string[];
  hasEquipment: boolean;
}
interface Budget {
  from: string;
  to: string;
  events: BudgetRow[];
  months: { month: string; total: number; events: number }[];
  total: number;
  note: string;
}
interface Subs {
  need: string;
  groups: { id: string; label: string }[];
  inStock: { id: number; name: string; available: number; location: string; via: "same" | "related" }[];
  ideas: string[];
  noSubstitute: boolean;
}

const monthHe = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("he-IL", { month: "long", year: "numeric", timeZone: "UTC" });
const dayHe = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("he-IL", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });

export function Shopping({ cb, onOpen }: { cb: Cupboard; onOpen: (id: number) => void }) {
  const toast = useToast();
  const { token, me } = cb;
  const today = me?.today ?? "";
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [size, setSize] = useState("20");
  const [shop, setShop] = useState<Shopping | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [subs, setSubs] = useState<Subs | null>(null);

  useEffect(() => {
    if (today && !from) {
      setFrom(today);
      setTo(inDays(today, 6));
    }
  }, [today, from]);

  const load = useCallback(async () => {
    if (!token || !from || !to) return;
    setBusy(true);
    setErr("");
    const n = Math.min(300, Math.max(1, toInt(size, 20)));
    const p = new URLSearchParams({ from, to, groupSize: String(n) });
    try {
      const [s, b] = await Promise.all([
        api<Shopping>(`/api/cupboard/shopping?${p.toString()}`, { token }),
        api<Budget>(`/api/cupboard/budget?${new URLSearchParams({ from, to: to > inDays(from, 89) ? to : inDays(from, 89), groupSize: String(n) }).toString()}`, { token }),
      ]);
      setShop(s);
      setBudget(b);
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  }, [token, from, to, size]);

  useEffect(() => {
    void load();
    // טוענים פעם אחת כשהתאריכים מוכנים; אחר כך רק בלחיצה על "חישוב"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, from === "" ? "" : "ready"]);

  const showSubs = async (need: string) => {
    if (!token) return;
    try {
      setSubs((await api<{ suggestions: Subs[] }>(`/api/cupboard/substitutes?need=${encodeURIComponent(need)}`, { token })).suggestions[0] ?? null);
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const copy = async () => {
    if (!shop) return;
    const text = [`רשימת קניות ${shop.from} עד ${shop.to}`, ...shop.lines.filter((l) => l.toBuy > 0).map((l) => `- ${l.text}: ${l.toBuy}${l.total != null ? ` (${fmtMoney(l.total)})` : ""}`)].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("הרשימה הועתקה", { kind: "success" });
    } catch {
      toast("לא הצלחנו להעתיק. אפשר לסמן ולהעתיק ידנית", { kind: "error" });
    }
  };

  const buy = shop?.lines.filter((l) => l.toBuy > 0) ?? [];
  const have = shop?.lines.filter((l) => l.toBuy === 0) ?? [];

  return (
    <div className="cb77-stack">
      <form
        className="card glass cb77-form"
        aria-label="טווח וגודל קבוצה"
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <div className="form-grid">
          <Field label="מתאריך" htmlFor="sh-from">
            <input id="sh-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="עד תאריך" htmlFor="sh-to">
            <input id="sh-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="כמה חניכים" htmlFor="sh-size" hint="הכמויות מחושבות לפי גודל הקבוצה">
            <input id="sh-size" type="number" inputMode="numeric" min={1} max={300} value={size} onChange={(e) => setSize(e.target.value)} />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !from || !to}>
          {busy ? "מחשב..." : "חישוב"}
        </button>
      </form>

      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!shop && !err && <Skeleton lines={4} label="מחשב רשימת קניות" />}

      {shop && (
        <section className="card glass" aria-labelledby="sh-h">
          <h2 id="sh-h" className="section-title">
            מה לקנות
          </h2>
          <p className="hint" role="status">
            {shop.events === 0 ? "אין פעולות ביומן בטווח הזה. שבצו פעולות ביומן כדי לקבל רשימה." : `${shop.events} פעולות בטווח, ל-${shop.withEquipment} מהן יש רשימת ציוד.`}
            {shop.events > 0 && shop.withEquipment === 0 ? " הוסיפו רשימת ציוד לפעולות כדי שיהיה מה לחשב." : ""}
          </p>
          {buy.length > 0 ? (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="פריטים לקנות">
              <table>
                <caption className="sr-only">פריטים לקנות</caption>
                <thead>
                  <tr>
                    <th scope="col">פריט</th>
                    <th scope="col">צריך</th>
                    <th scope="col">יש בארון</th>
                    <th scope="col">לקנות</th>
                    <th scope="col">מחיר</th>
                    <th scope="col">לפעולות</th>
                  </tr>
                </thead>
                <tbody>
                  {buy.map((l) => (
                    <tr key={l.text}>
                      <th scope="row">
                        {l.text}
                        <div>
                          <button type="button" className="link-btn" onClick={() => void showSubs(l.text)}>
                            מה אפשר במקום?
                          </button>
                        </div>
                      </th>
                      <td>{l.qty}</td>
                      <td>{l.have}</td>
                      <td>
                        <strong>{l.toBuy}</strong>
                      </td>
                      <td>{l.total === null ? "לא ידוע" : fmtMoney(l.total)}</td>
                      <td>{l.activities.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            shop.lines.length > 0 && <p className="hint">הכול כבר בארון. אין מה לקנות לטווח הזה.</p>
          )}
          {buy.length > 0 && (
            <p>
              <strong>סה״כ מוערך: {fmtMoney(shop.total)}</strong>
              {shop.unknown.length > 0 && <span className="hint"> (בלי מחיר: {shop.unknown.join(", ")})</span>}
            </p>
          )}
          {have.length > 0 && (
            <details>
              <summary>כבר יש בארון ({have.length})</summary>
              <ul className="plain-list">
                {have.map((l) => (
                  <li key={l.text}>
                    {l.text}: {l.qty}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="actions">
            {buy.length > 0 && (
              <button type="button" className="btn" onClick={() => void copy()}>
                העתקת הרשימה
              </button>
            )}
          </div>
          <p className="hint">{shop.note}</p>
        </section>
      )}

      {subs && (
        <section className="card glass" aria-labelledby="sub-h" role="region">
          <h2 id="sub-h" className="section-title">
            במקום: {subs.need}
          </h2>
          {subs.noSubstitute && <p className="warn-box">זה ציוד בטיחות. אל תאלתרו תחליף: השאילו ערכה מקצועית לפני הפעילות.</p>}
          {subs.inStock.length > 0 && (
            <>
              <h3 className="section-title">מה יש בארון</h3>
              <ul className="plain-list">
                {subs.inStock.map((i) => (
                  <li key={i.id}>
                    <button type="button" className="link-btn" onClick={() => onOpen(i.id)}>
                      {i.name}
                    </button>{" "}
                    ({i.available} פנויות{i.location ? `, ${i.location}` : ""}){i.via === "related" ? " · קרוב, לא זהה" : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
          {subs.ideas.length > 0 && (
            <>
              <h3 className="section-title">רעיונות לאילתור</h3>
              <ul className="plain-list">
                {subs.ideas.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </>
          )}
          {subs.inStock.length === 0 && subs.ideas.length === 0 && !subs.noSubstitute && <p className="hint">אין לנו הצעה לתחליף לפריט הזה. אפשר לשאול מדריך אחר או להתאים את הפעילות.</p>}
          <button type="button" className="btn btn-small" onClick={() => setSubs(null)}>
            סגירה
          </button>
        </section>
      )}

      {budget && (
        <section className="card glass" aria-labelledby="bud-h">
          <h2 id="bud-h" className="section-title">
            תקציב מוערך
          </h2>
          {budget.months.length === 0 ? (
            <p className="hint">אין פעולות ביומן בטווח, אז אין מה לחשב.</p>
          ) : (
            <>
              <ul className="plain-list cb77-rows" aria-label="לפי חודש">
                {budget.months.map((m) => (
                  <li key={m.month}>
                    <span>
                      <strong>{monthHe(m.month)}</strong> · {m.events} פעולות
                    </span>
                    <strong>{fmtMoney(m.total)}</strong>
                  </li>
                ))}
              </ul>
              <details>
                <summary>לפי פעולה ({budget.events.length})</summary>
                <div className="table-wrap" tabIndex={0} role="region" aria-label="עלות מוערכת לכל פעולה">
                  <table>
                    <caption className="sr-only">עלות מוערכת לכל פעולה</caption>
                    <thead>
                      <tr>
                        <th scope="col">תאריך</th>
                        <th scope="col">פעולה</th>
                        <th scope="col">עלות</th>
                        <th scope="col">לחניך</th>
                      </tr>
                    </thead>
                    <tbody>
                      {budget.events.map((r) => (
                        <tr key={r.id}>
                          <td>{dayHe(r.date)}</td>
                          <th scope="row">{r.title}</th>
                          <td>{r.hasEquipment ? fmtMoney(r.total) : "אין רשימת ציוד"}</td>
                          <td>{r.hasEquipment ? fmtMoney(r.perParticipant) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
              <p>
                <strong>סה״כ לטווח: {fmtMoney(budget.total)}</strong>
              </p>
            </>
          )}
          <p className="hint">{budget.note} המחירים הם מהרשימה השמורה שלכם (בעמוד המחירים) או מברירות המחדל.</p>
        </section>
      )}
    </div>
  );
}
