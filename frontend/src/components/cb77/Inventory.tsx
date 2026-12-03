"use client";

// שלב 77: רשימת המלאי. סינון לפי מצב וארון, חיפוש "איפה זה?" (שם, מקום, הערה), סריקת QR והוספת פריט.
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { STOCK_LABEL, expiryText, type CbItem, type Scope } from "@/lib/cb77";
import { Skeleton } from "../ui";
import { ItemPhoto } from "./Photo";
import type { Cupboard } from "./useCb";

type Filter = "all" | "alert" | "out" | "loaned" | "damaged" | "expiry";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "הכול" },
  { id: "alert", label: "דורש תשומת לב" },
  { id: "out", label: "אזל" },
  { id: "loaned", label: "מושאל" },
  { id: "damaged", label: "פגום" },
  { id: "expiry", label: "תוקף" },
];

const passes = (i: CbItem, f: Filter) =>
  f === "all" ? true : f === "alert" ? i.alert : f === "out" ? i.stock === "out" : f === "loaned" ? i.onLoan > 0 : f === "damaged" ? i.damaged > 0 : !!i.expiry;

export function Inventory({ cb, onOpen, onAdd, onScan }: { cb: Cupboard; onOpen: (id: number) => void; onAdd: (scope: Scope) => void; onScan: () => void }) {
  const { token, items, summary, me, loaded, error } = cb;
  const [filter, setFilter] = useState<Filter>("all");
  const [scope, setScope] = useState<"all" | Scope>("all");
  const [q, setQ] = useState("");
  const [archive, setArchive] = useState(false);
  const [found, setFound] = useState<CbItem[] | null>(null);
  const [err, setErr] = useState("");

  // חיפוש ושינוי ארכיון הולכים לשרת (החיפוש שם מבין שם, מקום והערה). בלעדיהם מסננים מקומית מהרשימה שכבר נטענה.
  const remote = q.trim().length > 0 || archive;
  useEffect(() => {
    if (!remote || !token) {
      setFound(null);
      return;
    }
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const p = new URLSearchParams({ scope });
        if (q.trim()) p.set("q", q.trim());
        if (archive) p.set("archived", "1");
        const r = await api<{ items: CbItem[] }>(`/api/cupboard/items?${p.toString()}`, { token });
        if (live) {
          setFound(r.items);
          setErr("");
        }
      } catch (e) {
        if (live) setErr(errorMessage(e));
      }
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [remote, q, archive, scope, token, items]);

  const shown = useMemo(() => {
    const base = remote ? found ?? [] : items.filter((i) => scope === "all" || i.scope === scope);
    return base.filter((i) => (archive ? i.archived : !i.archived) && passes(i, filter));
  }, [remote, found, items, scope, filter, archive]);

  if (!loaded) return <Skeleton lines={5} label="טוען את הארון" />;
  const count = (f: Filter) => (f === "all" ? summary?.total : f === "alert" ? (summary?.out ?? 0) + (summary?.low ?? 0) : f === "out" ? summary?.out : f === "loaned" ? summary?.onLoan : f === "damaged" ? summary?.damaged : (summary?.expired ?? 0) + (summary?.soon ?? 0));

  return (
    <div className="cb77-stack">
      {(error || err) && (
        <p className="error-box" role="alert">
          {error || err}
        </p>
      )}

      <section className="card glass" aria-label="חיפוש וסינון">
        <div className="cb77-toolbar">
          <div className="field cb77-search">
            <label htmlFor="cb-q">איפה זה? חיפוש לפי שם, מקום או הערה</label>
            <input id="cb-q" type="search" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} placeholder="למשל: חבל, או מדף עליון" autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="cb-scope">ארון</label>
            <select id="cb-scope" value={scope} onChange={(e) => setScope(e.target.value as "all" | Scope)}>
              <option value="all">שניהם</option>
              <option value="tribe">ארון השבט</option>
              <option value="mine">הארון האישי שלי</option>
            </select>
          </div>
        </div>
        <div className="cb77-tabs" role="group" aria-label="סינון לפי מצב">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className={`btn btn-small${filter === f.id ? " btn-primary" : ""}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
              {!archive && count(f.id) !== undefined && <span className="cb77-count"> ({count(f.id)})</span>}
            </button>
          ))}
        </div>
        <div className="actions">
          {me?.can.borrow !== undefined && (
            <button type="button" className="btn btn-primary" onClick={() => onAdd(me?.can.editTribe && scope !== "mine" ? "tribe" : "mine")}>
              פריט חדש
            </button>
          )}
          <button type="button" className="btn" onClick={onScan}>
            סריקת תווית
          </button>
          <label className="check">
            <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
            <span>הצגת הארכיון</span>
          </label>
        </div>
      </section>

      {shown.length === 0 ? (
        <section className="card glass">
          <p className="hint">
            {q.trim() ? "לא נמצא פריט שמתאים לחיפוש. נסו מילה קצרה יותר." : items.length === 0 && !archive ? "הארון עדיין ריק. הוסיפו את הפריט הראשון, או ייבאו רשימה מקובץ בטאב \"דוחות\"." : "אין פריטים שמתאימים לסינון הזה."}
          </p>
        </section>
      ) : (
        <ul className="plain-list cb77-grid" aria-label={`${shown.length} פריטים`}>
          {shown.map((i) => (
            <li key={i.id}>
              <button type="button" className="cb77-card" onClick={() => onOpen(i.id)} aria-label={`${i.name}, ${i.available} פנויות מתוך ${i.qty}. פתיחת הפריט`}>
                <ItemPhoto id={i.id} v={i.photoV} token={token} size={56} />
                <span className="cb77-card-body">
                  <strong>{i.name}</strong>
                  <span className="hint">
                    {i.available} פנויות מתוך {i.qty}
                    {i.unit ? ` ${i.unit}` : ""}
                    {i.location ? ` · ${i.location}` : ""}
                  </span>
                  <span className="cb77-chiprow">
                    {i.stock !== "ok" && <span className="chip cb77-warn">{STOCK_LABEL[i.stock]}</span>}
                    {i.onLoan > 0 && <span className="chip">{i.onLoan} מושאלות</span>}
                    {i.damaged > 0 && <span className="chip cb77-warn">{i.damaged} פגומות</span>}
                    {i.expiry && <span className="chip cb77-warn">{expiryText(i)}</span>}
                    {i.scope === "mine" && <span className="chip">אישי</span>}
                    {i.archived && <span className="chip">בארכיון</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
