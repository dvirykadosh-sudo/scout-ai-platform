"use client";

// "מה עושים השבוע" (שלב 79): טיוטה להורים שנבנית מהיומן ומלוח השבט. הטיוטה היא רק טקסט לעריכה:
// שליחה אפשרית רק אחרי אישור מפורש, ושבוע אחד מקבל טיוטה אחת. אפשר לבקש שהטיוטה תיווצר לבד, אבל גם אז היא לא נשלחת בלי אישור.
import { useEffect, useMemo, useState } from "react";
import { Check as CheckIcon, FilePlus2, Save, Send, Trash2 } from "lucide-react";
import { waApi, type Draft, type WaSettings } from "@/lib/wa-api";
import { ContactPicker } from "./ContactPicker";
import { LengthMeter } from "./LengthMeter";
import { WaBubble } from "./WaBubble";
import { Alert, Check, Field, fmtTime, useAct, useLoad } from "./wa-ui";

const STEPS: { id: Draft["status"]; label: string }[] = [{ id: "draft", label: "טיוטה" }, { id: "approved", label: "אושרה" }, { id: "sent", label: "נשלחה" }];
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

export function Weekly({ token, settings, onSaved }: { token: string; settings: WaSettings; onSaved: () => void }) {
  const api = waApi(token);
  const drafts = useLoad(() => api.drafts(), [token]);
  const contacts = useLoad(() => api.contacts(), [token]);
  const { act, busy } = useAct();

  const [week, setWeek] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [ids, setIds] = useState<number[]>([]);
  const [trainees, setTrainees] = useState(false);
  const [confirming, setConfirming] = useState<"" | "send" | "rebuild" | "delete">("");
  const [done, setDone] = useState("");
  const [auto, setAuto] = useState({ weeklyDraft: settings.weeklyDraft, weeklyDraftDay: settings.weeklyDraftDay, weeklyDraftHour: settings.weeklyDraftHour });

  const list = drafts.data?.drafts ?? [];
  const nextWeek = drafts.data?.nextWeekStart ?? "";
  const ws = week || nextWeek;
  const draft = list.find((d) => d.weekStart === ws) ?? null;
  useEffect(() => { if (draft) { setTitle(draft.title); setBody(draft.body); } else { setTitle(""); setBody(""); } setConfirming(""); }, [draft?.id, draft?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = contacts.data ?? [];
  const chosen = all.filter((c) => ids.includes(c.id));
  const hasTrainees = chosen.some((c) => c.audience === "trainees");
  const dirty = !!draft && (title !== draft.title || body !== draft.body);
  const locked = draft?.status === "sent";
  const stepIdx = draft ? STEPS.findIndex((s) => s.id === draft.status) : -1;
  const sunday = useMemo(() => /^\d{4}-\d{2}-\d{2}$/.test(ws) && new Date(`${ws}T12:00:00Z`).getUTCDay() === 0, [ws]);

  const build = async (rebuild = false) => {
    const r = await act(() => api.createWeekly({ weekStart: ws, rebuild }), rebuild ? "הטיוטה נבנתה מחדש מהיומן." : undefined);
    if (!r) return;
    setConfirming("");
    if (!rebuild) setDone(r.created ? (r.empty ? "נוצרה טיוטה, אבל היומן ריק לשבוע הזה. השלימו את הרשימה ידנית לפני אישור." : "הטיוטה נבנתה מהיומן ומלוח השבט. עברו עליה ותקנו לפני האישור.") : "כבר יש טיוטה לשבוע הזה.");
    void drafts.reload();
  };
  const save = async () => { if (draft && (await act(() => api.saveDraft(draft.id, { title, body }), "הטיוטה נשמרה."))) void drafts.reload(); };
  const approve = async () => { if (draft && (await act(() => api.approveDraft(draft.id), "הטיוטה אושרה. עכשיו אפשר לשלוח."))) void drafts.reload(); };
  const sendIt = async () => {
    if (!draft) return;
    const r = await act(() => api.sendDraft(draft.id, { contactIds: ids, confirmTrainees: hasTrainees ? trainees : undefined }));
    if (!r) return;
    setConfirming("");
    setIds([]);
    setDone(`נכנסו לתור ${r.created.length} הודעות${r.skipped.length ? `, ו-${r.skipped.length} דולגו (${r.skipped.slice(0, 3).map((s) => `${s.name}: ${s.reason}`).join(", ")})` : ""}.`);
    void drafts.reload();
  };
  const remove = async () => { if (draft && (await act(() => api.deleteDraft(draft.id), "הטיוטה נמחקה."))) { setConfirming(""); void drafts.reload(); } };
  const saveAuto = async () => { if (await act(() => api.saveSettings(auto), "הגדרת הטיוטה האוטומטית נשמרה.")) onSaved(); };

  return (
    <div className="wa-stack">
      <section className="wa-card" aria-label="מה עושים השבוע">
        <h2>מה עושים השבוע</h2>
        <p className="wa-muted">הודעה שבועית להורים שנבנית מהיומן של המדריכים ומלוח האירועים של השבט. כל פעולה מופיעה פעם אחת גם אם כמה מדריכים רשמו אותה. שום דבר לא נשלח בלי שאישרתם.</p>
        {drafts.error && <Alert>{drafts.error}</Alert>}
        {done && <Alert info>{done}</Alert>}

        <div className="wa-row" style={{ alignItems: "flex-end", margin: "8px 0" }}>
          <Field label="שבוע (תחילתו ביום ראשון)">{(id) => <input id={id} type="date" value={ws} onChange={(e) => { setWeek(e.target.value); setDone(""); }} aria-invalid={!sunday} />}</Field>
          {nextWeek && ws !== nextWeek && <button type="button" className="wa-btn soft small" onClick={() => setWeek("")}>חזרה לשבוע הבא ({dm(nextWeek)})</button>}
          {!sunday && <span className="wa-bad" role="alert">התאריך חייב להיות יום ראשון.</span>}
        </div>

        {!draft ? (
          <div className="wa-row" style={{ marginTop: 6 }}>
            <p className="wa-muted" style={{ margin: 0 }}>אין עדיין טיוטה לשבוע שמתחיל ב-{ws ? dm(ws) : "…"}.</p>
            <button type="button" className="wa-btn" disabled={busy || !sunday} onClick={() => build(false)}><FilePlus2 size={18} aria-hidden="true" />בניית טיוטה מהיומן</button>
          </div>
        ) : (
          <>
            <ol className="wa79-steps" aria-label="שלבי הטיוטה">
              {STEPS.map((s, i) => (
                <li key={s.id} aria-current={i === stepIdx ? "step" : undefined} data-done={i < stepIdx}>{i < stepIdx ? <CheckIcon size={16} aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}{s.label}</li>
              ))}
            </ol>
            {draft.auto && draft.status === "draft" && <p className="wa-muted">הטיוטה נוצרה אוטומטית. היא עדיין לא נשלחה ולא תישלח בלי אישור שלכם.</p>}
            <div className="wa-grid2" style={{ alignItems: "start" }}>
              <div className="wa-stack">
                <Field label="כותרת (לשימוש פנימי)">{(id) => <input id={id} value={title} maxLength={120} disabled={locked} onChange={(e) => setTitle(e.target.value)} />}</Field>
                <Field label="נוסח ההודעה">{(id) => <textarea id={id} value={body} rows={14} maxLength={4000} disabled={locked} onChange={(e) => setBody(e.target.value)} />}</Field>
                {draft.status === "approved" && dirty && <p className="wa-warn" role="status">שיניתם את הטקסט אחרי האישור. שמירה תחזיר את הטיוטה למצב "טיוטה" ותצטרכו לאשר שוב.</p>}
              </div>
              <div className="wa-stack">
                <WaBubble text={body} />
                <LengthMeter text={body} audience="parents" />
              </div>
            </div>
            <div className="wa-row" style={{ marginTop: 12 }}>
              {!locked && <button type="button" className="wa-btn soft" disabled={busy || !dirty || title.trim().length < 2 || !body.trim()} onClick={save}><Save size={18} aria-hidden="true" />שמירת עריכה</button>}
              {draft.status === "draft" && <button type="button" className="wa-btn" disabled={busy || dirty} onClick={approve}><CheckIcon size={18} aria-hidden="true" />אישור הטיוטה</button>}
              {draft.status === "draft" && <button type="button" className="wa-btn soft" disabled={busy} onClick={() => setConfirming("rebuild")}>בנייה מחדש מהיומן</button>}
              {!locked && <button type="button" className="wa-btn danger" disabled={busy} onClick={() => setConfirming("delete")}><Trash2 size={18} aria-hidden="true" />מחיקה</button>}
              {draft.status === "draft" && dirty && <span className="wa-muted">שמרו את העריכה לפני האישור.</span>}
            </div>
            {confirming === "rebuild" && (
              <div className="wa-confirm" role="group" aria-label="אישור בנייה מחדש" style={{ marginTop: 10 }}>
                <p style={{ margin: "0 0 8px", fontWeight: 800 }}>הטקסט הנוכחי יוחלף בטקסט חדש מהיומן, והעריכות שלכם יימחקו.</p>
                <div className="wa-row"><button type="button" className="wa-btn" disabled={busy} onClick={() => build(true)}>כן, להחליף</button><button type="button" className="wa-btn soft" onClick={() => setConfirming("")}>ביטול</button></div>
              </div>
            )}
            {confirming === "delete" && (
              <div className="wa-confirm" role="group" aria-label="אישור מחיקה" style={{ marginTop: 10 }}>
                <p style={{ margin: "0 0 8px", fontWeight: 800 }}>למחוק את הטיוטה של השבוע הזה?</p>
                <div className="wa-row"><button type="button" className="wa-btn danger" disabled={busy} onClick={remove}>כן, למחוק</button><button type="button" className="wa-btn soft" onClick={() => setConfirming("")}>ביטול</button></div>
              </div>
            )}
            {draft.status === "approved" && (
              <div style={{ marginTop: 16 }}>
                <h3>שליחה</h3>
                <ContactPicker contacts={all} value={ids} onChange={setIds} legend="נמענים" defaultAudience="parents" />
                {confirming !== "send" ? (
                  <div className="wa-row" style={{ marginTop: 10 }}><button type="button" className="wa-btn" disabled={busy || ids.length === 0 || dirty} onClick={() => setConfirming("send")}><Send size={18} aria-hidden="true" />המשך לשליחה</button></div>
                ) : (
                  <div className="wa-confirm" role="group" aria-label="אישור שליחה" style={{ marginTop: 10 }}>
                    <p style={{ margin: "0 0 8px", fontWeight: 800 }}>תישלח ההודעה השבועית ל-{ids.length} נמענים. אפשר לשלוח כל שבוע פעם אחת לכל נמען.</p>
                    {hasTrainees && <Check checked={trainees} onChange={setTrainees}><b>בין הנמענים יש חניכים (קטינים).</b> אני מאשר/ת ששליחה אליהם מתאימה לגילם.</Check>}
                    <div className="wa-row" style={{ marginTop: 8 }}>
                      <button type="button" className="wa-btn" disabled={busy || (hasTrainees && !trainees)} onClick={sendIt}><Send size={18} aria-hidden="true" />אישור ושליחה לתור</button>
                      <button type="button" className="wa-btn soft" onClick={() => setConfirming("")}>חזרה</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {draft.status === "sent" && <p className="wa-ok" role="status" style={{ marginTop: 12 }}>ההודעה נשלחה לתור ב-{fmtTime(draft.sentAt)}. טיוטה שנשלחה לא נערכת. אפשר ליצור הודעה חדשה לשבוע אחר.</p>}
          </>
        )}
      </section>

      <section className="wa-card" aria-label="טיוטה אוטומטית">
        <h3>טיוטה אוטומטית</h3>
        <p className="wa-muted">אפשר שהאתר יכין לבד טיוטה בכל שבוע ויתריע שהיא מוכנה. היא לא תישלח בלי אישור, ואם היומן ריק לא תיווצר טיוטה ריקה.</p>
        <div className="wa-row" style={{ alignItems: "flex-end" }}>
          <Check checked={auto.weeklyDraft} onChange={(v) => setAuto((a) => ({ ...a, weeklyDraft: v }))}>להכין טיוטה אוטומטית</Check>
          <Field label="ביום">{(id) => <select id={id} value={auto.weeklyDraftDay} disabled={!auto.weeklyDraft} onChange={(e) => setAuto((a) => ({ ...a, weeklyDraftDay: Number(e.target.value) }))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>}</Field>
          <Field label="בשעה">{(id) => <input id={id} type="number" min={0} max={23} value={auto.weeklyDraftHour} disabled={!auto.weeklyDraft} onChange={(e) => setAuto((a) => ({ ...a, weeklyDraftHour: Math.min(23, Math.max(0, Math.round(Number(e.target.value) || 0))) }))} />}</Field>
          <button type="button" className="wa-btn soft" disabled={busy} onClick={saveAuto}><Save size={18} aria-hidden="true" />שמירה</button>
        </div>
        <p className="wa-muted">מיום חמישי והלאה הטיוטה היא לשבוע שאחרי, ולכן ברירת המחדל היא יום חמישי בשעה 9.</p>
      </section>
    </div>
  );
}
