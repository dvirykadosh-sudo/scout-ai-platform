"use client";
// שלב 145: מה השטח אומר, לאדמין. נקרא מאותה בקשה של כרטיס בריאות התוכן (GET /api/admin/content-health, שדה field).
// היומנים של המדריכים נשארים פרטיים: כאן רק מספרים מצטברים לכל פעולה, בלי שמות מדריכים, בלי שם קבוצה ובלי הערות.
import Link from "next/link";
import { useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { effectiveStaffOf } from "@/lib/staff";
import type { ContentHealth, ContentHealthFieldItem } from "@/lib/types";
import { useAuth } from "../Providers";
import { instructorsText, runsText } from "./FieldEvidence";

/** "הופעלה 4 פעמים על ידי 3 מדריכים, מעורבות 2.3 מתוך 3, דירוג 4.2 מתוך 5". */
export function fieldFacts(x: ContentHealthFieldItem): string {
  return [
    `הופעלה ${runsText(x.runs)} על ידי ${instructorsText(x.instructors)}`,
    x.engagement && `מעורבות ${x.engagement.average} מתוך 3`,
    x.rating && `דירוג ${x.rating.average} מתוך 5 (${x.rating.count === 1 ? "דירוג אחד" : `${x.rating.count} דירוגים`})`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** כמה פריטים לא הוצגו, כשהרשימה קצרה מהסך. */
const more = (shown: number, total: number) => (total > shown ? <p className="hint">מוצגות {shown} מתוך {total}. הסדר לפי מספר המדריכים שהפעילו.</p> : null);

export function AdminFieldSection({ d, onChanged }: { d: ContentHealth; onChanged: () => void }) {
  const { token, user } = useAuth();
  const f = d.field;
  // חותמת הצוות נשמרת בנתיב של אדמין ראשי בלבד, ולכן רק הוא רואה את הכפתור
  const canStamp = effectiveStaffOf(user?.staffRole) === "SUPER";
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);

  const stamp = async (x: ContentHealthFieldItem) => {
    setBusyId(x.id);
    try {
      await api(`/api/admin/security/stamps/${x.id}`, { method: "PUT", token, body: { verified: true, note: "נבדקה בשטח" } });
      setMsg({ ok: true, text: `החותמת נוספה ל"${x.title}". היא מופיעה עכשיו בעמוד הפעולה.` });
      onChanged();
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(e) });
    }
    setBusyId(null);
    // הכפתור שנלחץ נעלם מהרשימה אחרי הרענון, ולכן המיקוד עובר להודעה
    window.setTimeout(() => msgRef.current?.focus(), 0);
  };

  const ran = f.counts.tested + f.counts.tried + f.counts.watch;
  return (
    <>
      <h3 className="section-subtitle">מה השטח אומר</h3>
      {ran === 0 ? (
        <p>
          עוד אין הפעלות ביומנים של המדריכים, ולכן אין מה להראות כאן. כשמדריכים ירשמו שהפעילו פעולה (גם בשלוש לחיצות מהתזכורת), תראו כאן אילו פעולות נבדקו בשטח.
        </p>
      ) : (
        <>
          <p className="hint">
            הנתונים באים מיומני ההפעלות של המדריכים ומהדירוגים. היומנים עצמם נשארים פרטיים, וכאן רואים רק מספרים. פעולה נחשבת "נבדקה בשטח" אחרי {f.thresholds.runs} הפעלות משני {f.thresholds.instructors === 2 ? "מדריכים" : `${f.thresholds.instructors} מדריכים`} לפחות, כשהמעורבות והדירוג שלה לא נמוכים.
          </p>
          <ul className="chip-list" aria-label="הפעולות לפי מה שנרשם בשטח">
            <li className="chip">נבדקו בשטח: {f.counts.tested}</li>
            <li className="chip">הופעלו, עוד בלי מספיק רישומים: {f.counts.tried}</li>
            <li className="chip">כדאי לבדוק: {f.counts.watch}</li>
            <li className="chip">עוד לא הופעלו: {f.counts.none}</li>
          </ul>
        </>
      )}

      <p ref={msgRef} tabIndex={-1} className="ch145-msg" role={msg && !msg.ok ? "alert" : "status"}>
        {msg?.text ?? ""}
      </p>

      {f.candidatesTotal > 0 && (
        <>
          <p>
            <strong>מועמדות לחותמת הצוות ({f.candidatesTotal}):</strong> נבדקו בשטח ועדיין בלי חותמת.{" "}
            {canStamp ? "אם עברתם עליהן ואתם מסכימים, אפשר לתת להן חותמת, והיא תופיע בעמוד הפעולה לכולם." : "את החותמת נותן האדמין הראשי."}
          </p>
          <ul className="plain-list" aria-label="פעולות שנבדקו בשטח ובלי חותמת">
            {f.candidates.map((x) => (
              <li key={x.id}>
                <span className="ch145-main">
                  <Link href={`/library/${x.id}`}>{x.title}</Link> <span className="hint">({x.ageGroup ? `${x.ageGroup}. ` : ""}{fieldFacts(x)})</span>
                </span>
                <span className="ch145-side">
                  {canStamp && (
                    <button type="button" className="btn btn-small" disabled={busyId === x.id} onClick={() => void stamp(x)} aria-label={`מתן חותמת של הצוות לפעולה ${x.title}`}>
                      מתן חותמת
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {more(f.candidates.length, f.candidatesTotal)}
        </>
      )}

      {f.watchTotal > 0 && (
        <>
          <p>
            <strong>כדאי לבדוק ({f.watchTotal}):</strong> הצטברו עליהן מספיק רישומים, ויש סימן שהן לא עובדות טוב בשטח. לציבור הן מוצגות כרגיל, בלי סימון.
          </p>
          <ul className="plain-list" aria-label="פעולות שכדאי לבדוק">
            {f.watch.map((x) => (
              <li key={x.id}>
                <span className="ch145-main">
                  <Link href={`/library/${x.id}`}>{x.title}</Link> <span className="hint">({x.ageGroup ? `${x.ageGroup}. ` : ""}{fieldFacts(x)})</span>
                </span>
                <span className="ch145-side ch145-reason">{x.reasons.map((r) => r.label).join(", ")}</span>
              </li>
            ))}
          </ul>
          {more(f.watch.length, f.watchTotal)}
        </>
      )}

      {f.timingTotal > 0 && (
        <>
          <p>
            <strong>הערות על הזמן ({f.timingTotal}):</strong> רוב המדריכים מדווחים שהזמן שנקבע לא מתאים. כדאי לעדכן את הדקות בשלבים.
          </p>
          <ul className="plain-list" aria-label="פעולות שהזמן שלהן לא מתאים">
            {f.timing.map((x) => (
              <li key={x.id}>
                <span className="ch145-main">
                  <Link href={`/library/${x.id}`}>{x.title}</Link> <span className="hint">({fieldFacts(x)})</span>
                </span>
                <span className="ch145-side ch145-reason">{x.label}</span>
              </li>
            ))}
          </ul>
          {more(f.timing.length, f.timingTotal)}
        </>
      )}

      {ran > 0 && f.candidatesTotal === 0 && f.watchTotal === 0 && f.timingTotal === 0 && (
        <p className="hint">
          אין כרגע פעולה שדורשת החלטה.{" "}
          {f.counts.tested === 0 ? "עוד לא הצטברו מספיק רישומים כדי לסמן פעולה כנבדקת." : f.counts.tested === 1 ? "פעולה אחת נבדקה בשטח, והיא כבר עם חותמת של הצוות." : `${f.counts.tested} פעולות נבדקו בשטח, וכולן כבר עם חותמת של הצוות.`}
        </p>
      )}
    </>
  );
}
