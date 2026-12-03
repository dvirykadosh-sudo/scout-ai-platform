"use client";
// שלב 96: עזרה בהקשר (כפתור "?"), סיור ראשון מודרך והקראה. נטען רק כשפותחים אותם.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, storageSet } from "@/lib/api";
import { TOUR, TOUR_KEY, helpFor } from "@/lib/help96";
import { useAuth } from "../Providers";
import { Modal } from "../ui";

type Props = { mode: "help" | "tour"; onClose: () => void; onSwitch: (m: "help" | "tour") => void };

function useSpeech() {
  const [on, setOn] = useState(false);
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const stop = () => {
    if (supported) window.speechSynthesis.cancel();
    setOn(false);
  };
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (text: string) => {
    if (!supported) return;
    if (on) return stop();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "he-IL";
    u.onend = () => setOn(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setOn(true);
  };
  return { supported, on, toggle, stop };
}

function Helpful({ k }: { k: string }) {
  const [sent, setSent] = useState<"" | "yes" | "no">("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const send = async (helpful: boolean, text?: string) => {
    try {
      await api("/api/learn96/helpful", { method: "POST", body: { key: k, helpful, ...(text ? { note: text } : {}) } });
      setSent(helpful ? "yes" : "no");
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  if (sent === "yes") return <p role="status">תודה! שמחים שזה עזר.</p>;
  if (sent === "no")
    return (
      <p role="status">
        תודה. כתבו לנו מה חסר:{" "}
        <Link href="/requests" className="link">
          בקשת תוכן
        </Link>
      </p>
    );
  return (
    <div className="help96-fb">
      <p id="help96-q">האם זה עזר?</p>
      <div className="actions" role="group" aria-labelledby="help96-q">
        <button type="button" className="btn" onClick={() => send(true)}>
          כן, עזר
        </button>
        <button type="button" className="btn" onClick={() => setNote(note || " ")}>
          לא ממש
        </button>
      </div>
      {note && (
        <div>
          <label htmlFor="help96-note">מה היה חסר? (לא חובה, בלי פרטים אישיים)</label>
          <textarea id="help96-note" rows={2} maxLength={300} value={note.trim() ? note : ""} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn btn-primary" onClick={() => send(false, note.trim())}>
            שליחה
          </button>
        </div>
      )}
      {err && <p className="error-text">{err}</p>}
    </div>
  );
}

function HelpPanel({ onClose, onSwitch }: Omit<Props, "mode">) {
  const pathname = usePathname() || "/";
  const h = helpFor(pathname);
  const sp = useSpeech();
  const text = `${h.title}. ${h.steps.map((s, i) => `${i + 1}. ${s}`).join(" ")}`;
  return (
    <Modal open onClose={() => { sp.stop(); onClose(); }} title={h.title}>
      <ol className="plain-list help96-steps">
        {h.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="actions">
        {sp.supported && (
          <button type="button" className="btn" aria-pressed={sp.on} onClick={() => sp.toggle(text)}>
            {sp.on ? "עצירת הקראה" : "הקראה"}
          </button>
        )}
        <button type="button" className="btn" onClick={() => { sp.stop(); onSwitch("tour"); }}>
          סיור של דקה
        </button>
      </div>
      {h.links && (
        <ul className="plain-list">
          {h.links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} onClick={onClose}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link href="/help" onClick={onClose}>
          כל השאלות הנפוצות
        </Link>
      </p>
      <Helpful k={h.key} />
    </Modal>
  );
}

function Tour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const { token } = useAuth();
  const router = useRouter();
  const step = TOUR[i]!;
  const last = i === TOUR.length - 1;
  const live = useRef<HTMLParagraphElement>(null);
  const finish = (value: "done" | "dismissed") => {
    storageSet(TOUR_KEY, value);
    if (token) api("/api/learn96/state", { method: "PUT", token, body: { key: "tour", value } }).catch(() => {});
    onClose();
  };
  return (
    <Modal open onClose={() => finish("dismissed")} title={`סיור: ${step.title}`} footer={
      <div className="actions">
        <button type="button" className="btn ghost" onClick={() => finish("dismissed")}>
          לא עכשיו
        </button>
        {i > 0 && (
          <button type="button" className="btn" onClick={() => setI(i - 1)}>
            הקודם
          </button>
        )}
        {last ? (
          <button type="button" className="btn btn-primary" onClick={() => finish("done")}>
            סיימתי
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)}>
            הבא
          </button>
        )}
      </div>
    }>
      <p className="hint" ref={live} role="status">
        צעד {i + 1} מתוך {TOUR.length}
      </p>
      <p>{step.text}</p>
      {step.href && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (step.href === "/quick") finish("done");
            else onClose();
            router.push(step.href!);
          }}
        >
          {step.cta}
        </button>
      )}
    </Modal>
  );
}

export function Learn96({ mode, onClose, onSwitch }: Props) {
  return mode === "tour" ? <Tour onClose={onClose} /> : <HelpPanel onClose={onClose} onSwitch={onSwitch} />;
}
