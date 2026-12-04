import { MonthPlanner } from "@/components/MonthPlanner";
import { MultiPlan } from "@/components/MultiPlan";
import { PlanPage } from "@/components/PlanPage";

export const metadata = { title: "תכנון תקופתי", description: "בונים חודש של מפגשים מהמאגר בלחיצה אחת ומשבצים אותו ביומן, או מתכננים תקופה ארוכה לפי ערכים, עם כיסוי ערכים ושבוע אחר שבוע." };

export default function Page() {
  return (
    <>
      <h1>תכנון תקופתי</h1>
      <p className="lead">שתי דרכים לתכנן. "בנו לי חודש" מרכיב מפגשים מוכנים לכיתה אחת ומשבץ אותם ביומן. התכנון לפי ערכים מכסה תקופה ארוכה ומראה אילו ערכים עדיין חסרים.</p>
      <MonthPlanner />
      <section aria-labelledby="values-title">
        <h2 id="values-title" className="section-title">
          תכנון לפי ערכים
        </h2>
        <p className="hint">בוחרים כמה שבועות ומה הערכים שרוצים לכסות, והאתר מציע פעולה מהמאגר לכל שבוע ומראה אילו ערכים עדיין חסרים.</p>
        <PlanPage />
      </section>
      <MultiPlan />
    </>
  );
}
