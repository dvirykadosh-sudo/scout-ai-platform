import type { Metadata } from "next";
import { DeclarationPage } from "@/components/DeclarationPage";

export const metadata: Metadata = {
  title: "הצהרת הורים",
  description: "הצהרת הורים לפעילות שטח. הפרטים נמחקים אוטומטית.",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <DeclarationPage />;
}
