// שלב 90: הפקת חוברת גדולה ברקע. השרת בונה את הקובץ בתור, שולח הודעה כשהוא מוכן, והקובץ נשמר שעה.
import { API_URL, api } from "./api";

export const BG_THRESHOLD = 12; // מעל זה החוברת נבנית ברקע ולא בבקשה אחת

export async function startBookletJob(ids: number[], title: string, token: string): Promise<string> {
  const r = await api<{ id: string }>("/api/x90/jobs", { method: "POST", token, body: { kind: "booklet", ids, title } });
  return r.id;
}

/** בודק כל 3 שניות עד שהקובץ מוכן (עד 5 דקות), ואז מוריד אותו */
export async function waitAndDownload(id: string, token: string, name: string, signal?: AbortSignal): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (signal?.aborted) return;
    const s = await api<{ state: string; error: string | null; fileUrl: string | null }>(`/api/x90/jobs/${id}`, { token });
    if (s.state === "error") throw new Error(s.error || "ההפקה נכשלה");
    if (s.state === "done" && s.fileUrl) {
      const r = await fetch(`${API_URL}${s.fileUrl}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("ההורדה נכשלה");
      const u = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = u;
      a.download = `${name}.docx`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(u), 30_000);
      return;
    }
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  throw new Error("ההפקה לוקחת יותר מדי זמן. תקבלו הודעה כשהיא מוכנה");
}

/** חוברות שהופקו ברקע ומוכנות (אחרי שעזבתם את העמוד באמצע ההפקה) */
export const readyJobs = (token: string) => api<{ id: string; count: number; title: string; fileUrl: string }[]>("/api/x90/jobs", { token });
