"use client";

// שלב 89: רכיבים קטנים שמופיעים בכותרת של כל עמוד. הם ישבו בקבצים גדולים (כלי אדמין, עורך, גילוי),
// ולכן כל עמוד טען גם את הקבצים האלה. כאן הם לבד.
import { useEffect, useState } from "react";
import { storageGet } from "@/lib/api";

const SEEN = "scout.whatsnew.seen";
export const LATEST_VERSION = 150; // שלב 150 (נקבע בשלב 149): חייב להיות שווה למספר הגרסה הראשונה ב-WHATS_NEW (WriteFinal.tsx), אחרת התג "חדש" לא יופיע או לא ייעלם. נשמר בבדיקה.
export function NewBadge() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(Number(storageGet(SEEN) ?? 0) < LATEST_VERSION), []);
  return show ? <span className="new-badge"> חדש</span> : null;
}

/* 452: נקודת "חדש" עד הכניסה הראשונה לדף */
export function NewDot({ id }: { id: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(storageGet(`scout.seen.${id}`) !== "1"), [id]);
  return show ? <span className="new-dot" role="img" aria-label="חדש" /> : null;
}

export function CompactToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem("scout.compact") === "1";
      setOn(v);
      document.documentElement.classList.toggle("compact", v);
    } catch {
      /* ignore */
    }
    const sync = () => setOn(document.documentElement.classList.contains("compact")); // שינוי מחלון "הגדרות מראה"
    window.addEventListener("scout:appearance", sync);
    return () => window.removeEventListener("scout:appearance", sync);
  }, []);
  return (
    <button
      type="button"
      className="a11y-btn"
      aria-pressed={on}
      onClick={() => {
        const v = !on;
        setOn(v);
        document.documentElement.classList.toggle("compact", v);
        try {
          localStorage.setItem("scout.compact", v ? "1" : "0");
        } catch {
          /* ignore */
        }
      }}
    >
      תצוגה קומפקטית
    </button>
  );
}
