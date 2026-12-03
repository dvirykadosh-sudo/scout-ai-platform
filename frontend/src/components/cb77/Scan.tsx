"use client";

// שלב 77: סריקת QR של פריט במצלמת הטלפון, בלי שרת חיצוני ובלי ספרייה נוספת.
// משתמשים ב-BarcodeDetector של הדפדפן כשקיים. אם אין (למשל חלק מהדפדפנים), אפשר להקליד קוד או להדביק כתובת,
// ואפשר פשוט לסרוק במצלמה הרגילה של הטלפון: הקוד הוא קישור שפותח את הפריט באתר.
import { useCallback, useEffect, useRef, useState } from "react";
import { parseItemCode } from "@/lib/cb77";
import { Field, Modal } from "../ui";

interface Detector {
  detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (o: { formats: string[] }) => Detector;

export function ScanModal({ open, onClose, onFound }: { open: boolean; onClose: () => void; onFound: (id: number) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const [live, setLive] = useState(false);
  const [msg, setMsg] = useState("");
  const [manual, setManual] = useState("");
  const [canScan, setCanScan] = useState(false);

  const stop = useCallback(() => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setLive(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stop();
      return;
    }
    setMsg("");
    setManual("");
    setCanScan(typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia);
    return stop;
  }, [open, stop]);

  const submit = (raw: string) => {
    const id = parseItemCode(raw, window.location.origin);
    if (id === null) {
      setMsg("הקוד הזה לא שייך לארון של האתר. נסו שוב, או הקלידו את מספר הפריט.");
      return false;
    }
    stop();
    onFound(id);
    return true;
  };

  const start = async () => {
    setMsg("");
    try {
      const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
      const det = new Ctor({ formats: ["qr_code"] });
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      stream.current = s;
      const v = video.current;
      if (!v) return stop();
      v.srcObject = s;
      await v.play();
      setLive(true);
      timer.current = window.setInterval(async () => {
        try {
          const found = await det.detect(v);
          if (found[0]?.rawValue) submit(found[0].rawValue);
        } catch {
          /* פריים שלא נקרא, ממשיכים */
        }
      }, 350);
    } catch (e) {
      stop();
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setMsg(denied ? "אין הרשאה למצלמה. אפשר לאשר אותה בהגדרות הדפדפן, או להקליד את הקוד ידנית." : "לא הצלחנו לפתוח את המצלמה. אפשר להקליד את הקוד ידנית.");
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="סריקת תווית של פריט" footer={<button type="button" className="btn" onClick={onClose}>סגירה</button>}>
      {canScan ? (
        <>
          <video ref={video} className="cb77-video" muted playsInline aria-label="תצוגת המצלמה" hidden={!live} />
          {!live && (
            <button type="button" className="btn btn-primary" onClick={start}>
              פתיחת המצלמה
            </button>
          )}
          {live && <p className="hint">כוונו את המצלמה אל קוד ה-QR שעל התווית. הפריט ייפתח אוטומטית.</p>}
        </>
      ) : (
        <p className="hint">הדפדפן הזה לא יודע לסרוק מתוך האתר. אפשר לסרוק את התווית במצלמה הרגילה של הטלפון, והקישור יפתח את הפריט כאן. או להקליד את הקוד:</p>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(manual);
        }}
      >
        <Field label="קוד או כתובת של הפריט" htmlFor="cb-scan-manual" hint="למשל: 12, או הקישור שמופיע מתחת ל-QR">
          <input id="cb-scan-manual" value={manual} maxLength={300} onChange={(e) => setManual(e.target.value)} inputMode="url" dir="ltr" />
        </Field>
        <button type="submit" className="btn" disabled={!manual.trim()}>
          פתיחת הפריט
        </button>
      </form>
      {msg && (
        <p className="error-box" role="alert">
          {msg}
        </p>
      )}
    </Modal>
  );
}
