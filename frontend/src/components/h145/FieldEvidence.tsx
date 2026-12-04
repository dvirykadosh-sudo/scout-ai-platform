// שלב 145: משוב מהשטח. מה שמדריכים רושמים ביומן ההפעלות הפרטי שלהם מצטבר לתג "נבדקה בשטח": לפחות שלוש הפעלות משני מדריכים, בלי סימנים שהפעולה לא עובדת.
// כלפי חוץ יוצאים רק מספרים מצטברים (כמה הפעלות, כמה מדריכים, ממוצע השתתפות והזמן), בלי שמות, בלי שם קבוצה ובלי הערות.
import type { FieldSummary } from "@/lib/types";

/** אותם ספים כמו FIELD ב-backend/src/field-evidence.js (בדיקה בשלב 145 משווה ביניהם). */
export const FIELD_MIN = { runs: 3, instructors: 2 };

export const runsText = (n: number) => (n === 1 ? "פעם אחת" : n === 2 ? "פעמיים" : `${n} פעמים`);
export const instructorsText = (n: number) => (n === 1 ? "מדריך אחד" : `${n} מדריכים`);

/** שם הדרגה של ממוצע ההשתתפות (1 מעט, 3 הרבה). מוצג רק לפעולה שנבדקה, ולכן הממוצע הוא 2 ומעלה. */
export const engagementText = (average: number) => (average >= 2.5 ? "הרבה" : "בינוני ומעלה");

/** "בדיוק 4, נמשך יותר מדי 1": רק מה שדווח. */
export function timingText(t: { short: number; ok: number; long: number }) {
  return [t.ok > 0 && `בדיוק ${t.ok}`, t.long > 0 && `נמשך יותר מדי ${t.long}`, t.short > 0 && `נגמר מוקדם ${t.short}`].filter(Boolean).join(", ");
}

/** תג קטן לכרטיס בספרייה: רק לפעולה שנבדקה בשטח. */
export function FieldChip({ f }: { f?: FieldSummary | null }) {
  if (f?.level !== "tested") return null;
  return (
    <span className="chip field-chip" title={`הופעלה ${runsText(f.runs)} על ידי ${instructorsText(f.instructors)}`}>
      <span aria-hidden="true">✔ </span>נבדקה בשטח ({instructorsText(f.instructors)})
    </span>
  );
}

/** בעמוד הפעולה: מה אומר השטח, ובאיזה תנאי פעולה נחשבת נבדקת. לא מודפס. */
export function FieldEvidence({ f }: { f?: FieldSummary | null }) {
  if (!f) return null;
  const base = `הופעלה ${runsText(f.runs)} על ידי ${instructorsText(f.instructors)}`;
  if (f.level !== "tested") {
    // פעולה שהגיעה לסף אבל לא מסומנת כנבדקת (יש בה סימנים שהיא לא עובדת טוב) לא מקבלת הסבר שחסרים רישומים, כי זה לא נכון
    const enough = f.runs >= FIELD_MIN.runs && f.instructors >= FIELD_MIN.instructors;
    return (
      <p className="field-evidence hint no-print" role="note">
        {base}.{enough ? "" : " עוד אין מספיק רישומים כדי לדעת איך היא עובדת בשטח (נדרשות שלוש הפעלות משני מדריכים לפחות)."}
      </p>
    );
  }
  return (
    <div className="field-evidence no-print" role="note">
      <p>
        <strong>
          <span aria-hidden="true">✔ </span>נבדקה בשטח:
        </strong>{" "}
        {base}.{f.engagement ? ` כמה החניכים השתתפו, לפי המדריכים: ${engagementText(f.engagement.average)} (${f.engagement.average} מתוך 3).` : ""}
        {f.timing ? ` הזמן לפי המדריכים: ${timingText(f.timing)}.` : ""}
      </p>
      <p className="hint">הסימון נגזר מיומני ההפעלות של המדריכים, כשלפחות שלוש הפעלות נרשמו על ידי שני מדריכים ואין סימנים שהפעולה לא עובדת. מוצגים מספרים מצטברים בלבד, בלי שמות והערות.</p>
    </div>
  );
}
