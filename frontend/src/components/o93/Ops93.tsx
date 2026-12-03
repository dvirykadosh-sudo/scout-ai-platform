"use client";
// שלב 93: לוח תפעול לאדמין. בריאות עמוקה, בדיקת תקינות המסד, בדיקת מיגרציה ושגיאות לקוח מקובצות.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";

type Health = { ok: boolean; build: string; schema: number; dbMs: number; checks: { disk?: { ok: boolean; dbBytes: number | null; freeBytes: number | null; warnings: string[] }; read?: { ok: boolean }; write?: { ok: boolean; error?: string }; mailQueue?: { ok: boolean; error?: string } }; queues: { email: { status: string; n: number }[]; emailOldestPendingMin: number } | null; persist?: string };
type Ops = { health: Health; integrity: { ok: boolean; result: string; at: string } | null; migrations: { version: number; applied_at: string; build: string | null }[]; errors: { sig: string; count: number; last: string; users: number; message: string; pages: string[] }[]; uptimeSec: number; logJson: boolean };
const mb = (n: number | null | undefined) => (n == null ? "?" : `${Math.round(n / 1048576)}MB`);
const when = (s: string) => new Date(s).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });

export function AdminOps93() {
  const { token } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<Ops | null>(null);
  const [busy, setBusy] = useState("");
  const [mig, setMig] = useState<string>("");
  const load = useCallback(() => {
    api<Ops>("/api/admin/ops93", { token })
      .then(setD)
      .catch(() => {});
  }, [token]);
  useEffect(load, [load]);
  if (!d) return null;
  const h = d.health;
  const run = async (kind: "integrity" | "migration-check") => {
    setBusy(kind);
    try {
      const r = await api<{ ok: boolean; result?: string; from?: number; to?: number; error?: string; skipped?: string }>(`/api/admin/ops93/${kind}`, { method: "POST", token });
      if (kind === "migration-check") setMig(r.skipped ? r.skipped : r.ok ? `תקין: סכמה ${r.from} ← ${r.to}` : `נכשל: ${r.error ?? "בדיקת התקינות לא עברה"}`);
      toast(r.ok ? "הבדיקה עברה" : "הבדיקה נכשלה", { kind: r.ok ? "success" : "error" });
      load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    } finally {
      setBusy("");
    }
  };
  return (
    <section className="card glass" aria-labelledby="o93-title">
      <h2 id="o93-title" className="section-title">
        תפעול ואמינות
      </h2>
      <p role="status" className={h.ok ? "hint" : "error-text"}>
        {h.ok ? "הכול תקין" : "יש בעיה שדורשת תשומת לב"} · גרסה {h.build} · סכמה {h.schema} · פעיל {Math.round(d.uptimeSec / 3600)} שעות · כתיבה למסד {h.dbMs}ms
      </p>
      <ul className="plain-list">
        <li>דיסק: מסד {mb(h.checks.disk?.dbBytes)}, פנוי {mb(h.checks.disk?.freeBytes)}</li>
        <li>שמירת נתונים ב-GitHub: {h.persist === "ok" ? "תקינה" : h.persist === "off" ? "כבויה" : "תקועה או חסומה"}</li>
        <li>תור מיילים: {h.queues?.email.map((q) => `${q.status} ${q.n}`).join(", ") || "ריק"}</li>
        <li>בדיקת תקינות מלאה: {d.integrity ? `${d.integrity.ok ? "עברה" : "נכשלה"} (${when(d.integrity.at)})` : "טרם רצה"}</li>
      </ul>
      {h.checks.disk?.warnings.map((w) => (
        <p key={w} className="error-text">
          {w}
        </p>
      ))}
      {h.checks.write && !h.checks.write.ok && <p className="error-text">כתיבה למסד נכשלה: {h.checks.write.error}</p>}
      <div className="actions">
        <button type="button" className="btn" disabled={!!busy} onClick={() => run("integrity")}>
          {busy === "integrity" ? "בודק..." : "בדיקת תקינות עכשיו"}
        </button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => run("migration-check")}>
          {busy === "migration-check" ? "בודק..." : "בדיקת מיגרציה על עותק"}
        </button>
      </div>
      {mig && <p role="status">{mig}</p>}
      <h3 className="section-subtitle">שגיאות מהדפדפנים (14 ימים, לפי סוג)</h3>
      {d.errors.length === 0 ? (
        <p className="hint">אין שגיאות. מצוין.</p>
      ) : (
        <ul className="plain-list">
          {d.errors.slice(0, 10).map((e) => (
            <li key={e.sig}>
              <strong>{e.count}×</strong> {e.message || "(ללא הודעה)"} · {e.users} משתמשים · אחרונה {when(e.last)}
              {e.pages.length > 0 && <span dir="ltr"> {e.pages.join(" ")}</span>}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">{d.logJson ? "לוג JSON פעיל (LOG_JSON=1)." : "לוג JSON כבוי. להפעלה: LOG_JSON=1 ב-Render."} מדריך תקלות מלא: docs/RUNBOOK.md</p>
    </section>
  );
}
