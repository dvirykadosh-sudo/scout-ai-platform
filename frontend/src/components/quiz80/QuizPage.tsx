"use client";

// שלב 80: עמוד "חידונים": בנק שאלות, פתיחת משחק חי, המשחקים שלי, ליגות, חידון בלי אינטרנט, כרטיסים להדפסה.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";
import { Bank } from "./Bank";
import { Leagues, MyGames } from "./Games";
import { Launch } from "./Launch";
import { OfflineQuiz } from "./OfflineQuiz";
import { PrintCards } from "./PrintCards";

const TABS = [
  { id: "bank", label: "בנק שאלות" },
  { id: "launch", label: "פתיחת משחק" },
  { id: "games", label: "המשחקים שלי" },
  { id: "leagues", label: "ליגות" },
  { id: "offline", label: "בלי אינטרנט" },
  { id: "print", label: "כרטיסים להדפסה" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const isTab = (x: string | null): x is TabId => TABS.some((t) => t.id === x);

export function QuizPage() {
  const { token, ready } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const raw = sp.get("tab");
  const tab: TabId = isTab(raw) ? raw : "bank";
  const [selected, setSelected] = useState<number[]>([]);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const go = useCallback(
    (t: TabId) => {
      router.replace(`/quiz?tab=${t}`, { scroll: false });
    },
    [router],
  );
  // ניווט במקלדת בין לשוניות: חצים, Home ו-End (בכיוון RTL חץ שמאלה = הבא)
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const last = TABS.length - 1;
    let next = -1;
    if (e.key === "ArrowLeft") next = i === last ? 0 : i + 1;
    else if (e.key === "ArrowRight") next = i === 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next >= 0) {
      e.preventDefault();
      go(TABS[next].id);
      refs.current[TABS[next].id]?.focus();
    }
  };

  if (!ready) return <Skeleton lines={3} inline />;
  // חידון בלי אינטרנט עובד גם בלי התחברות, על שאלות ששמורות במכשיר
  const needsLogin = !token && tab !== "offline";

  return (
    <>
      <h1>חידונים ומשחקי שאלות</h1>
      <p className="lead">בונים בנק שאלות, פותחים חדר שהחניכים מצטרפים אליו מהטלפון עם קוד, ומקרינים את המשחק על מסך.</p>
      <div className="q80-tabs" role="tablist" aria-label="חלקי העמוד">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            id={`q80-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="q80-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className="q80-tab"
            onClick={() => go(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="q80-panel" role="tabpanel" aria-labelledby={`q80-tab-${tab}`} className="q80-panel">
        {needsLogin ? (
          <p className="card">
            צריך להתחבר כדי לנהל חידונים. <Link href="/login?next=/quiz">כניסה</Link>
          </p>
        ) : (
          <>
            {tab === "bank" && <Bank onChanged={() => {}} selected={selected} setSelected={setSelected} />}
            {tab === "launch" && <Launch selected={selected} onGoBank={() => go("bank")} />}
            {tab === "games" && <MyGames />}
            {tab === "leagues" && <Leagues />}
            {tab === "offline" && <OfflineQuiz selected={selected} />}
            {tab === "print" && <PrintCards selected={selected} />}
          </>
        )}
      </div>
    </>
  );
}
