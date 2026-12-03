"use client";

// שלב 78: כפתור "אירוע". לחיצה אחת: רושמת ביומן, מתריעה לכל הצוות בחדר, ופותחת רשימת פעולות עם מספרי חירום וקישורים לנהלים הרשמיים.
// הנוסח כאן לוגיסטי בלבד. אין בו שום הוראה רפואית: טיפול רפואי רק לפי הנחיות מד״א והנוהל הרשמי (קישורים). הנוסח נשמר גם במכשיר, לשימוש בלי קליטה.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { EMERGENCY_NUMBERS, INCIDENT_STEPS_DEFAULT, OFFICIAL_LINKS, cleanSteps, safeHttpsUrl } from "@/lib/field78";
import { isAdminUser, useAuth, useToast } from "../Providers";
import { Modal } from "../ui";
import { useField78 } from "./Field78Provider";
import { hhmm, useLocal } from "./store";

interface Stored {
  steps: string[];
  approved: boolean;
  approvedBy: string | null;
  at: string | null;
}
const KEY = "scout.f78.incident";

/** נוסח האירוע: מהשרת כשיש חיבור, אחרת מהמכשיר, ואחרת טיוטת ברירת המחדל. */
function useIncidentText() {
  const [stored, setStored] = useLocal<Stored | null>(KEY, null, (raw) => {
    const o = raw as Partial<Stored> | null;
    const steps = cleanSteps(o?.steps);
    return steps.length ? { steps, approved: o?.approved === true, approvedBy: typeof o?.approvedBy === "string" ? o.approvedBy : null, at: typeof o?.at === "string" ? o.at : null } : null;
  });
  const [source, setSource] = useState<"server" | "device" | "default">("default");
  const load = useCallback(async () => {
    try {
      const r = await api<{ steps: string[] | null; approved: boolean; approvedBy: string | null; at: string | null }>("/api/field78/incident", { cache: "no-store" });
      const steps = cleanSteps(r.steps);
      if (steps.length) {
        setStored({ steps, approved: r.approved, approvedBy: r.approvedBy, at: r.at });
        setSource("server");
      }
    } catch {
      /* בלי קליטה: משתמשים במה שנשמר במכשיר */
    }
  }, [setStored]);
  useEffect(() => {
    void load();
  }, [load]);
  const steps = stored?.steps?.length ? stored.steps : INCIDENT_STEPS_DEFAULT;
  return { steps, approved: !!stored?.steps?.length && stored.approved, by: stored?.approvedBy ?? null, at: stored?.at ?? null, source: stored?.steps?.length ? (source === "server" ? "server" : "device") : "default", reload: load };
}

function AdminEditor({ current, onSaved }: { current: string[]; onSaved: () => void }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [text, setText] = useState(current.join("\n"));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!isAdminUser(user)) return null;
  const save = async (approve: boolean) => {
    setBusy(true);
    setErr("");
    try {
      await api("/api/field78/incident", { method: "PUT", token, body: { steps: cleanSteps(text.split("\n")), approve } });
      toast(approve ? "הנוסח נשמר ואושר" : "הנוסח נשמר כטיוטה", { kind: "success" });
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <details className="f78-admin">
      <summary>עריכת הנוסח (אדמין)</summary>
      <p className="hint">שורה לכל סעיף, עד 12 סעיפים. הדביקו כאן את הנוסח מנוהל התנועה. בלי הוראות רפואיות: אלה רק בקישורים הרשמיים. הנוסח שתאשרו יופיע אצל כל המדריכים וישמר גם במכשיר שלהם.</p>
      <label className="f69-field">
        <span>סעיפי האירוע</span>
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void save(false)}>
          שמירה כטיוטה
        </button>
        <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => void save(true)}>
          שמירה ואישור
        </button>
      </div>
    </details>
  );
}

