"use client";

// שלב 78: ספירת ראש בשעות קבועות. מגדירים כמה חניכים אמורים להיות ומתי סופרים, ורושמים כמה נספרו.
// כשהמספר לא תואם, או כשספירה מתעכבת, מופיעה התראה (גם רטט) והצוות בחדר מקבל הודעה. הכול נשמר במכשיר בלבד, בלי שמות.
import { useEffect, useRef, useState } from "react";
import { checkpoints, countAlertText, evaluateCount, minuteOfDay, nextCheckpoint, overdueCheckpoints, type CountEntry } from "@/lib/field78";
import { useToast } from "../Providers";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { buzz, hhmm, num, str, useLocal } from "./store";

interface State {
  expected: number;
  start: string;
  end: string;
  every: number;
  fixed: boolean;
  entries: CountEntry[];
}
const INIT: State = { expected: 20, start: "10:00", end: "13:00", every: 30, fixed: false, entries: [] };
const DAY_MS = 20 * 3_600_000;

const clean = (raw: unknown): State => {
  const o = (raw ?? {}) as Partial<State>;
  const now = Date.now();
  const entries = Array.isArray(o.entries)
    ? o.entries
        .filter((e): e is CountEntry => !!e && typeof e.at === "number" && typeof e.expected === "number" && typeof e.counted === "number" && now - e.at < DAY_MS && e.at <= now + 60_000)
        .slice(-40)
    : [];
  return { expected: num(o.expected, 1, 500, 20), start: str(o.start, 5) || INIT.start, end: str(o.end, 5) || INIT.end, every: num(o.every, 5, 240, 30), fixed: o.fixed === true, entries };
};

