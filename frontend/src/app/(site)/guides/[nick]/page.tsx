import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GuideProfile, type Profile } from "@/components/c83/GuideProfile";
import { internalGet } from "@/lib/seo";

// שלב 83: עמוד פרופיל של מדריך בקהילה. כינוי, משפט קצר ופעולות משותפות בלבד; בלי שם אמיתי ובלי פרטי קשר.
const load = async (nick: string) => internalGet<Profile>(`/api/c83/profiles/${encodeURIComponent(nick)}`);

export async function generateMetadata({ params }: { params: Promise<{ nick: string }> }): Promise<Metadata> {
  const nick = decodeURIComponent((await params).nick);
  const { status, data } = await load(nick);
  if (status === 404) notFound();
  if (!data) return { title: nick, robots: { index: false } };
  const description = data.bio || `${data.posts.length} פעולות ששיתף/ה ${data.nick} בקהילת המדריכים.`;
  return {
    title: `${data.nick} | קהילת המדריכים`,
    description,
    openGraph: { type: "profile", locale: "he_IL", siteName: "מחולל פעולות | שבט מעוז", title: `${data.nick} בקהילת המדריכים`, description },
    twitter: { card: "summary", title: data.nick, description },
    robots: { index: false, follow: false },
  };
}

export default async function Page({ params }: { params: Promise<{ nick: string }> }) {
  const nick = decodeURIComponent((await params).nick);
  const { status, data } = await load(nick);
  if (status === 404) notFound();
  return <GuideProfile nick={nick} initial={data} />;
}