/** כפתור קבוע בפינת המסך + חלון האירוע */
export function IncidentButton() {
  const f = useField78();
  const toast = useToast();
  const text = useIncidentText();
  const open = f.incidentOpen;
  const setOpen = f.setIncidentOpen;
  const [done, setDone] = useState<boolean[]>([]);
  const [note, setNote] = useState("");
  const [own, setOwn] = useLocal<string>("scout.f78.ownlink", "", (r) => (typeof r === "string" ? r.slice(0, 300) : ""));
  const [ownDraft, setOwnDraft] = useState("");
  const ownUrl = safeHttpsUrl(own);

  useEffect(() => {
    if (open) setDone(text.steps.map(() => false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, text.steps.length]);

  const press = async () => {
    setOpen(true);
    if (f.mine) return; // כבר פתוח אצלנו: רק פותחים את החלון, בלי שידור כפול
    f.setMine(true);
    f.log("incident", "נלחץ כפתור אירוע");
    const r = await f.sendAlert("incident");
    if (r === "sent") toast("הצוות בחדר קיבל התראה", { kind: "success" });
    else if (r === "failed") toast("לא הצלחנו להתריע לצוות. התקשרו אליהם ישירות.", { kind: "error" });
  };
  const finish = async () => {
    f.setMine(false);
    f.log("all_clear", "האירוע הסתיים");
    await f.sendAlert("all_clear");
    setOpen(false);
  };
  const addNote = () => {
    if (!note.trim()) return;
    f.log("note", note);
    setNote("");
    toast("נרשם ביומן", { kind: "success" });
  };

  return (
    <>
      <button type="button" className="btn btn-danger f78-incident-btn no-print" onClick={() => void press()} aria-haspopup="dialog" aria-label="אירוע: פתיחת נוהל אירוע והתראה לצוות">
        אירוע
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="אירוע בשטח"
        wide
        footer={
          <>
            <button type="button" className="btn btn-primary" onClick={() => void finish()}>
              סיום האירוע
            </button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              סגירה (האירוע נשאר פתוח)
            </button>
          </>
        }
      >
        <div className="f78-incident">
          <p className="f78-status" role="status">
            {f.room ? "הצוות בחדר קיבל התראה על האירוע." : "לא מחוברים לחדר צוות, ולכן לא נשלחה התראה. עדכנו את הצוות בטלפון."}
          </p>

          <section aria-labelledby="inc-num">
            <h3 id="inc-num" className="section-title">
              מספרי חירום
            </h3>
            <ul className="f78-numbers plain-list">
              {EMERGENCY_NUMBERS.map((n) => (
                <li key={n.number}>
                  <a className="btn btn-danger f78-tel" href={`tel:${n.number}`}>
                    <strong dir="ltr">{n.number}</strong> {n.label}
                  </a>
                </li>
              ))}
            </ul>
            <p className="hint">מוסרים בבירור איפה אנחנו (כתובת או נקודת ציון) ופועלים לפי הנחיות המוקד.</p>
          </section>

          <section aria-labelledby="inc-steps">
            <h3 id="inc-steps" className="section-title">
              מה עושים עכשיו
            </h3>
            {text.approved ? (
              <p className="hint">הנוסח אושר{text.by ? ` על ידי ${text.by}` : ""}.</p>
            ) : (
              <p className="warn-box">זה נוסח בסיסי של לוגיסטיקה בלבד, והוא טרם אושר על ידי האחראי בשבט. פעלו לפי נוהל התנועה, ובמקרה של פגיעה: לפי הנחיות מד״א והמסמכים הרשמיים למטה.</p>
            )}
            <ol className="f78-steps plain-list">
              {text.steps.map((s, i) => (
                <li key={`${i}-${s}`}>
                  <label className="check">
                    <input type="checkbox" checked={done[i] ?? false} onChange={(e) => setDone((d) => d.map((x, j) => (j === i ? e.target.checked : x)))} />
                    <span>{s}</span>
                  </label>
                </li>
              ))}
            </ol>
            <p className="hint">הנוסח נשמר גם במכשיר הזה, ויעבוד בלי קליטה אחרי שהדף נטען פעם אחת.</p>
          </section>

          <section aria-labelledby="inc-links">
            <h3 id="inc-links" className="section-title">
              נהלים רשמיים (קישורים בלבד)
            </h3>
            <ul className="plain-list f78-links">
              {OFFICIAL_LINKS.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.title}
                  </a>{" "}
                  <span className="hint">({l.by})</span>
                </li>
              ))}
              {ownUrl && (
                <li>
                  <a href={ownUrl} target="_blank" rel="noopener noreferrer">
                    הנוהל של התנועה שלכם (קישור שהוספתם)
                  </a>
                </li>
              )}
            </ul>
            <details>
              <summary>{ownUrl ? "שינוי הקישור לנוהל התנועה" : "הוספת קישור לנוהל של התנועה שלכם"}</summary>
              <div className="f78-inline">
                <label className="f69-field">
                  <span>כתובת https של הנוהל</span>
                  <input dir="ltr" value={ownDraft} onChange={(e) => setOwnDraft(e.target.value)} placeholder="https://" inputMode="url" autoComplete="off" />
                </label>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => {
                    const ok = safeHttpsUrl(ownDraft);
                    if (!ok) {
                      toast("הקישור צריך להתחיל ב-https://", { kind: "error" });
                      return;
                    }
                    setOwn(ok);
                    setOwnDraft("");
                  }}
                >
                  שמירה במכשיר
                </button>
              </div>
            </details>
            <p className="hint">אנחנו לא מנסחים הוראות רפואיות. שלושת המסמכים נבדקו בדצמבר 2026. אם אחד מהקישורים נפתח לדף שגיאה, חפשו את המסמך באתר הגוף עצמו.</p>
          </section>

          <section aria-labelledby="inc-note">
            <h3 id="inc-note" className="section-title">
              תיעוד
            </h3>
            <div className="f78-inline">
              <label className="f69-field">
                <span>הערה ליומן האירועים (נשמרת במכשיר בלבד)</span>
                <input value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addNote()} />
              </label>
              <button type="button" className="btn btn-small" onClick={addNote} disabled={!note.trim()}>
                רישום
              </button>
            </div>
            <p className="hint">אל תרשמו כאן מידע רפואי או פרטים מזהים של חניך.</p>
          </section>

          <AdminEditor current={text.steps} onSaved={() => void text.reload()} />
        </div>
      </Modal>
    </>
  );
}

/** פס עליון כשמדריך אחר בצוות דיווח על אירוע, או כשיש הודעת צוות חדשה */
export function IncomingBanner() {
  const f = useField78();
  if (!f.incoming && !f.notice) return null;
  return (
    <div className="f78-banner no-print" role="alert" data-open={f.incoming ? "1" : "0"}>
      <strong>{f.incoming ? `אירוע פתוח בצוות (${hhmm(f.incoming.at)})` : f.notice}</strong>
      <span className="actions">
        {f.incoming && (
          <button type="button" className="btn btn-small btn-primary" onClick={() => f.setIncidentOpen(true)}>
            פתיחת הנוהל
          </button>
        )}
        <button type="button" className="btn btn-small" onClick={f.incoming ? f.dismissIncoming : f.dismissNotice}>
          הבנתי
        </button>
      </span>
    </div>
  );
}
