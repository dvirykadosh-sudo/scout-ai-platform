"use client";
// שלב 96: לוח לאדמין: אילו עמודי עזרה לא עזרו, ומה חיפשו בלי למצוא.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "../Providers";

type D = { helpful: { key: string; yes: number; no: number; n: number; notes: string[] }[]; unanswered: { q: string; n: number }[] };

export function AdminLearn96() {
  const { token } = useAuth();
  const [d, setD] = useState<D | null>(null);
  useEffect(() => {
    api<D>("/api/admin/learn96", { token })
      .then(setD)
      .catch(() => {});
  }, [token]);
  if (!d) return null;
  return (
    <section className="card glass" aria-labelledby="l96-title">
      <h2 id="l96-title" className="section-title">
        עזרה: מה עוזר ומה חסר
      </h2>
      <h3 className="section-subtitle">"האם זה עזר?" לפי עמוד</h3>
      {d.helpful.length === 0 ? (
        <p className="hint">עדיין אין תשובות.</p>
      ) : (
        <ul className="plain-list">
          {d.helpful.slice(0, 12).map((h) => (
            <li key={h.key}>
              <strong dir="ltr">{h.key}</strong>: {h.yes} עזר, {h.no} לא עזר{h.n < 3 ? " (מעט תשובות)" : ""}
              {h.notes.length > 0 && <span className="hint"> · {h.notes.join(" | ")}</span>}
            </li>
          ))}
        </ul>
      )}
      <h3 className="section-subtitle">חיפושים בעזרה בלי תשובה</h3>
      {d.unanswered.length === 0 ? (
        <p className="hint">אין. כל מי שחיפש מצא.</p>
      ) : (
        <ul className="plain-list">
          {d.unanswered.slice(0, 15).map((u) => (
            <li key={u.q}>
              {u.q} <span className="hint">({u.n})</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
