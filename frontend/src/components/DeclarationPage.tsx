"use client";

// שלב 78: טופס הצהרת הורה, פתוח בלי חשבון. שם חניך, שם הורה, טלפון, מי אוסף (לא חובה) ואישור. אין שדה רפואי, בכוונה.
// שדה "website" מוסתר הוא פיתיון לבוטים: בני אדם לא רואים אותו ולא ממלאים אותו.
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, api, errorMessage, fieldErrorLines } from "@/lib/api";
import { Field, Skeleton } from "./ui";

interface Info {
  title: string;
  place: string;
  statement: string;
  eventDate: string;
  deleteOn: string;
  keepDays: number;
  open: boolean;
}
const heDate = (iso: string): string => {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
};

export function DeclarationPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<Info | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [childName, setChild] = useState("");
  const [parentName, setParent] = useState("");
  const [phone, setPhone] = useState("");
  const [pickupName, setPickup] = useState("");
  const [agree, setAgree] = useState(false);
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<string[]>([]);
  const [done, setDone] = useState(false);

  useEffect(() => {
    api<Info>(`/api/field78/decl/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(setInfo)
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else setLoadErr(errorMessage(e));
      });
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrs([]);
    try {
      await api(`/api/field78/decl/${encodeURIComponent(token)}`, {
        method: "POST",
        body: { childName, parentName, phone, pickupName: pickupName || undefined, agree, website: website || undefined },
      });
      setDone(true);
    } catch (er) {
      const lines = fieldErrorLines(er);
      setErrs(lines.length ? lines : [errorMessage(er)]);
    }
    setBusy(false);
  };

  if (missing)
    return (
      <div className="card f78-public">
        <h1>הטופס לא נמצא</h1>
        <p>הקישור שגוי, או שהטופס כבר נמחק. פנו למדריך שלכם לקבלת קישור חדש.</p>
      </div>
    );
  if (loadErr)
    return (
      <div className="card f78-public error-box" role="alert">
        <p>{loadErr}</p>
      </div>
    );
  if (!info)
    return (
      <div className="card f78-public">
        <Skeleton lines={4} />
      </div>
    );
  if (done)
    return (
      <div className="card f78-public" role="status">
        <h1>ההצהרה התקבלה</h1>
        <p>תודה. אין צורך למלא שוב. אם משהו השתנה, פנו למדריך.</p>
        <p className="hint">הפרטים יימחקו אוטומטית ב-{heDate(info.deleteOn)}.</p>
      </div>
    );

  return (
    <div className="card f78-public">
      <h1>הצהרת הורים: {info.title}</h1>
      <p>
        {heDate(info.eventDate)}
        {info.place ? ` · ${info.place}` : ""}
      </p>
      {!info.open ? (
        <p className="warn-box" role="status">
          הטופס סגור למילוי. אם צריך, פנו למדריך.
        </p>
      ) : (
        <form onSubmit={submit} noValidate>
          <p className="f78-statement">{info.statement}</p>
          <div className="form-grid">
            <Field label="שם החניך/ה" htmlFor="p78-child">
              <input id="p78-child" value={childName} maxLength={40} autoComplete="off" required onChange={(e) => setChild(e.target.value)} />
            </Field>
            <Field label="שם ההורה" htmlFor="p78-parent">
              <input id="p78-parent" value={parentName} maxLength={40} autoComplete="name" required onChange={(e) => setParent(e.target.value)} />
            </Field>
            <Field label="טלפון שזמין בזמן הפעילות" htmlFor="p78-phone">
              <input id="p78-phone" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} maxLength={20} required onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="מי אוסף בסוף (לא חובה)" htmlFor="p78-pick">
              <input id="p78-pick" value={pickupName} maxLength={40} autoComplete="off" onChange={(e) => setPickup(e.target.value)} />
            </Field>
          </div>
          <div className="f78-hp" aria-hidden="true">
            <label>
              אל תמלאו שדה זה
              <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>קראתי ואני מאשר/ת את ההצהרה</span>
          </label>
          <p className="hint">
            מה נשמר: רק השדות שלמעלה, ורק לצורך הפעילות הזאת. מה לא נשמר: אל תכתבו כאן מידע רפואי, אין שדה כזה. הפרטים נראים רק למדריכי הפעילות ויימחקו אוטומטית ב-{heDate(info.deleteOn)}.
          </p>
          {errs.length > 0 && (
            <div className="error-box" role="alert">
              {errs.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </div>
          )}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !agree}>
              שליחת ההצהרה
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
