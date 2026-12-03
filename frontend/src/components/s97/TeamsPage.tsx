"use client";

// שלב 97: עבודת צוות. רשימת צוותים, הצטרפות בקישור הזמנה, ובתוך צוות: פעולות ואישור, משימות, יומן, חברים.
// כל ההרשאות נבדקות בשרת. כאן מסתירים רק כפתורים שהתפקיד לא מאפשר.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";

type Role = "viewer" | "editor" | "manager";
const ROLE_HE: Record<Role, string> = { viewer: "צופה", editor: "עורך", manager: "מנהל" };
const STATUS_HE: Record<string, string> = { draft: "טיוטה", submitted: "ממתינה לאישור", approved: "אושרה", returned: "הוחזרה" };
type TeamRow = { id: number; name: string; kind: string; role: Role };
type Member = { id: number; name: string; username: string; role: Role };
type TeamFull = { id: number; name: string; myRole: Role; members: Member[] };
type Item = { id: number; title: string; status: string; reviewNote: string | null; sharedBy: number; sharedByName: string };
type Cm = { id: number; parentId: number | null; body: string; resolved: number; authorName: string };
type Task = { id: number; title: string; status: string; assigneeId: number | null; assigneeName: string | null; due: string | null };
type Sch = { id: number; title: string; date: string; userName: string | null };
type Mine = { id: number; title: string };
const can = (r: Role, min: Role) => ({ viewer: 1, editor: 2, manager: 3 })[r] >= { viewer: 1, editor: 2, manager: 3 }[min];

export function TeamsPage() {
  const { token, ready } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const sp = useSearchParams();
  const [teams, setTeams] = useState<TeamRow[] | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const tid = Number(sp.get("t")) || 0;
  const load = useCallback(() => {
    if (token) api<TeamRow[]>("/api/team97/teams", { token }).then(setTeams).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, toast]);
  useEffect(load, [load]);
  if (!ready) return <Skeleton lines={4} />;
  if (!token)
    return (
      <>
        <h1 className="sr-only">צוותים</h1>
        <p className="card">
          צריך להתחבר. <Link href="/login?next=/teams">כניסה</Link>
        </p>
      </>
    );
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, { kind: "success" });
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (tid && teams?.some((t) => t.id === tid)) return <TeamView id={tid} onBack={() => router.replace("/teams")} onChanged={load} />;
  return (
    <>
      <h1>צוותים</h1>
      <p className="lead">מרחב משותף למדריכים: ספרייה, אישור פעולות, משימות ויומן. מי שאינו חבר בצוות לא רואה אותו בכלל.</p>
      <section className="card" aria-labelledby="t97-mine">
        <h2 id="t97-mine" className="section-title">
          הצוותים שלי
        </h2>
        {!teams ? (
          <Skeleton lines={2} />
        ) : teams.length === 0 ? (
          <p className="hint">עדיין אין לכם צוות. פתחו צוות חדש או הצטרפו בקישור הזמנה.</p>
        ) : (
          <ul className="plain-list">
            {teams.map((t) => (
              <li key={t.id}>
                <Link href={`/teams?t=${t.id}`}>{t.name}</Link> · {ROLE_HE[t.role]}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="t97-new">
        <h2 id="t97-new" className="section-title">
          צוות חדש
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const r = await api<{ id: number }>("/api/team97/teams", { method: "POST", token, body: { name } });
              setName("");
              router.replace(`/teams?t=${r.id}`);
            }, "הצוות נפתח");
          }}
        >
          <label htmlFor="t97-name">שם הצוות</label>
          <input id="t97-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required minLength={2} />
          <button type="submit" className="btn">
            פתיחת צוות
          </button>
        </form>
      </section>
      <section className="card" aria-labelledby="t97-join">
        <h2 id="t97-join" className="section-title">
          הצטרפות בהזמנה
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const r = await api<{ teamId: number }>("/api/team97/join", { method: "POST", token, body: { token: code.trim() } });
              setCode("");
              router.replace(`/teams?t=${r.teamId}`);
            }, "הצטרפתם לצוות");
          }}
        >
          <label htmlFor="t97-code">קוד ההזמנה</label>
          <input id="t97-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" autoComplete="off" required minLength={10} />
          <button type="submit" className="btn">
            הצטרפות
          </button>
        </form>
      </section>
    </>
  );
}

