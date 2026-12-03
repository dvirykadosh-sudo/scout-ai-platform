"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { savedList, type Saved } from "@/lib/s85/offline";
import { FieldMode } from "../FieldMode";
import { Skeleton } from "@/components/ui";

/** שלב 85: מצב שטח מתוך המכשיר. עם ?id נפתחת הפעולה; בלי, רשימת הפעולות השמורות. */
export function FieldIndex() {
  const sp = useSearchParams();
  const id = sp.get("id");
  const [list, setList] = useState<Saved[] | null>(null);
  // העמוד נשמר מראש במכשיר בלי פרמטרים, ולכן מציירים רק אחרי הטעינה בדפדפן (בלי אי-התאמה בין השרת לדפדפן)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!id) void savedList().then(setList);
  }, [id]);
  if (!mounted) return null;
  if (id && /^\d{1,9}$/.test(id)) return <FieldMode />;
  return (
    <div className="field-center s85-fieldlist">
      <h1>מצב שטח</h1>
      <p>פעולות ששמורות במכשיר. הן נפתחות גם בלי קליטה.</p>
      {!list ? (
        <Skeleton lines={3} inline />
      ) : list.length === 0 ? (
        <p className="hint">
          עוד אין פעולות במכשיר. כל פעולה שפותחים נשמרת כאן אוטומטית, ואפשר לשמור את כל המועדפות ב<Link href="/device">עמוד &quot;במכשיר&quot;</Link>.
        </p>
      ) : (
        <ul className="s85-list" role="list">
          {list.map((s) => (
            <li key={s.id}>
              <Link className="btn field-btn s85-fieldlink" href={`/field?id=${s.id}`}>
                <strong>{s.activity.title}</strong>
                <small>
                  {s.activity.durationMin} דקות · {s.activity.ageGroup}
                  {s.pinned ? " · מועדפת" : ""}
                </small>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link href="/device">ניהול מה ששמור במכשיר</Link> · <Link href="/library">למאגר</Link>
      </p>
    </div>
  );
}
