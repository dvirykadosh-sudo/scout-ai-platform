"use client";

// שלב 89: "משהו לא עובד" בכותרת. הועבר מ-PilotParts, כדי שכל עמוד לא יטען את כל לוחות הפיילוט והסקרים.
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Field, Modal } from "../ui";

export function ReportButton() {
  const { token } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const send = async () => {
    try {
      await api("/api/report", { method: "POST", token, body: { text, page: window.location.pathname, device: `${navigator.userAgent.slice(0, 120)} · ${window.innerWidth}x${window.innerHeight}` } });
      toast("תודה! הדיווח התקבל.", { kind: "success" });
      setText("");
      setOpen(false);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  return (
    <>
      <button type="button" className="a11y-btn" onClick={() => setOpen(true)}>
        משהו לא עובד
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="דיווח על תקלה" footer={<><button type="button" className="btn" onClick={() => setOpen(false)}>ביטול</button><button type="button" className="btn btn-primary" onClick={send} disabled={text.trim().length < 3}>שליחה</button></>}>
        <p className="hint">העמוד וסוג המכשיר יצורפו אוטומטית. אל תכתבו סיסמאות.</p>
        <Field label="מה קרה?" htmlFor="rp-text">
          <textarea id="rp-text" rows={4} maxLength={800} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}
