import type { Metadata } from "next";
import { Suspense } from "react";
import { InsightsHub } from "@/components/ins81/InsightsHub";

export const metadata: Metadata = {
  title: "תובנות ומגמות",
  description: "דשבורד אישי לפי תקופה, תובנה שבועית, מה עובד, השוואה לשבט בלי שמות, יעדים חינוכיים, דוח חודשי לרכז וסיכום שנה.",
};

export default function InsightsPage() {
  return (
    <Suspense fallback={null}>
      <InsightsHub />
    </Suspense>
  );
}
