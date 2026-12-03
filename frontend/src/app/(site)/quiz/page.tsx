import { Suspense } from "react";
import { QuizPage } from "@/components/quiz80/QuizPage";

export const metadata = {
  title: "חידונים ומשחקי שאלות",
  description: "בנק שאלות, חידון חי שהחניכים מצטרפים אליו מהטלפון עם קוד, מצב מקרן, ליגות עונה, חידון בלי אינטרנט וכרטיסים להדפסה.",
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <QuizPage />
    </Suspense>
  );
}
