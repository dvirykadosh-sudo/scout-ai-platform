"use client";

import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className = "",
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  // connect the hint and the error message to the control, so screen readers read them with it
  let control = children;
  if (isValidElement(children) && typeof children.type === "string") {
    const props = (children as ReactElement<{ "aria-describedby"?: string; "aria-invalid"?: boolean }>).props;
    const ids = [props["aria-describedby"], hint && !error ? `${htmlFor}-hint` : "", error ? `${htmlFor}-err` : ""].filter(Boolean).join(" ");
    control = cloneElement(children as ReactElement<Record<string, unknown>>, {
      ...(ids ? { "aria-describedby": [...new Set(ids.split(" "))].join(" ") } : {}),
      ...(error ? { "aria-invalid": true } : {}),
    });
  }
  return (
    <div className={`field ${error ? "has-error" : ""} ${className}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {control}
      {hint && !error && (
        <p className="hint" id={`${htmlFor}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="error-text" id={`${htmlFor}-err`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * שלב 148: סימון שדות לא תקינים בטופס שההודעה שלו מוצגת במקום אחד (למשל תיבת שגיאה מעל הטופס).
 * `flag(ids)` מסמן את השדות ומעביר מיקוד לראשון, `mark(id)` מחזיר לשדה aria-invalid וקישור להודעה (`errId`),
 * `clear(id)` מנקה את הסימון כשהמשתמש מתחיל לתקן, `reset()` מנקה הכול (בתחילת שליחה חדשה).
 */
export function useFieldFlags(errId: string) {
  const [bad, setBad] = useState<string[]>([]);
  const flag = useCallback((ids: string[]) => {
    setBad(ids);
    document.getElementById(ids[0])?.focus();
  }, []);
  const mark = (id: string) => (bad.includes(id) ? { "aria-invalid": true as const, "aria-describedby": errId } : {});
  const clear = (id: string) => setBad((b) => (b.includes(id) ? b.filter((x) => x !== id) : b));
  const reset = useCallback(() => setBad([]), []);
  return { flag, mark, clear, reset };
}

/**
 * שלב 148: שכבה שמחליפה את המסך ואינה Modal (מצב כתיבה במסך מלא, מצב הרצה) מחזירה בסגירה את המיקוד למי שפתח אותה.
 * קוראים לו בראש רכיב השכבה: הזיכרון נלקח ברינדור הראשון, לפני שהמיקוד עובר פנימה, והחזרה רק אם המיקוד נעלם לגוף העמוד.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(
    () => () => {
      const o = opener.current;
      const a = document.activeElement;
      if (o?.isConnected && (!a || a === document.body)) o.focus({ preventScroll: true });
    },
    [],
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  // שלב 150: תוכן שגולל חייב להיות נגיש גם למי שמשתמש רק במקלדת (axe: scrollable-region-focusable). אין בו תמיד משהו שאפשר למקד (חלון של טקסט וטבלה, למשל),
  // ולכן כשהתוכן גולל הוא עצמו מקבל מיקוד, עם שם מכותרת החלון. כשהוא לא גולל אין עוד עצירה מיותרת במקלדת.
  useEffect(() => {
    const el = contentRef.current;
    if (!open || !el) { setScrolls(false); return; }
    const check = () => setScrolls(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    ro?.observe(el);
    const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(check);
    mo?.observe(el, { childList: true, subtree: true, characterData: true });
    return () => { ro?.disconnect(); mo?.disconnect(); };
  }, [open]);

  // שלב 148: הכפתור שפתח את החלון מקבל את המיקוד בחזרה גם כשהרכיב שמחזיק את החלון מוריד אותו מהעמוד בסגירה (כך עושים רבים: מרנדרים אותו
  // רק כשהוא פתוח). חלון שמוסר בלי close() לא מחזיר מיקוד לבד. הרישום חייב לבוא לפני showModal, שמעביר את המיקוד פנימה.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const a = document.activeElement;
      if (opener?.isConnected && (!a || a === document.body)) opener.focus({ preventScroll: true }); // מי שכבר העביר את המיקוד למקום אחר לא נדרס
    };
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "modal-wide" : ""}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="modal-body">
          <div className="modal-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-btn" aria-label="סגירה" onClick={onClose}>
              ×
            </button>
          </div>
          <div ref={contentRef} className="modal-content" {...(scrolls ? { tabIndex: 0, role: "region", "aria-labelledby": titleId } : {})}>
            {children}
          </div>
          {footer && <div className="modal-foot">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** טעינה אחידה (שלב 87): שורות "שלד" במקום "טוען...". inline = בלי מסגרת כרטיס, לשימוש בתוך כרטיס קיים. */
export function Skeleton({ lines = 4, label = "טוען...", inline = false }: { lines?: number; label?: string; inline?: boolean }) {
  return (
    <div className={`${inline ? "" : "card "}skeleton s87-skel`} role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton-line" aria-hidden="true" style={{ width: `${95 - ((i * 13) % 40)}%` }} />
      ))}
    </div>
  );
}

export function PageTitle({ children, lead }: { children: ReactNode; lead?: string }) {
  return (
    <div className="page-title">
      <h1>{children}</h1>
      {lead && <p className="lead">{lead}</p>}
    </div>
  );
}
