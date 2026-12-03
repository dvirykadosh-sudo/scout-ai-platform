"use client";

// שלב 90: "הוספה ליומן" לאירוע אחד: Google (קישור שנפתח בחשבון גוגל) או קובץ ICS (אפל, אאוטלוק, יומן הטלפון).
import { useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";

export function AddToCalendar({ scheduleId, title }: { scheduleId: number; title: string }) {
  const { token } = useAuth();
  const toast = useToast();
  const [links, setLinks] = useState<{ google: string; ics: string } | null>(null);
  const load = async () => {
    try {
      setLinks(await api<{ google: string; ics: string }>(`/api/x90/schedule/${scheduleId}/calendar`, { token: token ?? undefined }));
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const ics = async () => {
    if (!links) return;
    try {
      const r = await fetch(`${API_URL}${links.ics}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("ההורדה נכשלה");
      const u = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = u;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, " ").slice(0, 50)}.ics`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(u), 30_000);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!links)
    return (
      <button type="button" className="btn btn-small" onClick={() => void load()}>
        הוספה ליומן<span className="sr-only"> של {title}</span>
      </button>
    );
  return (
    <span className="q80-row">
      <a className="btn btn-small" href={links.google} target="_blank" rel="noopener">
        Google<span className="sr-only"> יומן, {title}</span>
      </a>
      <button type="button" className="btn btn-small" onClick={() => void ics()}>
        אפל / אאוטלוק<span className="sr-only"> (קובץ ICS), {title}</span>
      </button>
    </span>
  );
}
