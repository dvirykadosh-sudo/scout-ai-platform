import { CupboardPage } from "@/components/CupboardPage";

export const metadata = {
  title: "ארון ציוד ולוגיסטיקה",
  description: "מלאי ציוד, השאלות, רשימות קניות ואריזה, תקציב, ערכות ותוויות QR. וגם: אילו פעולות אפשר להפעיל עם מה שיש בארון.",
};

export default function Page() {
  return (
    <>
      <h1>ארון הציוד</h1>
      <p className="lead">מלאי עם כמויות והתראות, מי לקח מה, רשימות קניות ואריזה מהיומן, ערכות, תוויות QR ובדיקת שטח. ומה אפשר להפעיל עם מה שיש.</p>
      <CupboardPage />
    </>
  );
}
