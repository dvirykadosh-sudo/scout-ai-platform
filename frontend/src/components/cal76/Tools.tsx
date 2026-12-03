"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, api, errorMessage, fmtDate } from "@/lib/api";
import { CSV_TEMPLATE, MONTH_NAMES, addDays, dayLabel, israelToday, weekStart, type ParentDraft } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";

interface Row {
  index: number;
  date: string;
  title: string;
  row?: number | null;
  text?: string;
  detail?: string;
  reason?: string;
  block?: { label: string };
}
interface BatchOut {
  preview?: boolean;
  conflict?: boolean;
  message?: string;
  source?: number;
  created?: number;
  wouldCreate?: number;
  parsed?: number;
  matched?: number;
  guidesCopied?: number;
  errors?: { row: number; message: string }[];
  skipped?: Row[];
  clashes?: Row[];
  blocked?: Row[];
  shiftDays?: number;
}

const CLASH_OPTIONS = [
  ["block", "לעצור אם יש התנגשות חדר או ציוד"],
  ["skip", "לדלג על מה שמתנגש"],
  ["force", "לשבץ בכל זאת (הבעלים של החדר יקבל הודעה)"],
] as const;
const BLOCK_OPTIONS = [
  ["block", "לעצור אם יש תאריך חסום"],
  ["skip", "לדלג על תאריכים חסומים"],
  ["override", "לשבץ גם בתאריך חסום (עקיפה מפורשת)"],
] as const;

