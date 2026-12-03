import type { Metadata } from "next";
import { YearSummary } from "@/components/ins81/YearSummary";

export const metadata: Metadata = { title: "סיכום שנת הצופים", description: "סיכום סוף שנה להדפסה ולשיתוף, בלי שמות של חניכים.", robots: { index: false } };

export default function Page() {
  return <YearSummary />;
}
