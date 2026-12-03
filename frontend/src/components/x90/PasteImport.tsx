"use client";

// שלב 90: ייבוא מהדבקה. מעתיקים מ-Google Docs (או מ-Word), מדביקים כאן, והאתר שומר כותרות ורשימות:
// הכותרת הראשונה היא שם הפעולה, וכל כותרת אחריה שלב. התוצאה נפתחת בעורך הכתיבה.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";

type Parsed = { title: string; stages: { name: string; minutes: number; content: string }[]; intro: string };

export function PasteImport() {
  const { token } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [html, setHtml] = useState("");
  const [preview, setPreview] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) return <p className="hint">כדי לייבא מהדבקה צריך להתחבר.</p>;
  const onPaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault(); // לא מכניסים HTML זר לעמוד. שולחים לשרת, שמנקה ומחזיר רק טקסט, כותרות ורשימות
    const h = e.clipboardData.getData("text/html");
    const t = e.clipboardData.getData("text/plain");
    const body = h ? { html: h } : { text: t };
    try {
      const r = await api<Parsed>("/api/x90/import/parse", { method: "POST", token, body });
      setHtml(h || t.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] ?? c).replace(/\n/g, "<br>"));
      setPreview(r);
    } catch (er) {
      toast(errorMessage(er), { kind: "error" });
    }
  };
  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ id: number }>("/api/x90/import/doc", { method: "POST", token, body: { html } });
      toast("נוצר מסמך בעורך", { kind: "success" });
      router.push(`/write/${r.id}`);
    } catch (er) {
      toast(errorMessage(er), { kind: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby="x90-paste">
      <h2 id="x90-paste" className="section-title">
        הדבקה מ-Google Docs
      </h2>
      <p className="hint">מעתיקים את כל המסמך (Ctrl+A ואז Ctrl+C) ומדביקים בתיבה. כותרות הופכות לשלבים, ורשימות נשמרות. זמן נלקח מסוגריים, למשל "(15 דקות)".</p>
      <div className="x90-paste" role="textbox" aria-multiline="true" aria-label="תיבת הדבקה" tabIndex={0} contentEditable suppressContentEditableWarning onPaste={(e) => void onPaste(e)} onKeyDown={(e) => !(e.ctrlKey || e.metaKey) && e.key.length === 1 && e.preventDefault()}>
        {preview ? "הודבק. אפשר להדביק שוב כדי להחליף." : "הדביקו כאן"}
      </div>
      {preview && (
        <div className="x90-preview" aria-live="polite">
          <p>
            <strong>{preview.title || "בלי כותרת"}</strong> · {preview.stages.length} שלבים
          </p>
          <ol>
            {preview.stages.map((s, i) => (
              <li key={i}>
                {s.name} ({s.minutes} דקות)
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-primary" onClick={() => void create()} disabled={busy || (!preview.stages.length && !preview.intro)}>
            פתיחה בעורך הכתיבה
          </button>
        </div>
      )}
    </section>
  );
}
