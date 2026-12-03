"use client";
// שלב 91: אישור מחדש בסיסמה לפעולות רגישות, והגדרות האבטחה החדשות בלוח הניהול.
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, setReauthHandler } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Field, Modal } from "../ui";

/** חלון סיסמה שנפתח כשהשרת עונה REAUTH_REQUIRED. אחרי אישור, הבקשה המקורית נשלחת שוב אוטומטית */
export function ReauthHost() {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    setReauthHandler(
      () =>
        new Promise<boolean>((resolve) => {
          pending.current = resolve;
          setPw("");
          setErr("");
          setOpen(true);
        }),
    );
    return () => setReauthHandler(null);
  }, []);
  const done = (ok: boolean) => {
    pending.current?.(ok);
    pending.current = null;
    setOpen(false);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) return setErr("הקלידו את הסיסמה");
    setBusy(true);
    setErr("");
    try {
      await api("/api/auth/reauth", { method: "POST", token, body: { password: pw } });
      done(true);
    } catch (x) {
      setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={() => done(false)} title="אישור בסיסמה">
      <form onSubmit={submit} noValidate>
        <p className="hint">זו פעולה רגישה. הקלידו שוב את הסיסמה. האישור תקף ל-10 דקות במכשיר הזה.</p>
        <Field label="סיסמה" htmlFor="reauth-pw" error={err}>
          <input id="reauth-pw" type="password" autoComplete="current-password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </Field>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "בודק..." : "אישור והמשך"}
          </button>
          <button type="button" className="btn ghost" onClick={() => done(false)}>
            ביטול
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface S91 {
  settings: { adminTwoFactor: boolean; reauthSensitive: boolean; shareMaxDays: number };
  flags: { cookieAuth: boolean; cspNonce: boolean };
}

/** הגדרות אבטחה ב' בלוח הניהול */
export function AdminSec91() {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<S91 | null>(null);
  useEffect(() => {
    api<S91>("/api/admin/sec91", { token })
      .then(setD)
      .catch(() => {});
  }, [token]);
  if (!d) return null;
  const save = async (patch: Partial<S91["settings"]>) => {
    try {
      const r = await api<{ settings: S91["settings"] }>("/api/admin/sec91", { method: "PUT", token, body: patch });
      setD({ ...d, settings: r.settings });
      toast("נשמר", { kind: "success" });
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const on = (b: boolean) => (b ? "פעיל" : "כבוי");
  return (
    <section aria-labelledby="s91-title" className="card glass">
      <h2 id="s91-title" className="section-title">
        אבטחת חשבונות
      </h2>
      <ul className="s91-flags">
        <li>
          התחברות בעוגייה מאובטחת (COOKIE_AUTH): <strong>{on(d.flags.cookieAuth)}</strong>
        </li>
        <li>
          מדיניות סקריפטים עם nonce (CSP_NONCE): <strong>{on(d.flags.cspNonce)}</strong>
        </li>
      </ul>
      <p className="hint">שני אלה נקבעים במשתני הסביבה ב-Render, ואפשר לכבות אותם שם בלי פריסה חדשה של קוד.</p>
      <label className="s91-row">
        <input type="checkbox" checked={d.settings.adminTwoFactor} onChange={(e) => void save({ adminTwoFactor: e.target.checked })} />
        <span>לחייב אימות דו-שלבי לכל האדמינים</span>
      </label>
      <label className="s91-row">
        <input type="checkbox" checked={d.settings.reauthSensitive} onChange={(e) => void save({ reauthSensitive: e.target.checked })} />
        <span>לבקש סיסמה שוב לפני פעולות רגישות (מחיקת משתמש, שינוי תפקיד, שחזור גיבוי)</span>
      </label>
      <Field label="תוקף מרבי לקישורי שיתוף (ימים)" htmlFor="s91-share" hint="קישור ישן מזה מבוטל אוטומטית בלילה">
        <input
          id="s91-share"
          type="number"
          min={1}
          max={365}
          dir="ltr"
          defaultValue={d.settings.shareMaxDays}
          onBlur={(e) => {
            const n = Number(e.target.value);
            if (n >= 1 && n <= 365 && n !== d.settings.shareMaxDays) void save({ shareMaxDays: n });
          }}
        />
      </Field>
    </section>
  );
}
