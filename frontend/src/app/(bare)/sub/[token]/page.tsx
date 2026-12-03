import type { Metadata } from "next";
import { SubstitutePage } from "@/components/cal76/SubstitutePage";

// קישור סודי לצפייה בלבד: לא נסרק, לא נשמר במטמון ולא מדליף את הכתובת דרך Referer.
export const metadata: Metadata = {
  title: "שיבוץ השבוע",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <SubstitutePage token={(await params).token} />;
}
