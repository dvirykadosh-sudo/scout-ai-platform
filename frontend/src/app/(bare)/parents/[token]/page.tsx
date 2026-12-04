import type { Metadata } from "next";
import { ParentsPage } from "@/components/cal76/ParentsPage";

// קישור סודי לצפייה בלבד, להורים: לא נסרק, לא נשמר במטמון ולא מדליף את הכתובת דרך Referer.
export const metadata: Metadata = {
  title: "לוח הפעילות לשבוע",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  return <ParentsPage token={(await params).token} />;
}
