"use client";

// שליחה: בחירת נמענים, תבנית או טקסט חופשי, משתנים, תצוגה מקדימה ותזמון.
// שליחה לחניכים (קטינים) דורשת אישור מפורש, וכל שליחה עוברת שלב סיכום לפני שהיא נכנסת לתור.
import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Send, Siren } from "lucide-react";
import { LENGTH_TARGETS, newIdemKey } from "@/lib/wa79";
import { waApi, type Audience, type DryRun, type WaVariable } from "@/lib/wa-api";
import { ContactPicker } from "./ContactPicker";
import { LengthMeter } from "./LengthMeter";
import { DryRunCard } from "./Parents";
import { WaBubble } from "./WaBubble";
import { Alert, Check, Field, rnd, useAct, useLoad } from "./wa-ui";

type Preview = { text: string; missing: string[]; unknown: string[] };

export function VariableChips({ variables, onPick }: { variables: WaVariable[]; onPick: (token: string) => void }) {
  return (
    <div className="wa-row" role="group" aria-label="משתנים להוספה לטקסט" style={{ gap: 6 }}>
      {variables.map((v) => (
        <button key={v.key} type="button" className="wa-btn soft small" title={`${v.help} (למשל: ${v.sample})`} onClick={() => onPick(`{{${v.name}}}`)}>
          {v.name.replace(/_/g, " ")}
        </button>
      ))}
    </div>
  );
}

/** מוסיף טקסט במקום הסמן של שדה טקסט */
export function insertAtCaret(el: HTMLTextAreaElement | null, current: string, add: string): string {
  if (!el) return `${current}${add}`;
  const s = el.selectionStart ?? current.length;
  const e = el.selectionEnd ?? current.length;
  return `${current.slice(0, s)}${add}${current.slice(e)}`;
}

