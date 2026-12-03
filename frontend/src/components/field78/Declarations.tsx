"use client";

// שלב 78: הצהרות הורים לפעילות שטח. המדריך יוצר טופס, שולח להורים קישור (או QR), ורואה מי מילא.
// בטופס רק שם חניך, שם הורה, טלפון ושם מי שאוסף. אין שדה רפואי, בכוונה. כל טופס נמחק אוטומטית כמה ימים אחרי הפעילות, לפי מה שהמדריך קבע.
import { NO_NAMES_KEY, readFlag } from "@/lib/p92";
import { useCallback, useEffect, useState } from "react";
import { qrDataUrl } from "@/lib/qr";
import { API_URL, api, errorMessage, fieldErrorLines } from "@/lib/api";
import { declDeleteOn, israelDate } from "@/lib/field78";
import { useAuth, useToast } from "../Providers";
import { Field, Skeleton } from "../ui";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { usePrint } from "./store";

/** מצב "בלי שמות" (שלב 92): ראשי תיבות בתצוגה ובהדפסה */
const nm = (v: string) => (readFlag(NO_NAMES_KEY) ? v.split(/\s+/).filter(Boolean).map((w) => w[0] + "'").join(" ") : v);

interface FormRow {
  id: number;
  token: string;
  title: string;
  place: string;
  statement: string;
  eventDate: string;
  keepDays: number;
  deleteOn: string;
  closed: boolean;
  open: boolean;
  answers: number;
}
interface Answer {
  id: number;
  childName: string;
  parentName: string;
  phone: string;
  pickupName: string;
  at: string;
}
interface Detail extends FormRow {
  list: Answer[];
}
interface ListRes {
  forms: FormRow[];
  limits: { keepDaysMax: number; forms: number };
  defaultStatement: string;
}

const heDate = (iso: string): string => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
};

function QR({ url }: { url: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    qrDataUrl(url, { margin: 1, width: 220, errorCorrectionLevel: "M" })
      .then((s) => alive && setSrc(s))
      .catch(() => alive && setSrc(""));
    return () => {
      alive = false;
    };
  }, [url]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img decoding="async" className="f78-keep f78-qr" src={src} width={220} height={220} alt="קוד QR לטופס ההצהרה" /> : null;
}

