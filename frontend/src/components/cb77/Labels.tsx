"use client";

// שלב 77: דף תוויות A4 עם קוד QR לכל פריט (3 על 8, כל תווית 70 על 37 מ"מ). הקוד נוצר בדפדפן, בלי שרת חיצוני.
import { qrDataUrl } from "@/lib/qr";
import { useEffect, useMemo, useState } from "react";
import { LABELS_PER_PAGE, itemUrl, labelPages, type CbItem } from "@/lib/cb77";
import { toInt, type Cupboard } from "./useCb";

const MAX_LABELS = 120;

export function Labels({ cb }: { cb: Cupboard }) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [skip, setSkip] = useState("0");
  const [qrs, setQrs] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState("");

  const items = useMemo(() => cb.items.filter((i) => !i.archived), [cb.items]);
  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? items.filter((i) => `${i.name} ${i.location}`.toLowerCase().includes(f)) : items;
  }, [items, filter]);
  const chosen = useMemo(() => items.filter((i) => sel.has(i.id)).slice(0, MAX_LABELS), [items, sel]);

  useEffect(() => {
    let live = true;
    const missing = chosen.filter((i) => qrs[i.id] === undefined);
    if (missing.length === 0) return;
    void (async () => {
      const add: Record<number, string> = {};
      for (const i of missing) {
        try {
          add[i.id] = await qrDataUrl(itemUrl(window.location.origin, i.id), { width: 220, margin: 0, errorCorrectionLevel: "M" });
        } catch {
          add[i.id] = ""; // תווית בלי קוד עדיין מציגה את המספר, ולא מנסים שוב ושוב
        }
      }
      if (live) setQrs((q) => ({ ...q, ...add }));
    })();
    return () => {
      live = false;
    };
  }, [chosen, qrs]);

  const toggle = (id: number) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const skipN = Math.min(LABELS_PER_PAGE - 1, Math.max(0, toInt(skip, 0)));
  const cells: (CbItem | null)[] = [...Array<null>(skipN).fill(null), ...chosen];
  const pages = labelPages(cells);

  const print = () => {
    document.body.classList.add("printing-labels");
    const done = () => {
      document.body.classList.remove("printing-labels");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };

  return (
    <div className="cb77-stack">
      <section className="card glass no-print" aria-labelledby="lb-h">
        <h2 id="lb-h" className="section-title">
          תוויות עם QR
        </h2>
        <p className="hint">בחרו פריטים, הדפיסו על דף מדבקות A4 (24 תוויות, 3 על 8), והדביקו על הפריט או על המדף. סריקה של התווית פותחת את הפריט באתר (נדרשת התחברות).</p>
        <div className="cb77-toolbar">
          <div className="field">
            <label htmlFor="lb-f">סינון הרשימה</label>
            <input id="lb-f" type="search" value={filter} maxLength={60} onChange={(e) => setFilter(e.target.value)} autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="lb-skip">לדלג על תוויות שכבר נוצלו</label>
            <input id="lb-skip" type="number" inputMode="numeric" min={0} max={LABELS_PER_PAGE - 1} value={skip} onChange={(e) => setSkip(e.target.value)} />
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-small" onClick={() => setSel(new Set(visible.slice(0, MAX_LABELS).map((i) => i.id)))}>
            בחירת כל המוצגים
          </button>
          <button type="button" className="btn btn-small" onClick={() => setSel(new Set())} disabled={sel.size === 0}>
            ניקוי הבחירה
          </button>
          <button type="button" className="btn btn-primary" onClick={print} disabled={chosen.length === 0}>
            הדפסה ({chosen.length} תוויות, {pages.length} {pages.length === 1 ? "דף" : "דפים"})
          </button>
        </div>
        {sel.size > MAX_LABELS && <p className="warn-box">אפשר להדפיס עד {MAX_LABELS} תוויות בכל פעם. נבחרו {sel.size}, יודפסו הראשונות.</p>}
        {visible.length === 0 ? (
          <p className="hint">אין פריטים להצגה.</p>
        ) : (
          <ul className="plain-list cb77-pick" aria-label="בחירת פריטים להדפסה">
            {visible.map((i) => (
              <li key={i.id}>
                <label className="check">
                  <input type="checkbox" checked={sel.has(i.id)} onChange={() => toggle(i.id)} />
                  <span>
                    {i.name}
                    {i.location ? <span className="hint"> · {i.location}</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      {chosen.length > 0 && (
        <section className="cb77-sheets" aria-label="תצוגה מקדימה של דפי התוויות">
          {pages.map((page, p) => (
            <div key={p} className="cb77-sheet">
              {page.map((c, i) =>
                c ? (
                  <div key={`${p}-${i}`} className="cb77-label">
                    {qrs[c.id] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img decoding="async" className="cb77-label-qr" src={qrs[c.id]} alt="" width={110} height={110} />
                    ) : (
                      <span className="cb77-label-qr" aria-hidden="true" />
                    )}
                    <span className="cb77-label-text">
                      <strong>{c.name}</strong>
                      {c.location ? <span>{c.location}</span> : null}
                      <span className="cb77-label-id" dir="ltr">
                        #{c.id}
                      </span>
                    </span>
                  </div>
                ) : (
                  <div key={`${p}-${i}`} className="cb77-label cb77-label-empty" aria-hidden="true" />
                ),
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
