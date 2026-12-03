"use client";

// שלב 77: בדיקת ציוד בשטח שעובדת בלי קליטה. מורידים את הרשימה לטלפון כשיש קליטה, סופרים בשטח,
// והספירות נשמרות בטלפון ונשלחות לבד כשחוזרת הקליטה. אותה אצווה נשלחת שוב ושוב, והשרת מחיל אותה פעם אחת בלבד.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, errorMessage, storageGet, storageSet } from "@/lib/api";
import { afterSync, dropCount, forceCount, parseFieldState, setCount, syncBody, type FieldState } from "@/lib/cb77";
import { useAuth, useToast } from "../Providers";
import { toInt, type Cupboard } from "./useCb";

interface FieldItem {
  id: number;
  name: string;
  scope: "tribe" | "mine";
  location: string;
  unit: string;
  expected: number;
  onLoan: number;
  damaged: number;
  rev: number;
}
interface Snap {
  at: string;
  items: FieldItem[];
}
interface SyncResult {
  itemId: number;
  name: string;
  status: "applied" | "same" | "conflict" | "forbidden" | "missing";
  counted?: number;
  expected?: number;
  delta?: number;
}
interface SyncReply {
  results: SyncResult[];
  applied: number;
  same: number;
  conflicts: number;
  skipped: number;
  replay: boolean;
}

const when = (iso: string) => new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

