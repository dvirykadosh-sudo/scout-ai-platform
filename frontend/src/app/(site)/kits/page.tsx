import { KitsPage } from "@/components/KitsPage";

export const metadata = { title: "ערכות מוכנות", description: "סדרות של חמש או שש פעולות מהמאגר, לפי נושא ושכבה: שומרים כאוסף או משבצים ביומן בלחיצה אחת." };

export default function Page() {
  return (
    <>
      <h1>ערכות מוכנות</h1>
      <p className="lead">במקום לבנות חודש פעולות מאפס: סדרות מוכנות של חמש או שש פעולות מהמאגר, בסדר הגיוני. שומרים כאוסף, או משבצים ביומן מפגש אחרי מפגש.</p>
      <KitsPage />
    </>
  );
}
