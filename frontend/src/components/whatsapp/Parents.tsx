"use client";

// לשונית "הורים" (שלב 79): ספריית תבניות בארבע שפות, טופס מילוי, תצוגת בועה, מונה אורך, הרצה יבשה ושליחה עם הגנה מכפל-שליחה.
// הנוסחים בספרייה נכתבו ביד. מומלץ שדובר/ת השפה יעבור עליהם לפני שימוש ראשון (בערבית, ברוסית ובאנגלית).
import { useEffect, useMemo, useState } from "react";
import { Eye, Languages, Send, Siren } from "lucide-react";
import { formatDateFor, newIdemKey } from "@/lib/wa79";
import { waApi, type DryRun, type LibraryItem, type WaLang } from "@/lib/wa-api";
import { ContactPicker } from "./ContactPicker";
import { LengthMeter } from "./LengthMeter";
import { WaBubble } from "./WaBubble";
import { Alert, Check, Field, rnd, useAct, useLoad } from "./wa-ui";

const TOKEN = /\{\{\s*([^{}|]{1,40}?)\s*(?:\|\s*([^{}]{0,80}?)\s*)?\}\}/g;
const DATE_KEYS = new Set(["date", "deadline"]);
const TIME_KEYS = new Set(["time", "newTime", "oldTime", "endTime"]);
const PER_CONTACT = new Set(["name", "fullName", "battalion", "role"]);
export const labelOf = (name: string) => name.replace(/_/g, " ");

/** ממלא את הערכים בטקסט להצגה בלבד. השרת עושה את אותה החלפה בזמן השליחה, ולכן מה שרואים כאן הוא מה שיישלח. */
export function fillPreview(body: string, vals: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = body.replace(TOKEN, (_m, name: string, fb?: string) => {
    const k = name.trim().replace(/\s+/g, "_");
    const v = vals[k]?.trim();
    if (v) return v;
    if (fb) return fb;
    missing.push(k);
    return `‹${labelOf(k)}›`;
  });
  return { text, missing: [...new Set(missing)] };
}

