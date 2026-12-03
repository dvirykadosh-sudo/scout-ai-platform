"use client";

// שלב 86: עזרי נגישות לכל האתר, בלי לשנות כל טופס בנפרד.
//  • שגיאות טפסים: כשטופס נשלח עם שדה לא תקין, מופיעה הודעה בעברית ליד השדה ("מה לתקן"), השדה מסומן aria-invalid,
//    המיקוד עובר אליו והשגיאה מוכרזת לקורא מסך. ההודעה נעלמת כשמתקנים.
//  • הקראת העמוד: Alt+Shift+R מקריא את התוכן הראשי ועוצר בלחיצה נוספת.
import { useEffect } from "react";
import { announce, fieldError, fieldLabel, readPage } from "@/lib/a86";

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export function A11yHelpers() {
  useFormErrors();
  useReadShortcut();
  return null;
}

function useFormErrors() {
  useEffect(() => {
    let firstInTick = true;
    const onInvalid = (e: Event) => {
      const el = e.target as Field;
      if (!el || !("validity" in el) || el.closest("[data-a86-skip]")) return;
      e.preventDefault(); // בלי בועת הדפדפן: ההודעה שלנו גלויה ליד השדה, ובעברית
      const msg = fieldError(el);
      if (!el.id) el.id = `a86f-${Math.random().toString(36).slice(2, 9)}`;
      const errId = `${el.id}-a86err`;
      let p = document.getElementById(errId);
      if (!p) {
        p = document.createElement("p");
        p.id = errId;
        p.className = "a86-err";
        // ליד השדה: אחרי תווית העטיפה אם השדה בתוך label, אחרת אחרי השדה
        const anchor = el.closest("label") ?? el;
        anchor.insertAdjacentElement("afterend", p);
      }
      p.textContent = msg;
      el.setAttribute("aria-invalid", "true");
      const by = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
      if (!by.includes(errId)) el.setAttribute("aria-describedby", [...by, errId].join(" "));
      if (firstInTick) {
        firstInTick = false;
        el.focus({ preventScroll: false });
        announce(`יש לתקן: ${fieldLabel(el)}. ${msg}`, true);
        window.setTimeout(() => {
          firstInTick = true;
        }, 0);
      }
    };
    const onInput = (e: Event) => {
      const el = e.target as Field;
      if (!el?.id || el.getAttribute("aria-invalid") !== "true" || !("validity" in el)) return;
      const errId = `${el.id}-a86err`;
      if (el.validity.valid) {
        document.getElementById(errId)?.remove();
        el.removeAttribute("aria-invalid");
        const by = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((x) => x && x !== errId);
        if (by.length) el.setAttribute("aria-describedby", by.join(" "));
        else el.removeAttribute("aria-describedby");
      } else {
        const p = document.getElementById(errId);
        if (p) p.textContent = fieldError(el);
      }
    };
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("change", onInput, true);
    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("change", onInput, true);
    };
  }, []);
}

function useReadShortcut() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.altKey && e.shiftKey && (e.key === "R" || e.key === "r" || e.code === "KeyR"))) return;
      e.preventDefault();
      let rate = 1;
      try {
        rate = Number(JSON.parse(localStorage.getItem("scout.comfort") ?? "{}").rate) || 1;
      } catch {
        /* ignore */
      }
      const r = readPage(rate);
      announce(r === "started" ? "מקריא את העמוד. Alt+Shift+R שוב כדי לעצור." : r === "stopped" ? "ההקראה נעצרה." : "הדפדפן הזה לא תומך בהקראה.");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
