"use client";

// שלב 77: דוח שימוש (הכי בשימוש, ומה לא נגעו בו), ייצוא וייבוא CSV עם תצוגה מקדימה, וניהול תפקידים בארון (למנהל ראשי).
import { useCallback, useEffect, useState } from "react";
import { API_URL, api, errorMessage } from "@/lib/api";
import { ROLE_HINT, ROLE_LABEL, csvFileName, type Role, type Scope } from "@/lib/cb77";
import { useToast } from "../Providers";
import { Field, Skeleton } from "../ui";
import type { Cupboard } from "./useCb";

interface UsageRow {
  id: number;
  name: string;
  scope: Scope;
  loans: number;
  loanedUnits: number;
  usedUnits: number;
  groupUses: number;
  lastUsedAt: string | null;
  uses: number;
  never: boolean;
}
interface Usage {
  days: number;
  since: string;
  top: UsageRow[];
  idle: UsageRow[];
  items: number;
  note: string;
}
interface ImportReply {
  applied: boolean;
  blocked?: boolean;
  counts: { create: number; update: number; skip: number };
  rows: { row: number; name: string; qty: number; action: "create" | "update" | "skip" }[];
  errors: { row: number; message: string }[];
  columns: string[];
}
interface RoleUser {
  id: number;
  name: string;
  username: string;
  role: Role;
  explicit: Role | null;
  locked: boolean;
}

const ACTION: Record<string, string> = { create: "חדש", update: "עדכון", skip: "מדלגים" };
const dayHe = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" }) : "—");