const RISK: Record<DryRun["risk"], { label: string; cls: string }> = { low: { label: "סיכון נמוך", cls: "ok" }, medium: { label: "סיכון בינוני", cls: "ask" }, high: { label: "סיכון גבוה", cls: "bad" } };
const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleString("he-IL", { weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const fmtDur = (ms: number) => (ms < 90_000 ? "פחות מדקה וחצי" : ms < 5_400_000 ? `כ-${Math.round(ms / 60_000)} דקות` : ms < 172_800_000 ? `כ-${Math.round(ms / 3_600_000)} שעות` : `כ-${Math.round(ms / 86_400_000)} ימים`);

export function DryRunCard({ dry }: { dry: DryRun }) {
  const r = RISK[dry.risk];
  return (
    <div className="wa-card" style={{ marginTop: 10 }} role="region" aria-label="תוצאת הרצה יבשה">
      <h3>הרצה יבשה <span className={`wa79-tag ${r.cls}`}>{r.label}</span></h3>
      <p>{dry.count} הודעות. {dry.finishAt ? <>הראשונה תצא ב-{fmtDay(dry.firstAt)} והאחרונה ב-{fmtDay(dry.finishAt)} (משך {fmtDur(dry.durationMs)}).</> : "לא ניתן לחשב מועד סיום."}</p>
      {dry.perDay.length > 1 && <p className="wa-muted">פריסה לפי ימים: {dry.perDay.map((d) => `${d.date.slice(8)}.${d.date.slice(5, 7)}: ${d.count}`).join(" · ")}</p>}
      {dry.warnings.length > 0 && <ul style={{ margin: "6px 0", paddingInlineStart: 20 }}>{dry.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {dry.skippedOptOut > 0 && <p className="wa-muted">{dry.skippedOptOut} נמענים שביקשו להפסיק לא נכללו.</p>}
      <p className="wa-muted">{dry.note}</p>
    </div>
  );
}

export function Parents({ token }: { token: string }) {
  const api = waApi(token);
  const lib = useLoad(() => api.library(), [token]);
  const contacts = useLoad(() => api.contacts(), [token]);
  const { act, busy } = useAct();

  const [lang, setLang] = useState<WaLang>("he");
  const [kind, setKind] = useState("cancel");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [dates, setDates] = useState<Record<string, string>>({});
  const [body, setBody] = useState("");
  const [ids, setIds] = useState<number[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [shorten, setShorten] = useState(false);
  const [trainees, setTrainees] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [dry, setDry] = useState<DryRun | null>(null);
  const [done, setDone] = useState("");
  const [idem, setIdem] = useState(() => newIdemKey(rnd()));
  const fresh = () => setIdem(newIdemKey(rnd()));

  const items = lib.data?.items ?? [];
  const item: LibraryItem | undefined = items.find((i) => i.id === `${kind}:${lang}`);
  // כשעוברים לתבנית אחרת: הטקסט מתחלף, הערכים נשארים (אותו תאריך ואותה פעולה בדרך כלל חוזרים בכמה הודעות)
  useEffect(() => { if (item) { setBody(item.body); setConfirming(false); setDry(null); fresh(); } }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const fields = (item?.fields ?? []).filter((f) => !PER_CONTACT.has(f.key));
  const approval = item?.rsvp === "approval";
  const filled = useMemo(() => fillPreview(body, vals), [body, vals]);
  const required = (item?.fields ?? []).filter((f) => !f.optional && !PER_CONTACT.has(f.key) && !vals[f.name]?.trim());
  const all = contacts.data ?? [];
  const chosen = all.filter((c) => ids.includes(c.id));
  const hasTrainees = chosen.some((c) => c.audience === "trainees");
  const eventTitle = (vals["שם_הפעולה"] || vals["אירוע"] || "").trim();
  const problem = !item ? "טוען…" : ids.length === 0 ? "בחרו לפחות הורה אחד." : required.length ? `חסר: ${required.map((f) => labelOf(f.name)).join(", ")}.` : approval && !eventTitle ? "בקשת אישור צריכה שם פעולה." : "";

  const edit = () => { setConfirming(false); setDry(null); setDone(""); fresh(); };
  const setVal = (name: string, v: string) => { setVals((x) => ({ ...x, [name]: v })); edit(); };
  const setDate = (name: string, iso: string) => { setDates((x) => ({ ...x, [name]: iso })); setVals((x) => ({ ...x, [name]: formatDateFor(lang, iso) })); edit(); };
  // החלפת שפה מתרגמת מחדש את התאריכים שכבר נבחרו
  useEffect(() => { setVals((x) => { const n = { ...x }; for (const [k, iso] of Object.entries(dates)) n[k] = formatDateFor(lang, iso); return n; }); }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = async () => {
    setDone("");
    setConfirming(true);
    const r = await act(() => api.dryRun({ contactIds: ids, text: filled.text, sameText: true, urgent }));
    setDry(r);
  };

  const send = async () => {
    if (!item) return;
    const extra = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim().slice(0, 120)]));
    const r = await act(() => api.broadcast({ contactIds: ids, template: body, rsvp: approval || undefined, kind: approval ? "approval" : undefined, eventTitle: approval ? eventTitle.slice(0, 80) : undefined, extra, urgent: urgent || undefined, shorten: shorten || undefined, idemKey: idem, confirmTrainees: hasTrainees ? trainees : undefined }));
    if (!r) return;
    const n = r.created?.length ?? 0;
    const skipped = r.skipped ?? [];
    const dup = skipped.filter((s) => /כבר נשלחה/.test(s.reason)).length;
    setConfirming(false);
    setDry(null);
    setIds([]);
    setUrgent(false);
    setTrainees(false);
    fresh();
    setDone(n === 0 && dup ? "ההודעה הזו כבר נשלחה לכל הנמענים שבחרתם, ולכן לא נוספה שוב." : `נכנסו לתור ${n} הודעות${skipped.length ? `. דולגו ${skipped.length}: ${skipped.slice(0, 3).map((s) => `${s.name} (${s.reason})`).join(", ")}` : ""}.${approval && n ? ' את התשובות תראו בלשונית "אישורי הגעה".' : ""}`);
  };

  const langs = lib.data ? (Object.keys(lib.data.langs) as WaLang[]) : [];
  const installedIn = (l: WaLang) => items.filter((i) => i.lang === l && i.installed).length;
  const totalIn = (l: WaLang) => items.filter((i) => i.lang === l).length;
  const install = async (b: { ids?: string[]; lang?: WaLang }, ok: string) => { if (await act(() => api.installLibrary(b), ok)) void lib.reload(); };

  return (
    <div className="wa-stack">
      <section className="wa-card" aria-label="ספריית תבניות להורים">
        <h2><Languages size={22} aria-hidden="true" style={{ verticalAlign: "-4px", marginInlineEnd: 8 }} />הודעות להורים בארבע שפות</h2>
        <p className="wa-muted">שבע הודעות שחוזרות כל שנה: ביטול, שינוי שעה, מחנה, איסוף, אישור יציאה, פעילות מיוחדת ותודה. בחרו שפה וסוג, מלאו כמה פרטים, ובדקו איך זה ייראה אצל ההורים.</p>
        {lib.error && <Alert>{lib.error}</Alert>}
        {lib.data && <Alert info>{lib.data.note}</Alert>}
        {langs.length > 0 && (
          <>
            <ul className="wa79-chips" aria-label="שפת ההודעה" style={{ marginTop: 12 }}>
              {langs.map((l) => (
                <li key={l}>
                  <button type="button" className="wa79-chip" aria-pressed={lang === l} onClick={() => setLang(l)}>
                    {lib.data!.langs[l]} <small>{installedIn(l)}/{totalIn(l)} מותקנות</small>
                  </button>
                </li>
              ))}
            </ul>
            <ul className="wa79-lib" aria-label={`סוגי הודעות ב${lib.data!.langs[lang]}`}>
              {lib.data!.kinds.map((k) => {
                const it = items.find((i) => i.id === `${k.id}:${lang}`);
                return (
                  <li key={k.id} data-picked={kind === k.id}>
                    <h4>{k.he}</h4>
                    <div className="wa-row" style={{ gap: 6 }}>
                      {k.rsvp && <span className="wa79-tag ask">מבקש תשובה</span>}
                      {it?.installed ? <span className="wa79-tag ok">מותקנת בתבניות</span> : <span className="wa79-tag">לא מותקנת</span>}
                    </div>
                    <div className="wa-row" style={{ gap: 6 }}>
                      <button type="button" className="wa-btn small" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{kind === k.id ? "נבחרה" : "בחירה"}</button>
                      {it && !it.installed && <button type="button" className="wa-btn soft small" disabled={busy} onClick={() => install({ ids: [it.id] }, "התבנית נוספה לרשימת התבניות.")}>התקנה</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="wa-row" style={{ marginTop: 12 }}>
              <button type="button" className="wa-btn soft small" disabled={busy || installedIn(lang) === totalIn(lang)} onClick={() => install({ lang }, `כל התבניות ב${lib.data!.langs[lang]} נוספו.`)}>התקנת כל התבניות ב{lib.data!.langs[lang]}</button>
              <button type="button" className="wa-btn soft small" disabled={busy || items.every((i) => i.installed)} onClick={() => install({}, "כל הספרייה נוספה לתבניות.")}>התקנת כל הספרייה</button>
            </div>
          </>
        )}
      </section>

      {item && (
        <section className="wa-card" aria-label="כתיבת הודעה להורים">
          <h2>{lib.data!.kinds.find((k) => k.id === kind)?.he} · {lib.data!.langs[lang]}</h2>
          {done && <Alert info>{done}</Alert>}
          <div className="wa-grid2" style={{ alignItems: "start" }}>
            <div className="wa-stack">
              {fields.length > 0 && (
                <div className="wa-row" style={{ alignItems: "flex-end" }}>
                  {fields.map((f) => (
                    <Field key={f.name} label={`${labelOf(f.name)}${f.optional ? " (לא חובה)" : ""}`}>
                      {(id) =>
                        DATE_KEYS.has(f.key) ? (
                          <>
                            <input id={id} type="date" value={dates[f.name] ?? ""} onChange={(e) => setDate(f.name, e.target.value)} />
                            {vals[f.name] && <small className="wa-muted" dir={item.dir}>ייכתב: {vals[f.name]}</small>}
                          </>
                        ) : TIME_KEYS.has(f.key) ? (
                          <input id={id} type="time" value={vals[f.name] ?? ""} onChange={(e) => setVal(f.name, e.target.value)} />
                        ) : (
                          <input id={id} dir="auto" maxLength={120} value={vals[f.name] ?? ""} onChange={(e) => setVal(f.name, e.target.value)} />
                        )
                      }
                    </Field>
                  ))}
                </div>
              )}
              <Field label="הטקסט (אפשר לערוך)">{(id) => <textarea id={id} dir={item.dir} rows={9} maxLength={4000} value={body} onChange={(e) => { setBody(e.target.value); edit(); }} />}</Field>
            </div>
            <div className="wa-stack">
              <WaBubble text={filled.text} dir={item.dir} />
              <LengthMeter text={filled.text} audience="parents" />
              {filled.missing.length > 0 && <p className="wa-muted" role="status">עדיין חסר: {filled.missing.map(labelOf).join(", ")}</p>}
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <ContactPicker contacts={all} value={ids} onChange={(v) => { setIds(v); edit(); }} legend="נמענים" defaultAudience="parents" />
          </div>
          <div className="wa-row" style={{ marginTop: 10 }}>
            <Check checked={urgent} onChange={(v) => { setUrgent(v); edit(); }}><Siren size={16} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> <b>דחוף</b> (עוקף השהיות ושעות שקט, עם מכסה יומית)</Check>
            <Check checked={shorten} onChange={(v) => { setShorten(v); edit(); }}>לקצר קישורים בהודעה (בלי מעקב)</Check>
          </div>
          {approval && <p className="wa-muted">זו בקשת אישור: התשובות 1 (מאשר/ת) ו-2 (לא מאשר/ת) יירשמו אוטומטית, ובלשונית "אישורי הגעה" תראו מי עוד לא ענה.</p>}
          {problem && <p className="wa-muted" role="status">{problem}</p>}

          {!confirming ? (
            <div className="wa-row" style={{ marginTop: 12 }}>
              <button type="button" className="wa-btn" disabled={busy || Boolean(problem)} onClick={next}><Eye size={18} aria-hidden="true" />בדיקה לפני שליחה</button>
            </div>
          ) : (
            <div className="wa-confirm" role="group" aria-label="אישור שליחה" style={{ marginTop: 12 }}>
              <p style={{ margin: "0 0 8px", fontWeight: 800 }}>תישלח הודעה ל-{ids.length} נמענים{urgent ? " כהודעה דחופה" : ""}.</p>
              <p className="wa-muted" style={{ margin: "0 0 8px" }}>{chosen.slice(0, 6).map((c) => c.name).join(", ")}{chosen.length > 6 ? ` ועוד ${chosen.length - 6}` : ""}</p>
              {dry && <DryRunCard dry={dry} />}
              {hasTrainees && <Check checked={trainees} onChange={setTrainees}><b>בין הנמענים יש חניכים (קטינים).</b> אני מאשר/ת ששליחה אליהם מתאימה לגילם.</Check>}
              <div className="wa-row" style={{ marginTop: 10 }}>
                <button type="button" className="wa-btn" disabled={busy || (hasTrainees && !trainees)} onClick={send}><Send size={18} aria-hidden="true" />אישור ושליחה לתור</button>
                <button type="button" className="wa-btn soft" disabled={busy} onClick={() => { setConfirming(false); setDry(null); }}>חזרה לעריכה</button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
