import type { Metadata } from "next";
import { LocPage } from "@/components/LocPage";

export const metadata: Metadata = {
  title: "נקודת מפגש",
  description: "קישור מיקום זמני לצוות.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <LocPage />;
}
