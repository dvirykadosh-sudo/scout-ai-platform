"use client";

// שלב 82: "ניהול שבט". לשוניות לפי מה שהמשתמש רשאי: מה אני יכול לעשות, טבלת הרשאות, אישור פעולות (רכזים), בקשות, דוח מדריכים,
// משתמשים והגדרות (אדמין). לשונית שאין לכם הרשאה אליה לא מוצגת, והשרת בודק כל פעולה בכל מקרה.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";
import { UsersAdmin } from "./UsersAdmin";
import { TribeSettings } from "./TribeSettings";

export interface Cap {
  key: string;
  label: string;
  allowed: boolean;
  why: string;
}
export interface MeInfo {
  tribeRole: string;
  tribeLabel: string;
  grades: string[];
  staff: string | null;
  items: Cap[];
  quotas: { ai: { limit: number; used: number }; create: { limit: number; used: number } };
  requests: { id: number; kind: string; tribeRole: string | null; grades: string[]; reason: string; status: string; note: string | null; createdAt: string }[];
}
export const ROLE_HE: Record<string, string> = { guide: "מדריך", grade_lead: "רכז שכבה", tribe_lead: "רכז שבט" };
export const GRADES = ["ג'", "ד'", "ה'", "ו'", "ז'", "ח'", "ט'", "י'", "יא'", "יב'"];
const KIND_HE: Record<string, string> = { role: "תפקיד", grades: "שכבות", quota: "מכסה" };
const STATUS_HE: Record<string, string> = { open: "ממתינה", approved: "אושרה", rejected: "נדחתה", cancelled: "בוטלה" };
export const fmt = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem" }) : "—");

type TabId = "me" | "perm" | "approve" | "requests" | "report" | "users" | "settings";
const ALL: { id: TabId; label: string; cap?: string }[] = [
  { id: "me", label: "מה אני יכול לעשות" },
  { id: "perm", label: "טבלת הרשאות" },
  { id: "approve", label: "אישור פעולות", cap: "grade_view" },
  { id: "requests", label: "בקשות", cap: "requests|grade_view" },
  { id: "report", label: "דוח מדריכים", cap: "guides_report" },
  { id: "users", label: "משתמשים", cap: "users" },
  { id: "settings", label: "הגדרות שבט", cap: "settings" },
];

