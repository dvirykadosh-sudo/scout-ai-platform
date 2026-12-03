"use client";

// שלב 90: אינטגרציות באזור האישי. גיבוי אישי (הורדה ושחזור עם מיזוג בטוח), אסימונים ל-API לקריאה בלבד, ו-Webhooks.
// סוד וטוקן מלאים מוצגים פעם אחת בלבד, מיד אחרי היצירה.
import { useCallback, useEffect, useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Empty } from "../s87/States";
import { useUndo } from "../s87/useUndo";

type Tok = { id: number; label: string; prefix: string; createdAt: string; lastUsedAt: string | null };
type Hook = { id: number; url: string; events: string[]; disabled: boolean; fails: number; recent: { event: string; status: number | null; error: string | null; at: string }[] };
const EV: Record<string, string> = { "activity.created": "פעולה חדשה נוצרה", "rsvp.new": "מדריך אישר או ביטל הגעה" };

export function Integrations() {
  const { token } = useAuth();
  const toast = useToast();
  const undo = useUndo();
  const [toks, setToks] = useState<Tok[] | null>(null);
  const [hooks, setHooks] = useState<Hook[] | null>(null);
  const [fresh, setFresh] = useState<{ kind: "token" | "secret"; value: string } | null>(null);
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["activity.created"]);
  const [imp, setImp] = useState<string>("");
  const [gone, setGone] = useState<number[]>([]);
  const load = useCallback(() => {
    if (!token) return;
    api<Tok[]>("/api/x90/tokens", { token }).then(setToks).catch(() => setToks([]));
    api<{ hooks: Hook[] }>("/api/x90/hooks", { token }).then((r) => setHooks(r.hooks)).catch(() => setHooks([]));
  }, [token]);
  useEffect(load, [load]);
  if (!token) return null;

  const download = async () => {
    try {
      const r = await fetch(`${API_URL}/api/x90/backup`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("ההורדה נכשלה");
      const u = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = u;
      a.download = `maoz-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(u), 30_000);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const restore = async (file: File | undefined, dry: boolean) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const r = await api<{ activities: { added: number; skipped: number }; docs: { added: number; skipped: number } }>(`/api/x90/backup/import${dry ? "?dry=1" : ""}`, { method: "POST", token, body: data });
      setImp(`${dry ? "בדיקה בלבד: " : ""}${r.activities.added} פעולות ו-${r.docs.added} מסמכים ${dry ? "ייווספו" : "נוספו"}. ${r.activities.skipped + r.docs.skipped} כבר קיימים ולא נגעו בהם.`);
    } catch (e) {
      setImp(e instanceof SyntaxError ? "הקובץ לא נקרא. בחרו קובץ גיבוי שהורד מהאתר." : errorMessage(e));
    }
  };

  return (
    <section className="card" id="integrations" aria-labelledby="x90-h">
      <h2 id="x90-h" className="section-title">
        גיבוי ואינטגרציות
      </h2>

      <h3>גיבוי אישי</h3>
      <p className="hint">כל הפעולות והמסמכים שלכם בקובץ אחד. שחזור מוסיף רק מה שחסר, ולא דורס כלום.</p>
      <div className="q80-row q80-wrap">
        <button type="button" className="btn btn-primary" onClick={download}>
          הורדת גיבוי
        </button>
        <label className="btn x90-file">
          שחזור מגיבוי
          <input className="sr-only" type="file" accept="application/json,.json" onChange={(e) => void restore(e.target.files?.[0], false)} />
        </label>
        <label className="btn ghost x90-file">
          בדיקה בלי לשמור
          <input className="sr-only" type="file" accept="application/json,.json" onChange={(e) => void restore(e.target.files?.[0], true)} />
        </label>
      </div>
      {imp && (
        <p role="status" className="hint">
          {imp}
        </p>
      )}

      {fresh && (
        <div className="s87-error x90-fresh" role="alert">
          <p className="s87-error-title">{fresh.kind === "token" ? "האסימון החדש" : "הסוד לחתימת ה-Webhook"}: מוצג פעם אחת בלבד</p>
          <code dir="ltr" style={{ overflowWrap: "anywhere" }}>
            {fresh.value}
          </code>
          <div className="q80-row">
            <button type="button" className="btn btn-small" onClick={() => void navigator.clipboard.writeText(fresh.value).then(() => toast("הועתק", { kind: "success" }))}>
              העתקה
            </button>
            <button type="button" className="btn btn-small ghost" onClick={() => setFresh(null)}>
              שמרתי, אפשר להסתיר
            </button>
          </div>
        </div>
      )}

      <h3>אסימונים ל-API (קריאה בלבד)</h3>
      <p className="hint">
        לחיבור לגיליון, לבוט או לכלי אחר. מאפשר לקרוא פעולות ואת היומן שלכם, לא לשנות. עד 60 קריאות בדקה. התיעוד ב-<code dir="ltr">/api/v1</code> (ראו docs/openapi.json).
      </p>
      <form
        className="q80-row q80-wrap"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api<{ token: string }>("/api/x90/tokens", { method: "POST", token, body: { label } });
            setFresh({ kind: "token", value: r.token });
            setLabel("");
            load();
          } catch (er) {
            toast(errorMessage(er), { kind: "error" });
          }
        }}
      >
        <label htmlFor="x90-label">שם לאסימון</label>
        <input id="x90-label" required maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="למשל: גיליון שבט" />
        <button type="submit" className="btn">
          יצירת אסימון
        </button>
      </form>
      {toks === null ? null : toks.filter((t) => !gone.includes(t.id)).length === 0 ? (
        <Empty icon="🔑" title="אין אסימונים פעילים" />
      ) : (
        <ul className="plain-list">
          {toks
            .filter((t) => !gone.includes(t.id))
            .map((t) => (
              <li key={t.id}>
                <span>
                  <strong>{t.label}</strong> <code dir="ltr">{t.prefix}…</code> · {t.lastUsedAt ? `שימוש אחרון ${new Date(t.lastUsedAt).toLocaleDateString("he-IL")}` : "עוד לא בשימוש"}
                </span>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() =>
                    undo({
                      message: `האסימון "${t.label}" בוטל`,
                      label: "הביטול",
                      hide: () => setGone((g) => [...g, t.id]),
                      restore: () => setGone((g) => g.filter((x) => x !== t.id)),
                      commit: () => api(`/api/x90/tokens/${t.id}`, { method: "DELETE", token }),
                    })
                  }
                >
                  ביטול<span className="sr-only"> האסימון {t.label}</span>
                </button>
              </li>
            ))}
        </ul>
      )}

      <h3>Webhooks</h3>
      <p className="hint">האתר ישלח הודעה חתומה (HMAC-SHA256, בכותרת X-Maoz-Signature) לכתובת https שלכם כשקורה אירוע. רק לשרתים ציבוריים.</p>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api<{ secret: string }>("/api/x90/hooks", { method: "POST", token, body: { url, events } });
            setFresh({ kind: "secret", value: r.secret });
            setUrl("");
            load();
          } catch (er) {
            toast(errorMessage(er), { kind: "error" });
          }
        }}
      >
        <label htmlFor="x90-url">כתובת (https)</label>
        <input id="x90-url" type="url" dir="ltr" required pattern="https://.+" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hook" />
        <fieldset>
          <legend>אירועים</legend>
          {Object.entries(EV).map(([k, v]) => (
            <label key={k} className="cw-switch">
              <input type="checkbox" checked={events.includes(k)} onChange={(e) => setEvents((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
              <span>{v}</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn" disabled={!events.length}>
          הוספת Webhook
        </button>
      </form>
      {hooks && hooks.length > 0 && (
        <ul className="plain-list">
          {hooks.map((h) => (
            <li key={h.id}>
              <span>
                <code dir="ltr">{h.url}</code> · {h.events.map((e) => EV[e] ?? e).join(", ")}
                {h.disabled ? " · מושבת" : ""}
                {h.recent[0] ? ` · אחרון: ${h.recent[0].status ?? h.recent[0].error}` : ""}
              </span>
              <span className="q80-row">
                <button type="button" className="btn btn-small" onClick={() => void api<{ ok: boolean }>(`/api/x90/hooks/${h.id}/test`, { method: "POST", token, body: {} }).then((r) => toast(r.ok ? "נשלח בהצלחה" : "השליחה נכשלה", { kind: r.ok ? "success" : "error" })).then(load)}>
                  בדיקה
                </button>
                <button type="button" className="btn btn-small btn-danger" onClick={() => void api(`/api/x90/hooks/${h.id}`, { method: "DELETE", token }).then(load)}>
                  מחיקה<span className="sr-only"> של {h.url}</span>
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