export function Reports({ cb, onOpen }: { cb: Cupboard; onOpen: (id: number) => void }) {
  const toast = useToast();
  const { token, me } = cb;
  const [days, setDays] = useState("90");
  const [usage, setUsage] = useState<Usage | null>(null);
  const [err, setErr] = useState("");
  // CSV
  const [scope, setScope] = useState<Scope>("mine");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [onExisting, setOnExisting] = useState<"skip" | "update">("skip");
  const [partial, setPartial] = useState(false);
  const [prev, setPrev] = useState<ImportReply | null>(null);
  const [busy, setBusy] = useState(false);
  // תפקידים
  const [users, setUsers] = useState<RoleUser[] | null>(null);

  useEffect(() => {
    if (me) setScope(me.can.editTribe ? "tribe" : "mine");
  }, [me]);

  const loadUsage = useCallback(async () => {
    if (!token) return;
    try {
      setUsage(await api<Usage>(`/api/cupboard/usage?days=${encodeURIComponent(days)}`, { token }));
      setErr("");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token, days]);
  useEffect(() => {
    void loadUsage();
  }, [loadUsage]);

  const loadRoles = useCallback(async () => {
    if (!token || !me?.can.manageRoles) return;
    try {
      setUsers((await api<{ users: RoleUser[] }>("/api/cupboard/roles", { token })).users);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token, me?.can.manageRoles]);
  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const exportCsv = async () => {
    if (!token) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch(`${API_URL}/api/cupboard/export.csv?scope=${scope}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error("הייצוא נכשל");
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = csvFileName(scope, me?.today ?? new Date().toISOString().slice(0, 10));
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "הייצוא נכשל");
    }
    setBusy(false);
  };

  const pickFile = async (f: File | undefined) => {
    setPrev(null);
    setCsv("");
    setFileName("");
    if (!f) return;
    if (f.size > 120_000) return setErr("הקובץ גדול מדי. אפשר לייבא עד כ-60,000 תווים בכל פעם (כמה מאות פריטים).");
    const text = await f.text();
    if (text.length > 60_000) return setErr("הקובץ ארוך מדי. פצלו אותו לשני קבצים.");
    setErr("");
    setCsv(text);
    setFileName(f.name);
  };

  const runImport = async (mode: "preview" | "apply") => {
    if (!token || !csv) return;
    setBusy(true);
    setErr("");
    try {
      const r = await api<ImportReply>("/api/cupboard/import", { method: "POST", token, body: { csv, scope, mode, onExisting, ...(partial ? { partial: true } : {}) } });
      setPrev(r);
      if (r.applied) {
        toast(`הייבוא הסתיים: ${r.counts.create} חדשים, ${r.counts.update} עודכנו`, { kind: "success" });
        setCsv("");
        setFileName("");
        await cb.reload();
      }
    } catch (e) {
      setErr(errorMessage(e));
    }
    setBusy(false);
  };

  const setRole = async (u: RoleUser, role: Role) => {
    try {
      await api(`/api/cupboard/roles/${u.id}`, { method: "PUT", token, body: { role } });
      toast("התפקיד עודכן", { kind: "success" });
      await loadRoles();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };

  const table = (rows: UsageRow[], idle: boolean) => (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={idle ? "פריטים שלא נגעו בהם" : "הפריטים הכי בשימוש"}>
      <table>
        <caption className="sr-only">{idle ? "פריטים שלא נגעו בהם" : "הפריטים הכי בשימוש"}</caption>
        <thead>
          <tr>
            <th scope="col">פריט</th>
            {!idle && <th scope="col">השאלות</th>}
            {!idle && <th scope="col">צריכה</th>}
            {!idle && <th scope="col">באירועי יומן</th>}
            <th scope="col">{idle ? "מצב" : "שימוש אחרון"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">
                <button type="button" className="link-btn" onClick={() => onOpen(r.id)}>
                  {r.name}
                </button>
              </th>
              {!idle && <td>{r.loans}</td>}
              {!idle && <td>{r.usedUnits}</td>}
              {!idle && <td>{r.groupUses}</td>}
              <td>{idle ? (r.never ? "אף פעם לא נעשה בו שימוש" : "לא בטווח הזה") : dayHe(r.lastUsedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="cb77-stack">
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      <section className="card glass" aria-labelledby="rp-use">
        <h2 id="rp-use" className="section-title">
          שימוש בציוד
        </h2>
        <div className="cb77-toolbar">
          <Field label="טווח" htmlFor="rp-days">
            <select id="rp-days" value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="30">30 ימים אחרונים</option>
              <option value="90">3 חודשים</option>
              <option value="180">חצי שנה</option>
              <option value="365">שנה</option>
            </select>
          </Field>
        </div>
        {!usage && !err && <Skeleton lines={3} label="טוען דוח שימוש" />}
        {usage && (
          <>
            <h3 className="section-title">הכי בשימוש</h3>
            {usage.top.length === 0 ? <p className="hint">עוד לא נרשם שימוש בטווח הזה. השאלות, צריכה ואירועי יומן עם קבוצת הציוד ייספרו כאן.</p> : table(usage.top, false)}
            <h3 className="section-title">לא נגעו בהם</h3>
            {usage.idle.length === 0 ? <p className="hint">כל הפריטים הוותיקים נמצאים בשימוש. כל הכבוד.</p> : table(usage.idle.slice(0, 30), true)}
            {usage.idle.length > 30 && <p className="hint">מוצגים 30 מתוך {usage.idle.length}.</p>}
            <p className="hint">{usage.note}</p>
          </>
        )}
      </section>

      <section className="card glass" aria-labelledby="rp-csv">
        <h2 id="rp-csv" className="section-title">
          ייצוא וייבוא קובץ CSV
        </h2>
        <p className="hint">אפשר לערוך את הארון באקסל ולייבא בחזרה. עמודות: שם, כמות, פגום, מינימום, יחידה, מחיר, מיקום, תוקף, קבוצה, מתכלה, הערה. רק &quot;שם&quot; חובה.</p>
        <div className="form-grid">
          <Field label="איזה ארון" htmlFor="rp-scope">
            <select id="rp-scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
              {me?.can.editTribe && <option value="tribe">ארון השבט</option>}
              <option value="mine">הארון האישי שלי</option>
            </select>
          </Field>
          <Field label="אם הפריט כבר קיים" htmlFor="rp-exist">
            <select id="rp-exist" value={onExisting} onChange={(e) => setOnExisting(e.target.value as "skip" | "update")}>
              <option value="skip">לדלג עליו</option>
              <option value="update">לעדכן לפי הקובץ</option>
            </select>
          </Field>
        </div>
        <div className="actions">
          <button type="button" className="btn" disabled={busy} onClick={() => void exportCsv()}>
            ייצוא הארון לקובץ
          </button>
        </div>
        <div className="field">
          <label htmlFor="rp-file">קובץ לייבוא (CSV)</label>
          <input id="rp-file" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => void pickFile(e.target.files?.[0])} />
        </div>
        {csv && (
          <div className="actions">
            <span className="hint">נבחר: {fileName}</span>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void runImport("preview")}>
              בדיקה לפני ייבוא
            </button>
          </div>
        )}
        {prev && (
          <div role="status" className="cb77-preview">
            <p>
              <strong>
                {prev.applied ? "הייבוא בוצע: " : "תצוגה מקדימה: "}
                {prev.counts.create} חדשים, {prev.counts.update} לעדכון, {prev.counts.skip} לדילוג
              </strong>
            </p>
            {prev.errors.length > 0 && (
              <div className="warn-box">
                <p>
                  <strong>{prev.errors.length} שורות עם בעיה:</strong>
                </p>
                <ul className="plain-list">
                  {prev.errors.slice(0, 12).map((e, i) => (
                    <li key={i}>
                      {e.row ? `שורה ${e.row}: ` : ""}
                      {e.message}
                    </li>
                  ))}
                </ul>
                <label className="check">
                  <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
                  <span>לייבא את השורות התקינות ולדלג על השגויות</span>
                </label>
              </div>
            )}
            {prev.rows.length > 0 && (
              <details>
                <summary>השורות ({prev.rows.length})</summary>
                <ul className="plain-list">
                  {prev.rows.map((r) => (
                    <li key={`${r.row}-${r.name}`}>
                      {r.name} × {r.qty} · {ACTION[r.action]}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!prev.applied && (
              <button type="button" className="btn btn-primary" disabled={busy || (prev.errors.length > 0 && !partial) || prev.counts.create + prev.counts.update === 0} onClick={() => void runImport("apply")}>
                ייבוא עכשיו
              </button>
            )}
          </div>
        )}
      </section>

      {me?.can.manageRoles && (
        <section className="card glass" aria-labelledby="rp-roles">
          <h2 id="rp-roles" className="section-title">
            מי יכול מה בארון
          </h2>
          <ul className="plain-list">
            {(["editor", "member", "viewer"] as Role[]).map((r) => (
              <li key={r}>
                <strong>{ROLE_LABEL[r]}:</strong> {ROLE_HINT[r]}
              </li>
            ))}
          </ul>
          {!users ? (
            <Skeleton lines={3} label="טוען משתמשים" />
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="תפקידי המשתמשים בארון">
              <table>
                <caption className="sr-only">תפקידי המשתמשים בארון</caption>
                <thead>
                  <tr>
                    <th scope="col">משתמש/ת</th>
                    <th scope="col">תפקיד בארון</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <th scope="row">{u.name}</th>
                      <td>
                        {u.locked ? (
                          ROLE_LABEL[u.role]
                        ) : (
                          <>
                            <label className="sr-only" htmlFor={`role-${u.id}`}>{`תפקיד של ${u.name}`}</label>
                            <select id={`role-${u.id}`} value={u.role} onChange={(e) => void setRole(u, e.target.value as Role)}>
                              {(["editor", "member", "viewer"] as Role[]).map((r) => (
                                <option key={r} value={r}>
                                  {ROLE_LABEL[r]}
                                </option>
                              ))}
                            </select>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint">מנהלים ראשיים הם תמיד עורכי הארון. אחרים הם &quot;חבר/ה&quot; אלא אם שונה כאן.</p>
        </section>
      )}
    </div>
  );
}