export function TribePage() {
  const { token, ready } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const [me, setMe] = useState<MeInfo | null>(null);
  const [err, setErr] = useState("");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const loadMe = useCallback(() => {
    if (!token) return;
    api<MeInfo>("/api/t82/me", { token })
      .then(setMe)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  useEffect(loadMe, [loadMe]);
  const allowed = (cap?: string) => !cap || cap.split("|").some((c) => me?.items.find((i) => i.key === c)?.allowed);
  const tabs = ALL.filter((t) => allowed(t.cap));
  const raw = sp.get("tab");
  const tab: TabId = tabs.some((t) => t.id === raw) ? (raw as TabId) : "me";
  const go = (t: TabId) => router.replace(`/tribe?tab=${t}`, { scroll: false });
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    let next = -1;
    if (e.key === "ArrowLeft") next = i === last ? 0 : i + 1;
    else if (e.key === "ArrowRight") next = i === 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next >= 0) {
      e.preventDefault();
      go(tabs[next].id);
      refs.current[tabs[next].id]?.focus();
    }
  };
  if (!ready) return <Skeleton lines={4} />;
  if (!token)
    return (
      <>
        <h1 className="sr-only">ניהול שבט</h1>
        <p className="card">
          צריך להתחבר. <Link href="/login?next=/tribe">כניסה</Link>
        </p>
      </>
    );
  return (
    <>
      <h1>ניהול שבט</h1>
      <p className="lead">{me ? `התפקיד שלך: ${me.tribeLabel}${me.grades.length && me.tribeRole === "grade_lead" ? `, שכבות ${me.grades.join(", ")}` : ""}.` : "טוען..."}</p>
      {err && <p role="alert">{err}</p>}
      <div className="q80-tabs" role="tablist" aria-label="חלקי ניהול השבט">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            id={`t82-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="t82-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className="q80-tab"
            onClick={() => go(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="t82-panel" role="tabpanel" aria-labelledby={`t82-tab-${tab}`} className="t82-panel">
        {!me ? (
          <Skeleton lines={4} />
        ) : (
          <>
            {tab === "me" && <MyPermissions me={me} reload={loadMe} />}
            {tab === "perm" && <Matrix />}
            {tab === "approve" && <ApproveQueue />}
            {tab === "requests" && <RequestsQueue />}
            {tab === "report" && <GuidesReport />}
            {tab === "users" && <UsersAdmin superAdmin={me.staff === "SUPER"} />}
            {tab === "settings" && <TribeSettings />}
          </>
        )}
      </div>
    </>
  );
}

function MyPermissions({ me, reload }: { me: MeInfo; reload: () => void }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState<"role" | "grades" | "quota">("role");
  const [role, setRole] = useState<"grade_lead" | "tribe_lead">("grade_lead");
  const [grades, setGrades] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/t82/requests", { method: "POST", token, body: { kind, ...(kind === "role" ? { tribeRole: role } : {}), ...(kind === "grades" || (kind === "role" && role === "grade_lead") ? { grades } : {}), reason } });
      setReason("");
      toast("הבקשה נשלחה לרכז");
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const cancel = async (id: number) => {
    try {
      await api(`/api/t82/requests/${id}`, { method: "DELETE", token });
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const q = (k: "ai" | "create", label: string) => {
    const v = me.quotas[k];
    return (
      <li>
        {label}: {v.limit === 0 ? "בלי הגבלה" : `${v.used} מתוך ${v.limit} היום`}
      </li>
    );
  };
  return (
    <div className="t82-stack">
      <section className="card" aria-labelledby="t82-can-h">
        <h2 id="t82-can-h">מה אני יכול לעשות</h2>
        <ul className="t82-caps">
          {me.items.map((i) => (
            <li key={i.key} className={i.allowed ? "t82-yes" : "t82-no"}>
              <span className="t82-mark" aria-hidden="true">
                {i.allowed ? "✓" : "✗"}
              </span>
              <span>
                <span className="sr-only">{i.allowed ? "מותר: " : "לא מותר: "}</span>
                {i.label}
                {i.why && <small> · {i.why}</small>}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-labelledby="t82-q-h">
        <h2 id="t82-q-h">המכסות שלי</h2>
        <ul>
          {q("ai", "בקשות AI")}
          {q("create", "פעולות חדשות")}
        </ul>
        <p className="i81-note">המכסה מתאפסת כל יום בחצות. כשמכסת ה-AI נגמרת, האתר ממשיך לעבוד עם המחולל המקומי.</p>
      </section>
      {user?.role !== "ADMIN" && (
        <section className="card" aria-labelledby="t82-req-h">
          <h2 id="t82-req-h">בקשת הרשאה</h2>
          <form className="t82-form" onSubmit={send}>
            <label htmlFor="r-kind">מה מבקשים</label>
            <select id="r-kind" value={kind} onChange={(e) => setKind(e.target.value as "role")}>
              <option value="role">תפקיד</option>
              <option value="grades">שכבות נוספות</option>
              <option value="quota">הגדלת מכסה</option>
            </select>
            {kind === "role" && (
              <>
                <label htmlFor="r-role">תפקיד</label>
                <select id="r-role" value={role} onChange={(e) => setRole(e.target.value as "grade_lead")}>
                  <option value="grade_lead">רכז שכבה</option>
                  <option value="tribe_lead">רכז שבט</option>
                </select>
              </>
            )}
            {(kind === "grades" || (kind === "role" && role === "grade_lead")) && (
              <fieldset className="t82-grades">
                <legend>שכבות</legend>
                {GRADES.map((g) => (
                  <label key={g} className="t82-check">
                    <input type="checkbox" checked={grades.includes(g)} onChange={(e) => setGrades(e.target.checked ? [...grades, g] : grades.filter((x) => x !== g))} />
                    {g}
                  </label>
                ))}
              </fieldset>
            )}
            <label htmlFor="r-reason">למה צריך</label>
            <textarea id="r-reason" className="q80-textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={400} required />
            <button type="submit" className="btn">
              שליחת הבקשה
            </button>
          </form>
          {me.requests.length > 0 && (
            <>
              <h3>הבקשות שלי</h3>
              <ul>
                {me.requests.map((r) => (
                  <li key={r.id}>
                    {KIND_HE[r.kind]}
                    {r.tribeRole ? `: ${ROLE_HE[r.tribeRole]}` : ""}
                    {r.grades.length ? ` (${r.grades.join(", ")})` : ""} · {STATUS_HE[r.status]}
                    {r.note ? ` · ${r.note}` : ""}{" "}
                    {r.status === "open" && (
                      <button type="button" className="i81-linkbtn" onClick={() => cancel(r.id)}>
                        ביטול
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function Matrix() {
  const { token } = useAuth();
  const [m, setM] = useState<{ columns: { key: string; label: string }[]; rows: { key: string; label: string; allowed: boolean[] }[]; tribeRoles: { key: string; label: string; desc: string }[] } | null>(null);
  useEffect(() => {
    api<typeof m>("/api/t82/permissions", { token }).then(setM).catch(() => {});
  }, [token]);
  if (!m) return <Skeleton lines={4} />;
  return (
    <div className="t82-stack">
      <div className="q80-scroll card" tabIndex={0} role="region" aria-label="טבלת הרשאות">
        <table className="i81-table">
          <caption className="sr-only">מי רשאי לעשות מה</caption>
          <thead>
            <tr>
              <th scope="col">יכולת</th>
              {m.columns.map((c) => (
                <th key={c.key} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                {r.allowed.map((a, i) => (
                  <td key={i}>{a ? <span aria-label="מותר">✓</span> : <span aria-label="לא מותר">—</span>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="card">
        {m.tribeRoles.map((r) => (
          <li key={r.key}>
            <b>{r.label}:</b> {r.desc}
          </li>
        ))}
        <li>
          <b>אדמין:</b> כל יכולות רכז השבט, ומעליהן מה שתפקיד הצוות שלו מתיר (ראשי, תוכן, משתמשים או צופה).
        </li>
      </ul>
    </div>
  );
}

function ApproveQueue() {
  const { token } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<{ grades: string[]; items: { id: number; title: string; ageGroup: string; grade: string | null; status: string; owner: string; createdAt: string; leadingValue: string; durationMin: number }[] } | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(() => {
    api<typeof data>(`/api/t82/lead/activities?status=${all ? "all" : "pending"}`, { token }).then(setData).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, all, toast]);
  useEffect(load, [load]);
  // דחייה נפתחת בשורה עצמה, עם סיבה אופציונלית שנשלחת למדריך (בלי חלון קופץ של הדפדפן)
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const decide = async (id: number, approve: boolean) => {
    try {
      await api(`/api/t82/lead/activities/${id}/decision`, { method: "POST", token, body: { approve, ...(!approve && note.trim() ? { note: note.trim() } : {}) } });
      toast(approve ? "הפעולה אושרה ופורסמה" : "הפעולה נדחתה");
      setRejecting(null);
      setNote("");
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!data) return <Skeleton lines={3} inline />;
  return (
    <div className="t82-stack">
      <p>השכבות שלך: {data.grades.join(", ") || "אין"}</p>
      <label className="t82-check">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        להציג גם פעולות שכבר פורסמו
      </label>
      {data.items.length === 0 ? (
        <p className="i81-empty">אין פעולות שממתינות לאישור בשכבות שלך.</p>
      ) : (
        <ul className="t82-list">
          {data.items.map((a) => (
            <li key={a.id} className="card">
              <div className="q80-row q80-between q80-wrap">
                <Link href={`/library/${a.id}`}>
                  <b>{a.title}</b>
                </Link>
                <span className="i81-note">{a.status === "PENDING" ? "ממתינה" : "פורסמה"}</span>
              </div>
              <p className="i81-note">
                {a.ageGroup} · {a.durationMin} דק׳ · {a.leadingValue} · מאת {a.owner} · {fmt(a.createdAt)}
              </p>
              {a.status === "PENDING" && (
                <div className="q80-row q80-wrap">
                  <button type="button" className="btn" onClick={() => decide(a.id, true)}>
                    אישור ופרסום
                  </button>
                  {rejecting === a.id ? (
                    <span className="t82-inline">
                      <label htmlFor={`rej-${a.id}`}>סיבה (לא חובה, תישלח למדריך)</label>
                      <input id={`rej-${a.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                      <button type="button" className="btn ghost" onClick={() => decide(a.id, false)}>
                        שליחת הדחייה
                      </button>
                      <button type="button" className="i81-linkbtn" onClick={() => (setRejecting(null), setNote(""))}>
                        ביטול
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="btn ghost" onClick={() => (setRejecting(a.id), setNote(""))}>
                      דחייה
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestsQueue() {
  const { token } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<{ canDecide: boolean; items: { id: number; user: { name: string; tribeRole: string; grades: string[] }; kind: string; tribeRole: string | null; grades: string[]; reason: string; createdAt: string }[] } | null>(null);
  const load = useCallback(() => {
    api<typeof data>("/api/t82/lead/requests", { token }).then(setData).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, toast]);
  useEffect(load, [load]);
  const decide = async (id: number, approve: boolean) => {
    try {
      await api(`/api/t82/lead/requests/${id}`, { method: "POST", token, body: { approve } });
      toast(approve ? "הבקשה אושרה" : "הבקשה נדחתה");
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!data) return <Skeleton lines={3} inline />;
  return (
    <div className="t82-stack">
      {!data.canDecide && <p className="i81-note">אפשר לראות בקשות שנוגעות לשכבות שלך. מאשר רכז השבט או אדמין.</p>}
      {data.items.length === 0 ? (
        <p className="i81-empty">אין בקשות פתוחות.</p>
      ) : (
        <ul className="t82-list">
          {data.items.map((r) => (
            <li key={r.id} className="card">
              <p>
                <b>{r.user.name}</b> ({ROLE_HE[r.user.tribeRole] ?? r.user.tribeRole}) מבקש {KIND_HE[r.kind]}
                {r.tribeRole ? `: ${ROLE_HE[r.tribeRole]}` : ""}
                {r.grades.length ? `, שכבות ${r.grades.join(", ")}` : ""}
              </p>
              <p className="i81-note">
                “{r.reason}” · {fmt(r.createdAt)}
              </p>
              {data.canDecide && (
                <div className="q80-row q80-wrap">
                  <button type="button" className="btn" onClick={() => decide(r.id, true)}>
                    אישור
                  </button>
                  <button type="button" className="btn ghost" onClick={() => decide(r.id, false)}>
                    דחייה
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GuidesReport() {
  const { token } = useAuth();
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<{ rows: { id: number; name: string; tribeRole: string; status: string; logins: number; activities: number; docs: number; scheduled: number; lastLoginAt: string | null }[]; totals: { guides: number; active: number } } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<typeof data>(`/api/t82/lead/report?from=${from}&to=${to}`, { token })
      .then((d) => {
        setData(d);
        setErr("");
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [token, from, to]);
  const ST: Record<string, string> = { active: "פעיל", suspended: "מושעה", disabled: "מושבת" };
  return (
    <div className="t82-stack">
      <div className="i81-range">
        <label htmlFor="rep-from">מתאריך</label>
        <input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <label htmlFor="rep-to">עד</label>
        <input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {err && <p role="alert">{err}</p>}
      {!data ? (
        <Skeleton lines={3} inline />
      ) : (
        <>
          <p>
            {data.totals.active} מתוך {data.totals.guides} מדריכים היו פעילים בתקופה. הדוח כולל מונים בלבד, בלי תוכן הפעולות.
          </p>
          <div className="q80-scroll" tabIndex={0} role="region" aria-label="דוח פעילות מדריכים">
            <table className="i81-table">
              <caption className="sr-only">דוח פעילות מדריכים</caption>
              <thead>
                <tr>
                  <th scope="col">מדריך</th>
                  <th scope="col">תפקיד</th>
                  <th scope="col">כניסות</th>
                  <th scope="col">פעולות חדשות</th>
                  <th scope="col">מסמכים</th>
                  <th scope="col">שיבוצים</th>
                  <th scope="col">כניסה אחרונה</th>
                  <th scope="col">מצב</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{r.name}</th>
                    <td>{ROLE_HE[r.tribeRole]}</td>
                    <td>{r.logins}</td>
                    <td>{r.activities}</td>
                    <td>{r.docs}</td>
                    <td>{r.scheduled}</td>
                    <td>{fmt(r.lastLoginAt)}</td>
                    <td>{ST[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
