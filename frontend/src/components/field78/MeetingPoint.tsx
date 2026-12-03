"use client";

// שלב 78: נקודת מפגש עם ניווט בלחיצה (Waze וגוגל מפות), וקישור מיקום זמני לצוות שפג תוך שעות.
// נקודת המפגש נשמרת במכשיר בלבד. קישור המיקום הזמני נשמר בשרת עד שפג (עד 12 שעות) ונמחק אוטומטית, והוא לא נכלל בגיבויים.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { meetingLinks, parseCoords, validCoord, whatsappUrl, type Coord } from "@/lib/field78";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { hhmm, str, useLocal } from "./store";

interface Point {
  text: string;
  coord: Coord | null;
}
interface Loc {
  token: string;
  label: string;
  lat: number;
  lon: number;
  expiresAt: number;
  minutesLeft: number;
}

const cleanPoint = (raw: unknown): Point => {
  const o = (raw ?? {}) as Partial<Point>;
  const c = o.coord && validCoord({ lat: Number(o.coord.lat), lon: Number(o.coord.lon) }) ? { lat: Number(o.coord.lat), lon: Number(o.coord.lon) } : null;
  return { text: str(o.text, 120), coord: c };
};

const here = (): Promise<Coord> =>
  new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: Math.round(p.coords.latitude * 1e5) / 1e5, lon: Math.round(p.coords.longitude * 1e5) / 1e5 }), no, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
  });