type TabId = "acts" | "tasks" | "cal" | "members";
function TeamView({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: () => void }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [t, setT] = useState<TeamFull | null>(null);
  const [tab, setTab] = useState<TabId>("acts");
  const base = `/api/team97/teams/${id}`;
  const reload = useCallback(() => {
    api<TeamFull>(base, { token, cache: "no-store" }).then(setT).catch(() => onBack());
  }, [base, token, onBack]);
  useEffect(reload, [reload]);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, { kind: "success" });
      reload();
      return true;
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
      return false;
    }
  };
  if (!t) return <Skeleton lines={4} />;
  const tabs: { id: TabId; label: string }[] = [
    { id: "acts", label: "פעולות" },
    { id: "tasks", label: "משימות" },
    { id: "cal", label: "יומן" },
    { id: "members", label: "חברים" },
  ];
  return (
    <>
      <p>
        <button type="button" className="btn ghost" onClick={onBack}>
          ← כל הצוותים
        </button>
      </p>
      <h1>{t.name}</h1>
      <p className="lead">התפקיד שלכם: {ROLE_HE[t.myRole]}</p>
      <div className="q80-tabs" role="tablist" aria-label="חלקי הצוות">
        {tabs.map((x) => (
          <button key={x.id} id={`t97-tab-${x.id}`} type="button" role="tab" aria-selected={tab === x.id} aria-controls={`t97-p-${x.id}`} className={`q80-tab${tab === x.id ? " on" : ""}`} onClick={() => setTab(x.id)}>
            {x.label}
          </button>
        ))}
      </div>
      <div id={`t97-p-${tab}`} role="tabpanel" aria-labelledby={`t97-tab-${tab}`}>
        {tab === "acts" && <Acts base={base} team={t} me={user?.id ?? 0} run={run} />}
        {tab === "tasks" && <Tasks base={base} team={t} run={run} />}
        {tab === "cal" && <Cal base={base} team={t} run={run} />}
        {tab === "members" && <Members base={base} team={t} me={user?.id ?? 0} run={run} onLeft={() => { onChanged(); onBack(); }} />}
      </div>
    </>
  );
}
type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;

