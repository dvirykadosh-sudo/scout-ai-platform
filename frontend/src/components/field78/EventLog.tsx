"use client";

// שלב 78: יומן אירועי שטח עם חותמות זמן, כבסיס לסיכום הפעולה. נשמר במכשיר בלבד (עד 3 ימים), ואפשר להוסיף סיכום בקול.
// זיהוי הדיבור הוא של הדפדפן: בכרום ובאדג' האודיו מתומלל בשירות של ספק הדפדפן. אצלנו אין שרת שמקבל או שומר הקלטה.
import { useState } from "react";
import { LOG_KIND_LABEL, israelDate, logToText } from "@/lib/field78";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { useVoice } from "../maoz/useVoice";
import { useToast } from "../Providers";
import { useField78 } from "./Field78Provider";
import { hhmm, str, useLocal } from "./store";

export function EventLog() {
  const f = useField78();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [summary, setSummary] = useLocal<string>(`scout.f78.summary.${f.activityId}`, "", (r) => str(r, 4000));
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const voice = useVoice({ onFinal: (t) => setSummary((p) => `${p}${p && !p.endsWith("\n") ? " " : ""}${t}`.slice(0, 4000)) });

  const add = () => {
    if (!note.trim()) return;
    f.log("note", note);
    setNote("");
  };
  const logText = () => logToText(f.entries, f.title);
  const full = () => [logText(), summary.trim() ? `\nסיכום:\n${summary.trim()}` : ""].join("");
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast("הועתק", { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק. אפשר לסמן ולהעתיק ידנית", { kind: "error" });
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([`﻿${full()}\n`], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `field-log-${israelDate(Date.now())}.txt`; // שם ASCII: כך הוא נשמר נכון בכל דפדפן
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="f69-body">
      <p className="hint">כל אירוע שאתם רושמים כאן (אירוע, ספירה, חתימה, תחזית) נשמר עם השעה. היומן נשמר במכשיר הזה בלבד, ונמחק אוטומטית אחרי 3 ימים. אל תרשמו מידע רפואי או פרטים מזהים של חניך.</p>
      <div className="f78-inline">
        <label className="f69-field">
          <span>הערה חדשה</span>
          <input value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        </label>
        <button type="button" className="btn btn-small" onClick={add} disabled={!note.trim()}>
          רישום
        </button>
      </div>
      {f.entries.length === 0 ? (
        <p className="hint">עוד אין רישומים.</p>
      ) : (
        <ol className="plain-list f78-rows" aria-label="יומן האירועים">
          {f.entries.map((e) => (
            <li key={e.id} data-kind={e.kind}>
              <span dir="ltr">{hhmm(e.at)}</span>
              <span>
                <strong>{LOG_KIND_LABEL[e.kind]}:</strong> {e.text}
              </span>
            </li>
          ))}
        </ol>
      )}

      <h3 className="section-title">סיכום הפעולה</h3>
      <label className="f69-field">
        <span>סיכום חופשי (אפשר להקליד או להקריא)</span>
        <textarea rows={5} value={summary} onChange={(e) => setSummary(e.target.value.slice(0, 4000))} />
      </label>
      {voice.interim && (
        <p className="hint" role="status">
          שומע: {voice.interim}
        </p>
      )}
      {voice.error && (
        <p className="error-box" role="alert">
          {voice.error}
        </p>
      )}
      <div className="actions">
        {voice.stt ? (
          <button type="button" className="btn field-btn" aria-pressed={voice.listening} onClick={voice.listening ? voice.stop : voice.start}>
            {voice.listening ? "עצירת הקלטה" : "הקלטת סיכום בקול"}
          </button>
        ) : (
          <p className="hint">הדפדפן הזה לא תומך בזיהוי דיבור. אפשר להקליד.</p>
        )}
        <button type="button" className="btn field-btn" onClick={() => setSummary((p) => `${p}${p ? "\n" : ""}${logText()}`.slice(0, 4000))} disabled={f.entries.length === 0}>
          הוספת היומן לסיכום
        </button>
      </div>
      <p className="hint">זיהוי הדיבור פועל בדפדפן (בכרום ובאדג׳ האודיו מתומלל בשירות של ספק הדפדפן). אצלנו לא נשמרת הקלטה.</p>
      <div className="actions">
        <button type="button" className="btn btn-small" onClick={() => void copy(full())} disabled={f.entries.length === 0 && !summary.trim()}>
          העתקה
        </button>
        <button type="button" className="btn btn-small" onClick={download} disabled={f.entries.length === 0 && !summary.trim()}>
          הורדה כקובץ טקסט
        </button>
        <button
          type="button"
          className="btn btn-small btn-danger"
          disabled={f.entries.length === 0 && !summary.trim()}
          onClick={() =>
            setConfirm({
              title: "מחיקת היומן והסיכום",
              message: "למחוק את יומן האירועים והסיכום מהמכשיר הזה? אי אפשר לשחזר.",
              confirmLabel: "מחיקה",
              danger: true,
              run: () => {
                f.clearLog();
                setSummary("");
              },
            })
          }
        >
          מחיקה
        </button>
      </div>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

