"use client";

// שלב 90: עוד דרכים להוציא פעולה מהאתר, בחלון השיתוף: Markdown, טקסט, QR כ-SVG, עמוד הדפסה (שמירה כ-PDF),
// מייל, טלגרם, קישור קצר וקוד הטמעה (iframe לקריאה בלבד).
import { useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";

export function ExportMore({ activityId }: { activityId: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [short, setShort] = useState("");
  const base = `${API_URL}/api/x90/activities/${activityId}`;
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg, { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק אוטומטית", { kind: "error" });
    }
  };
  const share = async (fmt: "email" | "telegram") => {
    try {
      const r = await api<{ mailto?: string; url?: string; text?: string }>(`/api/x90/activities/${activityId}/share?fmt=${fmt}`, { token: token ?? undefined });
      if (fmt === "email" && r.mailto) window.location.href = r.mailto;
      if (fmt === "telegram" && r.url) window.open(r.url, "_blank", "noopener");
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const makeShort = async () => {
    try {
      const r = await api<{ url: string }>("/api/x90/links", { method: "POST", token: token ?? undefined, body: { path: `/library/${activityId}` } });
      setShort(r.url);
      void copy(r.url, "הקישור הקצר הועתק");
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const embed = `<iframe src="${origin}/embed/activity/${activityId}" title="פעולה משבט מעוז" width="100%" height="600" style="border:0" loading="lazy"></iframe>`;
  return (
    <details className="x90-more">
      <summary>עוד דרכים לשתף ולייצא</summary>
      <div className="q80-row q80-wrap">
        <a className="btn btn-small" href={`${base}/export.md`} download>
          Markdown
        </a>
        <a className="btn btn-small" href={`${base}/export.txt`} download>
          טקסט פשוט
        </a>
        <a className="btn btn-small" href={`${base}/export.svg`} download>
          QR כקובץ SVG
        </a>
        <a className="btn btn-small" href={`${base}/export.html`} target="_blank" rel="noopener">
          עמוד להדפסה ול-PDF
        </a>
        <button type="button" className="btn btn-small" onClick={() => void share("email")}>
          במייל
        </button>
        <button type="button" className="btn btn-small" onClick={() => void share("telegram")}>
          בטלגרם
        </button>
        {token && (
          <button type="button" className="btn btn-small" onClick={() => void makeShort()}>
            קישור קצר
          </button>
        )}
        <button type="button" className="btn btn-small" onClick={() => void copy(embed, "קוד ההטמעה הועתק")}>
          קוד הטמעה לאתר
        </button>
      </div>
      {short && (
        <p className="hint" dir="ltr">
          {short}
        </p>
      )}
    </details>
  );
}