export function Headcount({ onLate }: { onLate?: () => void }) {
  const f = useField78();
  const toast = useToast();
  const [s, setS] = useLocal<State>(`scout.f78.count.${f.activityId}`, INIT, clean);
  const [counted, setCounted] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [alert, setAlert] = useState("");
  const buzzed = useRef("");

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const points = s.fixed ? checkpoints(s.start, s.end, s.every) : [];
  const nowMin = minuteOfDay(now);
  const todayStart = now - nowMin * 60_000;
  const countMinutes = s.entries.filter((e) => e.at >= todayStart).map((e) => minuteOfDay(e.at));
  const late = overdueCheckpoints(points, nowMin, countMinutes);
  const next = nextCheckpoint(points, nowMin);
  const last = s.entries.at(-1);

  // רטט פעם אחת לכל ספירה מאחרת חדשה
  const lateKey = late.join(",");
  useEffect(() => {
    if (lateKey && buzzed.current !== lateKey) {
      buzzed.current = lateKey;
      buzz();
      onLate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lateKey]);

  const record = () => {
    const n = Math.floor(Number(counted));
    if (!Number.isFinite(n) || n < 0 || n > 999) {
      toast("הקלידו כמה חניכים נספרו (מספר שלם)", { kind: "error" });
      return;
    }
    const e: CountEntry = { at: Date.now(), expected: s.expected, counted: n };
    setS((p) => ({ ...p, entries: [...p.entries, e].slice(-40) }));
    setCounted("");
    const r = evaluateCount(e.expected, e.counted);
    if (r.status === "ok") {
      setAlert("");
      f.log("count", `נספרו ${n} מתוך ${e.expected}: תואם`);
      toast(`הספירה תואמת: ${n} מתוך ${e.expected}`, { kind: "success" });
    } else {
      setAlert(countAlertText(e) ?? "");
      buzz([300, 120, 300, 120, 300]);
      f.log("count", `נספרו ${n} מתוך ${e.expected}: ${r.status === "short" ? `חסרים ${-r.diff}` : `${r.diff} יותר מהצפוי`}`);
      void f.sendAlert("headcount_mismatch");
    }
  };

  const shown = alert || countAlertText(last && Date.now() - last.at < 10 * 60_000 ? last : undefined) || "";

  return (
    <div className="f69-body">
      <p className="hint">רושמים כמה חניכים נספרו. אם המספר לא תואם למה שצפוי, מופיעה התראה והצוות בחדר מקבל הודעה (בלי שמות). המספרים נשמרים במכשיר הזה בלבד.</p>
      {late.length > 0 && (
        <p className="warn-box" role="alert">
          ספירה באיחור: {late.join(", ")}. סופרים עכשיו ורושמים כאן.
        </p>
      )}
      {shown && (
        <p className="error-box" role="alert">
          {shown}
        </p>
      )}
      <div className="form-grid">
        <Field label="כמה חניכים אמורים להיות" htmlFor="hc-exp">
          <input id="hc-exp" type="number" inputMode="numeric" min={1} max={500} value={s.expected} onChange={(e) => setS((p) => ({ ...p, expected: num(e.target.value, 1, 500, p.expected) }))} />
        </Field>
        <Field label="כמה נספרו עכשיו" htmlFor="hc-n">
          <input id="hc-n" type="number" inputMode="numeric" min={0} max={999} value={counted} onChange={(e) => setCounted(e.target.value)} onKeyDown={(e) => e.key === "Enter" && record()} />
        </Field>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary field-btn" onClick={record} disabled={counted === ""}>
          רישום ספירה
        </button>
      </div>

      <fieldset className="f69-fs">
        <legend>שעות ספירה קבועות</legend>
        <label className="check">
          <input type="checkbox" checked={s.fixed} onChange={(e) => setS((p) => ({ ...p, fixed: e.target.checked }))} />
          <span>להזכיר לי לספור בשעות קבועות</span>
        </label>
        {s.fixed && (
          <div className="form-grid">
            <Field label="מתחילים ב" htmlFor="hc-start">
              <input id="hc-start" type="time" value={s.start} onChange={(e) => setS((p) => ({ ...p, start: e.target.value }))} />
            </Field>
            <Field label="עד" htmlFor="hc-end">
              <input id="hc-end" type="time" value={s.end} onChange={(e) => setS((p) => ({ ...p, end: e.target.value }))} />
            </Field>
            <Field label="כל כמה דקות" htmlFor="hc-every">
              <select id="hc-every" value={s.every} onChange={(e) => setS((p) => ({ ...p, every: Number(e.target.value) }))}>
                {[15, 20, 30, 45, 60].map((m) => (
                  <option key={m} value={m}>
                    {m} דקות
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {s.fixed && points.length === 0 && <p className="hint">שעת הסיום צריכה להיות אחרי שעת ההתחלה.</p>}
        {s.fixed && points.length > 0 && (
          <p className="hint" role="status">
            {next ? `הספירה הבאה ב-${next.time}${next.inMin > 0 ? ` (בעוד ${next.inMin} דקות)` : " (עכשיו)"}.` : "כל הספירות של היום עברו."} שעות: {points.join(", ")}.
          </p>
        )}
      </fieldset>

      {s.entries.length > 0 && (
        <>
          <h3 className="section-title">הספירות האחרונות</h3>
          <ul className="plain-list f78-rows" aria-label="הספירות האחרונות">
            {[...s.entries]
              .slice(-6)
              .reverse()
              .map((e) => {
                const r = evaluateCount(e.expected, e.counted);
                return (
                  <li key={e.at}>
                    <span>{hhmm(e.at)}</span>
                    <span>
                      נספרו {e.counted} מתוך {e.expected}
                    </span>
                    <strong>{r.status === "ok" ? "תואם" : r.status === "short" ? `חסרים ${-r.diff}` : `${r.diff} יותר`}</strong>
                  </li>
                );
              })}
          </ul>
          <button type="button" className="btn btn-small" onClick={() => (setS((p) => ({ ...p, entries: [] })), setAlert(""))}>
            ניקוי הספירות
          </button>
        </>
      )}
    </div>
  );
}
