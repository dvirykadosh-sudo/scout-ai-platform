"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, fmtDate } from "@/lib/api";
import { absoluteUrl, googleSubscribeUrl, webcalUrl, type CalLink } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";

interface Created {
  id: number;
  kind: "week" | "ics" | "parents";
  token: string;
  path: string;
  expiresAt: string | null;
}

const origin = () => (typeof window === "undefined" ? "" : window.location.origin);

/**
 * יצירת קישור: "week" = צפייה בלבד בשיבוץ השבוע למחליף (בלי הערות אישיות), "ics" = מנוי ללוח שנה בטלפון.
 * הקישור מוצג פעם אחת בלבד. בשרת נשמר רק גיבוב שלו, ולכן אי אפשר לשחזר אותו אחר כך (אפשר רק לבטל וליצור חדש).
 */
export function LinkCreator({ kind, onCreated }: { kind: "week" | "ics" | "parents"; onCreated?: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [made, setMade] = useState<Created | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const id = `lk-${kind}`;

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<Created>("/api/me/cal-links", { method: "POST", token, body: { kind, ...(label.trim() ? { label: label.trim() } : {}), ...(kind === "parents" && note.trim() ? { note: note.trim() } : {}) } });
      setMade(r);
      setLabel("");
      setNote("");
      onCreated?.();
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  const url = made ? absoluteUrl(origin(), made.path) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("הקישור הועתק", { kind: "success" });
    } catch {
      toast("ההעתקה נכשלה. סמנו את הקישור והעתיקו ידנית", { kind: "error" });
    }
  };

  return (
    <div className="cal76-link-creator">
      <div className="inline-form">
        <Field label={kind === "week" ? "שם לקישור (למשל: למחליף של יום שני)" : kind === "parents" ? "כותרת להורים (למשל: הורי כיתה ו')" : "שם למנוי (למשל: הטלפון שלי)"} htmlFor={id}>
          <input id={id} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        {kind === "parents" && (
          <Field label="הודעה קצרה להורים (לא חובה, בלי טלפונים או קישורים)" htmlFor={`${id}-note`}>
            <textarea id={`${id}-note`} value={note} maxLength={400} rows={3} onChange={(e) => setNote(e.target.value)} />
          </Field>
        )}
        <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
          {busy ? "יוצר..." : kind === "week" ? "יצירת קישור צפייה בלבד" : kind === "parents" ? "יצירת קישור להורים" : "יצירת קישור מנוי"}
        </button>
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {made && (
        <div className="cal76-link-made" role="status">
          <p>
            <strong>הקישור מוכן. הוא מוצג רק עכשיו.</strong> שמרו אותו במקום בטוח. אם הוא אבד, מבטלים וממשיכים ליצור חדש.
          </p>
          <p>
            <input readOnly value={url} aria-label="הקישור" onFocus={(e) => e.currentTarget.select()} dir="ltr" className="cal76-url" />
          </p>
          <p className="actions">
            <button type="button" className="btn" onClick={copy}>
              העתקת הקישור
            </button>
            {made.kind === "ics" ? (
              <>
                <a className="btn" href={webcalUrl(url)}>
                  פתיחה באפליקציית היומן (Apple ועוד)
                </a>
                <a className="btn" href={googleSubscribeUrl(url)} target="_blank" rel="noopener noreferrer">
                  הוספה ל-Google Calendar
                </a>
              </>
            ) : (
              <a className="btn" href={made.path} target="_blank" rel="noopener noreferrer">
                תצוגה מקדימה
              </a>
            )}
          </p>
          <p className="hint">
            {made.kind === "parents"
              ? `כל מי שיש לו את הקישור רואה את לוח השבוע בלבד: יום, שעה, משך, קבוצה ומקום. בלי שם המדריך, בלי ציוד פנימי ובלי הערות, ואין בו שמות של חניכים. אפשר לשלוח אותו בקבוצת ההורים. תוקף: ${made.expiresAt ? `עד ${fmtDate(made.expiresAt)}` : "ללא הגבלה"}. אפשר לבטל בכל רגע.`
              : made.kind === "week"
              ? `כל מי שיש לו את הקישור רואה את שיבוץ השבוע בלבד (שמות הפעולות, שעות, חדרים וציוד), בלי הערות אישיות. תוקף: ${made.expiresAt ? `עד ${fmtDate(made.expiresAt)}` : "ללא הגבלה"}. אפשר לבטל בכל רגע.`
              : "היומן מתעדכן אוטומטית (כל כמה שעות, לפי האפליקציה). אפשר לבטל בכל רגע, ואז המנוי ייעצר."}
          </p>
        </div>
      )}
    </div>
  );
}

/** רשימת הקישורים הפעילים, עם ביטול. הטוקן עצמו לא נשמר ולכן לא מוצג. */
export function LinkList({ refreshKey = 0 }: { refreshKey?: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<CalLink[] | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    api<CalLink[]>("/api/me/cal-links", { token, cache: "no-store" })
      .then(setList)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(load, [load, refreshKey]);

  const revoke = async (l: CalLink) => {
    try {
      await api(`/api/me/cal-links/${l.id}`, { method: "DELETE", token });
      toast("הקישור בוטל", { kind: "success" });
      load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const active = list?.filter((l) => l.active) ?? [];
  return (
    <div className="cal76-link-list">
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {list && active.length === 0 && <p className="hint">אין קישורים פעילים.</p>}
      {active.length > 0 && (
        <ul className="plain-list">
          {active.map((l) => (
            <li key={l.id}>
              <span>
                <strong>{l.label || (l.kind === "week" ? "קישור צפייה בשבוע" : l.kind === "parents" ? "לוח הורים" : "מנוי ללוח שנה")}</strong> · {l.kind === "week" ? "צפייה בלבד" : l.kind === "parents" ? "לוח הורים" : "מנוי יומן"} · נוצר {fmtDate(l.createdAt)}
                {l.expiresAt ? ` · פג ב-${fmtDate(l.expiresAt)}` : ""}
                {l.lastUsedAt ? ` · שימוש אחרון ${fmtDate(l.lastUsedAt)}` : " · עוד לא נפתח"}
              </span>
              <button type="button" className="btn btn-small btn-danger" onClick={() => revoke(l)} aria-label={`ביטול הקישור ${l.label || (l.kind === "week" ? "צפייה בשבוע" : l.kind === "parents" ? "לוח הורים" : "מנוי יומן")}`}>
                ביטול
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