export function Composer({ token }: { token: string }) {
  const api = waApi(token);
  const contacts = useLoad(() => api.contacts(), [token]);
  const tpl = useLoad(() => api.templates(), [token]);
  const { act, busy } = useAct();
  const area = useRef<HTMLTextAreaElement>(null);

  const [ids, setIds] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [when, setWhen] = useState("");
  const [rsvp, setRsvp] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [trainees, setTrainees] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState("");
  // שלב 79: דחוף, קיצור קישורים, הרצה יבשה ומפתח ייחודי לכל פעולת שליחה (לחיצה כפולה או ניסיון חוזר של הרשת לא ישלחו פעמיים)
  const [urgent, setUrgent] = useState(false);
  const [shorten, setShorten] = useState(false);
  const [dry, setDry] = useState<DryRun | null>(null);
  const [idem, setIdem] = useState(() => newIdemKey(rnd()));

  const all = useMemo(() => contacts.data ?? [], [contacts.data]);
  const chosen = useMemo(() => all.filter((c) => ids.includes(c.id)), [all, ids]);
  const hasTrainees = chosen.some((c) => c.audience === "trainees");
  const whenMs = when ? new Date(when).getTime() : 0;
  const pastWhen = Boolean(when) && whenMs < Date.now() - 60_000;
  // יעד האורך לפי הקהל המחמיר ביותר בין הנמענים
  const audience: Audience = useMemo(() => {
    const set = [...new Set(chosen.map((c) => c.audience))];
    return set.length ? set.sort((a, b) => LENGTH_TARGETS[a].max - LENGTH_TARGETS[b].max)[0] : "other";
  }, [chosen]);
  useEffect(() => setIdem(newIdemKey(rnd())), [text, ids, when, rsvp, eventTitle, urgent, shorten]);
  const problem = ids.length === 0 ? "בחרו לפחות נמען אחד." : !text.trim() ? "כתבו את ההודעה." : pastWhen ? "מועד השליחה כבר עבר." : rsvp && !eventTitle.trim() ? "כתבו שם לאירוע כדי לאסוף אישורי הגעה." : "";

  const doPreview = async () => {
    const r = await act(() => api.preview(text, ids[0]));
    if (r) setPreview({ text: r.text, missing: r.missing, unknown: r.validation.unknown });
  };

  const next = async () => {
    setDone("");
    setConfirming(true);
    setDry(await act(() => api.dryRun({ contactIds: ids, text, sameText: !/\{\{/.test(text), urgent })));
  };

  const send = async () => {
    const r = await act(
      () => api.broadcast({ contactIds: ids, template: text, whenIso: when ? new Date(when).toISOString() : undefined, rsvp: rsvp || undefined, eventTitle: rsvp ? eventTitle.trim() : undefined, confirmTrainees: hasTrainees ? trainees : undefined, urgent: urgent || undefined, shorten: shorten || undefined, idemKey: idem }),
      undefined,
    );
    if (!r) return;
    const n = r.created?.length ?? (r.jobId ? 1 : 0);
    const skipped = r.skipped?.length ?? 0;
    setConfirming(false);
    setText("");
    setIds([]);
    setPreview(null);
    setTrainees(false);
    setWhen("");
    setRsvp(false);
    setEventTitle("");
    setUrgent(false);
    setDry(null);
    // הודעה קבועה בדף (ולא רק טוסט) כדי שאפשר יהיה לקרוא אותה בנחת
    const dup = (r.skipped ?? []).filter((x) => /כבר נשלחה/.test(x.reason)).length;
    setDone(n === 0 && dup ? "ההודעה הזו כבר נשלחה לכל הנמענים שבחרתם, ולכן לא נוספה שוב." : `נכנסו לתור ${n} הודעות${skipped ? `, ו-${skipped} דולגו (מי שביקש להפסיק לקבל הודעות, או שההודעה כבר נשלחה אליו)` : ""}. תוכלו לעקוב אחריהן בלשונית "סקירה".`);
  };

  return (
    <section className="wa-card" aria-label="שליחת הודעות">
      <h2>שליחת הודעות</h2>
      <p className="wa-muted">ההודעות נכנסות לתור ויוצאות בקצב אנושי, בהתאם להגדרות ההגנה. אפשר לשלוח עד 60 נמענים בבת אחת.</p>
      {done && <Alert info>{done}</Alert>}
      {contacts.error && <Alert>{contacts.error}</Alert>}

      <ContactPicker contacts={all} value={ids} onChange={setIds} />

      <div style={{ marginTop: 14 }}>
        <Field label="תבנית (לא חובה)">
          {(id) => (
            <select id={id} value="" onChange={(e) => { const t = tpl.data?.templates.find((x) => String(x.id) === e.target.value); if (t) setText(t.body); }}>
              <option value="">בחרו תבנית כדי למלא את הטקסט…</option>
              {(tpl.data?.templates ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="הטקסט">
          {(id) => <textarea id={id} ref={area} value={text} maxLength={4000} rows={6} onChange={(e) => { setText(e.target.value); setPreview(null); }} />}
        </Field>
        {tpl.data && <VariableChips variables={tpl.data.variables} onPick={(t) => { setText((cur) => insertAtCaret(area.current, cur, t)); setPreview(null); }} />}
      </div>

      <div className="wa-row" style={{ marginTop: 12, alignItems: "flex-end" }}>
        <Field label="מועד שליחה (ריק = מיד)">{(id) => <input id={id} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
        <Check checked={rsvp} onChange={setRsvp}>לבקש אישור הגעה (כן / לא / אולי)</Check>
      </div>
      {rsvp && <Field label="שם האירוע לאישורי ההגעה">{(id) => <input id={id} value={eventTitle} maxLength={80} onChange={(e) => setEventTitle(e.target.value)} />}</Field>}

      <div className="wa-grid2" style={{ marginTop: 12, alignItems: "start" }}>
        <div>
          <WaBubble text={preview?.text ?? text} label={preview ? "תצוגה מקדימה לפי הנמען הראשון" : "תצוגה מקדימה של ההודעה"} />
          {preview && <p className="wa-muted" style={{ margin: "6px 0 0" }}>תצוגה מקדימה לפי הנמען הראשון</p>}
          {preview && preview.unknown.length > 0 && <p className="wa-bad">משתנים לא מוכרים: {preview.unknown.join(", ")}</p>}
          {preview && preview.missing.length > 0 && <p className="wa-bad">חסר מידע עבור: {preview.missing.join(", ")}</p>}
        </div>
        <LengthMeter text={preview?.text ?? text} audience={audience} />
      </div>
      <div className="wa-row" style={{ marginTop: 10 }}>
        <Check checked={urgent} onChange={setUrgent}><Siren size={16} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> <b>דחוף</b> (עוקף השהיות ושעות שקט, עם מכסה יומית)</Check>
        <Check checked={shorten} onChange={setShorten}>לקצר קישורים בהודעה (בלי מעקב)</Check>
      </div>

      {problem && <p className="wa-muted" style={{ marginTop: 10 }}>{problem}</p>}

      {!confirming ? (
        <div className="wa-row" style={{ marginTop: 12 }}>
          <button type="button" className="wa-btn soft" disabled={busy || !text.trim()} onClick={doPreview}><Eye size={18} aria-hidden="true" />תצוגה מקדימה</button>
          <button type="button" className="wa-btn" disabled={busy || Boolean(problem)} onClick={next}><Send size={18} aria-hidden="true" />בדיקה לפני שליחה</button>
        </div>
      ) : (
        <div className="wa-confirm" role="group" aria-label="אישור שליחה" style={{ marginTop: 12 }}>
          <p style={{ margin: "0 0 8px", fontWeight: 800 }}>
            תישלח הודעה ל-{ids.length} נמענים{urgent ? " כהודעה דחופה" : ""} {when ? `בתאריך ${new Date(when).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}` : "מיד"}.
          </p>
          <p className="wa-muted" style={{ margin: "0 0 8px" }}>{chosen.slice(0, 6).map((c) => c.name).join(", ")}{chosen.length > 6 ? ` ועוד ${chosen.length - 6}` : ""}</p>
          {dry && <DryRunCard dry={dry} />}
          {hasTrainees && (
            <Check checked={trainees} onChange={setTrainees}>
              <b>בין הנמענים יש חניכים (קטינים).</b> אני מאשר/ת ששליחה אליהם מתאימה לגילם, ואין בה מידע אישי או רגיש.
            </Check>
          )}
          <div className="wa-row" style={{ marginTop: 10 }}>
            <button type="button" className="wa-btn" disabled={busy || (hasTrainees && !trainees)} onClick={send}><Send size={18} aria-hidden="true" />אישור ושליחה לתור</button>
            <button type="button" className="wa-btn soft" disabled={busy} onClick={() => { setConfirming(false); setDry(null); }}>חזרה לעריכה</button>
          </div>
        </div>
      )}
    </section>
  );
}