export function FieldCheck({ cb }: { cb: Cupboard }) {
  const toast = useToast();
  const { user } = useAuth();
  const { token } = cb;
  const keySnap = `scout.cb77.snap.${user?.id ?? 0}`;
  const keyState = `scout.cb77.queue.${user?.id ?? 0}`;
  const [snap, setSnap] = useState<Snap | null>(null);
  const [state, setState] = useState<FieldState | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [last, setLast] = useState<SyncReply | null>(null);
  const [filter, setFilter] = useState("");
  const syncing = useRef(false);

  // טעינה מהאחסון המקומי (הרשימה והספירות שנשמרו בטלפון)
  useEffect(() => {
    try {
      const raw = storageGet(keySnap);
      const s = raw ? (JSON.parse(raw) as Snap) : null;
      setSnap(s && Array.isArray(s.items) ? s : null);
    } catch {
      setSnap(null);
    }
    setState(parseFieldState(storageGet(keyState)));
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
  }, [keySnap, keyState]);

  const save = useCallback(
    (s: FieldState) => {
      setState(s);
      storageSet(keyState, JSON.stringify(s));
    },
    [keyState],
  );

  const download = useCallback(
    async (quiet = false) => {
      if (!token) return;
      try {
        const r = await api<Snap & { role: string }>("/api/cupboard/field", { token, cache: "no-store" });
        const s: Snap = { at: r.at, items: r.items };
        setSnap(s);
        storageSet(keySnap, JSON.stringify(s));
        if (!quiet) toast(`הרשימה (${s.items.length} פריטים) נשמרה בטלפון`, { kind: "success" });
      } catch (e) {
        if (!quiet) setErr(errorMessage(e));
      }
    },
    [token, keySnap, toast],
  );

  const sync = useCallback(
    async (from?: FieldState) => {
      const cur = from ?? state;
      if (!token || !cur || Object.keys(cur.queue).length === 0 || syncing.current) return;
      syncing.current = true;
      setBusy(true);
      setErr("");
      try {
        const r = await api<SyncReply>("/api/cupboard/field-sync", { method: "POST", token, body: syncBody(cur) });
        save(afterSync(cur, r.results));
        setLast(r);
        toast(r.conflicts ? `נשלח. ${r.conflicts} פריטים דורשים החלטה` : `נשלח: ${r.applied} עודכנו, ${r.same} תאמו`, { kind: r.conflicts ? "error" : "success" });
        await Promise.all([cb.reload(), download(true)]);
      } catch (e) {
        // בלי קליטה הספירות נשארות בתור, ונשלחות שוב אוטומטית כשהקליטה חוזרת
        setErr(e instanceof ApiError && e.status === 0 ? "אין קליטה כרגע. הספירות שמורות בטלפון ויישלחו לבד כשתחזור הקליטה." : errorMessage(e));
      }
      syncing.current = false;
      setBusy(false);
    },
    [state, token, save, toast, cb, download],
  );

  // כשחוזרת הקליטה, שולחים אוטומטית מה שנספר
  const syncRef = useRef(sync);
  useEffect(() => {
    syncRef.current = sync;
  }, [sync]);
  useEffect(() => {
    const on = () => {
      setOnline(true);
      void syncRef.current();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const pending = state ? Object.keys(state.queue).length : 0;
  const items = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const all = snap?.items ?? [];
    return f ? all.filter((i) => `${i.name} ${i.location}`.toLowerCase().includes(f)) : all;
  }, [snap, filter]);
  const byId = useMemo(() => new Map((snap?.items ?? []).map((i) => [i.id, i])), [snap]);
  const conflicts = (last?.results ?? []).filter((r) => r.status === "conflict" && state?.queue[String(r.itemId)]);
  const skipped = (last?.results ?? []).filter((r) => r.status === "forbidden" || r.status === "missing");

  return (
    <div className="cb77-stack">
      <section className="card glass" aria-labelledby="fc-h">
        <h2 id="fc-h" className="section-title">
          בדיקת ציוד בשטח
        </h2>
        <p className="hint">
          1. כשיש קליטה, לחצו &quot;הורדת הרשימה לטלפון&quot;. 2. בשטח ספרו וסמנו כמה יש מכל פריט, גם בלי קליטה. 3. כשתחזור הקליטה הספירות יישלחו לבד, והכמויות בארון יתעדכנו.
        </p>
        <p className={online ? "" : "cb77-short"} role="status">
          <strong>{online ? "יש קליטה" : "אין קליטה. אפשר להמשיך לספור"}</strong>
          {snap ? ` · הרשימה נשמרה בטלפון ב-${when(snap.at)}` : " · עדיין לא הורדה רשימה"}
          {pending > 0 && ` · ${pending} ספירות מחכות לשליחה`}
        </p>
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={!online || busy} onClick={() => void download()}>
            הורדת הרשימה לטלפון
          </button>
          <button type="button" className="btn" disabled={pending === 0 || busy || !online} onClick={() => void sync()}>
            {busy ? "שולח..." : `שליחה עכשיו (${pending})`}
          </button>
        </div>
        <p className="hint">
          מגבלה: כדי לפתוח את הדף הזה בלי קליטה, האתר צריך להיות כבר פתוח בטלפון הזה מוקדם יותר. הספירות עצמן נשמרות בטלפון, אבל אם תנקו נתוני אתר בדפדפן לפני שליחה, הן יימחקו.
        </p>
      </section>

      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      {conflicts.length > 0 && state && (
        <section className="card glass" aria-labelledby="fc-conf" role="region">
          <h2 id="fc-conf" className="section-title">
            דורש החלטה
          </h2>
          <p className="hint">הפריטים האלה השתנו בארון אחרי שהורדתם את הרשימה (מישהו אחר השאיל, עדכן או ספר). לא דרסנו כלום.</p>
          <ul className="plain-list cb77-rows">
            {conflicts.map((c) => (
              <li key={c.itemId}>
                <span>
                  <strong>{c.name}</strong>: ספרתם {c.counted}, והארון מצפה עכשיו ל-{c.expected}.
                </span>
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-small btn-primary"
                    disabled={busy || !online}
                    onClick={() => {
                      const next = forceCount(state, c.itemId);
                      save(next);
                      void sync(next);
                    }}
                  >
                    הספירה שלי נכונה, לעדכן
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => save(dropCount(state, c.itemId))}>
                    ביטול הספירה
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {last && conflicts.length === 0 && (
        <p className="hint" role="status">
          השליחה האחרונה: {last.applied} פריטים עודכנו, {last.same} תאמו את הצפוי{last.skipped ? `, ${last.skipped} דולגו` : ""}.
        </p>
      )}
      {skipped.length > 0 && <p className="warn-box">דולגו (אין הרשאה או שהפריט נמחק): {skipped.map((s) => s.name || `#${s.itemId}`).join(", ")}</p>}

      {snap && snap.items.length === 0 && <p className="hint card glass">אין פריטים שאפשר לספור. בדיקת שטח זמינה לעורכי ארון השבט ולבעלי הארון האישי.</p>}

      {snap && snap.items.length > 0 && state && (
        <section className="card glass" aria-label="רשימת הספירה">
          <div className="field">
            <label htmlFor="fc-f">חיפוש ברשימה</label>
            <input id="fc-f" type="search" value={filter} maxLength={60} onChange={(e) => setFilter(e.target.value)} autoComplete="off" />
          </div>
          <ul className="plain-list cb77-count-list">
            {items.map((i) => {
              const q = state.queue[String(i.id)];
              const diff = q ? q.counted - i.expected : 0;
              return (
                <li key={i.id} className={q ? "cb77-counted" : ""}>
                  <div className="cb77-count-name">
                    <strong>{i.name}</strong>
                    <span className="hint">
                      {i.location ? `${i.location} · ` : ""}צפוי {i.expected}
                      {i.unit ? ` ${i.unit}` : ""}
                      {i.onLoan ? ` (${i.onLoan} מושאלות לא נספרות)` : ""}
                    </span>
                  </div>
                  <div className="cb77-count-input">
                    <label className="sr-only" htmlFor={`fc-${i.id}`}>{`כמה יש מ${i.name}`}</label>
                    <input
                      id={`fc-${i.id}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100000}
                      value={q ? q.counted : ""}
                      placeholder="כמה?"
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "") save(dropCount(state, i.id));
                        else save(setCount(state, i.id, Math.max(0, Math.min(100000, toInt(v, 0))), i.rev));
                      }}
                    />
                    <button type="button" className="btn btn-small" onClick={() => save(setCount(state, i.id, i.expected, i.rev))} aria-label={`${i.name}: הכול תואם`}>
                      תואם
                    </button>
                  </div>
                  {q && diff !== 0 && <span className="chip cb77-warn">{diff < 0 ? `חסרות ${-diff}` : `${diff} יותר מהצפוי`}</span>}
                </li>
              );
            })}
          </ul>
          {pending > 0 && (
            <div className="actions">
              <button type="button" className="btn btn-small" onClick={() => save({ ...state, queue: {} })}>
                ניקוי כל הספירות
              </button>
              <span className="hint">{[...Object.keys(state.queue)].filter((k) => !byId.has(Number(k))).length > 0 ? "יש ספירות של פריטים שכבר לא ברשימה." : ""}</span>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
