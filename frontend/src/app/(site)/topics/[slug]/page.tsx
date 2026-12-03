import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { INDEXING, siteUrl } from "@/lib/seo";
import { MIN_ITEMS, THEMES, topicBySlug, topicItems } from "@/lib/topics95";

// נושא שלא קיים: עמוד "לא נמצא". קוד 404 אמיתי נקבע בשרת (backend/src/topics-guard.js), כי Next כבר שלח 200 בהזרמה

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const t = topicBySlug((await params).slug);
  if (!t) notFound();
  const n = (await topicItems(t)).length;
  const ok = INDEXING && n >= MIN_ITEMS;
  return { title: t.title, description: t.description, alternates: { canonical: `/topics/${t.slug}` }, openGraph: { type: "website", locale: "he_IL", title: t.title, description: t.description, images: [{ url: "/logo-maoz-640.v1.webp", width: 640, height: 640, type: "image/webp", alt: "לוגו שבט מעוז" }] }, twitter: { card: "summary", title: t.title, description: t.description }, robots: ok ? { index: true, follow: true } : { index: false, follow: true } };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const t = topicBySlug((await params).slug);
  if (!t) notFound();
  const items = await topicItems(t);
  const base = siteUrl();
  const ld = INDEXING && items.length >= MIN_ITEMS && [
    { "@context": "https://schema.org", "@type": "CollectionPage", name: t.title, description: t.description, url: `${base}/topics/${t.slug}`, inLanguage: "he" },
    { "@context": "https://schema.org", "@type": "ItemList", itemListElement: items.slice(0, 50).map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${base}/library/${a.id}`, name: a.title })) },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "מחולל פעולות", item: base }, { "@type": "ListItem", position: 2, name: "פעולות לפי נושא", item: `${base}/topics` }, { "@type": "ListItem", position: 3, name: t.title, item: `${base}/topics/${t.slug}` }] },
  ];
  return (
    <>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />}
      <h1>{t.h1}</h1>
      <p className="lead">{t.intro}</p>
      {items.length === 0 ? (
        <p className="hint">אין עדיין פעולות שמתאימות לנושא הזה. <Link href="/library">חיפוש במאגר</Link></p>
      ) : (
        <ul className="plain-list">
          {items.map((a) => (
            <li key={a.id}>
              <Link href={`/library/${a.id}`}>{a.title}</Link> <span className="hint">· {a.ageGroup} · {a.durationMin} דקות · {a.leadingValue}</span>
            </li>
          ))}
        </ul>
      )}
      <h2>עוד נושאים</h2>
      <ul className="plain-list">
        {THEMES.filter((x) => x.slug !== t.slug && !x.slug.startsWith("grade-")).map((x) => (
          <li key={x.slug}>
            <Link href={`/topics/${x.slug}`}>{x.title}</Link>
          </li>
        ))}
        <li>
          <Link href="/topics">כל הנושאים</Link>
        </li>
      </ul>
    </>
  );
}
