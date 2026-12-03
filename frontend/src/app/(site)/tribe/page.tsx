import type { Metadata } from "next";
import { Suspense } from "react";
import { TribePage } from "@/components/t82/TribePage";

export const metadata: Metadata = { title: "ניהול שבט", description: "תפקידים והרשאות בשבט, אישור פעולות לפי שכבה, בקשות הרשאה, דוח מדריכים, ניהול משתמשים והגדרות שבט.", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <TribePage />
    </Suspense>
  );
}
