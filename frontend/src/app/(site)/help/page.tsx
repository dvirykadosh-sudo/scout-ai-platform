import type { Metadata } from "next";
import { HelpCenter } from "@/components/HelpCenter";
import { FAQ } from "@/lib/faq95";
import { INDEXING } from "@/lib/seo";

export const metadata: Metadata = { title: "עזרה ושאלות נפוצות", description: "מרכז עזרה לשאלות נפוצות על מחולל הפעולות: יצירה, עריכה, ייצוא ושיתוף." };

// שלב 95: סימון FAQPage, כדי שמנועי חיפוש יציגו את השאלות והתשובות
const LD = { "@context": "https://schema.org", "@type": "FAQPage", inLanguage: "he", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) };

export default function Page() {
  return (
    <>
      {INDEXING && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(LD).replace(/</g, "\\u003c") }} />}
      <h1>עזרה ושאלות נפוצות</h1>
      <p className="lead">תשובות קצרות. אפשר לחפש לפי מילה.</p>
      <HelpCenter />
    </>
  );
}
