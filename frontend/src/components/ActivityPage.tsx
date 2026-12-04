"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api";
import type { Activity } from "@/lib/types";
import { ActivityActions } from "./ActivityActions";
import { DiscussionQuestions, ReviewPanel, SummaryBox } from "./ActivityInsights";
import { ActivityBody, ActivityMeta, ActivityStats } from "./ActivityView";
import { PosterPanel } from "./lux/Poster";
import { FeedbackPanel } from "./FeedbackPanel";
import { TagsPanel } from "./CommunityParts";
import { SafetyPanel, SimilarActivities } from "./CareParts";
import { NewbieTips } from "./NewbieTips";
import { NotesSection } from "./NotesSection";
import { PrepChecklist } from "./PrepChecklist";
import { RatingBadge, Ratings } from "./Ratings";
import { FieldEvidence } from "./h145/FieldEvidence";
import { RunsLog } from "./RunsLog";
import { isAdminUser, useAuth } from "./Providers";
import { ActivitySkeleton } from "./lux/ActivitySkeleton";
import { PageToc } from "./Comfort54";
import { PrivacyPanel, QualityCard, TimelineBar } from "./Lab74";
import { CostPanel, Reactions, VerifiedBadge, pushRecent } from "./Discover54";
import { ActivityCommunity } from "./c83/ActivityCommunity";
import { saveActivity, savedActivity } from "@/lib/s85/offline";

export function ActivityPage({ initial = null }: { initial?: Activity | null }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { token, user } = useAuth();
  const [a, setA] = useState<Activity | null>(initial);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [summary, setSummary] = useState<{ count: number; average: number } | null>(null);
  const onSummary = useCallback((s: { count: number; average: number }) => setSummary(s), []);

  // שלב 85: כל פעולה שנפתחת נשמרת במכשיר (30 אחרונות), וכשאין רשת נפתחת הגרסה השמורה
  const [offlineCopy, setOfflineCopy] = useState<number | null>(null);
  const load = useCallback(() => {
    api<Activity>(`/api/activities/${id}`)
      .then((d) => {
        setA(d);
        setError("");
        setNotFound(false);
        setOfflineCopy(null);
        void saveActivity(d);
      })
      .catch(async (e) => {
        if (e instanceof ApiError && e.status === 404) return setNotFound(true);
        if (e instanceof ApiError && e.status === 0) {
          const s = await savedActivity(Number(id));
          if (s) {
            setA(s.activity);
            setOfflineCopy(s.savedAt);
            setError("");
            return;
          }
          if (initial) return; // העמוד כבר הגיע עם הפעולה: לא מחליפים אותה בשגיאה
        }
        setError(errorMessage(e));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(load, [load]);
  useEffect(() => { if (a && a.status === "PUBLISHED") pushRecent({ id: a.id, title: a.title }); }, [a]);

  if (notFound)
    return (
      <div className="card empty">
        <h1>הפעולה לא נמצאה</h1>
        <p>ייתכן שהיא נמחקה.</p>
        <Link className="btn btn-primary" href="/library">
          חזרה למאגר
        </Link>
      </div>
    );
  if (error)
    return (
      <div className="error-box" role="alert">
        <p>{error}</p>
        <button type="button" className="btn" onClick={load}>
          ניסיון חוזר
        </button>
      </div>
    );
  if (!a) return <ActivitySkeleton />;

  const rating = summary ?? a.rating ?? { count: 0, average: 0 };

  return (
    <>
      {offlineCopy && (
        <p className="card warn-box no-print s85-copy" role="status">
          אין קליטה: זו הגרסה ששמורה במכשיר מ-{new Date(offlineCopy).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" })}. <Link href={`/field?id=${a.id}`}>למצב שטח</Link>
        </p>
      )}
      <article className="card glass printable">
        <p className="no-print">
          <Link href="/library">חזרה למאגר</Link>
        </p>
        <h1>{a.title}</h1>
        <VerifiedBadge v={a.verified} />
        <FieldEvidence f={a.field} />
        <p className="print-only">{a.tribe}</p>
        <p>
          <RatingBadge average={rating.average} count={rating.count} />
        </p>
        <ActivityMeta a={a} />
        <ActivityStats a={a} />
        <TimelineBar stages={a.stages} planned={a.durationMin} />
        <ActivityBody a={a} />
        <ActivityActions activity={a} onChanged={load} onDeleted={() => router.push("/library")} />
        <PosterPanel a={a} />
      </article>
      {a.status === "UNLISTED" && (
        <p className="card warn-box no-print" role="status">
          הפעולה הזאת נוצרה בלי התחברות, ולכן היא לא מופיעה במאגר המשותף ולא בגוגל. מי שיש לו את הקישור יכול לפתוח אותה. כדי לשמור פעולות בחשבון ולפרסם אותן במאגר, התחברו כמדריכים.
        </p>
      )}
      {a.status === "PENDING" && (
        <p className="card warn-box no-print" role="status">
          הפעולה הזאת ממתינה לאישור של מנהל השבט, ולכן היא עוד לא מופיעה במאגר המשותף. הקישור הישיר עובד.
        </p>
      )}
      <PageToc />
      <CostPanel activityId={a.id} />
      <PrepChecklist activity={a} />
      <SafetyPanel activityId={a.id} canManage={!!user && (isAdminUser(user) || (!a.isSeed && a.ownerId === user.id))} onChanged={load} />
      <QualityCard activityId={a.id} />
      <PrivacyPanel activityId={a.id} canManage={!!user && (isAdminUser(user) || (!a.isSeed && a.ownerId === user.id))} onChanged={load} />
      <NewbieTips activityId={a.id} />
      <DiscussionQuestions activityId={a.id} />
      <SummaryBox activityId={a.id} />
      <ReviewPanel activityId={a.id} />
      <SimilarActivities activityId={a.id} onMerged={() => router.push("/library")} />
      <TagsPanel activityId={a.id} />
      <RunsLog activityId={a.id} />
      {token && user && (isAdminUser(user) || (!a.isSeed && a.ownerId === user.id)) && <FeedbackPanel activityId={a.id} token={token} />}
      <ActivityCommunity activityId={a.id} ownerId={a.ownerId} status={a.status} leadingValue={a.leadingValue} />
      <NotesSection activityId={a.id} ownerId={a.ownerId} />
      <div className="card glass no-print">
        <Ratings activityId={a.id} onSummary={onSummary} />
      </div>
      <Reactions activityId={a.id} />
    </>
  );
}
