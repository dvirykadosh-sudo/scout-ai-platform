import type { Metadata } from "next";
import { Suspense } from "react";
import { FieldMode } from "@/components/FieldMode";

export const metadata: Metadata = { title: "מצב הדרכה בשטח", description: "מצב הדרכה בשטח: שלבים בגדול, טיימר והתראות." };

export default function FieldPage() {
  return (
    <Suspense fallback={null}>
      <FieldMode />
    </Suspense>
  );
}
