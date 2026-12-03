"use client";

// אישורי הגעה ואישורי הורים: סיכום לפי אירוע, מי ענה ומי לא (ואיך), תזכורת אחת למי שלא ענה, וסימון ידני "ההורה אישר".
// התשובות נאספות מהודעות נכנסות של אנשי קשר מוכרים ומקישור כרטיס ההזמנה. סימון ידני נרשם בנפרד ("סימון ידני") כדי שיהיה ברור שההורה לא כתב את זה בעצמו.
import Link from "next/link";
import { useEffect, useState } from "react";
import { BellRing, Check as CheckIcon, X } from "lucide-react";
import { storageGet, storageSet } from "@/lib/api";
import { rsvpLink, waNumber } from "@/lib/invite";
import { ANSWER_LABEL, VIA_LABEL } from "@/lib/wa79";
import { waApi, type WaLang } from "@/lib/wa-api";
import { Alert, Field, fmtTime, useAct, useLoad } from "./wa-ui";

const LANG_NAME: Record<WaLang, string> = { he: "עברית", ar: "ערבית", ru: "רוסית", en: "אנגלית" };

export function Rsvp({ token }: { token: string }) {
  const api = waApi(token);
  const events = useLoad(() => api.rsvpEvents(), [token]);
  const [pick, setPick] = useState("");
  const key = pick || events.data?.[0]?.key || "";
  const detail = useLoad(async () => (key ? api.event(key) : null), [token, key], 10000);
  const { act, busy } = useAct();
  const d = detail.data;
  const s = d?.summary;
  const kind = d?.kind ?? "rsvp";
  const L = ANSWER_LABEL[kind];
  // שלב 71: קישור אישור הגעה לאירוע (לכרטיס הזמנה / להדבקה בקבוצה). המפתח הוא 6 תווים ונוצר בכרטיס ההזמנה
  const [phone, setPhone] = useState("");
  const [copied, setCopied] = useState(false);
  const [lang, setLang] = useState<WaLang>("he");
  const [custom, setCustom] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => setPhone(storageGet("maoz.rsvp.phone") ?? ""), []);
  useEffect(() => { setConfirming(false); setNote(""); }, [key]);
  const link = /^[a-z0-9]{6}$/.test(key) ? rsvpLink(phone, key) : null;
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* ignore */
    }
  };

  const total = s ? s.yes + s.no + s.maybe + s.none : 0;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : "0%");
  const mark = async (id: number, answer: "yes" | "no" | "maybe" | null) => { if (await act(() => api.markAnswer(key, id, answer), answer ? "הסימון נשמר." : "הסימון בוטל.")) void detail.reload(); };
  const remind = async () => {
    const r = await act(() => api.remind(key, { lang, text: custom.trim() || undefined }));
    if (!r) return;
    setConfirming(false);
    setNote(r.queued ? `תזכורת נכנסה לתור ל-${r.queued} הורים${r.skipped.length ? `. ${r.skipped.length} דולגו (${r.skipped.slice(0, 3).map((x) => `${x.name}: ${x.reason}`).join(", ")})` : ""}.` : r.note ?? `לא נשלחה תזכורת: ${r.skipped.length ? "כולם כבר קיבלו תזכורת באירוע הזה." : "אין למי."}`);
    void detail.reload();
  };

  return (
    <section className="wa-card" aria-label="אישורי הגעה">
      <h2>אישורי הגעה ואישורי הורים</h2>
      {events.error && <Alert>{events.error}</Alert>}
      {(events.data ?? []).length === 0 ? (
        <p className="wa-muted">
          עוד לא נשלחה הודעה עם בקשת אישור. סמנו "לבקש אישור הגעה" בלשונית "שליחה", שלחו בקשת אישור הורים מלשונית "הורים", או צרו כרטיס הזמנה לסטורי עם קישור אישור הגעה: בכל פעולה במאגר, בסטודיו הייצוא, לשונית "סטורי הזמנה". <Link href="/library">למאגר הפעולות</Link>
        </p>
      ) : (
        <>
          <Field label="אירוע">
            {(id) => (
              <select id={id} value={key} onChange={(e) => setPick(e.target.value)}>
                {(events.data ?? []).map((e) => <option key={e.key} value={e.key}>{e.title} ({e.sent} נשלחו){e.kind === "approval" ? " · אישור הורים" : ""}</option>)}
              </select>
            )}
          </Field>
          {detail.error && <Alert>{detail.error}</Alert>}
          {note && <Alert info>{note}</Alert>}
          {/^[a-z0-9]{6}$/.test(key) && (
            <div className="wa-card" style={{ marginBlock: 10 }}>
              <Field label="מספר הוואטסאפ שלכם לקישור (נשמר רק בדפדפן הזה)">
                {(id) => <input id={id} dir="ltr" inputMode="tel" value={phone} onChange={(e) => (setPhone(e.target.value), storageSet("maoz.rsvp.phone", e.target.value))} aria-invalid={!!phone && !waNumber(phone)} autoComplete="off" />}
              </Field>
              {link ? (
                <p>
                  <button type="button" className="wa-btn" onClick={copy}>
                    {copied ? "הועתק ✓" : "העתקת קישור לאישור הגעה"}
                  </button>
                </p>
              ) : (
                <p className="wa-muted">כתבו מספר תקין כדי לקבל קישור. אירוע שנוצר מכרטיס הזמנה סופר גם תשובות מהקישור.</p>
              )}
            </div>
          )}
          {s && (
            <>
              <dl className="wa-row" style={{ gap: 22, margin: "12px 0 4px" }}>
                <div><dt className="wa-muted">{L.yes}</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: "1.6rem" }}>{s.yes}</dd></div>
                <div><dt className="wa-muted">{L.no}</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: "1.6rem" }}>{s.no}</dd></div>
                {kind === "rsvp" && <div><dt className="wa-muted">{L.maybe}</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: "1.6rem" }}>{s.maybe}</dd></div>}
                <div><dt className="wa-muted">{L.none}</dt><dd style={{ margin: 0, fontWeight: 800, fontSize: "1.6rem" }}>{s.none}</dd></div>
              </dl>
              {total > 0 && (
                <>
                  <div className="wa79-stack" role="img" aria-label={`${L.yes} ${s.yes}, ${L.no} ${s.no}, ${L.maybe} ${s.maybe}, ${L.none} ${s.none}`}>
                    <span className="yes" style={{ width: pct(s.yes) }} /><span className="maybe" style={{ width: pct(s.maybe) }} /><span className="no" style={{ width: pct(s.no) }} /><span className="none" style={{ width: pct(s.none) }} />
                  </div>
                  <ul className="wa79-legend" aria-hidden="true">
                    <li><i style={{ background: "#16a34a" }} />{L.yes}</li><li><i style={{ background: "#d97706" }} />{L.maybe}</li><li><i style={{ background: "#dc2626" }} />{L.no}</li><li><i style={{ background: "#a78bfa" }} />{L.none}</li>
                  </ul>
                </>
              )}

              {s.none > 0 && (
                <div className="wa-card" style={{ marginBlock: 12, background: "#faf5ff" }} role="group" aria-label="תזכורת למי שלא ענה">
                  <h3><BellRing size={20} aria-hidden="true" style={{ verticalAlign: "-3px", marginInlineEnd: 6 }} />תזכורת אחת למי שלא ענה</h3>
                  <p className="wa-muted">תישלח הודעה קצרה ל-{s.none} הורים שעוד לא ענו, פעם אחת בלבד לכל הורה באירוע הזה. אם תלחצו שוב, או תבחרו שפה אחרת, מי שכבר קיבל לא יקבל שוב.</p>
                  <div className="wa-row" style={{ alignItems: "flex-end" }}>
                    <Field label="שפת התזכורת">{(id) => <select id={id} value={lang} onChange={(e) => { setLang(e.target.value as WaLang); setConfirming(false); }}>{(Object.keys(LANG_NAME) as WaLang[]).map((l) => <option key={l} value={l}>{LANG_NAME[l]}</option>)}</select>}</Field>
                  </div>
                  <Field label="נוסח משלכם (לא חובה: בלי זה יישלח הנוסח הקבוע בשפה שנבחרה)">{(id) => <textarea id={id} rows={2} maxLength={1000} value={custom} onChange={(e) => { setCustom(e.target.value); setConfirming(false); }} />}</Field>
                  {!confirming ? (
                    <div className="wa-row" style={{ marginTop: 8 }}><button type="button" className="wa-btn" disabled={busy} onClick={() => setConfirming(true)}>המשך לתזכורת</button></div>
                  ) : (
                    <div className="wa-confirm" role="group" aria-label="אישור שליחת תזכורת" style={{ marginTop: 8 }}>
                      <p style={{ margin: "0 0 8px", fontWeight: 800 }}>לשלוח תזכורת ב{LANG_NAME[lang]} ל-{s.none} הורים?</p>
                      <div className="wa-row"><button type="button" className="wa-btn" disabled={busy} onClick={remind}>אישור ושליחה לתור</button><button type="button" className="wa-btn soft" onClick={() => setConfirming(false)}>ביטול</button></div>
                    </div>
                  )}
                </div>
              )}

              <div className="wa-table-wrap" role="region" aria-label="מי ענה מה" tabIndex={0}>
                <table className="wa-table">
                  <caption className="sh-only-sr">מי ענה מה</caption>
                  <thead><tr><th scope="col">שם</th><th scope="col">גדוד</th><th scope="col">תשובה</th><th scope="col">איך</th><th scope="col">מתי</th><th scope="col"><span className="sh-only-sr">סימון ידני</span></th></tr></thead>
                  <tbody>
                    {s.people.map((p) => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.battalion || "—"}</td>
                        <td>{p.answer ? (L as Record<string, string>)[p.answer] ?? p.answer : <span className="wa-muted">עוד לא ענה/תה</span>}</td>
                        <td>{p.via ? <span className={`wa79-tag${p.via === "manual" ? " ask" : ""}`}>{VIA_LABEL[p.via] ?? p.via}</span> : "—"}</td>
                        <td>{fmtTime(p.at) || "—"}</td>
                        <td>
                          <span className="wa-row" style={{ gap: 6 }}>
                            {!p.answer && <button type="button" className="wa-btn soft small" disabled={busy} onClick={() => mark(p.id, "yes")}><CheckIcon size={15} aria-hidden="true" />סימון: {kind === "approval" ? "ההורה אישר" : "מגיע/ה"}</button>}
                            {!p.answer && <button type="button" className="wa-btn soft small" disabled={busy} aria-label={`סימון: ${p.name} ${kind === "approval" ? "לא אישר/ה" : "לא מגיע/ה"}`} onClick={() => mark(p.id, "no")}><X size={15} aria-hidden="true" />לא</button>}
                            {p.via === "manual" && <button type="button" className="wa-btn danger small" disabled={busy} onClick={() => mark(p.id, null)}>ביטול סימון</button>}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
