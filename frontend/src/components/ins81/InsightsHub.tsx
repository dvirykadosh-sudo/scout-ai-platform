"use client";

// שלב 81: עמוד התובנות. לשוניות: סקירה (דשבורד לפי תקופה), השבוע (תובנות ו-DNA), מה עובד, השוואה, יעדים, דוחות,
// ו"מפת השנה" (העמוד של שלב 61, בלי שינוי). הלשונית נשמרת בכתובת (?tab=), כדי שאפשר יהיה לשתף קישור ולחזור אחורה.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useRef } from "react";
import { Insights } from "../lux/Insights";
import { useAuth } from "../Providers";
import { Skeleton } from "../ui";
import { Compare, Goals, Overview, Reports, Weekly, WorksPanel } from "./Panels";

const TABS = [
  { id: "overview", label: "סקירה" },
  { id: "week", label: "השבוע" },
  { id: "works", label: "מה עובד" },
  { id: "compare", label: "השוואה" },
  { id: "goals", label: "יעדים" },
  { id: "reports", label: "דוחות והורדה" },
  { id: "map", label: "מפת השנה" },
] as const;
type TabId = (typeof TABS)[number]["id"];
const isTab = (x: string | null): x is TabId => TABS.some((t) => t.id === x);

export function InsightsHub() {
  const { token, ready } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const raw = sp.get("tab");
  const tab: TabId = isTab(raw) ? raw : "overview";
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const go = useCallback((t: TabId) => router.replace(`/insights?tab=${t}`, { scroll: false }), [router]);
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

  if (!ready) return <Skeleton lines={4} />;
  if (tab === "map") {
    // מפת השנה של שלב 61 מציגה כותרת ובדיקת התחברות משלה
    return (
      <>
        <TabBar tab={tab} refs={refs} go={go} onKey={onKey} />
        <div id="i81-panel" role="tabpanel" aria-labelledby="i81-tab-map">
          <Insights />
        </div>
      </>
    );
  }
  return (
    <>
      <h1>תובנות ומגמות</h1>
      <p className="lead">מה הרצת, מה עבד ומה כדאי לעשות בשבוע הבא. כל המדדים הם הערכות מהנתונים שלך, ולא מדידה של חינוך.</p>
      <TabBar tab={tab} refs={refs} go={go} onKey={onKey} />
      <div id="i81-panel" role="tabpanel" aria-labelledby={`i81-tab-${tab}`} className="i81-panel">
        {!token ? (
          <p className="card">
            צריך להתחבר כדי לראות תובנות. <Link href="/login?next=/insights">כניסה</Link>
          </p>
        ) : (
          <>
            {tab === "overview" && <Overview />}
            {tab === "week" && <Weekly />}
            {tab === "works" && <WorksPanel />}
            {tab === "compare" && <Compare />}
            {tab === "goals" && <Goals />}
            {tab === "reports" && <Reports />}
          </>
        )}
      </div>
    </>
  );
}

function TabBar({ tab, refs, go, onKey }: { tab: TabId; refs: React.RefObject<Record<string, HTMLButtonElement | null>>; go: (t: TabId) => void; onKey: (e: React.KeyboardEvent, i: number) => void }) {
  return (
    <div className="q80-tabs i81-tabs no-print" role="tablist" aria-label="חלקי התובנות">
      {TABS.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el;
          }}
          id={`i81-tab-${t.id}`}
          type="button"
          role="tab"
          aria-selected={tab === t.id}
          aria-controls="i81-panel"
          tabIndex={tab === t.id ? 0 : -1}
          className="q80-tab"
          onClick={() => go(t.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