function TempLinks({ point }: { point: Point }) {
  const f = useField78();
  const { token } = useAuth();
  const toast = useToast();
  const [locs, setLocs] = useState<Loc[] | null>(null);
  const [hours, setHours] = useState(3);
  const [label, setLabel] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const base = typeof window !== "undefined" ? window.location.origin : "";

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setLocs((await api<{ locs: Loc[] }>("/api/field78/locs", { token })).locs);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      let c = point.coord;
      if (!c) c = await here();
      await api("/api/field78/locs", { method: "POST", token, body: { lat: c.lat, lon: c.lon, hours, ...(label.trim() ? { label: label.trim() } : {}) } });
      f.log("note", `נוצר קישור מיקום זמני לצוות (${hours} שעות)`);
      setLabel("");
      await load();
    } catch (e) {
      setErr(e instanceof Error && e.message === "unsupported" ? "אין זיהוי מיקום בדפדפן. הקלידו קואורדינטות לנקודת המפגש." : e instanceof GeolocationPositionError ? "לא קיבלנו הרשאת מיקום. אפשר להקליד קואורדינטות." : errorMessage(e));
    }
    setBusy(false);
  };
  const refresh = async (l: Loc) => {
    setBusy(true);
    try {
      const c = await here();
      await api(`/api/field78/locs/${l.token}`, { method: "PUT", token, body: { lat: c.lat, lon: c.lon } });
      toast("המיקום עודכן", { kind: "success" });
      await load();
    } catch (e) {
      setErr(e instanceof GeolocationPositionError ? "לא קיבלנו מיקום מהמכשיר" : errorMessage(e));
    }
    setBusy(false);
  };
  const cancel = async (l: Loc) => {
    try {
      await api(`/api/field78/locs/${l.token}`, { method: "DELETE", token });
      await load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast("הקישור הועתק", { kind: "success" });
    } catch {
      toast("לא הצלחתי להעתיק. אפשר לסמן ולהעתיק ידנית", { kind: "error" });
    }
  };

  if (!token) return <p className="hint">קישור מיקום זמני זמין למדריכים מחוברים.</p>;
  return (
    <div className="f78-temp">
      <h3 className="section-title">קישור מיקום זמני לצוות</h3>
      <p className="hint">הקישור מראה את הנקודה הזו (או את המיקום שלכם עכשיו) למי שיש לו את הקישור, ופג אחרי מספר השעות שתבחרו. הוא נמחק מהשרת אוטומטית ולא נכלל בגיבויים. שלחו אותו רק למדריכים.</p>
      <div className="form-grid">
        <Field label="תוקף הקישור" htmlFor="tl-h">
          <select id="tl-h" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[1, 2, 3, 4, 6, 8, 12].map((h) => (
              <option key={h} value={h}>
                {h === 1 ? "שעה אחת" : `${h} שעות`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="תווית (לא חובה)" htmlFor="tl-l">
          <input id="tl-l" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="למשל: חניון הצפוני" />
        </Field>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
          {point.coord ? "יצירת קישור לנקודת המפגש" : "יצירת קישור למיקום הנוכחי שלי"}
        </button>
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {locs && locs.length > 0 && (
        <ul className="plain-list f78-rows" aria-label="קישורי מיקום פעילים">
          {locs.map((l) => {
            const url = `${base}/loc/${l.token}`;
            return (
              <li key={l.token}>
                <span>
                  {l.label || "מיקום"} · פג ב-{hhmm(l.expiresAt)} (עוד {l.minutesLeft} דק׳)
                </span>
                <span className="actions">
                  <button type="button" className="btn btn-small" onClick={() => void copy(url)}>
                    העתקה
                  </button>
                  <a className="btn btn-small" href={whatsappUrl(`מיקום (מתעדכן, פג בשעה ${hhmm(l.expiresAt)}): ${url}`)} target="_blank" rel="noopener noreferrer">
                    שליחה בוואטסאפ
                  </a>
                  <button type="button" className="btn btn-small" disabled={busy} onClick={() => void refresh(l)}>
                    עדכון למיקום שלי
                  </button>
                  <button type="button" className="btn btn-small btn-danger" onClick={() => void cancel(l)}>
                    ביטול
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MeetingPoint() {
  const f = useField78();
  const [p, setP, ready] = useLocal<Point>(`scout.f78.meet.${f.activityId}`, { text: "", coord: null }, cleanPoint);
  const [coordText, setCoordText] = useState("");
  const [msg, setMsg] = useState("");

  const { setCoord } = f;
  useEffect(() => {
    if (ready) setCoord(p.coord);
  }, [ready, p.coord, setCoord]);

  const links = meetingLinks(p);
  const saveCoord = () => {
    const c = parseCoords(coordText);
    if (!c) {
      setMsg("הקלידו שני מספרים, קו רוחב וקו אורך, למשל 31.97, 34.79");
      return;
    }
    setP({ ...p, coord: c });
    setCoordText("");
    setMsg("");
  };
  const locate = async () => {
    setMsg("");
    try {
      setP({ ...p, coord: await here() });
      setMsg("המיקום נשמר במכשיר בלבד.");
    } catch {
      setMsg("לא קיבלנו מיקום. אפשר להקליד קואורדינטות או כתובת.");
    }
  };

  return (
    <div className="f69-body">
      <p className="hint">נקודת המפגש נשמרת במכשיר הזה בלבד. בלחיצה אחת פותחים ניווט באפליקציה.</p>
      <Field label="שם או כתובת הנקודה" htmlFor="mp-text">
        <input id="mp-text" value={p.text} maxLength={120} onChange={(e) => setP({ ...p, text: e.target.value })} placeholder="למשל: החניון בכניסה לפארק" autoComplete="off" />
      </Field>
      <div className="f78-inline">
        <label className="f69-field">
          <span>קואורדינטות (מדויק יותר מכתובת)</span>
          <input dir="ltr" value={coordText} onChange={(e) => setCoordText(e.target.value)} placeholder={p.coord ? `${p.coord.lat}, ${p.coord.lon}` : "31.97, 34.79"} inputMode="decimal" autoComplete="off" />
        </label>
        <button type="button" className="btn btn-small" disabled={!coordText.trim()} onClick={saveCoord}>
          שמירה
        </button>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-small" onClick={() => void locate()}>
          להשתמש במיקום שלי כנקודת המפגש
        </button>
        {p.coord && (
          <button type="button" className="btn btn-small" onClick={() => setP({ ...p, coord: null })}>
            הסרת הקואורדינטות
          </button>
        )}
      </div>
      {p.coord && (
        <p className="hint" dir="ltr">
          {p.coord.lat}, {p.coord.lon}
        </p>
      )}
      {msg && (
        <p className="hint" role="status">
          {msg}
        </p>
      )}
      {links ? (
        <div className="actions">
          <a className="btn btn-primary field-btn" href={links.waze} target="_blank" rel="noopener noreferrer">
            ניווט ב-Waze
          </a>
          <a className="btn field-btn" href={links.google} target="_blank" rel="noopener noreferrer">
            ניווט בגוגל מפות
          </a>
        </div>
      ) : (
        <p className="hint">הוסיפו שם, כתובת או קואורדינטות כדי לקבל כפתורי ניווט.</p>
      )}
      <TempLinks point={p} />
    </div>
  );
}
