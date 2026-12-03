"use client";

// ניוזלטר להורים במייל (שלב 79): בונים מכתב מסיכומי הפעולות, רואים אותו לפני שליחה, ושולחים דרך תור המיילים של האתר.
// בכל מכתב יש קישור הסרה אישי. כתובות מייל נשמרות באתר, ומי שהסיר את עצמו לא מקבל יותר.
import { useEffect, useState } from "react";
import { Eye, MailPlus, Send, Trash2 } from "lucide-react";
import { waApi, type Candidate, type NewsletterItem } from "@/lib/wa-api";
import { Alert, Check, Field, useAct, useLoad } from "./wa-ui";

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function Newsletter({ token }: { token: string }) {
  const api = waApi(token);
  const emails = useLoad(() => api.emails(), [token]);
  const [to, setTo] = useState(() => iso(new Date()));
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 13 * 86_400_000)));
  const cands = useLoad(() => api.candidates(from, to), [token, from, to]);
  const { act, busy } = useAct();

  const [raw, setRaw] = useState("");
  const [subject, setSubject] = useState("מה היה אצלנו בשבועיים האחרונים");
  const [intro, setIntro] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [sums, setSums] = useState<Record<string, string>>({});
  const [html, setHtml] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState("");

  const list: Candidate[] = cands.data?.items ?? [];
  const keyOf = (c: Candidate) => `${c.date}|${c.title}`;
  useEffect(() => { setSums((s) => { const n = { ...s }; for (const c of list) if (!(keyOf(c) in n)) n[keyOf(c)] = c.summary; return n; }); }, [cands.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const items: NewsletterItem[] = list.filter((c) => picked[keyOf(c)]).map((c) => ({ title: c.title, date: c.date, summary: (sums[keyOf(c)] ?? "").trim() }));
  const active = (emails.data?.emails ?? []).filter((e) => !e.optedOut).length;
  const problem = subject.trim().length < 3 ? "הנושא קצר מדי." : items.length === 0 ? "בחרו לפחות פעולה אחת." : active === 0 ? "אין נמענים פעילים ברשימה." : emails.data && !emails.data.mailReady ? "שליחת מייל לא מוגדרת בשרת." : "";
  const touch = () => { setHtml(""); setConfirming(false); setDone(""); };

  const addEmails = async () => {
    const r = await act(() => api.addEmails(raw));
    if (!r) return;
    setRaw("");
    setDone(`נוספו ${r.added} כתובות${r.existing ? `, ${r.existing} כבר היו ברשימה` : ""}${r.invalid.length ? `, ו-${r.invalid.length} לא תקינות (${r.invalid.slice(0, 3).join(", ")})` : ""}${r.limit ? ". הרשימה מלאה (עד 300)" : ""}.`);
    void emails.reload();
  };
  const preview = async () => { const r = await act(() => api.previewNewsletter({ subject, intro, items })); if (r) setHtml(r.html); };
  const send = async () => {
    const r = await act(() => api.sendNewsletter({ subject, intro, items }));
    if (!r) return;
    setConfirming(false);
    setDone(`המכתב נכנס לתור המיילים: ${r.queued} נמענים. הוא יישלח בתוך כמה דקות.`);
    void emails.reload();
  };

  return (
    <div className="wa-stack">
      <section className="wa-card" aria-label="רשימת מיילים להורים">
        <h2>מכתב להורים במייל</h2>
        <p className="wa-muted">מכתב קצר עם סיכומי הפעולות. הוא נשלח בנפרד מהוואטסאפ, רק לכתובות שהוספתם כאן, ובכל מכתב יש קישור הסרה אישי.</p>
        {emails.error && <Alert>{emails.error}</Alert>}
        {done && <Alert info>{done}</Alert>}
        {emails.data && !emails.data.mailReady && <Alert>שליחת מייל לא מוגדרת בשרת, ולכן אפשר להכין מכתב אבל אי אפשר לשלוח אותו.</Alert>}
        <Field label="הוספת כתובות (אחת בשורה, או מופרדות בפסיק)">{(id) => <textarea id={id} dir="ltr" rows={3} value={raw} maxLength={20000} placeholder="parent@example.com" onChange={(e) => setRaw(e.target.value)} />}</Field>
        <div className="wa-row" style={{ marginTop: 8 }}><button type="button" className="wa-btn" disabled={busy || !raw.trim()} onClick={addEmails}><MailPlus size={18} aria-hidden="true" />הוספה</button><span className="wa-muted">{active} נמענים פעילים · {(emails.data?.emails.length ?? 0) - active} הסירו את עצמם</span></div>
        {(emails.data?.emails.length ?? 0) > 0 && (
          <ul className="wa79-list" aria-label="כתובות ברשימה">
            {emails.data!.emails.map((e) => (
              <li key={e.id}>
                <span className="grow wa79-ltr">{e.email}{e.name ? ` · ${e.name}` : ""}</span>
                {e.optedOut && <span className="wa79-tag bad">הוסר מהרשימה</span>}
                <button type="button" className="wa-btn soft small" disabled={busy} onClick={async () => { if (await act(() => api.setEmailOptOut(e.id, !e.optedOut))) void emails.reload(); }}>{e.optedOut ? "החזרה לרשימה" : "הסרה מהרשימה"}</button>
                <button type="button" className="wa-btn danger small" disabled={busy} aria-label={`מחיקת ${e.email}`} onClick={async () => { if (await act(() => api.deleteEmail(e.id), "הכתובת נמחקה.")) void emails.reload(); }}><Trash2 size={16} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="wa-card" aria-label="כתיבת המכתב">
        <h3>כתיבת המכתב</h3>
        <div className="wa-row" style={{ alignItems: "flex-end" }}>
          <Field label="נושא">{(id) => <input id={id} value={subject} maxLength={120} onChange={(e) => { setSubject(e.target.value); touch(); }} />}</Field>
          <Field label="פעולות מתאריך">{(id) => <input id={id} type="date" value={from} onChange={(e) => { setFrom(e.target.value); touch(); }} />}</Field>
          <Field label="עד תאריך">{(id) => <input id={id} type="date" value={to} onChange={(e) => { setTo(e.target.value); touch(); }} />}</Field>
        </div>
        <Field label="פתיחה (לא חובה)">{(id) => <textarea id={id} rows={3} maxLength={1000} value={intro} onChange={(e) => { setIntro(e.target.value); touch(); }} />}</Field>
        <fieldset style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
          <legend style={{ fontWeight: 800, color: "var(--wa-ink)" }}>פעולות לצירוף ({items.length} נבחרו)</legend>
          {cands.error && <Alert>{cands.error}</Alert>}
          <div className="wa79-cands">
            {list.length === 0 && <p className="wa-muted">אין פעולות ביומנים בטווח הזה.</p>}
            {list.map((c) => (
              <div key={keyOf(c)}>
                <Check checked={!!picked[keyOf(c)]} onChange={(v) => { setPicked((p) => ({ ...p, [keyOf(c)]: v })); touch(); }}>
                  <b>{c.title}</b> · {c.date.split("-").reverse().slice(0, 2).join(".")}{c.group ? ` · ${c.group}` : ""} {!c.hasSummary && <span className="wa79-tag">בלי סיכום</span>}
                </Check>
                {picked[keyOf(c)] && (
                  <Field label={`סיכום ל"${c.title}"`}>{(id) => <textarea id={id} rows={2} maxLength={400} value={sums[keyOf(c)] ?? ""} onChange={(e) => { setSums((s) => ({ ...s, [keyOf(c)]: e.target.value })); touch(); }} />}</Field>
                )}
              </div>
            ))}
          </div>
        </fieldset>
        {problem && <p className="wa-muted" role="status" style={{ marginTop: 10 }}>{problem}</p>}
        <div className="wa-row" style={{ marginTop: 12 }}>
          <button type="button" className="wa-btn soft" disabled={busy || items.length === 0 || subject.trim().length < 3} onClick={preview}><Eye size={18} aria-hidden="true" />תצוגה מקדימה</button>
          <button type="button" className="wa-btn" disabled={busy || Boolean(problem)} onClick={() => setConfirming(true)}><Send size={18} aria-hidden="true" />המשך לשליחה</button>
        </div>
        {html && <iframe className="wa79-mail" title="תצוגה מקדימה של המכתב" sandbox="" srcDoc={html} style={{ marginTop: 12 }} />}
        {confirming && (
          <div className="wa-confirm" role="group" aria-label="אישור שליחת מכתב" style={{ marginTop: 12 }}>
            <p style={{ margin: "0 0 8px", fontWeight: 800 }}>יישלח מכתב עם {items.length} פעולות ל-{active} נמענים. אותו מכתב לא יישלח שוב בתוך 24 שעות.</p>
            <div className="wa-row"><button type="button" className="wa-btn" disabled={busy} onClick={send}><Send size={18} aria-hidden="true" />אישור ושליחה</button><button type="button" className="wa-btn soft" onClick={() => setConfirming(false)}>חזרה</button></div>
          </div>
        )}
        <p className="wa-muted" style={{ marginTop: 12 }}>הערה: קישור ההסרה פועל בלחיצה אחת. תוכנות סינון מייל מסוימות פותחות קישורים מראש, ולכן ייתכן שנמען יוסר בלי שלחץ. אם מישהו מדווח שלא קיבל מכתב, בדקו ברשימה אם הוא מסומן "הוסר".</p>
      </section>
    </div>
  );
}
