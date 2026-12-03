import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "מדריך לאדמין", description: "מדריך קצר לאדמין השבט: הזמנות, חשבונות, גיבוי ותפעול.", robots: { index: false, follow: true } };

export default function Page() {
  return (
    <>
      <h1>מדריך לאדמין</h1>
      <p className="lead">מה עושים בפעם הראשונה, ומה בודקים מדי פעם. הכול בלוח הבקרה (כניסה כאדמין, "לוח בקרה" בתפריט).</p>
      <section className="card glass" aria-labelledby="ag-1">
        <h2 id="ag-1" className="section-title">הקמה ראשונה</h2>
        <ol className="plain-list">
          <li>כניסה עם חשבון האדמין והחלפת הסיסמה הזמנית.</li>
          <li>הפעלת אימות דו-שלבי באזור האישי, ושמירת קודי הגיבוי במקום בטוח.</li>
          <li>בלוח הבקרה: בדיקת "תפעול ואמינות". הכול צריך להיות תקין, כולל "שמירת נתונים ב-GitHub".</li>
        </ol>
      </section>
      <section className="card glass" aria-labelledby="ag-2">
        <h2 id="ag-2" className="section-title">הוספת מדריכים</h2>
        <p>מדריכים נרשמים בעצמם בדף הכניסה. באחריות האדמין לאשר ולהגדיר תפקידים בטבלת המשתמשים בלוח הבקרה: מדריך, רכז שכבה או צוות. מי שעזב: השעיה או מחיקה מהטבלה.</p>
      </section>
      <section className="card glass" aria-labelledby="ag-3">
        <h2 id="ag-3" className="section-title">גיבוי</h2>
        <p>המערכת מגבה אוטומטית ושומרת עותק מוצפן ב-GitHub. פעם בכמה זמן מומלץ להוריד גיבוי ידני מהחלק "גיבויים" ולשמור אותו אצלכם. שחזור דורש אישור סיסמה.</p>
      </section>
      <section className="card glass" aria-labelledby="ag-4">
        <h2 id="ag-4" className="section-title">כשמשהו לא עובד</h2>
        <p>המדריך המלא לתקלות (נתונים שנעלמו, מיילים שלא יוצאים, Rollback) נמצא בקובץ <code dir="ltr">docs/RUNBOOK.md</code> במאגר הקוד. לפרטיות ולמחיקת חשבונות: <Link href="/privacy">עמוד הפרטיות</Link>.</p>
      </section>
    </>
  );
}
