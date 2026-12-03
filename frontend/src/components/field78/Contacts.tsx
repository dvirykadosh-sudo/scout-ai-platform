"use client";

// שלב 78: קשר חירום של חניכים להדפסה בלבד. כברירת מחדל שום דבר לא נשמר: לא בשרת ולא במכשיר, והרשימה נעלמת כשסוגרים את הדף.
// אפשר לבקש במפורש "שמירה במכשיר הזה", ואז היא נשמרת רק בדפדפן הזה, עם כפתור מחיקה. אין כאן שדה רפואי, בכוונה.
import { useEffect, useState } from "react";
import { CONTACT_MAX_ROWS, israelDate, printableContacts, type ContactRow } from "@/lib/field78";
import { storageGet, storageSet } from "@/lib/api";
import { useField78 } from "./Field78Provider";
import { removeLocal, usePrint } from "./store";

const blank = (): ContactRow => ({ child: "", contact: "", phone: "" });

export function Contacts() {
  const f = useField78();
  const key = `scout.f78.contacts.${f.activityId}`;
  const [rows, setRows] = useState<ContactRow[]>([blank()]);
  const [keep, setKeep] = useState(false);
  const [paste, setPaste] = useState("");
  const [printing, print] = usePrint();

  // רק אם המשתמש ביקש בעבר לשמור במכשיר
  useEffect(() => {
    try {
      const raw = storageGet(key);
      if (!raw) return;
      const a: unknown = JSON.parse(raw);
      if (Array.isArray(a) && a.length) {
        setRows(printableContacts(a as ContactRow[]).concat([blank()]));
        setKeep(true);
      }
    } catch {
      /* שמור פגום: מתעלמים */
    }
  }, [key]);

  const update = (next: ContactRow[]) => {
    setRows(next);
    if (keep) storageSet(key, JSON.stringify(printableContacts(next)));
  };
  const setField = (i: number, k: keyof ContactRow, v: string) => update(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const importPaste = () => {
    const parsed = paste
      .split(/\r?\n/)
      .map((l) => l.split(/\t|,|;/).map((x) => x.trim()))
      .filter((p) => p[0])
      .map((p) => ({ child: p[0] ?? "", contact: p[1] ?? "", phone: p[2] ?? "" }));
    if (!parsed.length) return;
    update([...rows.filter((r) => r.child || r.contact || r.phone), ...parsed].slice(0, CONTACT_MAX_ROWS));
    setPaste("");
  };
  const clearAll = () => {
    setRows([blank()]);
    setKeep(false);
    removeLocal(key);
  };

  const list = printableContacts(rows);
  return (
    <div className="f69-body">
      <p className="hint">רשימת טלפונים להדפסה, לשימוש בשטח. כברירת מחדל היא לא נשמרת בשום מקום: לא בשרת ולא במכשיר, והיא נעלמת כשסוגרים את הדף. אין כאן שדה למידע רפואי, ואין להקליד אותו. את הדף המודפס כדאי להשמיד בסוף הפעילות.</p>
      <ul className="plain-list f78-contacts" aria-label="אנשי קשר לחירום">
        {rows.map((r, i) => (
          <li key={i}>
            <label className="f69-field">
              <span>חניך/ה</span>
              <input value={r.child} maxLength={40} onChange={(e) => setField(i, "child", e.target.value)} autoComplete="off" />
            </label>
            <label className="f69-field">
              <span>איש קשר (הורה)</span>
              <input value={r.contact} maxLength={40} onChange={(e) => setField(i, "contact", e.target.value)} autoComplete="off" />
            </label>
            <label className="f69-field">
              <span>טלפון</span>
              <input dir="ltr" inputMode="tel" value={r.phone} maxLength={20} onChange={(e) => setField(i, "phone", e.target.value)} autoComplete="off" />
            </label>
            {rows.length > 1 && (
              <button type="button" className="btn btn-small" onClick={() => update(rows.filter((_, j) => j !== i))} aria-label={`הסרת שורה ${i + 1}`}>
                הסרה
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" className="btn btn-small" disabled={rows.length >= CONTACT_MAX_ROWS} onClick={() => update([...rows, blank()])}>
          הוספת שורה
        </button>
      </div>
      <details>
        <summary>הדבקה מרשימה (שורה לחניך: שם, איש קשר, טלפון)</summary>
        <label className="f69-field">
          <span>הדביקו כאן, מופרד בפסיקים או בטאבים</span>
          <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
        </label>
        <button type="button" className="btn btn-small" onClick={importPaste} disabled={!paste.trim()}>
          הוספה לרשימה
        </button>
      </details>
      <label className="check">
        <input
          type="checkbox"
          checked={keep}
          onChange={(e) => {
            setKeep(e.target.checked);
            if (e.target.checked) storageSet(key, JSON.stringify(list));
            else removeLocal(key);
          }}
        />
        <span>שמירה במכשיר הזה (רק בדפדפן הזה, לא בשרת)</span>
      </label>
      <div className="actions">
        <button type="button" className="btn btn-primary field-btn" disabled={list.length === 0} onClick={print}>
          הדפסה ({list.length})
        </button>
        <button type="button" className="btn field-btn btn-danger" onClick={clearAll}>
          מחיקת הרשימה
        </button>
      </div>
      {printing && (
        <div className="f78-sheet" aria-hidden="true">
          <h1>מספרי קשר לחירום: {f.title}</h1>
          <p>{israelDate(Date.now())}</p>
          <table>
            <thead>
              <tr>
                <th>חניך/ה</th>
                <th>איש קשר</th>
                <th>טלפון</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={i}>
                  <td>{r.child}</td>
                  <td>{r.contact}</td>
                  <td dir="ltr">{r.phone}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>הודפס מהמכשיר. לא נשמר בשרת. להשמיד את הדף בסוף הפעילות.</p>
        </div>
      )}
    </div>
  );
}
