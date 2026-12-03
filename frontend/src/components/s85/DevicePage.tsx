"use client";

// שלב 85: "האתר במכשיר שלי". מה שמור לעבודה בלי קליטה, שינויים שמחכים לקליטה, התראות (בהסכמה), התקנה כאפליקציה,
// מצב קל למכשירים חלשים, ומחיקת המטמון המקומי בלחיצה. כשאין קליטה והעמוד המבוקש לא נשמר, ה-service worker מגיש את העמוד הזה,
// והוא פותח את הפעולה המבוקשת מהמכשיר אם היא שמורה.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useFavorites } from "@/lib/favorites";
import { idbDrop } from "@/lib/s85/idb";
import { dropOut, flushOutbox, outbox, pinFavorites, savedList, unpin, type OutItem, type Saved } from "@/lib/s85/offline";
import { currentSub, isIos, isStandalone, pushSupported, subscribe, unsubscribe } from "@/lib/s85/push";
import type { Activity } from "@/lib/types";
import { useAuth, useToast } from "../Providers";

interface BIP extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}
const fmt = (ms: number) => new Date(ms).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function DevicePage() {
  const { token, user } = useAuth();
  const toast = useToast();
  const favs = useFavorites();
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [out, setOut] = useState<OutItem[]>([]);
  const [open, setOpen] = useState<Activity | null>(null);
  const [fallback, setFallback] = useState("");
  const [online, setOnline] = useState(true);
  const load = useCallback(() => {
    void savedList().then(setSaved);
    void outbox().then(setOut);
  }, []);

  useEffect(() => {
    load();
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("maoz:outbox", load);
    // הגענו לכאן במקום עמוד שלא נשמר (בלי קליטה): פותחים את הפעולה המבוקשת אם היא שמורה
    const m = /^\/(?:library|field|stage)\/(\d+)/.exec(window.location.pathname);
    const q = new URLSearchParams(window.location.search).get("open");
    const want = m?.[1] ?? q;
    const path = window.location.pathname;
    if (want)
      void savedList().then((l) => {
        const s = l.find((x) => x.id === Number(want));
        if (s) setOpen(s.activity);
        else if (path !== "/device") setFallback(path);
      });
    else if (path !== "/device") setFallback(path);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener("maoz:outbox", load);
    };
  }, [load]);

  const pinAll = async () => {
    if (!favs.ids.length) return toast("אין מועדפות. מסמנים ☆ בכרטיס פעולה במאגר.");
    const n = await pinFavorites(favs.ids);
    toast(`${n} מועדפות נשמרו במכשיר`);
    load();
  };

  return (
    <>
      <h1>האתר במכשיר שלי</h1>
      {fallback && (
        <p className="card warn-box" role="status">
          אין קליטה, והעמוד <bdi dir="ltr">{fallback}</bdi> לא נשמר במכשיר. הנה מה שכן שמור.
        </p>
      )}
      <p className="lead">{online ? "יש חיבור." : "אין חיבור כרגע."} פעולות שפתחתם נשמרות כאן אוטומטית ונפתחות גם בלי קליטה.</p>

      {open && !online && (
        <p className="card warn-box" role="status">
          אין קליטה: זו הגרסה של הפעולה ששמורה במכשיר.
        </p>
      )}
      {open && <Reader a={open} onClose={() => setOpen(null)} />}

      <section className="card s85-sec" aria-labelledby="dv-saved-h">
        <h2 id="dv-saved-h">פעולות במכשיר ({saved?.length ?? 0})</h2>
        <div className="q80-row q80-wrap">
          <button type="button" className="btn" onClick={pinAll} disabled={!online}>
            שמירת כל המועדפות ({favs.ids.length}) במכשיר
          </button>
          <Link className="btn ghost" href="/field">
            למצב שטח
          </Link>
        </div>
        {!saved ? null : saved.length === 0 ? (
          <p className="hint">עוד אין. כל פעולה שתפתחו תישמר כאן (עד 30 אחרונות, ומועדפות בלי הגבלה).</p>
        ) : (
          <ul className="s85-list" role="list">
            {saved.map((s) => (
              <li key={s.id} className="s85-item">
                <span className="s85-item-t">
                  <strong>{s.activity.title}</strong>
                  <small>
                    {s.pinned ? "מועדפת · " : ""}נשמרה {fmt(s.savedAt)}
                  </small>
                </span>
                <span className="q80-row q80-wrap">
                  <button type="button" className="btn btn-small" onClick={() => setOpen(s.activity)}>
                    קריאה<span className="sr-only">: {s.activity.title}</span>
                  </button>
                  <Link className="btn btn-small ghost" href={`/field?id=${s.id}`}>
                    מצב שטח<span className="sr-only">: {s.activity.title}</span>
                  </Link>
                  {s.pinned && (
                    <button type="button" className="btn btn-small ghost" onClick={() => void unpin(s.id).then(load)}>
                      ביטול נעיצה<span className="sr-only">: {s.activity.title}</span>
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card s85-sec" aria-labelledby="dv-out-h">
        <h2 id="dv-out-h">שינויים שמחכים לקליטה ({out.length})</h2>
        {out.length === 0 ? (
          <p className="hint">אין. הערות ורישומים ביומן ההפעלות שנכתבו בלי קליטה מחכים כאן ונשלחים לבד כשהקליטה חוזרת.</p>
        ) : (
          <>
            <ul className="s85-list" role="list">
              {out.map((o) => (
                <li key={o.key} className="s85-item">
                  <span className="s85-item-t">
                    <strong>{o.label}</strong>
                    <small>
                      {fmt(o.at)}
                      {o.tries ? ` · ${o.tries} ניסיונות` : ""}
                    </small>
                  </span>
                  <button type="button" className="btn btn-small ghost" onClick={() => void dropOut(o.key).then(load)}>
                    ביטול השינוי<span className="sr-only">: {o.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="btn"
              disabled={!online || !token}
              onClick={async () => {
                const r = await flushOutbox(token);
                toast(`נשלחו ${r.sent}${r.failed ? `, ${r.failed} נדחו` : ""}${r.left ? `, ${r.left} עדיין מחכים` : ""}`);
                load();
              }}
            >
              שליחה עכשיו
            </button>
          </>
        )}
      </section>

      {user && token && <PushSettings token={token} />}
      <InstallCard />
      <LiteCard />
      <StorageCard onCleared={load} />
    </>
  );
}

function Reader({ a, onClose }: { a: Activity; onClose: () => void }) {
  return (
    <article className="card s85-reader" aria-labelledby="dv-reader-h">
      <h2 id="dv-reader-h">{a.title}</h2>
      <p className="hint">
        {a.durationMin} דקות · {a.ageGroup} · ערך מוביל: {a.leadingValue}
      </p>
      {a.equipment && (
        <p>
          <strong>ציוד:</strong> {a.equipment}
        </p>
      )}
      {a.safetyNotes && (
        <p>
          <strong>בטיחות:</strong> {a.safetyNotes}
        </p>
      )}
      <ol className="s85-stages">
        {a.stages.map((s, i) => (
          <li key={i}>
            <h3>
              {s.name} <small>({s.minutes} דקות)</small>
            </h3>
            <p>{s.content}</p>
          </li>
        ))}
      </ol>
      <div className="q80-row q80-wrap">
        <Link className="btn btn-primary" href={`/field?id=${a.id}`}>
          למצב שטח
        </Link>
        <button type="button" className="btn ghost" onClick={onClose}>
          סגירה
        </button>
      </div>
    </article>
  );
}

function PushSettings({ token }: { token: string }) {
  const toast = useToast();
  const [on, setOn] = useState<boolean | null>(null);
  const [hours, setHours] = useState(2);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void currentSub().then((s) => setOn(!!s));
    api<{ devices: number; hoursBefore: number }>("/api/s85/push/me", { token })
      .then((r) => setHours(r.hoursBefore))
      .catch(() => undefined);
  }, [token]);
  const supported = pushSupported();
  const iosNeedsInstall = isIos() && !isStandalone();
  const enable = async () => {
    setBusy(true);
    try {
      const r = await subscribe(token, hours);
      const msg = { ok: "התראות הופעלו במכשיר הזה", denied: "הדפדפן לא אישר התראות. אפשר לשנות בהגדרות האתר בדפדפן", off: "התראות כבויות באתר כרגע", unsupported: "הדפדפן הזה לא תומך בהתראות", "no-sw": "צריך לרענן את העמוד פעם אחת ולנסות שוב" }[r];
      toast(msg, { kind: r === "ok" ? "success" : "error" });
      setOn(r === "ok");
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setBusy(false);
  };
  return (
    <section className="card s85-sec" aria-labelledby="dv-push-h">
      <h2 id="dv-push-h">תזכורת לפני פעולה</h2>
      <p className="hint">התראה בטלפון לפני פעולה שביומן שלכם. רק אם תאשרו, ואפשר לבטל בכל רגע. ההתראה לא כוללת פרטי חניכים.</p>
      {!supported ? (
        <p>הדפדפן הזה לא תומך בהתראות.</p>
      ) : iosNeedsInstall ? (
        <p>באייפון, התראות עובדות רק אחרי התקנת האתר למסך הבית (שיתוף ← &quot;הוספה למסך הבית&quot;), ופתיחה משם.</p>
      ) : (
        <>
          <label htmlFor="dv-hours">כמה זמן לפני</label>
          <select id="dv-hours" value={hours} onChange={(e) => setHours(Number(e.target.value))} disabled={busy}>
            {[1, 2, 3, 6, 12, 24].map((h) => (
              <option key={h} value={h}>
                {h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`} לפני
              </option>
            ))}
          </select>
          <div className="q80-row q80-wrap">
            {on ? (
              <>
                <button type="button" className="btn" disabled={busy} onClick={enable}>
                  עדכון
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy}
                  onClick={async () => {
                    await api<{ sent: number }>("/api/s85/push/test", { method: "POST", token }).then(
                      (r) => toast(r.sent ? "נשלחה התראת בדיקה" : "השליחה נכשלה"),
                      (e) => toast(errorMessage(e), { kind: "error" }),
                    );
                  }}
                >
                  התראת בדיקה
                </button>
                <button type="button" className="btn ghost" disabled={busy} onClick={() => void unsubscribe(token).then(() => setOn(false))}>
                  כיבוי התראות
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy || on === null} onClick={enable}>
                הפעלת התראות במכשיר הזה
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function InstallCard() {
  const [prompt, setPrompt] = useState<BIP | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setInstalled(isStandalone());
    const h = (e: Event) => {
      e.preventDefault();
      setPrompt(e as BIP);
    };
    window.addEventListener("beforeinstallprompt", h);
    window.addEventListener("appinstalled", () => setInstalled(true));
    return () => window.removeEventListener("beforeinstallprompt", h);
  }, []);
  return (
    <section className="card s85-sec" aria-labelledby="dv-inst-h">
      <h2 id="dv-inst-h">התקנה כאפליקציה</h2>
      {installed ? (
        <p>האתר מותקן ונפתח כאפליקציה. ✓</p>
      ) : prompt ? (
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            await prompt.prompt();
            setPrompt(null);
          }}
        >
          התקנה למסך הבית
        </button>
      ) : (
        <p>
          {isIos() ? "באייפון: כפתור השיתוף ← \"הוספה למסך הבית\"." : "בכרום ובאדג': תפריט ⋮ ← \"התקנת האפליקציה\"."} <Link href="/install">הסבר מלא</Link>
        </p>
      )}
      <p className="hint">אחרי ההתקנה: לחיצה ארוכה על האייקון פותחת קיצורים ל&quot;פעולה מהירה&quot; ול&quot;מצב שטח&quot;.</p>
    </section>
  );
}

function LiteCard() {
  const [lite, setLite] = useState(false);
  useEffect(() => setLite(document.documentElement.classList.contains("lite")), []);
  const toggle = () => {
    const next = !lite;
    document.documentElement.classList.toggle("lite", next);
    try {
      localStorage.setItem("scout.lite", next ? "1" : "0");
    } catch {
      /* אחסון חסום: רק לביקור הזה */
    }
    setLite(next);
  };
  return (
    <section className="card s85-sec" aria-labelledby="dv-lite-h">
      <h2 id="dv-lite-h">מצב קל למכשירים חלשים</h2>
      <p className="hint">מכבה אנימציות כבדות ואפקטים של זכוכית. במכשיר עם מעט זיכרון או ברשת איטית הוא נדלק לבד.</p>
      <label className="s85-check">
        <input type="checkbox" checked={lite} onChange={toggle} /> מצב קל
      </label>
    </section>
  );
}

function StorageCard({ onCleared }: { onCleared: () => void }) {
  const toast = useToast();
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const measure = () => {
    try {
      void navigator.storage?.estimate?.().then((e) => setEst({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
    } catch {
      /* לא נתמך */
    }
  };
  useEffect(measure, []);
  const clear = async () => {
    try {
      navigator.serviceWorker?.controller?.postMessage("clear-all");
      if (typeof caches !== "undefined") for (const k of await caches.keys()) await caches.delete(k);
    } catch {
      /* ignore */
    }
    await idbDrop();
    try {
      for (const k of Object.keys(localStorage)) if (/^scout\.(write\.buf\.|recent|f78\.timer|assist\.draft)/.test(k)) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    setConfirm(false);
    toast("המטמון המקומי נמחק. ההתחברות וההעדפות נשארו");
    onCleared();
    measure();
  };
  return (
    <section className="card s85-sec" aria-labelledby="dv-store-h">
      <h2 id="dv-store-h">אחסון במכשיר</h2>
      {est && (
        <p>
          בשימוש: {kb(est.usage)}
          {est.quota ? ` מתוך ${kb(est.quota)} שהדפדפן מקצה` : ""}.
        </p>
      )}
      <p className="hint">מוחק פעולות שמורות, שינויים שמחכים, טיוטות ומטמון האתר. ההתחברות, המועדפים וההעדפות נשארים.</p>
      {confirm ? (
        <span className="q80-row q80-wrap">
          <button type="button" className="btn btn-danger" onClick={clear}>
            כן, למחוק הכול מהמכשיר
          </button>
          <button type="button" className="btn ghost" onClick={() => setConfirm(false)}>
            ביטול
          </button>
        </span>
      ) : (
        <button type="button" className="btn" onClick={() => setConfirm(true)}>
          מחיקת המטמון המקומי
        </button>
      )}
    </section>
  );
}
