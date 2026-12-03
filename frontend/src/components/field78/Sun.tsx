"use client";

// שלב 78: זריחה ושקיעה לפי מיקום ותאריך, מחושבות במכשיר בלי רשת (דיוק של כדקה-שתיים). אור אחרון = סוף הדמדומים האזרחיים: אחריו כבר חשוך ונדרש פנס.
import { useEffect, useState } from "react";
import { clock, israelDate, minutesUntil, parseCoords, sunTimes, validCoord, type Coord } from "@/lib/field78";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { useLocal } from "./store";

const RISHON: Coord = { lat: 31.973, lon: 34.789 };

export function Sun() {
  const f = useField78();
  const [mine, setMine] = useLocal<Coord | null>("scout.f78.sunloc", null, (r) => {
    const o = r as Partial<Coord> | null;
    return o && validCoord({ lat: Number(o.lat), lon: Number(o.lon) }) ? { lat: Number(o.lat), lon: Number(o.lon) } : null;
  });
  const [date, setDate] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [manual, setManual] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setDate(israelDate(Date.now()));
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const c = f.coord ?? mine ?? RISHON;
  const from = f.coord ? "נקודת המפגש" : mine ? "המיקום ששמרתם" : "ראשון לציון (ברירת מחדל)";
  const s = date ? sunTimes(date, c.lat, c.lon) : null;
  const today = date === israelDate(now);
  const left = today && s ? minutesUntil(s.lastLight, now) : null;

  const locate = () => {
    setMsg("");
    if (!navigator.geolocation) {
      setMsg("הדפדפן הזה לא תומך בזיהוי מיקום. אפשר להקליד קואורדינטות.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setMine({ lat: Math.round(p.coords.latitude * 1e4) / 1e4, lon: Math.round(p.coords.longitude * 1e4) / 1e4 });
        setMsg("המיקום נשמר במכשיר בלבד, ולא נשלח לשרת.");
      },
      () => setMsg("לא קיבלנו הרשאת מיקום. אפשר להקליד קואורדינטות, או להישאר עם ראשון לציון."),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 },
    );
  };
  const applyManual = () => {
    const p = parseCoords(manual);
    if (!p) {
      setMsg("הקלידו שני מספרים: קו רוחב וקו אורך, למשל 31.97, 34.79");
      return;
    }
    setMine(p);
    setManual("");
    setMsg("");
  };

  return (
    <div className="f69-body">
      <p className="hint">החישוב נעשה במכשיר, בלי רשת. המיקום לא נשלח לשום מקום. המקום לחישוב: {from}.</p>
      <Field label="תאריך" htmlFor="sun-date">
        <input id="sun-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {s && (
        <dl className="f78-sun" aria-label="זמני אור">
          <div>
            <dt>תחילת האור</dt>
            <dd dir="ltr">{clock(s.firstLight)}</dd>
          </div>
          <div>
            <dt>זריחה</dt>
            <dd dir="ltr">{clock(s.sunrise)}</dd>
          </div>
          <div>
            <dt>שקיעה</dt>
            <dd dir="ltr">{clock(s.sunset)}</dd>
          </div>
          <div>
            <dt>סוף האור (צריך פנס)</dt>
            <dd dir="ltr">{clock(s.lastLight)}</dd>
          </div>
        </dl>
      )}
      {left !== null && (
        <p role="status" className="f69-big">
          {left > 0 ? `נשארו ${Math.floor(left / 60) ? `${Math.floor(left / 60)} שעות ו-` : ""}${left % 60} דקות עד סוף האור` : "כבר חשוך: פנסים ותאורה"}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn btn-small" onClick={locate}>
          להשתמש במיקום שלי
        </button>
        {mine && (
          <button type="button" className="btn btn-small" onClick={() => setMine(null)}>
            חזרה לראשון לציון
          </button>
        )}
      </div>
      <div className="f78-inline">
        <label className="f69-field">
          <span>או קואורדינטות (קו רוחב, קו אורך)</span>
          <input dir="ltr" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="31.97, 34.79" inputMode="decimal" autoComplete="off" />
        </label>
        <button type="button" className="btn btn-small" onClick={applyManual} disabled={!manual.trim()}>
          שמירה
        </button>
      </div>
      {msg && (
        <p className="hint" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
