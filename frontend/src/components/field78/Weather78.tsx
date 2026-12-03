"use client";

// שלב 78: תחזית לפעילות (Open-Meteo דרך השרת, בלי מפתח) עם שמירה במכשיר, התראת חום וגשם, ומעבר ישיר למחשבון המים.
// התחזית דורשת חיבור לרשת ומשתמש מחובר. בלי קליטה מוצגת התחזית האחרונה שנשמרה, עם שעת השמירה.
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { OFFICIAL_LINKS, israelDate } from "@/lib/field78";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { hhmm, str, useLocal } from "./store";

interface W {
  ok: boolean;
  message?: string;
  place?: string;
  tempC?: number | null;
  popPct?: number | null;
  label?: string;
  advice?: { level: "ok" | "warn" | "danger"; adapt: string | null; text: string; tips: string[] };
}
interface Cache {
  key: string;
  at: number;
  w: W;
}
const WATER_DOC = OFFICIAL_LINKS[1];

export function Weather78() {
  const f = useField78();
  const { token } = useAuth();
  const toast = useToast();
  const [place, setPlace] = useLocal<string>("scout.f78.place", "ראשון לציון", (r) => str(r, 60) || "ראשון לציון");
  const [cache, setCache] = useLocal<Cache | null>("scout.f78.weather", null, (r) => {
    const o = r as Partial<Cache> | null;
    return o && typeof o.key === "string" && typeof o.at === "number" && o.w && typeof o.w === "object" ? (o as Cache) : null;
  });
  const [date, setDate] = useState("");
  const [hour, setHour] = useState(10);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [stale, setStale] = useState(false);

  useEffect(() => {
    const now = Date.now();
    setDate(israelDate(now));
    setHour(Math.min(22, new Date(now + 3_600_000).getHours()));
  }, []);

  const key = `${place.trim().toLowerCase()}|${date}|${hour}`;
  const fresh = cache && cache.key === key ? cache : null;
  const w = fresh?.w ?? null;

  const check = async () => {
    if (!token) return;
    setBusy(true);
    setErr("");
    setStale(false);
    try {
      const r = await api<W>(`/api/lux/weather?place=${encodeURIComponent(place.trim())}&date=${date}&hour=${hour}`, { token });
      setCache({ key, at: Date.now(), w: r });
      if (r.ok) f.log("weather", `${r.place ?? place}: ${r.tempC != null ? `${Math.round(r.tempC)}°` : "?"}, גשם ${r.popPct ?? "?"}%${r.advice && r.advice.level !== "ok" ? `, ${r.advice.text}` : ""}`);
    } catch (e) {
      setErr(errorMessage(e));
      setStale(true);
    }
    setBusy(false);
  };

  const hot = w?.ok && typeof w.tempC === "number" && w.tempC >= 32;
  return (
    <div className="f69-body">
      <p className="hint">התחזית מגיעה מהשרת (Open-Meteo, 7 ימים קדימה), ונשמרת במכשיר כדי שאפשר יהיה לראות אותה גם כשנופלת הקליטה. בלי רשת אי אפשר לקבל תחזית חדשה.</p>
      {!token && <p className="warn-box">כדי לקבל תחזית צריך להתחבר לחשבון מדריך. בלי התחברות אפשר להשתמש בכל שאר הכלים.</p>}
      <div className="form-grid">
        <Field label="מקום" htmlFor="w78-place" hint="שם עיר או יישוב">
          <input id="w78-place" value={place} maxLength={60} onChange={(e) => setPlace(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="תאריך" htmlFor="w78-date">
          <input id="w78-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="שעה" htmlFor="w78-hour">
          <select id="w78-hour" value={hour} onChange={(e) => setHour(Number(e.target.value))}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>{`${String(h).padStart(2, "0")}:00`}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary field-btn" disabled={busy || !token || place.trim().length < 2 || !date} onClick={() => void check()}>
          {busy ? "בודק..." : "בדיקת תחזית"}
        </button>
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
          {fresh ? " מוצגת התחזית האחרונה ששמרנו." : ""}
        </p>
      )}
      {w && !w.ok && <p className="warn-box">{w.message ?? "לא הצלחנו להביא תחזית"}</p>}
      {w?.ok && (
        <div className={`f78-weather f78-${w.advice?.level ?? "ok"}`} role="status">
          <p className="f69-big">
            {w.tempC != null ? `${Math.round(w.tempC)}°` : "—"} <small>· {w.label ?? ""} · סיכוי לגשם {w.popPct ?? "?"}%</small>
          </p>
          {w.advice && (
            <p>
              <strong>{w.advice.level === "danger" ? "אזהרה: " : w.advice.level === "warn" ? "שימו לב: " : ""}</strong>
              {w.advice.text}
            </p>
          )}
          {w.advice && w.advice.tips.length > 0 && (
            <ul className="plain-list">
              {w.advice.tips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          {hot && (
            <p className="warn-box">
              חם. במסמך אגף הבטיחות על ניהול משק מים בחום כתוב להימנע ממאמץ בשעות 10:00–16:00 בעומס חום, ולבדוק את מדד העומס הרשמי.{" "}
              <a href={WATER_DOC.url} target="_blank" rel="noopener noreferrer">
                למסמך
              </a>
            </p>
          )}
          <p className="hint">
            נשמר ב-{fresh ? hhmm(fresh.at) : ""}
            {stale ? " (ללא רענון: אין קליטה)" : ""}. תחזית היא הערכה ולא התחייבות.
          </p>
          {typeof w.tempC === "number" && (
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                f.setTempC(Math.round(w.tempC as number));
                toast("הטמפרטורה הועברה למחשבון המים", { kind: "success" });
              }}
            >
              להשתמש בטמפרטורה במחשבון המים
            </button>
          )}
        </div>
      )}
    </div>
  );
}
