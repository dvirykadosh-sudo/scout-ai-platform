import type { Metadata } from "next";
import { Suspense } from "react";
import { CommunityPage } from "@/components/c83/CommunityPage";

export const metadata: Metadata = { title: "קהילת המדריכים", description: "פעולות שמדריכים בשבט שיתפו בכינוי: פיד, פעולת השבוע, מעקב, תגובות, אוספים משותפים ושיתוף בין שבטים.", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <CommunityPage />
    </Suspense>
  );
}
