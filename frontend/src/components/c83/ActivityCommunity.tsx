"use client";

// שלב 83: החלק "קהילה" בעמוד פעולה. לבעלים: בדיקת פרטיות ותגיות רגישות לפני שיתוף, שיתוף/ביטול ושיתוף לשבט אחר.
// לכל מדריך מחובר: דירוג הוגן (אחד לכל מדריך), שרשרת גרסאות, תגובות עם דיווח, מעקב אחרי הנושא והצעת איחוד.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { Comment } from "@/lib/c83";
import { POST_STATUS_HE, ago } from "@/lib/c83";
import { useAuth, useToast } from "../Providers";

interface Check {
  nick: string | null;
  privacy: { ok: boolean; high: number; findings: { fieldLabel: string; label: string; severity: string }[] };
  sensitive: { key: string; label: string }[];
  sensitiveAll: { key: string; label: string }[];
  post: { status: string; sensitive: string[]; note: string | null } | null;
  libraryStatus: string;
}

export function ActivityCommunity({ activityId, ownerId, status, leadingValue }: { activityId: number; ownerId: number | null; status: string; leadingValue: string }) {
  const { token, user } = useAuth();
  if (!token || !user) return null;
  const owner = ownerId === user.id;
  const visible = status === "PUBLISHED" || status === "UNLISTED";
  if (!owner && !visible) return null;
  return (
    <section id="community" className="card glass no-print c83-act" aria-labelledby="c83-act-h">
      <h2 id="c83-act-h">קהילה</h2>
      {owner && <PublishPanel activityId={activityId} />}
      {visible && (
        <>
          <FairRating activityId={activityId} />
          <Lineage activityId={activityId} />
          <Comments activityId={activityId} />
          <MoreActions activityId={activityId} leadingValue={leadingValue} owner={owner} />
        </>
      )}
    </section>
  );
}

