"use client";

// שלב 87: מצבי טעינה, ריק ושגיאה אחידים לכל הרשימות.
//  • טעינה: Skeleton שב-ui.tsx (שורות "שלד" עם aria-busy), במקום "טוען..." בכל הרשימות.
//  • Empty: איור קטן, משפט שאומר מה חסר, ופעולה מוצעת אחת.
//  • ErrorBox: הודעה ידידותית, "לנסות שוב", ופרטים להעתקה (קוד, מספר בקשה, עמוד ושעה) כדי לשלוח לאדמין.
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorMessage } from "@/lib/api";

export function Empty({ title, children, action, icon = "🧭" }: { title: string; children?: ReactNode; action?: { label: string; href?: string; onClick?: () => void }; icon?: string }) {
  return (
    <div className="s87-empty">
      <span className="s87-empty-icon" aria-hidden="true">
        {icon}
      </span>
      <p className="s87-empty-title">{title}</p>
      {children && <p className="s87-empty-text">{children}</p>}
      {action &&
        (action.href ? (
          <Link className="btn btn-primary" href={action.href}>
            {action.label}
          </Link>
        ) : (
          <button type="button" className="btn btn-primary" onClick={action.onClick}>
            {action.label}
          </button>
        ))}
    </div>
  );
}

/** פרטים טכניים להעתקה: בלי תוכן אישי, רק מה שעוזר לאדמין למצוא את התקלה ביומן */
export function errorDetails(e: unknown): string {
  const parts = [`עמוד: ${typeof location !== "undefined" ? location.pathname : ""}`, `זמן: ${new Date().toISOString()}`];
  if (e instanceof ApiError) {
    parts.push(`קוד: ${e.code} (${e.status})`);
    if (e.requestId) parts.push(`מספר בקשה: ${e.requestId}`);
  } else if (e instanceof Error) parts.push(`שגיאה: ${e.name}: ${e.message.slice(0, 200)}`);
  else parts.push(`שגיאה: ${String(e).slice(0, 200)}`);
  return parts.join("\n");
}

export function ErrorBox({ error, onRetry, title = "לא הצלחנו לטעון" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const [copied, setCopied] = useState(false);
  // הפרטים (עמוד ושעה) מחושבים רק בדפדפן, כדי שלא יהיה הבדל בין השרת לדפדפן
  const [details, setDetails] = useState("");
  const key = error instanceof Error ? `${error.name}:${error.message}` : String(error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDetails(errorDetails(error)), [key]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details || errorDetails(error));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="s87-error" role="alert">
      <p className="s87-error-title">
        <span aria-hidden="true">⚠️ </span>
        {title}
      </p>
      <p>{errorMessage(error)}</p>
      <div className="q80-row q80-wrap">
        {onRetry && (
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            לנסות שוב
          </button>
        )}
        <button type="button" className="btn ghost" onClick={copy}>
          {copied ? "הועתק ✓" : "העתקת פרטים לאדמין"}
        </button>
      </div>
      <details className="s87-error-details">
        <summary>פרטים טכניים</summary>
        <pre dir="ltr">{details}</pre>
      </details>
    </div>
  );
}
