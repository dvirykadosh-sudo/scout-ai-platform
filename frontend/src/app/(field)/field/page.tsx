import type { Metadata } from "next";
import { Suspense } from "react";
import { FieldIndex } from "@/components/s85/FieldIndex";

// שלב 85: נקודת הכניסה למצב שטח (גם מקיצור האפליקציה). העמוד נשמר מראש במכשיר, ולכן נפתח גם בלי קליטה:
// בלי ?id מוצגות הפעולות ששמורות במכשיר; עם ?id נפתח מצב השטח של הפעולה.
export const metadata: Metadata = { title: "מצב שטח", description: "פעולות ששמורות במכשיר, להדרכה בשטח גם בלי קליטה.", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <FieldIndex />
    </Suspense>
  );
}