function FormView({ id, origin, onChanged, onGone }: { id: number; origin: string; onChanged: () => void; onGone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [printing, print] = usePrint();
  const vcf = async () => {
    if (!d) return;
    try {
      const r = await fetch(`${API_URL}/api/x90/f78/forms/${d.id}/contacts.vcf`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("ההורדה נכשלה");
      const u = URL.createObjectURL(await r.blob());
      const link = document.createElement("a");
      link.href = u;
      link.download = `אנשי-קשר-${d.id}.vcf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(u), 30_000);
      toast("הקובץ ירד. כדאי למחוק את אנשי הקשר מהטלפון אחרי הטיול.", { kind: "info" });
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };

  const load = useCallback(async () => {
    try {
      setD(await api<Detail>(`/api/field78/forms/${id}`, { token, cache: "no-store" }));
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [id, token]);
  useEffect(() => {
    void load();
  }, [load]);

  if (err)
    return (
      <p className="error-box" role="alert">
        {err}
      </p>
    );
  if (!d) return <Skeleton lines={3} inline />;

  const url = `${origin}/declaration/${d.token}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast("הקישור הועתק", { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק. אפשר לסמן את הקישור ולהעתיק ידנית", { kind: "error" });
    }
  };
  const wa = `https://wa.me/?text=${encodeURIComponent(`הצהרת הורים לפעילות "${d.title}" (${heDate(d.eventDate)}): ${url}`)}`;
  const toggleClosed = async () => {
    try {
      await api(`/api/field78/forms/${d.id}`, { method: "PATCH", token, body: { closed: !d.closed } });
      await load();
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const delAnswer = (a: Answer) =>
    setConfirm({
      title: "מחיקת הצהרה",
      message: `למחוק את ההצהרה של ${a.childName}? אי אפשר לשחזר.`,
      confirmLabel: "מחיקה",
      danger: true,
      run: async () => {
        try {
          await api(`/api/field78/forms/${d.id}/answers/${a.id}`, { method: "DELETE", token });
          await load();
          onChanged();
        } catch (e) {
          setErr(errorMessage(e));
        }
      },
    });
  const delForm = () =>
    setConfirm({
      title: "מחיקת הטופס וכל ההצהרות",
      message: "הטופס וכל ההצהרות שמולאו בו יימחקו מהשרת עכשיו. אי אפשר לשחזר. כדאי להדפיס קודם אם צריך.",
      confirmLabel: "מחיקה סופית",
      danger: true,
      run: async () => {
        try {
          await api(`/api/field78/forms/${d.id}`, { method: "DELETE", token });
          toast("הטופס נמחק", { kind: "success" });
          onGone();
        } catch (e) {
          setErr(errorMessage(e));
        }
      },
    });

  return (
    <div className="f78-form">
      <p role="status">
        {d.open ? "הטופס פתוח למילוי." : d.closed ? "הטופס סגור למילוי." : "מועד הפעילות עבר, והטופס נסגר."} מולאו {d.answers} הצהרות. הנתונים יימחקו אוטומטית ב-{heDate(d.deleteOn)}.
      </p>
      <label className="f69-field">
        <span>קישור להורים</span>
        <input dir="ltr" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      </label>
      <div className="actions">
        <button type="button" className="btn btn-small" onClick={copy}>
          העתקת הקישור
        </button>
        <a className="btn btn-small" href={wa} target="_blank" rel="noopener noreferrer">
          שליחה בוואטסאפ
        </a>
        <button type="button" className="btn btn-small" onClick={toggleClosed}>
          {d.closed ? "פתיחה מחדש" : "סגירת הטופס"}
        </button>
      </div>
      <QR url={url} />

      <h4 className="section-title">מי מילא ({d.list.length})</h4>
      {d.list.length === 0 ? (
        <p className="hint">עוד אף אחד לא מילא.</p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="הצהרות שמולאו">
          <table>
            <thead>
              <tr>
                <th>חניך/ה</th>
                <th>הורה</th>
                <th>טלפון</th>
                <th>אוסף/ת</th>
                <th>
                  <span className="sr-only">פעולות</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {d.list.map((a) => (
                <tr key={a.id}>
                  <td>{nm(a.childName)}</td>
                  <td>{nm(a.parentName)}</td>
                  <td dir="ltr">
                    <a href={`tel:${a.phone.replace(/[^\d+]/g, "")}`}>{a.phone}</a>
                  </td>
                  <td>{a.pickupName || "-"}</td>
                  <td>
                    <button type="button" className="btn btn-small btn-danger" onClick={() => delAnswer(a)} aria-label={`מחיקת ההצהרה של ${a.childName}`}>
                      מחיקה
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn btn-primary field-btn" disabled={d.list.length === 0} onClick={print}>
          הדפסת הרשימה
        </button>
        {/* שלב 90: אנשי הקשר לחירום כ-vCard, לשמירה בטלפון בזמן הטיול בלבד */}
        <button type="button" className="btn field-btn" disabled={d.list.length === 0} onClick={() => void vcf()}>
          אנשי קשר לטלפון (vCard)
        </button>
        <button type="button" className="btn btn-danger field-btn" onClick={delForm}>
          מחיקת הטופס עכשיו
        </button>
      </div>
      <p className="hint">הרשימה המודפסת מכילה טלפונים של הורים: שומרים אותה אצלכם בלבד ומשמידים בסוף הפעילות.</p>

      {printing && (
        <div className="f78-sheet" aria-hidden="true">
          <h1>
            הצהרות הורים: {d.title} ({heDate(d.eventDate)})
          </h1>
          {d.place && <p>מקום: {d.place}</p>}
          <table>
            <thead>
              <tr>
                <th>חניך/ה</th>
                <th>הורה</th>
                <th>טלפון</th>
                <th>אוסף/ת</th>
              </tr>
            </thead>
            <tbody>
              {d.list.map((a) => (
                <tr key={a.id}>
                  <td>{nm(a.childName)}</td>
                  <td>{nm(a.parentName)}</td>
                  <td dir="ltr">{a.phone}</td>
                  <td>{a.pickupName}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            הודפס ב-{heDate(israelDate(Date.now()))}. הנתונים בשרת יימחקו אוטומטית ב-{heDate(d.deleteOn)}. להשמיד את הדף בסוף הפעילות.
          </p>
        </div>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

export function Declarations() {
  const { token, user } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<ListRes | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [date, setDate] = useState(() => israelDate(Date.now()));
  const [keep, setKeep] = useState(7);
  const [statement, setStatement] = useState("");
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  const [errs, setErrs] = useState<string[]>([]);

  useEffect(() => setOrigin(window.location.origin), []);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setList(await api<ListRes>("/api/field78/forms", { token, cache: "no-store" }));
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!token || !user)
    return (
      <div className="f69-body">
        <p className="hint">הצהרות הורים זמינות למדריכים מחוברים. התחברו כדי ליצור טופס.</p>
      </div>
    );

  const del = declDeleteOn(date, keep);
  const create = async () => {
    setBusy(true);
    setErrs([]);
    try {
      const f = await api<FormRow>("/api/field78/forms", { method: "POST", token, body: { title, place: place || undefined, statement: statement || undefined, eventDate: date, keepDays: keep } });
      toast("הטופס נוצר", { kind: "success" });
      setTitle("");
      setPlace("");
      setStatement("");
      await load();
      setOpen(f.id);
    } catch (e) {
      const lines = fieldErrorLines(e);
      setErrs(lines.length ? lines : [errorMessage(e)]);
    }
    setBusy(false);
  };

  return (
    <div className="f69-body">
      <p className="hint">
        הורה ממלא בטלפון שם חניך, שם הורה וטלפון, ומאשר השתתפות. לא ממלאים בטופס מידע רפואי, ואנחנו לא שומרים כזה. הנתונים נמחקים אוטומטית מהשרת בתאריך שתקבעו. אין צורך בחשבון להורה.
      </p>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!list && !err && <Skeleton lines={2} />}
      {list && list.forms.length > 0 && (
        <ul className="plain-list f78-forms" aria-label="הטפסים שלי">
          {list.forms.map((f) => (
            <li key={f.id}>
              <button type="button" className="btn btn-small" aria-expanded={open === f.id} onClick={() => setOpen(open === f.id ? null : f.id)}>
                {f.title} · {heDate(f.eventDate)} · {f.answers} הצהרות
              </button>
              {open === f.id && <FormView id={f.id} origin={origin} onChanged={() => void load()} onGone={() => (setOpen(null), void load())} />}
            </li>
          ))}
        </ul>
      )}

      <details className="f78-new" open={list ? list.forms.length === 0 : undefined}>
        <summary>טופס חדש</summary>
        <div className="form-grid">
          <Field label="שם הפעילות" htmlFor="d78-title">
            <input id="d78-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="מקום (לא חובה)" htmlFor="d78-place">
            <input id="d78-place" value={place} maxLength={80} onChange={(e) => setPlace(e.target.value)} />
          </Field>
          <Field label="תאריך הפעילות" htmlFor="d78-date">
            <input id="d78-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={`כמה ימים לשמור אחרי הפעילות (1 עד ${list?.limits.keepDaysMax ?? 60})`} htmlFor="d78-keep" hint={del ? `הנתונים יימחקו אוטומטית ב-${heDate(del)}.` : undefined}>
            <input id="d78-keep" type="number" inputMode="numeric" min={1} max={list?.limits.keepDaysMax ?? 60} value={keep} onChange={(e) => setKeep(Math.max(1, Math.min(60, Math.floor(Number(e.target.value)) || 1)))} />
          </Field>
        </div>
        <Field label="נוסח ההצהרה (לא חובה)" htmlFor="d78-st" hint={`אם משאירים ריק: ${list?.defaultStatement ?? "נוסח ברירת מחדל"}`}>
          <textarea id="d78-st" rows={3} maxLength={400} value={statement} onChange={(e) => setStatement(e.target.value)} />
        </Field>
        {errs.length > 0 && (
          <div className="error-box" role="alert">
            {errs.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        )}
        <div className="actions">
          <button type="button" className="btn btn-primary field-btn" disabled={busy || title.trim().length < 2} onClick={() => void create()}>
            יצירת טופס וקישור
          </button>
        </div>
      </details>
    </div>
  );
}