function PublishPanel({ activityId }: { activityId: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [c, setC] = useState<Check | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api<Check>(`/api/c83/activities/${activityId}/publish-check`, { token })
      .then((r) => {
        setC(r);
        setTags(r.post?.sensitive?.length ? r.post.sensitive : r.sensitive.map((s) => s.key));
      })
      .catch(() => undefined);
  }, [activityId, token]);
  useEffect(load, [load]);
  if (!c) return null;
  const publish = async () => {
    setErr("");
    try {
      const r = await api<{ status: string }>(`/api/c83/activities/${activityId}/publish`, { method: "POST", token, body: { sensitive: tags } });
      toast(r.status === "pending" ? "נשלח לאישור מנהל" : "הפעולה שותפה בקהילה");
      load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  const unpublish = async () => {
    try {
      await api(`/api/c83/activities/${activityId}/publish`, { method: "DELETE", token });
      toast("השיתוף בוטל");
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const shareOut = async () => {
    try {
      const r = await api<{ status: string }>(`/api/c83/activities/${activityId}/share-out`, { method: "POST", token });
      toast(r.status === "approved" ? "כבר אושר. הקישור בעמוד הקהילה" : "נשלח לאישור מנהל");
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  return (
    <div className="c83-publish">
      <h3>שיתוף לקהילה</h3>
      {c.post && (
        <p>
          מצב: <span className={`c83-chip ${c.post.status}`}>{POST_STATUS_HE[c.post.status]}</span>
          {c.post.note && <span className="i81-note"> הערת מנהל: {c.post.note}</span>}
        </p>
      )}
      {!c.nick && (
        <p className="c83-nudge">
          קודם בוחרים כינוי ב<Link href="/community?tab=mine">פרופיל הקהילה</Link>.
        </p>
      )}
      {c.libraryStatus !== "PUBLISHED" && <p className="i81-note">אפשר לשתף לקהילה רק אחרי שהפעולה פורסמה במאגר.</p>}
      <p className={c.privacy.ok ? "c83-ok" : "c83-bad"}>{c.privacy.ok ? "✓ בדיקת פרטיות: לא נמצאו פרטים אישיים" : `✗ נמצאו ${c.privacy.high} פרטים אישיים. הסירו אותם לפני השיתוף:`}</p>
      {!c.privacy.ok && (
        <ul className="c83-plain">
          {c.privacy.findings
            .filter((f) => f.severity === "high")
            .map((f, i) => (
              <li key={i}>
                {f.fieldLabel}: {f.label}
              </li>
            ))}
        </ul>
      )}
      <fieldset className="c83-tags">
        <legend>תגיות תוכן רגיש</legend>
        {c.sensitive.length > 0 && <p className="i81-note">זיהינו נושא רגיש. התגית מסומנת כדי שמדריך אחר יידע להתכונן.</p>}
        {c.sensitiveAll.map((s) => {
          const required = c.sensitive.some((x) => x.key === s.key);
          return (
            <label key={s.key} className="c83-check">
              <input type="checkbox" checked={tags.includes(s.key)} onChange={(e) => setTags(e.target.checked ? [...tags, s.key] : tags.filter((t) => t !== s.key))} />
              {s.label}
              {required && <span className="i81-note"> (זוהה בפעולה)</span>}
            </label>
          );
        })}
      </fieldset>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      <div className="q80-row q80-wrap">
        <button type="button" className="btn" disabled={!c.nick || !c.privacy.ok || c.libraryStatus !== "PUBLISHED"} onClick={publish}>
          {c.post?.status === "published" ? "עדכון התגיות" : "שיתוף לקהילה"}
        </button>
        {c.post && (
          <button type="button" className="btn ghost" onClick={unpublish}>
            ביטול השיתוף
          </button>
        )}
        <button type="button" className="btn ghost" disabled={!c.privacy.ok || c.libraryStatus !== "PUBLISHED"} onClick={shareOut}>
          בקשה לשתף עם שבט אחר
        </button>
      </div>
    </div>
  );
}

function FairRating({ activityId }: { activityId: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [r, setR] = useState<{ avg: number | null; n: number; mine: number | null; canRate: boolean } | null>(null);
  const load = useCallback(() => {
    api<typeof r>(`/api/c83/activities/${activityId}/rating`, { token }).then(setR).catch(() => undefined);
  }, [activityId, token]);
  useEffect(load, [load]);
  if (!r) return null;
  const rate = async (stars: number) => {
    try {
      await api(`/api/c83/activities/${activityId}/rating`, { method: "PUT", token, body: { stars } });
      toast("הדירוג נשמר");
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  return (
    <div className="c83-rating">
      <h3>דירוג מדריכים</h3>
      <p>{r.n ? `${r.avg} מתוך 5 · ${r.n} מדריכים דירגו` : "עוד אין דירוג מדריכים"}</p>
      {r.canRate && (
        <fieldset className="c83-stars">
          <legend>הדירוג שלי</legend>
          {[1, 2, 3, 4, 5].map((s) => (
            <label key={s} className={r.mine && s <= r.mine ? "on" : ""}>
              <input type="radio" name={`c83-rate-${activityId}`} value={s} checked={r.mine === s} onChange={() => rate(s)} />
              <span aria-hidden="true">★</span>
              <span className="sr-only">{s} כוכבים</span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="i81-note">רק מדריכים מחוברים, אחד לכל מדריך, בלי דירוג עצמי.</p>
    </div>
  );
}

function Lineage({ activityId }: { activityId: number }) {
  const { token } = useAuth();
  const [l, setL] = useState<{ from: { id: number | null; title: string; by: string }[]; adaptations: { id: number; title: string; by: string }[] } | null>(null);
  useEffect(() => {
    api<typeof l>(`/api/c83/activities/${activityId}/lineage`, { token }).then(setL).catch(() => undefined);
  }, [activityId, token]);
  if (!l || (!l.from.length && !l.adaptations.length)) return null;
  return (
    <div className="c83-lineage">
      <h3>שרשרת גרסאות</h3>
      {l.from.length > 0 && (
        <p>
          מבוססת על:{" "}
          {l.from.map((f, i) => (
            <span key={i}>
              {i > 0 && " ← "}
              {f.id ? <Link href={`/library/${f.id}`}>{f.title}</Link> : f.title} ({f.by})
            </span>
          ))}
        </p>
      )}
      {l.adaptations.length > 0 && (
        <>
          <p>התאמות של מדריכים אחרים:</p>
          <ul className="c83-plain">
            {l.adaptations.map((x) => (
              <li key={x.id}>
                <Link href={`/library/${x.id}`}>{x.title}</Link> ({x.by})
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Comments({ activityId }: { activityId: number }) {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<{ items: Comment[]; canComment: boolean; reasons: Record<string, string> } | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [reporting, setReporting] = useState<number | null>(null);
  const [reason, setReason] = useState("spam");
  const load = useCallback(() => {
    api<typeof d>(`/api/c83/activities/${activityId}/comments`, { token }).then(setD).catch(() => undefined);
  }, [activityId, token]);
  useEffect(load, [load]);
  if (!d) return null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await api(`/api/c83/activities/${activityId}/comments`, { method: "POST", token, body: { text } });
      setText("");
      load();
    } catch (x) {
      setErr(errorMessage(x));
    }
  };
  const del = async (id: number) => {
    try {
      await api(`/api/c83/comments/${id}`, { method: "DELETE", token });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const report = async (id: number) => {
    try {
      const r = await api<{ hidden: boolean }>(`/api/c83/comments/${id}/report`, { method: "POST", token, body: { reason } });
      toast(r.hidden ? "התגובה הוסתרה עד לבדיקת מנהל" : "תודה, הדיווח נשלח");
      setReporting(null);
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  return (
    <div id="comments" className="c83-comments">
      <h3>תגובות מדריכים ({d.items.filter((c) => !c.hidden).length})</h3>
      {d.items.length === 0 && <p className="c83-empty">עוד אין תגובות. איך הפעולה עבדה אצלכם?</p>}
      <ul className="c83-plain">
        {d.items.map((c) => (
          <li key={c.id} className={`c83-comment${c.hidden ? " hidden" : ""}`}>
            <p className="c83-by">
              <strong>{c.nick}</strong> · {ago(c.at)}
              {c.hidden && <span className="c83-chip warn">מוסתרת</span>}
            </p>
            {c.text && <p>{c.text}</p>}
            <div className="q80-row q80-wrap">
              {c.mine ? (
                <button type="button" className="btn ghost" onClick={() => del(c.id)}>
                  מחיקה
                </button>
              ) : (
                !c.hidden &&
                (reporting === c.id ? (
                  <span className="c83-inline">
                    <label htmlFor={`c83-rr-${c.id}`} className="sr-only">
                      סיבת הדיווח
                    </label>
                    <select id={`c83-rr-${c.id}`} value={reason} onChange={(e) => setReason(e.target.value)}>
                      {Object.entries(d.reasons).map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn btn-danger" onClick={() => report(c.id)}>
                      שליחת דיווח
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setReporting(null)}>
                      ביטול
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn ghost" onClick={() => setReporting(c.id)}>
                    דיווח
                  </button>
                ))
              )}
            </div>
          </li>
        ))}
      </ul>
      {d.canComment ? (
        <form className="t82-form" onSubmit={send}>
          <label htmlFor={`c83-cm-${activityId}`}>תגובה</label>
          <textarea id={`c83-cm-${activityId}`} className="q80-textarea" rows={2} value={text} onChange={(e) => setText(e.target.value)} minLength={2} maxLength={600} required aria-describedby={`c83-cm-hint-${activityId}`} />
          <p id={`c83-cm-hint-${activityId}`} className="i81-note">
            בלי שמות של חניכים, טלפונים או קישורים.
          </p>
          {err && (
            <p className="error-box" role="alert">
              {err}
            </p>
          )}
          <button type="submit" className="btn">
            שליחה
          </button>
        </form>
      ) : (
        <p className="c83-nudge">
          כדי להגיב בוחרים כינוי ב<Link href="/community?tab=mine">פרופיל הקהילה</Link>.
        </p>
      )}
    </div>
  );
}

function MoreActions({ activityId, leadingValue, owner }: { activityId: number; leadingValue: string; owner: boolean }) {
  const { token } = useAuth();
  const toast = useToast();
  const [merging, setMerging] = useState(false);
  const [intoId, setIntoId] = useState("");
  const [why, setWhy] = useState("");
  const follow = async () => {
    try {
      await api("/api/c83/follows", { method: "POST", token, body: { kind: "topic", target: leadingValue } });
      toast(`תקבלו התראה על פעולות חדשות בנושא "${leadingValue}"`);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const suggest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/c83/merge-suggestions", { method: "POST", token, body: { fromId: activityId, intoId: Number(intoId), reason: why } });
      toast("ההצעה נשלחה למנהל. תודה!");
      setMerging(false);
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  return (
    <div className="q80-row q80-wrap c83-more">
      {leadingValue && !owner && (
        <button type="button" className="btn ghost" onClick={follow}>
          מעקב אחרי &quot;{leadingValue}&quot;
        </button>
      )}
      <button type="button" className="btn ghost" aria-expanded={merging} onClick={() => setMerging(!merging)}>
        זו כפולה של פעולה אחרת?
      </button>
      {merging && (
        <form className="t82-form c83-merge" onSubmit={suggest}>
          <label htmlFor={`c83-into-${activityId}`}>מספר הפעולה שנשארת (מהכתובת שלה)</label>
          <input id={`c83-into-${activityId}`} inputMode="numeric" value={intoId} onChange={(e) => setIntoId(e.target.value.replace(/\D/g, ""))} required />
          <label htmlFor={`c83-why-${activityId}`}>למה אלה כפולות</label>
          <input id={`c83-why-${activityId}`} value={why} onChange={(e) => setWhy(e.target.value)} minLength={5} maxLength={300} required />
          <button type="submit" className="btn">
            שליחת הצעת איחוד
          </button>
        </form>
      )}
    </div>
  );
}
