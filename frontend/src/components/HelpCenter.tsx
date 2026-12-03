"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { openTour } from "./s96/Learn96Gate";
import { FAQ } from "@/lib/faq95";
import { Field } from "./ui";



export function HelpCenter() {
  const [q, setQ] = useState("");
  const term = q.trim();
  const rows = term ? FAQ.filter((f) => (f.q + " " + f.a).includes(term)) : FAQ;
  // שלב 96: חיפוש בלי תוצאה נרשם (אנונימי), כדי שנדע איזו תשובה חסרה. פעם אחת לכל ביטוי, אחרי שהקלדה נעצרה
  const sent = useRef(new Set<string>());
  useEffect(() => {
    if (term.length < 2 || rows.length > 0 || sent.current.has(term)) return;
    const id = window.setTimeout(() => {
      sent.current.add(term);
      api("/api/learn96/unanswered", { method: "POST", body: { q: term } }).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(id);
  }, [term, rows.length]);
  return (
    <>
      <Field label="חיפוש בעזרה" htmlFor="help-q">
        <input id="help-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </Field>
      <p className="count" role="status">
        {rows.length === 0 ? "לא נמצאו תשובות. אפשר להוסיף בקשה, או לשאול את מעוז." : `${rows.length} תשובות`}
      </p>
      <p>
        <button type="button" className="btn" onClick={openTour}>
          סיור של דקה באתר
        </button>
      </p>
      <p>
        לא מצאתם?{" "}
        <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent("scout:eagle", { detail: term.length >= 2 ? { q: term } : {} }))}>
          שאלו את מעוז
        </button>
      </p>
      {rows.map((f) => (
        <details key={f.q} className="card glass insight">
          <summary>{f.q}</summary>
          <p>
            {f.a} {f.href && <Link href={f.href}>{f.link}</Link>}
          </p>
        </details>
      ))}
    </>
  );
}
