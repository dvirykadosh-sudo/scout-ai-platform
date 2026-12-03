"use client";

// שלב 87: "ידעת ש..." טיפ קטן אחד בהקשר של העמוד. מתחלף פעם ביום, אפשר לסגור טיפ אחד או לכבות את כולם.
// לא מופיע במצב שטח, בהדפסה, ולא למי שכיבה טיפים.
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { storageGet, storageSet } from "@/lib/api";
import { pickTip } from "@/lib/s87";

const OFF = "scout.tips.off";
const SEEN = "scout.tips.closed";

export function Tip() {
  const path = usePathname() ?? "/";
  const [tip, setTip] = useState<string | null>(null);
  useEffect(() => {
    if (storageGet(OFF) === "1") return setTip(null);
    let closed: string[] = [];
    try {
      closed = JSON.parse(storageGet(SEEN) ?? "[]");
    } catch {
      /* ignore */
    }
    setTip(pickTip(path, Math.floor(Date.now() / 86_400_000), Array.isArray(closed) ? closed : []));
  }, [path]);
  if (!tip) return null;
  const close = (all: boolean) => {
    if (all) storageSet(OFF, "1");
    else {
      let closed: string[] = [];
      try {
        closed = JSON.parse(storageGet(SEEN) ?? "[]");
      } catch {
        /* ignore */
      }
      storageSet(SEEN, JSON.stringify([...(Array.isArray(closed) ? closed : []), tip].slice(-40)));
    }
    setTip(null);
  };
  return (
    <aside className="s87-tip no-print" aria-label="טיפ">
      <span aria-hidden="true">💡</span>
      <p>
        <strong>ידעת ש... </strong>
        {tip}
      </p>
      <button type="button" className="btn btn-small ghost" onClick={() => close(false)}>
        הבנתי
      </button>
      <button type="button" className="btn btn-small ghost" onClick={() => close(true)}>
        בלי טיפים
      </button>
    </aside>
  );
}
