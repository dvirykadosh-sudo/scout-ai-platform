"use client";

// שלב 82: הגדרות שבט (אדמין ראשי): שם, צבע הדפסה ופרטי קשר, מכסות לפי תפקיד, תחזוקה מתוזמנת והודעה לפי תפקיד ותזמון.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";

type Quotas = Record<string, { ai: number; create: number }>;
interface Settings {
  quotas: Quotas;
  quotaKinds: Record<string, string>;
  tribe: { name: string; printColor: string; contactName: string; contactPhone: string; contactEmail: string };
  maintenance: { startsAt: string; endsAt: string; message: string } | null;
  maintenanceState: string;
}
const QROLE: Record<string, string> = { guide: "מדריך", grade_lead: "רכז שכבה", tribe_lead: "רכז שבט", admin: "אדמין" };
const STATE_HE: Record<string, string> = { none: "אין חלון מתוזמן", scheduled: "מתוזמן", before: "הודעה מוצגת למשתמשים (פחות מ-72 שעות)", active: "פעיל עכשיו: שמירה חסומה" };
// datetime-local לפי שעון ישראל, ובחזרה ל-ISO
const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function TribeSettings() {
  const { token } = useAuth();
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const load = useCallback(() => {
    api<Settings>("/api/admin/t82/settings", { token }).then(setS).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, toast]);
  useEffect(load, [load]);
  const [tribe, setTribe] = useState<Settings["tribe"] | null>(null);
  const [quotas, setQuotas] = useState<Quotas | null>(null);
  const [mStart, setMStart] = useState("");
  const [mEnd, setMEnd] = useState("");
  const [mMsg, setMMsg] = useState("");
  useEffect(() => {
    if (!s) return;
    setTribe(s.tribe);
    setQuotas(s.quotas);
    setMStart(toLocal(s.maintenance?.startsAt));
    setMEnd(toLocal(s.maintenance?.endsAt));
    setMMsg(s.maintenance?.message ?? "");
  }, [s]);
  const save = async (path: string, body: unknown, msg: string) => {
    try {
      await api(path, { method: "PUT", token, body });
      toast(msg);
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const [annText, setAnnText] = useState("");
  const [annTarget, setAnnTarget] = useState("all");
  const [annStart, setAnnStart] = useState("");
  const [annEnd, setAnnEnd] = useState("");
  const announce = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/admin/announcements", { method: "POST", token, body: { text: annText, target: annTarget, ...(annStart ? { startsAt: fromLocal(annStart) } : {}), ...(annEnd ? { endsAt: fromLocal(annEnd) } : {}) } });
      setAnnText("");
      toast("ההודעה נשמרה");
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  if (!s || !tribe || !quotas) return <Skeleton lines={5} />;
  return (
    <div className="t82-stack">
      <section className="card" aria-labelledby="ts-tribe-h">
        <h2 id="ts-tribe-h">פרטי השבט</h2>
        <form
          className="t82-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save("/api/admin/t82/tribe", tribe, "פרטי השבט נשמרו");
          }}
        >
          <label htmlFor="ts-name">שם השבט</label>
          <input id="ts-name" value={tribe.name} onChange={(e) => setTribe({ ...tribe, name: e.target.value })} maxLength={60} required />
          <label htmlFor="ts-color">צבע להדפסה</label>
          <input id="ts-color" type="color" value={tribe.printColor} onChange={(e) => setTribe({ ...tribe, printColor: e.target.value })} />
          <label htmlFor="ts-cname">איש קשר ברירת מחדל</label>
          <input id="ts-cname" value={tribe.contactName} onChange={(e) => setTribe({ ...tribe, contactName: e.target.value })} maxLength={60} />
          <label htmlFor="ts-cphone">טלפון</label>
          <input id="ts-cphone" inputMode="tel" value={tribe.contactPhone} onChange={(e) => setTribe({ ...tribe, contactPhone: e.target.value })} maxLength={20} />
          <label htmlFor="ts-cmail">מייל</label>
          <input id="ts-cmail" type="email" value={tribe.contactEmail} onChange={(e) => setTribe({ ...tribe, contactEmail: e.target.value })} maxLength={120} />
          <p className="i81-note">הלוגו מוחלף בעמוד הניהול. פרטי הקשר מוצגים רק למשתמשים מחוברים.</p>
          <button type="submit" className="btn">
            שמירה
          </button>
        </form>
      </section>
      <section className="card" aria-labelledby="ts-q-h">
        <h2 id="ts-q-h">מכסות יומיות לפי תפקיד</h2>
        <p className="i81-note">0 = בלי הגבלה. כשמכסת ה-AI נגמרת, האתר עובר למחולל המקומי; כשמכסת הפעולות נגמרת, שמירה של פעולה חדשה נחסמת עד מחר.</p>
        <div className="q80-scroll" tabIndex={0} role="region" aria-label="מכסות">
          <table className="i81-table">
            <caption className="sr-only">מכסות לפי תפקיד</caption>
            <thead>
              <tr>
                <th scope="col">תפקיד</th>
                {Object.entries(s.quotaKinds).map(([k, l]) => (
                  <th key={k} scope="col">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.keys(quotas).map((r) => (
                <tr key={r}>
                  <th scope="row">{QROLE[r] ?? r}</th>
                  {(["ai", "create"] as const).map((k) => (
                    <td key={k}>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        aria-label={`${QROLE[r]}: ${s.quotaKinds[k]}`}
                        className="t82-num"
                        value={quotas[r][k]}
                        onChange={(e) => setQuotas({ ...quotas, [r]: { ...quotas[r], [k]: Math.max(0, Number(e.target.value) || 0) } })}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn" onClick={() => save("/api/admin/t82/quotas", { quotas }, "המכסות נשמרו")}>
          שמירת מכסות
        </button>
      </section>
      <section className="card" aria-labelledby="ts-m-h">
        <h2 id="ts-m-h">תחזוקה מתוזמנת</h2>
        <p>מצב: {STATE_HE[s.maintenanceState] ?? s.maintenanceState}</p>
        <p className="i81-note">72 שעות לפני החלון מופיעה הודעה לכל המשתמשים. בתוך החלון אפשר לקרוא, ושמירה חסומה. עד 24 שעות.</p>
        <div className="t82-form">
          <label htmlFor="m-start">התחלה</label>
          <input id="m-start" type="datetime-local" value={mStart} onChange={(e) => setMStart(e.target.value)} />
          <label htmlFor="m-end">סיום</label>
          <input id="m-end" type="datetime-local" value={mEnd} onChange={(e) => setMEnd(e.target.value)} />
          <label htmlFor="m-msg">הודעה למשתמשים</label>
          <input id="m-msg" value={mMsg} onChange={(e) => setMMsg(e.target.value)} maxLength={200} />
          <div className="q80-row q80-wrap">
            <button type="button" className="btn" disabled={!mStart || !mEnd} onClick={() => save("/api/admin/t82/maintenance", { startsAt: fromLocal(mStart), endsAt: fromLocal(mEnd), message: mMsg }, "התחזוקה תוזמנה")}>
              תזמון
            </button>
            <button type="button" className="btn ghost" onClick={() => save("/api/admin/t82/maintenance", { startsAt: null, endsAt: null }, "התזמון בוטל")}>
              ביטול תזמון
            </button>
          </div>
        </div>
      </section>
      <section className="card" aria-labelledby="ts-a-h">
        <h2 id="ts-a-h">הודעת מערכת לשבט</h2>
        <form className="t82-form" onSubmit={announce}>
          <label htmlFor="a-text">נוסח</label>
          <textarea id="a-text" className="q80-textarea" rows={2} value={annText} onChange={(e) => setAnnText(e.target.value)} minLength={3} maxLength={300} required />
          <label htmlFor="a-target">למי</label>
          <select id="a-target" value={annTarget} onChange={(e) => setAnnTarget(e.target.value)}>
            <option value="all">כולם (כולל אורחים)</option>
            <option value="guide">מדריכים</option>
            <option value="leads">כל הרכזים</option>
            <option value="grade_lead">רכזי שכבה</option>
            <option value="tribe_lead">רכזי שבט</option>
          </select>
          <label htmlFor="a-start">להציג מ- (לא חובה)</label>
          <input id="a-start" type="datetime-local" value={annStart} onChange={(e) => setAnnStart(e.target.value)} />
          <label htmlFor="a-end">עד (לא חובה)</label>
          <input id="a-end" type="datetime-local" value={annEnd} onChange={(e) => setAnnEnd(e.target.value)} />
          <button type="submit" className="btn">
            שמירת הודעה
          </button>
        </form>
      </section>
    </div>
  );
}
