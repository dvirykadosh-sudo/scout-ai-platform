"use client";

// שלב 82: ניהול משתמשים לשבט. חיפוש וסינון (תפקיד בשבט, שכבה, מושעים) עם עימוד, בחירה מרובה לפעולות קבוצתיות,
// תפקיד בשבט, השעיה זמנית, העברת בעלות, ייבוא CSV עם תצוגה מקדימה, סקירת הרשאות ויומן קריא.
// פעולה מסוכנת נפתחת בחלון אישור שבו מקלידים משפט שכולל את מספר המשתמשים.
import { useCallback, useEffect, useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Modal, Skeleton } from "../ui";
import { GRADES, ROLE_HE, fmt } from "./TribePage";

interface Row {
  id: number;
  username: string;
  displayName: string;
  role: "ADMIN" | "INSTRUCTOR";
  disabled: boolean;
  lastLoginAt: string | null;
  tribeRole: string;
  grades: string[];
  suspendedUntil: string | null;
  suspendReason: string;
  activities: number;
}
interface Confirm {
  title: string;
  phrase: string;
  run: (confirm: string) => Promise<void>;
}

/** חלון אישור כפול: הכפתור פעיל רק אחרי שמקלידים את המשפט בדיוק */
export function ConfirmDialog({ c, onClose }: { c: Confirm; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={c.title} onClose={onClose}>
      <p>
        זו פעולה שקשה לבטל. כדי לאשר, הקלידו: <b>{c.phrase}</b>
      </p>
      <label htmlFor="t82-confirm">משפט האישור</label>
      <input id="t82-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      <div className="q80-row q80-wrap" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn btn-danger"
          disabled={typed.trim().replace(/\s+/g, " ") !== c.phrase || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await c.run(typed);
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          אישור
        </button>
        <button type="button" className="btn ghost" onClick={onClose}>
          ביטול
        </button>
      </div>
    </Modal>
  );
}

export function UsersAdmin({ superAdmin }: { superAdmin: boolean }) {
  const { token } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [tribeRole, setTribeRole] = useState("");
  const [grade, setGrade] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Row[]; total: number; pageSize: number } | null>(null);
  const [sel, setSel] = useState<number[]>([]);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [edit, setEdit] = useState<Row | null>(null);
  const [passwords, setPasswords] = useState<{ username: string; tempPassword: string }[]>([]);
  const load = useCallback(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (q) p.set("q", q);
    if (tribeRole) p.set("tribeRole", tribeRole);
    if (grade) p.set("grade", grade);
    if (status) p.set("status", status);
    api<{ items: Row[]; total: number; pageSize: number }>(`/api/admin/users?${p}`, { token })
      .then(setData)
      .catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, q, tribeRole, grade, status, page, toast]);
  useEffect(load, [load]);
  const instructors = (data?.items ?? []).filter((u) => u.role === "INSTRUCTOR");
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const bulk = (action: "reset" | "suspend" | "unsuspend", extra: Record<string, string> = {}) => {
    const n = sel.length;
    const he = { reset: "איפוס", suspend: "השעיה", unsuspend: "החזרה" }[action];
    setConfirm({
      title: `${he} של ${n} חשבונות`,
      phrase: `${he} ${n}`,
      run: async (c) => {
        try {
          const r = await api<{ count: number; passwords?: { username: string; tempPassword: string }[] }>("/api/admin/users/bulk", { method: "POST", token, body: { ids: sel, action, confirm: c, ...extra } });
          toast(`בוצע עבור ${r.count} חשבונות`);
          if (r.passwords) setPasswords(r.passwords);
          setSel([]);
          load();
        } catch (e) {
          toast(errorMessage(e), { kind: "error" });
        }
      },
    });
  };
  const exportSel = async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/users/bulk`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ ids: sel, action: "export" }) });
      if (!res.ok) throw new Error("הייצוא נכשל");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "users.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const [bulkUntil, setBulkUntil] = useState("");
  const [bulkReason, setBulkReason] = useState("");

  return (
    <div className="t82-stack">
      <section className="card" aria-labelledby="t82-users-h">
        <h2 id="t82-users-h">משתמשים</h2>
        <div className="t82-filters">
          <div>
            <label htmlFor="u-q">חיפוש</label>
            <input id="u-q" value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} placeholder="שם, שם משתמש או מייל" />
          </div>
          <div>
            <label htmlFor="u-role">תפקיד בשבט</label>
            <select id="u-role" value={tribeRole} onChange={(e) => (setTribeRole(e.target.value), setPage(1))}>
              <option value="">הכול</option>
              <option value="guide">מדריך</option>
              <option value="grade_lead">רכז שכבה</option>
              <option value="tribe_lead">רכז שבט</option>
            </select>
          </div>
          <div>
            <label htmlFor="u-grade">שכבה</label>
            <select id="u-grade" value={grade} onChange={(e) => (setGrade(e.target.value), setPage(1))}>
              <option value="">הכול</option>
              {GRADES.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="u-status">מצב</label>
            <select id="u-status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
              <option value="">הכול</option>
              <option value="active">פעילים</option>
              <option value="suspended">מושעים</option>
              <option value="disabled">מושבתים</option>
            </select>
          </div>
        </div>
        {!data ? (
          <Skeleton lines={4} />
        ) : (
          <>
            <p className="i81-note" aria-live="polite">
              {data.total} משתמשים · נבחרו {sel.length}
            </p>
            {sel.length > 0 && (
              <div className="t82-bulk" role="group" aria-label="פעולות על הנבחרים">
                <button type="button" className="btn ghost" onClick={() => bulk("reset")}>
                  איפוס סיסמה
                </button>
                <button type="button" className="btn ghost" onClick={() => bulk("unsuspend")}>
                  ביטול השעיה
                </button>
                <button type="button" className="btn ghost" onClick={exportSel}>
                  ייצוא CSV
                </button>
                <span className="t82-inline">
                  <label htmlFor="b-until">השעיה עד</label>
                  <input id="b-until" type="date" value={bulkUntil} onChange={(e) => setBulkUntil(e.target.value)} />
                  <label htmlFor="b-reason">סיבה</label>
                  <input id="b-reason" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} maxLength={200} />
                  <button type="button" className="btn ghost" disabled={!bulkUntil || bulkReason.trim().length < 3} onClick={() => bulk("suspend", { until: bulkUntil, reason: bulkReason })}>
                    השעיה
                  </button>
                </span>
              </div>
            )}
            <ul className="t82-list">
              {data.items.map((u) => (
                <li key={u.id} className="card t82-user">
                  <div className="q80-row q80-wrap">
                    {u.role === "INSTRUCTOR" && <input type="checkbox" aria-label={`בחירת ${u.displayName}`} checked={sel.includes(u.id)} onChange={() => toggle(u.id)} />}
                    <b>{u.displayName}</b>
                    <span className="i81-note">@{u.username}</span>
                    <span className="t82-pill">{u.role === "ADMIN" ? "אדמין" : ROLE_HE[u.tribeRole]}</span>
                    {u.grades.length > 0 && <span className="t82-pill">{u.grades.join(" ")}</span>}
                    {u.suspendedUntil && Date.parse(u.suspendedUntil) > Date.now() ? (
                      <span className="t82-pill t82-warn">
                        מושעה עד {fmt(u.suspendedUntil)} · {u.suspendReason}
                      </span>
                    ) : u.disabled ? (
                      <span className="t82-pill t82-warn">מושבת</span>
                    ) : null}
                  </div>
                  <p className="i81-note">
                    כניסה אחרונה: {fmt(u.lastLoginAt)} · {u.activities} פעולות במאגר
                  </p>
                  {u.role === "INSTRUCTOR" && (
                    <button type="button" className="i81-linkbtn" onClick={() => setEdit(u)}>
                      ניהול: תפקיד, השעיה והעברת בעלות
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {instructors.length > 0 && (
              <button type="button" className="i81-linkbtn" onClick={() => setSel(sel.length ? [] : instructors.map((u) => u.id))}>
                {sel.length ? "ניקוי הבחירה" : "בחירת כל המדריכים בעמוד"}
              </button>
            )}
            <div className="q80-row q80-wrap">
              <button type="button" className="btn ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                הקודם
              </button>
              <span>
                עמוד {page} מתוך {Math.max(1, Math.ceil(data.total / data.pageSize))}
              </span>
              <button type="button" className="btn ghost" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
                הבא
              </button>
            </div>
          </>
        )}
        {passwords.length > 0 && (
          <div className="t82-secret" role="status">
            <p>סיסמאות זמניות (מוצגות פעם אחת, בכניסה יתבקשו להחליף):</p>
            <ul>
              {passwords.map((p) => (
                <li key={p.username}>
                  {p.username}: <code>{p.tempPassword}</code>
                </li>
              ))}
            </ul>
            <button type="button" className="btn ghost" onClick={() => setPasswords([])}>
              הסתרה
            </button>
          </div>
        )}
      </section>
      <ImportUsers onDone={load} />
      <Review />
      <AuditReadable />
      {edit && <EditUser u={edit} superAdmin={superAdmin} onClose={() => setEdit(null)} onDone={load} ask={setConfirm} />}
      {confirm && <ConfirmDialog c={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}

function EditUser({ u, onClose, onDone, ask }: { u: Row; superAdmin: boolean; onClose: () => void; onDone: () => void; ask: (c: Confirm) => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [role, setRole] = useState(u.tribeRole);
  const [grades, setGrades] = useState<string[]>(u.grades);
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [cands, setCands] = useState<Row[]>([]);
  const [owned, setOwned] = useState<{ activities: number; docs: number } | null>(null);
  useEffect(() => {
    api<{ activities: number; docs: number }>(`/api/admin/users/${u.id}/owned`, { token }).then(setOwned).catch(() => {});
    api<{ items: Row[] }>("/api/admin/users?role=INSTRUCTOR&status=active&pageSize=100", { token })
      .then((d) => setCands(d.items.filter((x) => x.id !== u.id)))
      .catch(() => {});
  }, [token, u.id]);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      onDone();
      onClose();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  const suspended = !!u.suspendedUntil && Date.parse(u.suspendedUntil) > Date.now();
  const n = (owned?.activities ?? 0) + (owned?.docs ?? 0);
  return (
    <Modal open title={`ניהול: ${u.displayName}`} onClose={onClose}>
      <section className="t82-stack">
        <h3>תפקיד בשבט</h3>
        <label htmlFor="e-role">תפקיד</label>
        <select id="e-role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="guide">מדריך</option>
          <option value="grade_lead">רכז שכבה</option>
          <option value="tribe_lead">רכז שבט</option>
        </select>
        {role === "grade_lead" && (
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
        <button type="button" className="btn" onClick={() => run(() => api(`/api/admin/users/${u.id}/tribe-role`, { method: "POST", token, body: { tribeRole: role, grades } }), "התפקיד עודכן. נשלחה התראה לאדמינים")}>
          שמירת תפקיד
        </button>
        <h3>השעיה זמנית</h3>
        {suspended ? (
          <>
            <p>
              מושעה עד {fmt(u.suspendedUntil)}. סיבה: {u.suspendReason}
            </p>
            <button type="button" className="btn ghost" onClick={() => run(() => api(`/api/admin/users/${u.id}/unsuspend`, { method: "POST", token, body: {} }), "ההשעיה בוטלה")}>
              ביטול ההשעיה
            </button>
          </>
        ) : (
          <>
            <label htmlFor="e-until">עד תאריך (החשבון יחזור לפעול אוטומטית)</label>
            <input id="e-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            <label htmlFor="e-reason">סיבה (תוצג למדריך כשינסה להיכנס)</label>
            <input id="e-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            <button type="button" className="btn ghost" disabled={!until || reason.trim().length < 3} onClick={() => run(() => api(`/api/admin/users/${u.id}/suspend`, { method: "POST", token, body: { until, reason } }), "החשבון הושעה והחיבורים נותקו")}>
              השעיה
            </button>
          </>
        )}
        <h3>העברת בעלות</h3>
        <p>
          {owned ? `${owned.activities} פעולות ו-${owned.docs} מסמכים` : "טוען..."} יעברו למדריך אחר. שימושי כשמדריך עוזב.
        </p>
        <label htmlFor="e-to">למי להעביר</label>
        <select id="e-to" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">בחרו מדריך</option>
          {cands.map((c) => (
            <option key={c.id} value={c.id}>
              {c.displayName}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn ghost"
          disabled={!to || !owned || n === 0}
          onClick={() =>
            ask({
              title: "העברת בעלות",
              phrase: `העברה ${n}`,
              run: (confirm) => run(() => api(`/api/admin/users/${u.id}/transfer`, { method: "POST", token, body: { toUserId: Number(to), confirm } }), "הבעלות הועברה"),
            })
          }
        >
          העברה
        </button>
      </section>
    </Modal>
  );
}

function ImportUsers({ onDone }: { onDone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [prev, setPrev] = useState<{ rows: { line: number; displayName: string; username: string; email: string | null; tribeRole: string; grades: string[]; errors: string[]; warnings: string[] }[]; ok: number; bad: number; phrase: string } | null>(null);
  const [created, setCreated] = useState<{ username: string; tempPassword: string }[]>([]);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const preview = async () => {
    try {
      setPrev(await api("/api/admin/users/import", { method: "POST", token, body: { csv, mode: "preview" } }));
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  return (
    <section className="card" aria-labelledby="t82-imp-h">
      <h2 id="t82-imp-h">ייבוא משתמשים מ-CSV</h2>
      <p className="i81-note">עמודות: שם, שם משתמש, מייל, תפקיד (מדריך, רכז שכבה, רכז שבט), שכבות (מופרדות ב-|). קודם בודקים, ורק שורות תקינות נוצרות.</p>
      <label htmlFor="imp-csv">תוכן הקובץ</label>
      <textarea id="imp-csv" className="q80-textarea" rows={5} value={csv} onChange={(e) => (setCsv(e.target.value), setPrev(null))} placeholder={"שם,מייל,תפקיד,שכבות\nנועה לוי,noa@example.com,רכזת שכבה,ז'|ח'"} />
      <label htmlFor="imp-file">או בחירת קובץ</label>
      <input id="imp-file" type="file" accept=".csv,text/csv" onChange={async (e) => {
        const f = e.target.files?.[0];
        if (f) {
          setCsv(await f.text());
          setPrev(null);
        }
      }} />
      <button type="button" className="btn" disabled={!csv.trim()} onClick={preview}>
        בדיקה ותצוגה מקדימה
      </button>
      {prev && (
        <>
          <p aria-live="polite">
            {prev.ok} שורות תקינות, {prev.bad} עם שגיאות.
          </p>
          <div className="q80-scroll" tabIndex={0} role="region" aria-label="תצוגה מקדימה של הייבוא">
            <table className="i81-table">
              <caption className="sr-only">תצוגה מקדימה</caption>
              <thead>
                <tr>
                  <th scope="col">שורה</th>
                  <th scope="col">שם</th>
                  <th scope="col">שם משתמש</th>
                  <th scope="col">תפקיד</th>
                  <th scope="col">הערות</th>
                </tr>
              </thead>
              <tbody>
                {prev.rows.map((r) => (
                  <tr key={r.line} className={r.errors.length ? "t82-bad" : ""}>
                    <th scope="row">{r.line}</th>
                    <td>{r.displayName}</td>
                    <td>{r.username}</td>
                    <td>
                      {ROLE_HE[r.tribeRole]}
                      {r.grades.length ? ` (${r.grades.join(" ")})` : ""}
                    </td>
                    <td>{[...r.errors.map((e) => `שגיאה: ${e}`), ...r.warnings].join("; ") || "תקין"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="btn"
            disabled={!prev.ok}
            onClick={() =>
              setConfirm({
                title: `ייבוא ${prev.ok} משתמשים`,
                phrase: prev.phrase,
                run: async (c) => {
                  try {
                    const r = await api<{ created: { username: string; tempPassword: string }[] }>("/api/admin/users/import", { method: "POST", token, body: { csv, mode: "apply", confirm: c } });
                    setCreated(r.created);
                    setPrev(null);
                    setCsv("");
                    toast(`נוצרו ${r.created.length} משתמשים`);
                    onDone();
                  } catch (e) {
                    toast(errorMessage(e), { kind: "error" });
                  }
                },
              })
            }
          >
            ייבוא השורות התקינות
          </button>
        </>
      )}
      {created.length > 0 && (
        <div className="t82-secret" role="status">
          <p>סיסמאות זמניות (מוצגות פעם אחת):</p>
          <ul>
            {created.map((c) => (
              <li key={c.username}>
                {c.username}: <code>{c.tempPassword}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {confirm && <ConfirmDialog c={confirm} onClose={() => setConfirm(null)} />}
    </section>
  );
}

function Review() {
  const { token } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<{ items: { id: number; name: string; role: string; staffRole: string | null; tribeRole: string; grades: string[]; lastLoginAt: string | null; reviewedAt: string | null; due: boolean }[]; dueCount: number } | null>(null);
  const load = useCallback(() => {
    api<typeof data>("/api/admin/users/review", { token }).then(setData).catch(() => {});
  }, [token]);
  useEffect(load, [load]);
  const mark = async (id: number) => {
    try {
      await api(`/api/admin/users/${id}/reviewed`, { method: "POST", token, body: {} });
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!data) return null;
  return (
    <section className="card" aria-labelledby="t82-rev-h">
      <h2 id="t82-rev-h">סקירת הרשאות</h2>
      <p>
        כל מי שיש לו הרשאה מוגברת. כדאי לעבור על הרשימה פעם ברבעון. {data.dueCount ? `${data.dueCount} ממתינים לבדיקה.` : "הכול נבדק ב-90 הימים האחרונים."}
      </p>
      <ul className="t82-list">
        {data.items.map((r) => (
          <li key={r.id} className="q80-row q80-wrap">
            <b>{r.name}</b>
            <span className="t82-pill">{r.role === "ADMIN" ? `אדמין (${r.staffRole})` : ROLE_HE[r.tribeRole]}</span>
            {r.grades.length > 0 && <span className="t82-pill">{r.grades.join(" ")}</span>}
            <span className="i81-note">נבדק: {fmt(r.reviewedAt)}</span>
            {r.due && (
              <button type="button" className="btn ghost" onClick={() => mark(r.id)}>
                סימון שנבדק
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AuditReadable() {
  const { token } = useAuth();
  const [labels, setLabels] = useState<{ action: string; label: string }[]>([]);
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [items, setItems] = useState<{ id: number; at: string; actor: string; action: string }[]>([]);
  useEffect(() => {
    api<{ used: { action: string; label: string }[] }>("/api/admin/audit/labels", { token }).then((d) => setLabels(d.used)).catch(() => {});
  }, [token]);
  useEffect(() => {
    const p = new URLSearchParams({ limit: "30" });
    if (actor) p.set("actor", actor);
    if (action) p.set("action", action);
    api<{ items: { id: number; at: string; actor: string; action: string }[] }>(`/api/admin/audit?${p}`, { token })
      .then((d) => setItems(d.items))
      .catch(() => {});
  }, [token, actor, action]);
  const lab = (a: string) => labels.find((l) => l.action === a)?.label ?? a;
  return (
    <section className="card" aria-labelledby="t82-aud-h">
      <h2 id="t82-aud-h">יומן פעולות</h2>
      <div className="t82-filters">
        <div>
          <label htmlFor="a-actor">משתמש</label>
          <input id="a-actor" value={actor} onChange={(e) => setActor(e.target.value)} />
        </div>
        <div>
          <label htmlFor="a-action">פעולה</label>
          <select id="a-action" value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">הכול</option>
            {labels.map((l) => (
              <option key={l.action} value={l.action}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <ul className="t82-list">
        {items.map((i) => (
          <li key={i.id}>
            {new Date(i.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })} · <b>{i.actor}</b> · {lab(i.action)}
          </li>
        ))}
      </ul>
      <p className="i81-note">ייצוא מלא ובדיקת שלמות היומן: בעמוד הניהול, בלשונית האבטחה.</p>
    </section>
  );
}