function Acts({ base, team, me, run }: { base: string; team: TeamFull; me: number; run: Run }) {
  const { token } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const [mine, setMine] = useState<Mine[]>([]);
  const [pick, setPick] = useState("");
  const [open, setOpen] = useState(0);
  const [cms, setCms] = useState<Cm[]>([]);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [lock, setLock] = useState("");
  const load = useCallback(() => {
    api<Item[]>(`${base}/activities`, { token, cache: "no-store" }).then(setItems).catch(() => {});
  }, [base, token]);
  useEffect(load, [load]);
  useEffect(() => {
    if (can(team.myRole, "editor")) api<Mine[]>("/api/me/activities", { token }).then((r) => setMine(Array.isArray(r) ? r : [])).catch(() => {});
  }, [team.myRole, token]);
  const loadCm = useCallback(
    (aid: number) => {
      api<Cm[]>(`${base}/activities/${aid}/comments`, { token, cache: "no-store" }).then(setCms).catch(() => setCms([]));
    },
    [base, token],
  );
  useEffect(() => {
    if (!open) return;
    loadCm(open);
    if (!can(team.myRole, "editor")) return;
    const tick = () => api<{ mine: boolean; holder: { name: string | null; username: string } | null }>(`${base}/activities/${open}/lock`, { method: "POST", token }).then((r) => setLock(r.mine ? "" : `${r.holder?.name || r.holder?.username} עורך עכשיו`)).catch(() => {});
    void tick();
    const iv = window.setInterval(tick, 60_000);
    return () => window.clearInterval(iv);
  }, [open, base, token, team.myRole, loadCm]);
  const after = (fn: () => Promise<unknown>, ok: string) => run(fn, ok).then(load);
  return (
    <section className="card" aria-labelledby="t97-a">
      <h2 id="t97-a" className="section-title">
        ספריית הצוות
      </h2>
      {can(team.myRole, "editor") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void after(() => api(`${base}/activities`, { method: "POST", token, body: { activityId: Number(pick) } }), "הפעולה שותפה לצוות").then(() => setPick(""));
          }}
        >
          <label htmlFor="t97-pick">שיתוף פעולה שלי לצוות</label>
          <select id="t97-pick" value={pick} onChange={(e) => setPick(e.target.value)} required>
            <option value="">בחרו פעולה</option>
            {mine.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          <button type="submit" className="btn">
            שיתוף
          </button>
        </form>
      )}
      {items.length === 0 ? (
        <p className="hint">עדיין אין פעולות בצוות.</p>
      ) : (
        <ul className="plain-list">
          {items.map((it) => (
            <li key={it.id}>
              <strong>{it.title}</strong> · {STATUS_HE[it.status]} · {it.sharedByName}
              {it.reviewNote && <span className="hint"> · הערת מנהל: {it.reviewNote}</span>}
              <div className="actions">
                <Link className="btn ghost" href={`/library/${it.id}`}>
                  פתיחה
                </Link>
                <button type="button" className="btn ghost" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? 0 : it.id)}>
                  הערות
                </button>
                {it.sharedBy === me && ["draft", "returned"].includes(it.status) && (
                  <button type="button" className="btn" onClick={() => after(() => api(`${base}/activities/${it.id}/submit`, { method: "POST", token }), "נשלחה לאישור")}>
                    שליחה לאישור
                  </button>
                )}
                {team.myRole === "manager" && it.status === "submitted" && (
                  <>
                    <button type="button" className="btn" onClick={() => after(() => api(`${base}/activities/${it.id}/review`, { method: "POST", token, body: { decision: "approve" } }), "אושרה")}>
                      אישור
                    </button>
                    <button type="button" className="btn ghost" onClick={() => note.trim() ? after(() => api(`${base}/activities/${it.id}/review`, { method: "POST", token, body: { decision: "return", note } }), "הוחזרה").then(() => setNote("")) : toast0()}>
                      החזרה עם הערה
                    </button>
                  </>
                )}
                {(it.sharedBy === me || team.myRole === "manager") && (
                  <button type="button" className="btn ghost" onClick={() => after(() => api(`${base}/activities/${it.id}`, { method: "DELETE", token }), "הוסרה מהצוות")}>
                    הסרה
                  </button>
                )}
              </div>
              {open === it.id && (
                <div>
                  {lock && (
                    <p role="status" className="hint">
                      {lock}
                    </p>
                  )}
                  {team.myRole === "manager" && it.status === "submitted" && (
                    <>
                      <label htmlFor={`t97-note-${it.id}`}>הערה להחזרה</label>
                      <input id={`t97-note-${it.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
                    </>
                  )}
                  <ul className="plain-list">
                    {cms.map((c) => (
                      <li key={c.id} style={{ marginInlineStart: c.parentId ? 16 : 0 }}>
                        <strong>{c.authorName}:</strong> {c.body} {c.resolved ? "(נפתר)" : ""}
                        {!c.parentId && can(team.myRole, "editor") && (
                          <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/comments/${c.id}/resolve`, { method: "PUT", token, body: { resolved: !c.resolved } })).then(() => loadCm(it.id))}>
                            {c.resolved ? "פתיחה מחדש" : "סימון כנפתר"}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {can(team.myRole, "editor") && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(() => api(`${base}/activities/${it.id}/comments`, { method: "POST", token, body: { text } })).then(() => {
                          setText("");
                          loadCm(it.id);
                        });
                      }}
                    >
                      <label htmlFor={`t97-cm-${it.id}`}>הערה חדשה (אפשר לאזכר עם @שם_משתמש)</label>
                      <input id={`t97-cm-${it.id}`} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} required />
                      <button type="submit" className="btn">
                        שליחה
                      </button>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {items.some((i) => i.status === "approved") && (
        <p>
          <a className="btn ghost" href={`${base}/export/word`} onClick={(e) => { e.preventDefault(); void downloadWord(`${base}/export/word`, token); }}>
            הורדת התוכנית המאושרת ל-Word
          </a>
        </p>
      )}
    </section>
  );
  function toast0() {
    void run(() => Promise.reject(new Error("בהחזרה צריך לכתוב הערה")));
  }
}

async function downloadWord(path: string, token: string | null) {
  const res = await fetch((process.env.NEXT_PUBLIC_API_URL ?? "") + path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
  if (!res.ok) return;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "team-plan.docx";
  a.click();
  URL.revokeObjectURL(url);
}

function Tasks({ base, team, run }: { base: string; team: TeamFull; run: Run }) {
  const { token } = useAuth();
  const [rows, setRows] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [who, setWho] = useState("");
  const [due, setDue] = useState("");
  const load = useCallback(() => {
    api<Task[]>(`${base}/tasks`, { token, cache: "no-store" }).then(setRows).catch(() => {});
  }, [base, token]);
  useEffect(load, [load]);
  const ed = can(team.myRole, "editor");
  return (
    <section className="card" aria-labelledby="t97-t">
      <h2 id="t97-t" className="section-title">
        משימות
      </h2>
      {ed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api(`${base}/tasks`, { method: "POST", token, body: { title, assigneeId: who ? Number(who) : null, due: due || null } }), "המשימה נוספה").then(() => {
              setTitle("");
              load();
            });
          }}
        >
          <label htmlFor="t97-tt">משימה</label>
          <input id="t97-tt" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          <label htmlFor="t97-tw">אחראי</label>
          <select id="t97-tw" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">ללא</option>
            {team.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <label htmlFor="t97-td">לתאריך</label>
          <input id="t97-td" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          <button type="submit" className="btn">
            הוספה
          </button>
        </form>
      )}
      {rows.length === 0 ? (
        <p className="hint">אין משימות.</p>
      ) : (
        <ul className="plain-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span style={r.status === "done" ? { textDecoration: "line-through" } : undefined}>{r.title}</span> · {r.assigneeName ?? "ללא אחראי"}
              {r.due ? ` · עד ${r.due}` : ""}
              {ed && (
                <div className="actions">
                  <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/tasks/${r.id}`, { method: "PUT", token, body: { status: r.status === "done" ? "todo" : "done" } })).then(load)}>
                    {r.status === "done" ? "פתיחה מחדש" : "סימון כבוצע"}
                  </button>
                  <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/tasks/${r.id}`, { method: "DELETE", token })).then(load)}>
                    מחיקה
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Cal({ base, team, run }: { base: string; team: TeamFull; run: Run }) {
  const { token } = useAuth();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [rows, setRows] = useState<Sch[]>([]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [who, setWho] = useState("");
  const load = useCallback(() => {
    api<Sch[]>(`${base}/schedule?month=${month}`, { token, cache: "no-store" }).then(setRows).catch(() => {});
  }, [base, token, month]);
  useEffect(load, [load]);
  const ed = can(team.myRole, "editor");
  return (
    <section className="card" aria-labelledby="t97-c">
      <h2 id="t97-c" className="section-title">
        יומן הצוות
      </h2>
      <label htmlFor="t97-cm">חודש</label>
      <input id="t97-cm" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      {ed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api(`${base}/schedule`, { method: "POST", token, body: { title, date, userId: who ? Number(who) : null } }), "השיבוץ נוסף").then(() => {
              setTitle("");
              load();
            });
          }}
        >
          <label htmlFor="t97-ct">מה קורה</label>
          <input id="t97-ct" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          <label htmlFor="t97-cd">תאריך</label>
          <input id="t97-cd" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          <label htmlFor="t97-cw">מדריך</label>
          <select id="t97-cw" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">ללא</option>
            {team.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn">
            שיבוץ
          </button>
        </form>
      )}
      {rows.length === 0 ? (
        <p className="hint">אין שיבוצים בחודש הזה.</p>
      ) : (
        <ul className="plain-list">
          {rows.map((r) => (
            <li key={r.id}>
              {r.date} · {r.title} · {r.userName ?? "ללא מדריך"}
              {ed && (
                <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/schedule/${r.id}`, { method: "DELETE", token })).then(load)}>
                  הסרה
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Members({ base, team, me, run, onLeft }: { base: string; team: TeamFull; me: number; run: Run; onLeft: () => void }) {
  const { token } = useAuth();
  const [role, setRole] = useState<Role>("editor");
  const [link, setLink] = useState("");
  const [to, setTo] = useState("");
  const mgr = team.myRole === "manager";
  const others = team.members.filter((m) => m.id !== me && m.role !== "viewer");
  return (
    <section className="card" aria-labelledby="t97-m">
      <h2 id="t97-m" className="section-title">
        חברי הצוות
      </h2>
      <ul className="plain-list">
        {team.members.map((m) => (
          <li key={m.id}>
            {m.name} ({m.username}) ·{" "}
            {mgr ? (
              <>
                <label className="visually-hidden" htmlFor={`t97-r-${m.id}`}>
                  תפקיד של {m.name}
                </label>
                <select id={`t97-r-${m.id}`} value={m.role} onChange={(e) => run(() => api(`${base}/members/${m.id}`, { method: "PUT", token, body: { role: e.target.value } }), "התפקיד עודכן")}>
                  {(Object.keys(ROLE_HE) as Role[]).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_HE[r]}
                    </option>
                  ))}
                </select>
                {m.id !== me && (
                  <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/members/${m.id}`, { method: "DELETE", token }), "החבר הוסר")}>
                    הסרה
                  </button>
                )}
              </>
            ) : (
              ROLE_HE[m.role]
            )}
          </li>
        ))}
      </ul>
      {mgr && (
        <>
          <h3>הזמנת חבר</h3>
          <label htmlFor="t97-ir">תפקיד</label>
          <select id="t97-ir" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(Object.keys(ROLE_HE) as Role[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_HE[r]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            onClick={() =>
              run(async () => {
                const r = await api<{ token: string }>(`${base}/invites`, { method: "POST", token, body: { role } });
                setLink(r.token);
              })
            }
          >
            יצירת קוד הזמנה
          </button>
          {link && (
            <p role="status">
              קוד חד-פעמי (תקף 72 שעות, מוצג פעם אחת): <code dir="ltr">{link}</code>
            </p>
          )}
        </>
      )}
      <h3>עזיבת הצוות</h3>
      <p className="hint">אפשר לקחת את הפעולות איתכם, או להעביר אותן (ואת המשימות והשיבוצים) לחבר אחר.</p>
      <label htmlFor="t97-to">להעביר אל</label>
      <select id="t97-to" value={to} onChange={(e) => setTo(e.target.value)}>
        <option value="">בחרו חבר</option>
        {others.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      <div className="actions">
        <button type="button" className="btn ghost" disabled={!to} onClick={() => run(() => api(`${base}/handoff`, { method: "POST", token, body: { toUserId: Number(to) } }), "המקל הועבר")}>
          העברת מקל בלי לעזוב
        </button>
        <button type="button" className="btn ghost" onClick={() => run(() => api(`${base}/leave`, { method: "POST", token, body: to ? { action: "transfer", toUserId: Number(to) } : { action: "take" } }), "עזבתם את הצוות").then((ok) => ok && onLeft())}>
          {to ? "עזיבה והעברה" : "עזיבה ולקיחת הפעולות"}
        </button>
      </div>
    </section>
  );
}
