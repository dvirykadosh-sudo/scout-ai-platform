"use client";

// שלב 83: פרופיל מדריך בקהילה (כינוי בלבד), עם כפתור מעקב למחוברים.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { PostCard } from "@/lib/c83";
import { useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";
import { PostList } from "./PostList";

export interface Profile {
  nick: string;
  bio: string;
  since: string;
  posts: PostCard[];
  following: boolean;
}

export function GuideProfile({ nick, initial }: { nick: string; initial: Profile | null }) {
  const { token, user, ready } = useAuth();
  const toast = useToast();
  const [p, setP] = useState<Profile | null>(initial);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    api<Profile>(`/api/c83/profiles/${encodeURIComponent(nick)}`, { token })
      .then(setP)
      .catch((e) => setErr(errorMessage(e)));
  }, [nick, token]);
  useEffect(() => {
    if (ready) load();
  }, [ready, load]);
  const toggle = async () => {
    if (!p) return;
    try {
      await api("/api/c83/follows", { method: p.following ? "DELETE" : "POST", token, body: { kind: "guide", target: p.nick } });
      toast(p.following ? "הפסקתם לעקוב" : `תקבלו התראה כש${p.nick} משתף/ת פעולה חדשה`);
      load();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
  };
  if (!p) return err ? <p role="alert">{err}</p> : <Skeleton lines={4} />;
  const [y, m] = p.since.split("-");
  return (
    <>
      <p className="c83-crumbs">
        <Link href="/community">קהילת המדריכים</Link> / פרופיל
      </p>
      <h1 className="c83-nick">{p.nick}</h1>
      {p.bio && <p className="lead">{p.bio}</p>}
      <p className="i81-note">
        בקהילה מאז {m}/{y} · {p.posts.length} פעולות משותפות
      </p>
      {token && user && (
        <button type="button" className={p.following ? "btn ghost" : "btn"} aria-pressed={p.following} onClick={toggle}>
          {p.following ? "עוקבים ✓" : "מעקב"}
        </button>
      )}
      <section aria-labelledby="gp-posts-h" className="c83-stack">
        <h2 id="gp-posts-h">פעולות ששיתף/ה</h2>
        <PostList items={p.posts} empty="עוד לא שותפו פעולות" />
      </section>
    </>
  );
}
