import type { Metadata } from "next";
import Link from "next/link";
import { INDEXING } from "@/lib/seo";
import { MIN_ITEMS, THEMES, topicItems } from "@/lib/topics95";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "פעולות לפי נושא", description: "פעולות לצופים לפי מצב: גשם, בלי ציוד, קצרות, אנרגטיות, וגם לפי כיתה. כל נושא עם רשימת פעולות מוכנות." };

export default async function Page() {
  const rows = await Promise.all(THEMES.map(async (t) => ({ t, n: (await topicItems(t)).length })));
  const shown = rows.filter((r) => r.n >= MIN_ITEMS);
  return (
    <>
      <h1>פעולות לפי נושא</h1>
      <p className="lead">מוצאים פעולה לפי המצב שאתם נמצאים בו. כל נושא נבנה מהפעולות שפורסמו במאגר.</p>
      {INDEXING && shown.length === 0 && <p className="hint">אין עדיין מספיק פעולות כדי לבנות נושאים. <Link href="/library">למאגר הפעולות</Link></p>}
      <ul className="plain-list">
        {shown.map(({ t, n }) => (
          <li key={t.slug}>
            <Link href={`/topics/${t.slug}`}>{t.title}</Link> <span className="hint">({n})</span>
          </li>
        ))}
      </ul>
    </>
  );
}
