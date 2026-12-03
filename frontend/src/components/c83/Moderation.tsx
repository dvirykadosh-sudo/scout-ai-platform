"use client";

// שלב 83: ניהול קהילה (מנהלים): תור אישור פרסומים עם דחייה בהערה, תגובות שדווחו או הוסתרו, הצעות איחוד,
// בקשות שיתוף לשבט אחר, ופעולת השבוע הידנית. בלי חלונות קופצים של הדפדפן: דחייה נכתבת בשורה.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { PostCard } from "@/lib/c83";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";

interface Queue {
  posts: PostCard[];
  comments: { id: number; text: string; hidden: boolean; hiddenBy: string | null; activityId: number; title: string; nick: string | null; reports: number; reasons: string[] }[];
  merges: { id: number; fromId: number; intoId: number; fromTitle: string; intoTitle: string; reason: string }[];
  shares: { id: number; activityId: number; title: string; nick: string | null }[];
  settings: { requireApproval: boolean; weekPick: { id: number; note: string; until: string } | null };
}

export function Moderation() {
  const { token } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState<Queue | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [weekId, setWeekId] = useState("");
  const [weekNote, setWeekNote] = useState("");
  const load = useCallback(() => {
    api<Queue>("/api/admin/c83/queue", { token }).then(setQ).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [token, toast]);
  useEffect(load, [load]);
  const act = async (method: "POST" | "PUT", path: string, body: unknown, msg: string) => {
    try {
      await api(path, { method, token, body });
      toast(msg);
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!q) return <Skeleton lines={4} />;
  return (
    <div className="c83-stack">
      <section className="card" aria-labelledby="mod-set-h">
        <h2 id="mod-set-h">הגדרות</h2>
        <label className="c83-check">
          <input type="checkbox" checked={q.settings.requireApproval} onChange={(e) => act("PUT", "/api/admin/c83/settings", { requireApproval: e.target.checked }, e.target.checked ? "מעכשיו כל שיתוף עובר אישור" : "שיתוף בלי אישור")} />
          כל שיתוף לקהילה עובר אישור מנהל
        </label>
        <form
          className="t82-form"
          onSubmit={(e) => {
            e.preventDefault();
            void act("PUT", "/api/admin/c83/settings", { weekPick: { id: Number(weekId), note: weekNote || undefined } }, "פעולת השבוע נבחרה");
          }}
        >
          <label htmlFor="mod-week">פעולת השבוע (מספר פעולה משותפת)</label>
          <input id="mod-week" inputMode="numeric" value={weekId} onChange={(e) => setWeekId(e.target.value.replace(/\D/g, ""))} required />
          <label htmlFor="mod-week-note">משפט קצר (לא חובה)</label>
          <input id="mod-week-note" value={weekNote} onChange={(e) => setWeekNote(e.target.value)} maxLength={120} />
          <div className="q80-row q80-wrap">
            <button type="submit" className="btn">
              בחירה לשבוע
            </button>
            {q.settings.weekPick && (
              <button type="button" className="btn ghost" onClick={() => act("PUT", "/api/admin/c83/settings", { weekPick: null }, "חזרה לבחירה אוטומטית")}>
                חזרה לבחירה אוטומטית (כרגע: פעולה {q.settings.weekPick.id})
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="card" aria-labelledby="mod-posts-h">
        <h2 id="mod-posts-h">ממתינות לאישור ({q.posts.length})</h2>
        {q.posts.length === 0 ? (
          <p className="c83-empty">אין פרסומים שממתינים.</p>
        ) : (
          <ul className="c83-plain">
            {q.posts.map((p) => (
              <li key={p.id} className="c83-row">
                <Link href={`/library/${p.id}`}>{p.title}</Link>
                <span>{p.nick}</span>
                {p.sensitive.length > 0 && <span className="c83-chip warn">{p.sensitive.join(", ")}</span>}
                <button type="button" className="btn" onClick={() => act("POST", `/api/admin/c83/posts/${p.id}`, { approve: true }, "אושר")}>
                  אישור
                </button>
                {rejecting === p.id ? (
                  <span className="c83-inline">
                    <label htmlFor={`mod-note-${p.id}`} className="sr-only">
                      הערה לכותב
                    </label>
                    <input id={`mod-note-${p.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="מה לתקן (לא חובה)" />
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        void act("POST", `/api/admin/c83/posts/${p.id}`, { approve: false, note: note || undefined }, "נדחה, הכותב קיבל הודעה");
                        setRejecting(null);
                        setNote("");
                      }}
                    >
                      שליחת הדחייה
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setRejecting(null)}>
                      ביטול
                    </button>
                  </span>
                ) : (
                  <button type="button" className="btn ghost" onClick={() => setRejecting(p.id)}>
                    דחייה
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="mod-cm-h">
        <h2 id="mod-cm-h">תגובות שדווחו ({q.comments.length})</h2>
        {q.comments.length === 0 ? (
          <p className="c83-empty">אין דיווחים.</p>
        ) : (
          <ul className="c83-plain">
            {q.comments.map((c) => (
              <li key={c.id} className="c83-comment-mod">
                <p>
                  <strong>{c.nick ?? "מדריך"}</strong> על <Link href={`/library/${c.activityId}#comments`}>{c.title}</Link>: {c.text}
                </p>
                <p className="i81-note">
                  {c.reports} דיווחים{c.reasons.length ? ` (${c.reasons.join(", ")})` : ""} · {c.hidden ? (c.hiddenBy === "auto" ? "הוסתרה אוטומטית" : "מוסתרת") : "גלויה"}
                </p>
                <div className="q80-row q80-wrap">
                  {c.hidden ? (
                    <button type="button" className="btn ghost" onClick={() => act("POST", `/api/admin/c83/comments/${c.id}`, { hidden: false }, "התגובה הוחזרה")}>
                      החזרה לתצוגה
                    </button>
                  ) : (
                    <button type="button" className="btn btn-danger" onClick={() => act("POST", `/api/admin/c83/comments/${c.id}`, { hidden: true }, "התגובה הוסתרה")}>
                      הסתרה
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="mod-mg-h">
        <h2 id="mod-mg-h">הצעות איחוד ({q.merges.length})</h2>
        {q.merges.length === 0 ? (
          <p className="c83-empty">אין הצעות.</p>
        ) : (
          <ul className="c83-plain">
            {q.merges.map((m) => (
              <li key={m.id} className="c83-row">
                <span>
                  <Link href={`/library/${m.fromId}`}>{m.fromTitle}</Link> ← לתוך <Link href={`/library/${m.intoId}`}>{m.intoTitle}</Link>
                </span>
                <span className="i81-note">{m.reason}</span>
                <button type="button" className="btn" onClick={() => act("POST", `/api/admin/c83/merge/${m.id}`, { approve: true }, "אוחדו")}>
                  איחוד
                </button>
                <button type="button" className="btn ghost" onClick={() => act("POST", `/api/admin/c83/merge/${m.id}`, { approve: false }, "נדחה")}>
                  לא כפולות
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="mod-sh-h">
        <h2 id="mod-sh-h">שיתוף לשבטים אחרים ({q.shares.length})</h2>
        {q.shares.length === 0 ? (
          <p className="c83-empty">אין בקשות.</p>
        ) : (
          <ul className="c83-plain">
            {q.shares.map((s) => (
              <li key={s.id} className="c83-row">
                <Link href={`/library/${s.activityId}`}>{s.title}</Link>
                <span>{s.nick}</span>
                <button type="button" className="btn" onClick={() => act("POST", `/api/admin/c83/shares/${s.id}`, { approve: true }, "אושר. נוצר קישור לחבילה")}>
                  אישור
                </button>
                <button type="button" className="btn ghost" onClick={() => act("POST", `/api/admin/c83/shares/${s.id}`, { approve: false }, "נדחה")}>
                  דחייה
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
