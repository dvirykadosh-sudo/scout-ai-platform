"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { dayLabel, israelToday, type CalBlock } from "@/lib/cal76";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";
import { LinkCreator, LinkList } from "./Links";
import { Skeleton } from "@/components/ui";

interface Prefs {
  remind24: boolean;
  wa24: boolean;
  waLinked: boolean;
}

function PrefsPanel() {
  const { token } = useAuth();
  const toast = useToast();
  const [p, setP] = useState<Prefs | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Prefs>("/api/me/cal-prefs", { token, cache: "no-store" })
      .then(setP)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);

  const toggle = async (k: "remind24" | "wa24", v: boolean) => {
    setErr("");
    try {
      setP(await api<Prefs>("/api/me/cal-prefs", { method: "PUT", token, body: { [k]: v } }));
      toast("ההגדרה נשמרה", { kind: "success" });
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <section className="card glass" aria-labelledby="pf-title">
      <h2 id="pf-title" className="section-title">
        תזכורת 24 שעות לפני פעולה
      </h2>
      <p className="hint">ברירת המחדל כבויה. אפשר להדליק באתר, בוואטסאפ, או בשניהם. התזכורת נשלחת לפעולות שלכם ולפעולות ששובצתם אליהן (אלא אם סירבתם).</p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!p && !err && <Skeleton lines={3} inline />}
      {p && (
        <>
          <label className="check check-inline">
            <input type="checkbox" checked={p.remind24} onChange={(e) => toggle("remind24", e.target.checked)} />
            <span>בקרוב: להציג באתר תזכורת "בעוד X שעות" לפעולה שמתחילה בתוך 24 שעות (גם בקובץ היומן לטלפון)</span>
          </label>
          <label className="check check-inline">
            <input type="checkbox" checked={p.wa24} disabled={!p.waLinked} onChange={(e) => toggle("wa24", e.target.checked)} />
            <span>לשלוח לי תזכורת בוואטסאפ 24 שעות לפני</span>
          </label>
          {!p.waLinked && (
            <p className="hint">
              כדי לקבל בוואטסאפ צריך שמספר הטלפון שלכם יהיה מחובר ופעיל במרכז הוואטסאפ. <Link href="/whatsapp">למרכז הוואטסאפ</Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}

const KIND_LABEL: Record<CalBlock["kind"], string> = { vacation: "חופשה", holiday: "חג", other: "אחר" };

function BlocksPanel({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const today = israelToday();
  const [list, setList] = useState<CalBlock[] | null>(null);
  const [f, setF] = useState({ dateFrom: today, dateTo: today, label: "", kind: "vacation" as CalBlock["kind"], scope: "mine" });
  const [year, setYear] = useState(String(Number(today.slice(0, 4)) + (today.slice(5) > "08-31" ? 1 : 0)));
  const [err, setErr] = useState("");
  const admin = user?.role === "ADMIN";

  const load = useCallback(() => {
    api<CalBlock[]>("/api/me/blocks", { token, cache: "no-store" })
      .then(setList)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(load, [load, refreshKey]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setErr("");
    try {
      await fn();
      toast(ok, { kind: "success" });
      load();
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  return (
    <section className="card glass" aria-labelledby="bl-title">
      <h2 id="bl-title" className="section-title">
        תאריכים חסומים (חופשות וחגים)
      </h2>
      <p className="hint">שיבוץ ביום חסום נעצר ומבקש אישור מפורש, כדי שלא תשבצו פעולה בחג או בחופשה בטעות.</p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {list && list.length === 0 && <p>אין תאריכים חסומים.</p>}
      {list && list.length > 0 && (
        <ul className="plain-list">
          {list.map((b) => (
            <li key={b.id}>
              <span>
                <strong>{b.label}</strong> · {KIND_LABEL[b.kind]} · {b.dateFrom === b.dateTo ? dayLabel(b.dateFrom) : `${dayLabel(b.dateFrom)} עד ${dayLabel(b.dateTo)}`}
                {b.scope === "tribe" ? " · לכל השבט" : ""}
              </span>
              {(b.scope === "mine" || admin) && (
                <button type="button" className="btn btn-small btn-danger" onClick={() => run(() => api(`/api/me/blocks/${b.id}`, { method: "DELETE", token }), "החסימה הוסרה")} aria-label={`הסרת החסימה ${b.label}`}>
                  הסרה
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api("/api/me/blocks", { method: "POST", token, body: { dateFrom: f.dateFrom, dateTo: f.dateTo || f.dateFrom, label: f.label.trim(), kind: f.kind, scope: f.scope } }), "התאריכים נחסמו").then(() => setF((x) => ({ ...x, label: "" })));
        }}
      >
        <div className="form-grid">
          <Field label="מתאריך" htmlFor="bl-from">
            <input id="bl-from" type="date" value={f.dateFrom} onChange={(e) => setF({ ...f, dateFrom: e.target.value, dateTo: f.dateTo < e.target.value ? e.target.value : f.dateTo })} required />
          </Field>
          <Field label="עד תאריך" htmlFor="bl-to">
            <input id="bl-to" type="date" min={f.dateFrom} value={f.dateTo} onChange={(e) => setF({ ...f, dateTo: e.target.value })} required />
          </Field>
          <Field label="סיבה" htmlFor="bl-label">
            <input id="bl-label" value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} required />
          </Field>
          <Field label="סוג" htmlFor="bl-kind">
            <select id="bl-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as CalBlock["kind"] })}>
              <option value="vacation">חופשה</option>
              <option value="holiday">חג</option>
              <option value="other">אחר</option>
            </select>
          </Field>
          {admin && (
            <Field label="חל על" htmlFor="bl-scope">
              <select id="bl-scope" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
                <option value="mine">רק עליי</option>
                <option value="tribe">כל השבט</option>
              </select>
            </Field>
          )}
        </div>
        <p>
          <button type="submit" className="btn btn-primary" disabled={f.label.trim().length < 2}>
            חסימת התאריכים
          </button>
        </p>
      </form>
      <div className="inline-form">
        <Field label="חסימת כל ימי החופש של שנת" htmlFor="bl-year" hint="ראש השנה, יום כיפור, סוכות, פסח, שבועות ועוד, לפי הלוח העברי">
          <input id="bl-year" type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} />
        </Field>
        <button type="button" className="btn" onClick={() => run(() => api("/api/me/blocks/holidays", { method: "POST", token, body: { year: Number(year), scope: "mine" } }), "ימי החג נחסמו")}>
          חסמו חגים
        </button>
        {admin && (
          <button type="button" className="btn" onClick={() => run(() => api("/api/me/blocks/holidays", { method: "POST", token, body: { year: Number(year), scope: "tribe" } }), "ימי החג נחסמו לכל השבט")}>
            חסמו חגים לכל השבט
          </button>
        )}
      </div>
    </section>
  );
}

function LinksPanel() {
  const [key, setKey] = useState(0);
  const bump = () => setKey((k) => k + 1);
  return (
    <section className="card glass" aria-labelledby="ln-title">
      <h2 id="ln-title" className="section-title">
        קישורים: מנוי ללוח שנה ושיתוף שבוע
      </h2>
      <h3>מנוי ללוח השנה בטלפון (Apple, Google)</h3>
      <p className="hint">הפעולות שלכם מופיעות ביומן הרגיל בטלפון ומתעדכנות לבד. הקישור אישי: מי שיש לו אותו רואה את הפעולות שלכם (בלי הערות ליום). אפשר לבטל בכל רגע. מומלץ לבדוק פעם אחת שהפעולות הופיעו באפליקציית היומן שלכם.</p>
      <LinkCreator kind="ics" onCreated={bump} />
      <h3>קישור צפייה בלבד למחליף</h3>
      <p className="hint">נוח כשמישהו מחליף אתכם ואין לו חשבון. הוא רואה את שיבוץ השבוע, בלי להתחבר, ובלי ההערות האישיות.</p>
      <LinkCreator kind="week" onCreated={bump} />
      <h3>לוח הורים (צפייה בלבד, בלי שמות)</h3>
      <p className="hint">קישור שאפשר לשלוח בקבוצת ההורים: הם רואים מתי ואיפה הפעולות של השבוע, בלי להתחבר. אין בו שמות של חניכים, שם המדריך, ציוד פנימי או הערות. אפשר להוסיף הודעה קצרה, והיא נבדקת אוטומטית נגד טלפונים וקישורים.</p>
      <LinkCreator kind="parents" onCreated={bump} />
      <h3>קישורים פעילים</h3>
      <LinkList refreshKey={key} />
    </section>
  );
}

export function Settings({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  return (
    <div className="cal76-stack">
      <PrefsPanel />
      <BlocksPanel refreshKey={refreshKey} onChanged={onChanged} />
      <LinksPanel />
    </div>
  );
}
