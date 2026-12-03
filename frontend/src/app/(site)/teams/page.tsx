import type { Metadata } from "next";
import { Suspense } from "react";
import { TeamsPage } from "@/components/s97/TeamsPage";

export const metadata: Metadata = { title: "צוותים", description: "ספרייה משותפת, אישור פעולות, הערות, משימות ויומן לצוות מדריכים.", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TeamsPage />
    </Suspense>
  );
}
