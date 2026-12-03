"use client";

// שלב 83: "קהילת המדריכים". פיד (חדש / ממי שאני עוקב / הוצע לך) עם פעולת השבוע, הפעולות והפרופיל שלי,
// אוספים משותפים, ולמנהלים תור אישור ודיווחים. הכל בכינוי בלבד; השרת בודק פרטיות והרשאות בכל פעולה.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { CommunityMe, PostCard } from "@/lib/c83";
import { POST_STATUS_HE, SHARE_STATUS_HE } from "@/lib/c83";
import { downloadCsv } from "@/lib/ins81";
import { isAdminUser, useAuth, useToast } from "../Providers";
import { Skeleton } from "../ui";
import { PostList } from "./PostList";
import { Moderation } from "./Moderation";

type TabId = "feed" | "mine" | "collections" | "moderate";

export function CommunityPage() {
  const { token, user, ready } = useAuth();
  const router = useRouter();
  const sp = useSearchParams();
  const admin = !!user && isAdminUser(user);
  const tabs: { id: TabId; label: string }[] = [
    { id: "feed", label: "פיד" },
    { id: "mine", label: "הפרופיל והפעולות שלי" },
    { id: "collections", label: "אוספים משותפים" },
    ...(admin ? [{ id: "moderate" as TabId, label: "ניהול קהילה" }] : []),
  ];
  const raw = sp.get("tab");
  const tab: TabId = tabs.some((t) => t.id === raw) ? (raw as TabId) : "feed";
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const go = (t: TabId) => router.replace(`/community?tab=${t}`, { scroll: false });
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const last = tabs.length - 1;
    let next = -1;
    if (e.key === "ArrowLeft") next = i === last ? 0 : i + 1;
    else if (e.key === "ArrowRight") next = i === 0 ? last : i - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    if (next >= 0) {
      e.preventDefault();
      go(tabs[next].id);
      refs.current[tabs[next].id]?.focus();
    }
  };
  const [me, setMe] = useState<CommunityMe | null>(null);
  const loadMe = useCallback(() => {
    if (token) api<CommunityMe>("/api/c83/me", { token }).then(setMe).catch(() => undefined);
  }, [token]);
  useEffect(loadMe, [loadMe]);

  if (!ready) return <Skeleton lines={4} />;
  if (!token)
    return (
      <>
        <h1>קהילת המדריכים</h1>
        <p className="card">
          הקהילה פתוחה למדריכים מחוברים. <Link href="/login?next=/community">כניסה</Link>
        </p>
      </>
    );
  return (
    <>
      <h1>קהילת המדריכים</h1>
      <p className="lead">פעולות שמדריכים בשבט שיתפו, בכינוי בלבד. שמרו, העתיקו, הגיבו ודרגו.</p>
      {me && !me.profile && (
        <p className="card c83-nudge" role="status">
          כדי לשתף ולהגיב בוחרים קודם כינוי.{" "}
          <button type="button" className="btn ghost" onClick={() => go("mine")}>
            בחירת כינוי
          </button>
        </p>
      )}
      <div className="q80-tabs" role="tablist" aria-label="חלקי הקהילה">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            id={`c83-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls="c83-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className="q80-tab"
            onClick={() => go(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="c83-panel" role="tabpanel" aria-labelledby={`c83-tab-${tab}`} className="c83-panel">
        {tab === "feed" && <Feed />}
        {tab === "mine" && (me ? <Mine me={me} reload={loadMe} /> : <Skeleton lines={4} />)}
        {tab === "collections" && <Collections />}
        {tab === "moderate" && admin && <Moderation />}
      </div>
    </>
  );
}

function Feed() {
  const { token } = useAuth();
  const [sub, setSub] = useState<"new" | "following" | "forYou">("new");
  const [data, setData] = useState<{ items: PostCard[]; empty?: string; comments?: { id: number; activityId: number; title: string; nick: string | null; at: string }[] } | null>(null);
  const [week, setWeek] = useState<PostCard | null | undefined>(undefined);
  useEffect(() => {
    setData(null);
    api<typeof data>(`/api/c83/feed?tab=${sub}`, { token })
      .then(setData)
      .catch(() => setData({ items: [], empty: "הפיד לא נטען" }));
  }, [sub, token]);
  useEffect(() => {
    api<{ pick: PostCard | null }>("/api/c83/week", { token })
      .then((r) => setWeek(r.pick))
      .catch(() => setWeek(null));
  }, [token]);
  const SUBS = [
    ["new", "חדש"],
    ["following", "ממי שאני עוקב"],
    ["forYou", "הוצע לך"],
  ] as const;
  return (
    <div className="c83-stack">
      {week && (
        <section className="card c83-week" aria-labelledby="c83-week-h">
          <h2 id="c83-week-h">פעולת השבוע</h2>
          <PostList items={[week]} />
          {week.note && <p className="i81-note">{week.note}</p>}
        </section>
      )}
      <fieldset className="c83-seg">
        <legend className="sr-only">מה להציג</legend>
        {SUBS.map(([k, l]) => (
          <label key={k} className={sub === k ? "on" : ""}>
            <input type="radio" name="c83-sub" value={k} checked={sub === k} onChange={() => setSub(k)} />
            {l}
          </label>
        ))}
      </fieldset>
      <section aria-live="polite" aria-busy={!data}>
        {!data ? <Skeleton lines={3} inline /> : <PostList items={data.items} empty={data.empty} />}
      </section>
      {sub === "following" && data?.comments && data.comments.length > 0 && (
        <section className="card" aria-labelledby="c83-cm-h">
          <h2 id="c83-cm-h">תגובות חדשות על הפעולות שלי</h2>
          <ul className="c83-plain">
            {data.comments.map((c) => (
              <li key={c.id}>
                {c.nick ?? "מדריך"} הגיב/ה על <Link href={`/library/${c.activityId}#comments`}>{c.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Mine({ me, reload }: { me: CommunityMe; reload: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [nick, setNick] = useState(me.profile?.nick ?? "");
  const [bio, setBio] = useState(me.profile?.bio ?? "");
  const [nickErr, setNickErr] = useState("");
  const [posts, setPosts] = useState<{ posts: { id: number; status: string; note: string | null; title: string }[]; activities: { id: number; title: string }[] } | null>(null);
  const [shares, setShares] = useState<{ id: number; activityId: number; title: string; status: string; token: string | null }[]>([]);
  const loadPosts = useCallback(() => {
    api<typeof posts>("/api/c83/my-posts", { token }).then(setPosts).catch(() => undefined);
    api<typeof shares>("/api/c83/my-shares", { token }).then(setShares).catch(() => undefined);
  }, [token]);
  useEffect(loadPosts, [loadPosts]);
  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setNickErr("");
    try {
      await api("/api/c83/me/profile", { method: "PUT", token, body: { nick, bio } });
      toast("הפרופיל נשמר");
      reload();
    } catch (x) {
      setNickErr(errorMessage(x));
    }
  };
  const unfollow = async (kind: string, target: string) => {
    try {
      await api("/api/c83/follows", { method: "DELETE", token, body: { kind, target } });
      reload();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const status = new Map(posts?.posts.map((p) => [p.id, p]) ?? []);
  const c = me.contribution;
  const pct = c.next ? Math.min(100, Math.round((c.points / c.next.at) * 100)) : 100;
  return (
    <div className="c83-stack">
      <section className="card" aria-labelledby="c83-prof-h">
        <h2 id="c83-prof-h">הפרופיל שלי בקהילה</h2>
        <p className="i81-note">בקהילה מופיע רק הכינוי. בלי שם מלא, בלי טלפון ובלי תמונה.</p>
        <form className="t82-form" onSubmit={saveProfile}>
          <label htmlFor="c83-nick">כינוי</label>
          <input id="c83-nick" value={nick} onChange={(e) => setNick(e.target.value)} minLength={3} maxLength={24} required aria-invalid={!!nickErr} aria-describedby="c83-nick-h c83-nick-e" autoComplete="off" />
          <p id="c83-nick-h" className="i81-note">
            3 עד 24 תווים: אותיות, ספרות, נקודה או קו תחתון.
          </p>
          {nickErr && (
            <p id="c83-nick-e" className="error-box" role="alert">
              {nickErr}
            </p>
          )}
          <label htmlFor="c83-bio">כמה מילים עליי (לא חובה)</label>
          <input id="c83-bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} />
          <button type="submit" className="btn">
            שמירה
          </button>
        </form>
        {me.profile && (
          <p>
            <Link href={`/guides/${encodeURIComponent(me.profile.nick)}`}>לעמוד הפרופיל שלי</Link>
          </p>
        )}
      </section>
      <section className="card" aria-labelledby="c83-contrib-h">
        <h2 id="c83-contrib-h">התרומה שלי</h2>
        <p>
          <strong>{c.level}</strong> · {c.points} נקודות
        </p>
        <div className="c83-meter" role="progressbar" aria-label="התקדמות לרמה הבאה" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ inlineSize: `${pct}%` }} />
        </div>
        <p className="i81-note">{c.next ? `עוד ${c.next.at - c.points} נקודות ל"${c.next.label}".` : "הגעתם לרמה הגבוהה. תודה!"} רק אתם רואים את זה, ואין טבלת דירוג.</p>
        <ul className="c83-stats">
          <li>{me.stats.posts} פעולות משותפות</li>
          <li>{me.stats.forks} התאמות של אחרים</li>
          <li>{me.stats.saves} שמירות באוספים</li>
          <li>{me.stats.comments} תגובות</li>
          <li>{me.stats.requestsDone} בקשות נושא שהשלמתי</li>
        </ul>
      </section>
      <section className="card" aria-labelledby="c83-mine-h">
        <h2 id="c83-mine-h">הפעולות שלי</h2>
        {me.requireApproval && <p className="i81-note">כרגע כל שיתוף לקהילה עובר אישור של מנהל.</p>}
        {!posts ? (
          <Skeleton lines={3} inline />
        ) : posts.activities.length === 0 ? (
          <p className="c83-empty">אין לכם עדיין פעולות במאגר.</p>
        ) : (
          <ul className="c83-plain">
            {posts.activities.map((a) => {
              const p = status.get(a.id);
              return (
                <li key={a.id} className="c83-row">
                  <Link href={`/library/${a.id}#community`}>{a.title}</Link>
                  <span className={`c83-chip ${p?.status ?? ""}`}>{p ? POST_STATUS_HE[p.status] : "לא משותפת"}</span>
                  {p?.note && <span className="i81-note">הערה: {p.note}</span>}
                </li>
              );
            })}
          </ul>
        )}
        <p className="i81-note">שיתוף נעשה מעמוד הפעולה, בחלק &quot;קהילה&quot;: שם רואים את בדיקת הפרטיות ותגיות התוכן הרגיש.</p>
      </section>
      {shares.length > 0 && (
        <section className="card" aria-labelledby="c83-sh-h">
          <h2 id="c83-sh-h">שיתוף עם שבטים אחרים</h2>
          <ul className="c83-plain">
            {shares.map((s) => (
              <li key={s.id} className="c83-row">
                <span>{s.title}</span>
                <span className="c83-chip">{SHARE_STATUS_HE[s.status] ?? s.status}</span>
                {s.token && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      void navigator.clipboard?.writeText(`${location.origin}/api/c83/package/${s.token}`);
                      toast("קישור החבילה הועתק");
                    }}
                  >
                    העתקת קישור לחבילה
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card" aria-labelledby="c83-fo-h">
        <h2 id="c83-fo-h">אחרי מי אני עוקב</h2>
        {me.follows.length === 0 ? (
          <p className="c83-empty">עוקבים ממסך הפרופיל של מדריך, או לפי ערך מוביל מעמוד פעולה.</p>
        ) : (
          <ul className="c83-plain">
            {me.follows.map((f) => (
              <li key={`${f.kind}-${f.target}`} className="c83-row">
                <span>{f.kind === "guide" ? `מדריך: ${f.target}` : `נושא: ${f.target}`}</span>
                <button type="button" className="btn ghost" onClick={() => unfollow(f.kind, f.target)} aria-label={`הפסקת מעקב אחרי ${f.target}`}>
                  הפסקת מעקב
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ImportPackage />
    </div>
  );
}

function ImportPackage() {
  const { token } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const pkg = JSON.parse(await f.text());
      const r = await api<{ id: number }>("/api/c83/import", { method: "POST", token, body: { package: pkg } });
      toast("הפעולה יובאה לטיוטות שלכם");
      location.assign(`/library/${r.id}`);
    } catch (x) {
      toast(x instanceof SyntaxError ? "הקובץ לא תקין" : errorMessage(x), { kind: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby="c83-imp-h">
      <h2 id="c83-imp-h">ייבוא פעולה משבט אחר</h2>
      <p className="i81-note">קובץ חבילה (JSON) שקיבלתם ממדריך בשבט אחר. הקרדיט נשמר, והפעולה נבדקת לפרטים אישיים.</p>
      <div className="c83-file">
        <label htmlFor="c83-imp" className="btn ghost">
          בחירת קובץ חבילה
        </label>
        <input id="c83-imp" type="file" accept="application/json,.json" className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
    </section>
  );
}

function Collections() {
  const { token } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<{ mine: { id: number; name: string; count: number; members: number }[]; shared: { id: number; name: string; count: number; owner: string; canEdit: boolean }[] } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => {
    api<typeof list>("/api/c83/collections", { token }).then(setList).catch(() => undefined);
  }, [token]);
  useEffect(load, [load]);
  if (!list) return <Skeleton lines={3} inline />;
  return (
    <div className="c83-stack">
      <section className="card" aria-labelledby="c83-cmine-h">
        <h2 id="c83-cmine-h">האוספים שלי</h2>
        {list.mine.length === 0 ? (
          <p className="c83-empty">
            אין אוספים. יוצרים אוסף <Link href="/library">מהמאגר</Link>, ואז משתפים אותו כאן עם מדריכים אחרים.
          </p>
        ) : (
          <ul className="c83-plain">
            {list.mine.map((c) => (
              <li key={c.id} className="c83-row">
                <span>
                  {c.name} ({c.count} פעולות{c.members ? `, ${c.members} שותפים` : ""})
                </span>
                <button type="button" className="btn ghost" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                  {open === c.id ? "סגירה" : "פתיחה ושיתוף"}
                </button>
                <button type="button" className="btn ghost" onClick={() => downloadCsv(`/api/c83/collections/${c.id}/docx`, token ?? "", `${c.name}.docx`).catch((e) => toast(errorMessage(e), { kind: "error" }))}>
                  חוברת Word
                </button>
                {open === c.id && <CollectionDetail id={c.id} onChanged={load} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card" aria-labelledby="c83-csh-h">
        <h2 id="c83-csh-h">שיתפו איתי</h2>
        {list.shared.length === 0 ? (
          <p className="c83-empty">עוד לא שיתפו איתכם אוסף.</p>
        ) : (
          <ul className="c83-plain">
            {list.shared.map((c) => (
              <li key={c.id} className="c83-row">
                <span>
                  {c.name} · של {c.owner} · {c.canEdit ? "עריכה" : "צפייה"}
                </span>
                <button type="button" className="btn ghost" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                  {open === c.id ? "סגירה" : "פתיחה"}
                </button>
                <button type="button" className="btn ghost" onClick={() => downloadCsv(`/api/c83/collections/${c.id}/docx`, token ?? "", `${c.name}.docx`).catch((e) => toast(errorMessage(e), { kind: "error" }))}>
                  חוברת Word
                </button>
                {open === c.id && <CollectionDetail id={c.id} onChanged={load} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CollectionDetail({ id, onChanged }: { id: number; onChanged: () => void }) {
  const { token, user } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<{ name: string; owner: boolean; canEdit: boolean; items: PostCard[]; members: { userId: number; name: string; canEdit: boolean }[] } | null>(null);
  const [username, setUsername] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const load = useCallback(() => {
    api<typeof d>(`/api/c83/collections/${id}`, { token }).then(setD).catch((e) => toast(errorMessage(e), { kind: "error" }));
  }, [id, token, toast]);
  useEffect(load, [load]);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/api/c83/collections/${id}/members`, { method: "POST", token, body: { username, canEdit } });
      setUsername("");
      toast("האוסף שותף");
      load();
      onChanged();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  const remove = async (uid: number) => {
    try {
      await api(`/api/c83/collections/${id}/members/${uid}`, { method: "DELETE", token });
      if (uid === user?.id) onChanged();
      else load();
    } catch (x) {
      toast(errorMessage(x), { kind: "error" });
    }
  };
  if (!d) return <Skeleton lines={2} />;
  return (
    <div className="c83-detail">
      <PostList items={d.items} empty="האוסף ריק" />
      {d.owner ? (
        <>
          <h3>שותפים</h3>
          {d.members.length > 0 && (
            <ul className="c83-plain">
              {d.members.map((m) => (
                <li key={m.userId} className="c83-row">
                  <span>
                    {m.name} · {m.canEdit ? "עריכה" : "צפייה"}
                  </span>
                  <button type="button" className="btn ghost" onClick={() => remove(m.userId)} aria-label={`הסרת ${m.name} מהאוסף`}>
                    הסרה
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form className="t82-form" onSubmit={add}>
            <label htmlFor={`c83-mem-${id}`}>שם משתמש של מדריך</label>
            <input id={`c83-mem-${id}`} value={username} onChange={(e) => setUsername(e.target.value)} minLength={2} maxLength={60} required autoComplete="off" />
            <label className="c83-check">
              <input type="checkbox" checked={canEdit} onChange={(e) => setCanEdit(e.target.checked)} /> יכול/ה להוסיף ולהסיר פעולות
            </label>
            <button type="submit" className="btn">
              שיתוף האוסף
            </button>
          </form>
        </>
      ) : (
        <button type="button" className="btn ghost" onClick={() => user && remove(user.id)}>
          עזיבת האוסף
        </button>
      )}
    </div>
  );
}
