"use client";

// שלב 87: "ביטול" במקום "בטוח?". הפריט נעלם מיד, מופיעה הודעה עם "ביטול", והמחיקה האמיתית נשלחת לשרת רק כשהחלון נסגר.
// אם עוזבים את העמוד או סוגרים את הלשונית לפני כן, המחיקה נשלחת מיד (כדי שלא "תיעלם" בלי להימחק).
// במצב "הודעות נשארות" (שלב 86) החלון ארוך יותר: 30 שניות.
import { useCallback, useEffect, useRef } from "react";
import { errorMessage } from "@/lib/api";
import { useToast } from "../Providers";

type Job = { commit: () => Promise<unknown>; restore: () => void; timer: number; label: string };

export function undoWindowMs(): number {
  try {
    return document.documentElement.dataset.toasthold === "1" ? 30_000 : 8_000;
  } catch {
    return 8_000;
  }
}

export function useUndo() {
  const toast = useToast();
  const jobs = useRef(new Map<number, Job>());
  const seq = useRef(1);
  const fire = useCallback(
    (id: number) => {
      const j = jobs.current.get(id);
      if (!j) return;
      jobs.current.delete(id);
      window.clearTimeout(j.timer);
      j.commit().catch((e) => {
        j.restore();
        toast(`${j.label} לא הצליח: ${errorMessage(e)}`, { kind: "error" });
      });
    },
    [toast],
  );
  // יציאה מהעמוד: שולחים את כל מה שממתין
  useEffect(() => {
    const flush = () => [...jobs.current.keys()].forEach(fire);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [fire]);
  return useCallback(
    (o: { message: string; label?: string; hide: () => void; restore: () => void; commit: () => Promise<unknown> }) => {
      const id = seq.current++;
      const ms = undoWindowMs();
      o.hide();
      const timer = window.setTimeout(() => fire(id), ms);
      jobs.current.set(id, { commit: o.commit, restore: o.restore, timer, label: o.label ?? "המחיקה" });
      toast(o.message, {
        kind: "info",
        ms,
        action: {
          label: "ביטול",
          onClick: () => {
            const j = jobs.current.get(id);
            if (!j) return;
            window.clearTimeout(j.timer);
            jobs.current.delete(id);
            j.restore();
            toast("בוטל. הכול חזר למקום.", { kind: "success" });
          },
        },
      });
    },
    [fire, toast],
  );
}
