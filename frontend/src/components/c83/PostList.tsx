"use client";

// שלב 83: כרטיסי פעולות בקהילה. כינוי בלבד, תגיות רגישות בולטות, וסיבה ב"הוצע לך".
import Link from "next/link";
import type { PostCard } from "@/lib/c83";
import { ago } from "@/lib/c83";

export function PostList({ items, empty }: { items: PostCard[]; empty?: string }) {
  if (!items.length) return <p className="c83-empty">{empty ?? "אין עדיין פעולות כאן"}</p>;
  return (
    <ul className="c83-list" role="list">
      {items.map((p) => (
        <li key={p.id} className="c83-post">
          <Link href={`/library/${p.id}`} className="c83-title">
            {p.title}
          </Link>
          <p className="c83-meta">
            {[p.ageGroup && `שכבה ${p.ageGroup}`, `${p.durationMin} דק'`, p.leadingValue].filter(Boolean).join(" · ")}
          </p>
          {p.sensitive.length > 0 && (
            <p className="c83-sensitive">
              <span className="sr-only">נושא רגיש: </span>
              {p.sensitive.map((s) => (
                <span key={s} className="c83-chip warn">
                  {s}
                </span>
              ))}
            </p>
          )}
          {p.why && <p className="c83-why">{p.why}</p>}
          <p className="c83-by">
            {p.nick ? (
              <Link href={`/guides/${encodeURIComponent(p.nick)}`}>{p.nick}</Link>
            ) : (
              "מדריך בשבט"
            )}
            {p.publishedAt && <span> · {ago(p.publishedAt)}</span>}
          </p>
        </li>
      ))}
    </ul>
  );
}
