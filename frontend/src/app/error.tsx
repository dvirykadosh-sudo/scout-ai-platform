"use client";

// שלב 87: שגיאה ידידותית: "לנסות שוב", ופרטים להעתקה לאדמין (קוד, עמוד ושעה, בלי תוכן אישי).
import { useEffect } from "react";
import { reportClientError } from "@/components/Monitor54";
import { ErrorBox } from "@/components/s87/States";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { reportClientError(error.message || "render error", error.stack); }, [error]);
  return (
    <main id="main" style={{ maxWidth: 560, margin: "15vh auto", padding: 16 }}>
      <h1>משהו השתבש</h1>
      <p>זה לא קרה בגללכם. אפשר לנסות שוב, ואם זה חוזר, לרענן את העמוד או לשלוח את הפרטים לאדמין.</p>
      <ErrorBox error={error} onRetry={reset} title="העמוד לא נטען" />
      <p>
        <a className="btn" href="/">
          לדף הבית
        </a>
      </p>
    </main>
  );
}