function Modes({ idp, clash, block, onClash, onBlock }: { idp: string; clash: string; block: string; onClash: (v: string) => void; onBlock: (v: string) => void }) {
  return (
    <div className="form-grid">
      <Field label="אם יש התנגשות חדר או ציוד" htmlFor={`${idp}-clash`}>
        <select id={`${idp}-clash`} value={clash} onChange={(e) => onClash(e.target.value)}>
          {CLASH_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="אם התאריך חסום" htmlFor={`${idp}-block`}>
        <select id={`${idp}-block`} value={block} onChange={(e) => onBlock(e.target.value)}>
          {BLOCK_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

/** פירוט מה ייווצר ומה חוסם, עם מספרי שורה כשמדובר בייבוא. */
function Report({ r }: { r: BatchOut }) {
  const n = r.conflict ? 0 : (r.created ?? 0);
  const rowTag = (x: Row) => (x.row ? `שורה ${x.row}` : dayLabel(x.date));
  return (
    <div className={r.conflict || r.errors?.length ? "warn-box" : "card"} role="status">
      {r.conflict ? <p>{r.message}</p> : <p>{r.preview ? "בבדיקה מראש: ייווצרו" : "נוצרו"} {n} אירועים{r.source !== undefined ? ` (מתוך ${r.source} במקור)` : ""}{r.parsed !== undefined ? `, נקראו ${r.parsed} שורות, ${r.matched ?? 0} מתאימות לפעולה במאגר` : ""}.</p>}
      {r.guidesCopied ? <p>שובצו מחדש {r.guidesCopied} מדריכים (בהמתנה לתשובה).</p> : null}
      {(r.errors?.length ?? 0) > 0 && (
        <>
          <p>שורות לא תקינות ({r.errors?.length}):</p>
          <ul className="plain-list">
            {r.errors?.slice(0, 20).map((e, i) => (
              <li key={i}>
                <span>
                  {e.row ? `שורה ${e.row}: ` : ""}
                  {e.message}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(r.clashes?.length ?? 0) > 0 && (
        <>
          <p>התנגשויות חדר או ציוד ({r.clashes?.length}):</p>
          <ul className="plain-list">
            {r.clashes?.slice(0, 20).map((c) => (
              <li key={c.index}>
                <span>
                  {rowTag(c)} · {c.title}: {c.text}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(r.blocked?.length ?? 0) > 0 && (
        <>
          <p>תאריכים חסומים ({r.blocked?.length}):</p>
          <ul className="plain-list">
            {r.blocked?.slice(0, 20).map((c) => (
              <li key={c.index}>
                <span>
                  {rowTag(c)} · {c.title}: {c.block?.label}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(r.skipped?.length ?? 0) > 0 && <p>ידולגו או דולגו: {r.skipped?.length}</p>}
    </div>
  );
}

// ───────────────────────── שכפול ─────────────────────────

function CopyTool({ onChanged }: { onChanged: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const ws = weekStart(israelToday());
  const [f, setF] = useState({ from: ws, to: addDays(ws, 6), preset: "year", withGuides: false, onClash: "block", onBlocked: "block" });
  const [res, setRes] = useState<BatchOut | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((x) => ({ ...x, [k]: v }));
    setRes(null);
  };

  const go = async (preview: boolean) => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<BatchOut>("/api/me/schedule/copy", { method: "POST", token, body: { from: f.from, to: f.to, preset: f.preset, withGuides: f.withGuides, onClash: f.onClash, onBlocked: f.onBlocked, ...(preview ? { preview: true } : {}) } });
      setRes(r);
      if (!preview) {
        toast(`שוכפלו ${r.created} אירועים`, { kind: "success" });
        onChanged();
      }
    } catch (e) {
      setErr(errorMessage(e));
      setRes(null);
    }
    setBusy(false);
  };

  return (
    <section className="card glass" aria-labelledby="cp-title">
      <h2 id="cp-title" className="section-title">
        שכפול שבוע או חודש (גם לשנה הבאה)
      </h2>
      <p className="hint">מעתיקים את כל האירועים בטווח לתאריכים חדשים, באותו יום בשבוע. שנה קדימה מזיזה ב-52 שבועות בדיוק, כך שהיום בשבוע נשמר.</p>
      <div className="form-grid">
        <Field label="מתאריך" htmlFor="cp-from">
          <input id="cp-from" type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
        </Field>
        <Field label="עד תאריך (עד 62 ימים)" htmlFor="cp-to">
          <input id="cp-to" type="date" value={f.to} onChange={(e) => set("to", e.target.value)} />
        </Field>
        <Field label="להעתיק ל..." htmlFor="cp-preset">
          <select id="cp-preset" value={f.preset} onChange={(e) => set("preset", e.target.value)}>
            <option value="week">שבוע קדימה</option>
            <option value="month">4 שבועות קדימה</option>
            <option value="year">שנה קדימה (52 שבועות)</option>
          </select>
        </Field>
      </div>
      <label className="check check-inline">
        <input type="checkbox" checked={f.withGuides} onChange={(e) => set("withGuides", e.target.checked)} />
        <span>לשבץ מחדש גם את המדריכים הנוספים (כל אחד יתבקש לאשר מחדש)</span>
      </label>
      <Modes idp="cp" clash={f.onClash} block={f.onBlocked} onClash={(v) => set("onClash", v)} onBlock={(v) => set("onBlocked", v)} />
      <p className="actions">
        <button type="button" className="btn" onClick={() => go(true)} disabled={busy}>
          בדיקה מראש
        </button>
        <button type="button" className="btn btn-primary" onClick={() => go(false)} disabled={busy}>
          שכפול
        </button>
      </p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {res && <Report r={res} />}
    </section>
  );
}

// ───────────────────────── ייבוא CSV ─────────────────────────

function ImportTool({ onChanged }: { onChanged: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [partial, setPartial] = useState(false);
  const [mode, setMode] = useState({ onClash: "block", onBlocked: "block" });
  const [res, setRes] = useState<BatchOut | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async (preview: boolean) => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<BatchOut>("/api/me/schedule/import", { method: "POST", token, body: { csv, partial, ...mode, ...(preview ? { preview: true } : {}) } });
      setRes(r);
      if (!preview) {
        toast(`יובאו ${r.created} אירועים`, { kind: "success" });
        setCsv("");
        onChanged();
      }
    } catch (e) {
      setErr(errorMessage(e));
      setRes(null);
    }
    setBusy(false);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([`﻿${CSV_TEMPLATE}`], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "תבנית-לוח-זמנים.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="card glass" aria-labelledby="im-title">
      <h2 id="im-title" className="section-title">
        ייבוא לוח זמנים מ-CSV
      </h2>
      <p className="hint">
        מעתיקים מאקסל או מגוגל שיטס (שמירה כ-CSV) או מדביקים. עמודות: תאריך, שעה, שם, משך, קבוצה, חדר, הערה. רק תאריך ושם חובה. שם שזהה לפעולה במאגר מתחבר אליה אוטומטית. עד 300 שורות.
      </p>
      <p className="actions">
        <button type="button" className="btn" onClick={download}>
          הורדת תבנית
        </button>
      </p>
      <Field label="טעינת קובץ CSV (לא חובה)" htmlFor="im-file">
        <input
          id="im-file"
          type="file"
          accept=".csv,text/csv,text/plain"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 200_000) return setErr("הקובץ גדול מדי (מעל 200KB). פצלו אותו");
            setCsv(await file.text());
            setRes(null);
            setErr("");
          }}
        />
      </Field>
      <Field label="תוכן ה-CSV" htmlFor="im-text" hint={`${csv.length} מתוך 60,000 תווים`}>
        <textarea id="im-text" rows={7} value={csv} maxLength={60_000} onChange={(e) => (setCsv(e.target.value), setRes(null))} spellCheck={false} />
      </Field>
      <label className="check check-inline">
        <input type="checkbox" checked={partial} onChange={(e) => (setPartial(e.target.checked), setRes(null))} />
        <span>ייבוא חלקי: לדלג על שורות לא תקינות ולייבא את השאר</span>
      </label>
      <Modes idp="im" clash={mode.onClash} block={mode.onBlocked} onClash={(v) => (setMode({ ...mode, onClash: v }), setRes(null))} onBlock={(v) => (setMode({ ...mode, onBlocked: v }), setRes(null))} />
      <p className="actions">
        <button type="button" className="btn" onClick={() => go(true)} disabled={busy || !csv.trim()}>
          בדיקה מראש
        </button>
        <button type="button" className="btn btn-primary" onClick={() => go(false)} disabled={busy || !csv.trim()}>
          ייבוא
        </button>
      </p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {res && <Report r={res} />}
    </section>
  );
}

// ───────────────────────── סיכום להורים ─────────────────────────

function ParentTool() {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<ParentDraft[] | null>(null);
  const today = israelToday();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [group, setGroup] = useState("");
  const [text, setText] = useState<Record<number, string>>({});
  const [err, setErr] = useState("");
  const [warn, setWarn] = useState<Record<number, string>>({});

  const load = useCallback(() => {
    api<ParentDraft[]>("/api/me/parent-drafts", { token, cache: "no-store" })
      .then((r) => {
        setList(r);
        setText(Object.fromEntries(r.map((d) => [d.id, d.text])));
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(load, [load]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setErr("");
    try {
      await fn();
      if (ok) toast(ok, { kind: "success" });
      load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const approve = async (d: ParentDraft, ignore: boolean) => {
    setErr("");
    try {
      await api(`/api/me/parent-drafts/${d.id}/approve`, { method: "POST", token, body: ignore ? { ignoreWarnings: true } : {} });
      setWarn((w) => ({ ...w, [d.id]: "" }));
      toast("הטיוטה אושרה. היא לא נשלחת לבד: מעתיקים ושולחים בעצמכם", { kind: "success" });
      load();
    } catch (e) {
      if (e instanceof ApiError && e.code === "PRIVACY") setWarn((w) => ({ ...w, [d.id]: e.message }));
      else setErr(errorMessage(e));
    }
  };

  const copy = async (d: ParentDraft) => {
    try {
      await navigator.clipboard.writeText(text[d.id] ?? d.text);
      toast("הטקסט הועתק", { kind: "success" });
    } catch {
      toast("ההעתקה נכשלה. סמנו והעתיקו ידנית", { kind: "error" });
    }
  };

  const mLabel = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1] ?? ""} ${ym.slice(0, 4)}`;

  return (
    <section className="card glass" aria-labelledby="pd-title">
      <h2 id="pd-title" className="section-title">
        סיכום חודשי להורים (טיוטה)
      </h2>
      <p className="hint">נכין טיוטה לפי מה ששובץ בחודש. ההודעה לא נשלחת אוטומטית לאף אחד: אתם עורכים, מאשרים, מעתיקים ושולחים בעצמכם.</p>
      <div className="form-grid">
        <Field label="חודש" htmlFor="pd-month">
          <input id="pd-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
        <Field label="קבוצה (לא חובה)" htmlFor="pd-group">
          <input id="pd-group" value={group} maxLength={40} onChange={(e) => setGroup(e.target.value)} />
        </Field>
      </div>
      <p>
        <button type="button" className="btn btn-primary" disabled={!month} onClick={() => run(() => api("/api/me/parent-drafts", { method: "POST", token, body: { month, ...(group.trim() ? { groupLabel: group.trim() } : {}) } }), "נוצרה טיוטה")}>
          יצירת טיוטה
        </button>
      </p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {list && list.length === 0 && <p>אין טיוטות.</p>}
      <ul className="cal76-drafts">
        {list?.map((d) => (
          <li key={d.id} className="card">
            <h3>
              {mLabel(d.month)}
              {d.groupLabel ? ` · ${d.groupLabel}` : ""}{" "}
              <span className={`chip ${d.status === "approved" ? "chip-accent" : ""}`}>{d.status === "approved" ? `אושרה ${d.approvedAt ? fmtDate(d.approvedAt) : ""}` : "טיוטה, לא נשלחה"}</span>
            </h3>
            <Field label={`נוסח ההודעה ל${mLabel(d.month)}`} htmlFor={`pd-t${d.id}`}>
              <textarea id={`pd-t${d.id}`} rows={9} value={text[d.id] ?? d.text} maxLength={4000} onChange={(e) => setText((t) => ({ ...t, [d.id]: e.target.value }))} />
            </Field>
            {warn[d.id] && (
              <div className="warn-box" role="alert">
                <p>{warn[d.id]}</p>
                <button type="button" className="btn" onClick={() => approve(d, true)}>
                  לאשר בכל זאת
                </button>
              </div>
            )}
            <p className="actions">
              <button type="button" className="btn" disabled={(text[d.id] ?? d.text) === d.text || (text[d.id] ?? "").length < 10} onClick={() => run(() => api(`/api/me/parent-drafts/${d.id}`, { method: "PATCH", token, body: { text: text[d.id] } }), "הנוסח נשמר. הטיוטה חזרה למצב טיוטה")}>
                שמירת עריכה
              </button>
              <button type="button" className="btn btn-primary" onClick={() => approve(d, false)} disabled={d.status === "approved" && (text[d.id] ?? d.text) === d.text}>
                אישור הנוסח
              </button>
              <button type="button" className="btn" onClick={() => copy(d)}>
                העתקה
              </button>
              <button type="button" className="btn btn-danger" onClick={() => run(() => api(`/api/me/parent-drafts/${d.id}`, { method: "DELETE", token }), "הטיוטה נמחקה")}>
                מחיקה<span className="sr-only"> של טיוטת {mLabel(d.month)}</span>
              </button>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Tools({ onChanged }: { onChanged: () => void }) {
  return (
    <div className="cal76-stack">
      <CopyTool onChanged={onChanged} />
      <ImportTool onChanged={onChanged} />
      <ParentTool />
    </div>
  );
}
