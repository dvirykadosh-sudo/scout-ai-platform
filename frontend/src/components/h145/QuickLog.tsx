"use client";
// שלב 145: "איך עבר?" בלחיצה אחת. בתזכורת על פעולה שהייתה ביומן ועוד לא תועדה, שלוש לחיצות מספיקות כדי לרשום הפעלה עם דירוג השתתפות.
// זה הרישום הקל ביותר, והוא מה שמזין את התג "נבדקה בשטח". הרישום המלא (קבוצה, מה עבד, מה לשנות) נשאר זמין דרך "לתיעוד ההפעלה".
import { useState } from "react";
import { errorMessage } from "@/lib/api";
import type { Reminder } from "@/lib/organizer";
import { sendOrQueue } from "@/lib/s85/offline";
import { useAuth, useToast } from "../Providers";

/** כמה החניכים השתתפו: כמו ברשימה של טופס הרישום המלא (1 מעט, 2 בינוני, 3 הרבה). */
export const QUICK_CHOICES = [
  { value: 3, label: "הרבה" },
  { value: 2, label: "בינוני" },
  { value: 1, label: "מעט" },
] as const;

export function QuickLog({ reminder, onDone }: { reminder: Reminder; onDone: () => void }) {
  const { token } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!reminder.activityId) return null;
  const send = async (engagement: number) => {
    setBusy(true);
    try {
      const r = await sendOrQueue({ method: "POST", path: `/api/activities/${reminder.activityId}/runs`, body: { ranOn: reminder.date, engagement }, token, label: "תיעוד הפעלה" });
      toast(r && typeof r === "object" && "queued" in r ? "אין קליטה: הרישום נשמר במכשיר ויישלח כשהקליטה תחזור" : "נרשם ביומן. תודה!", { kind: "success" });
      onDone();
    } catch (e) {
      toast(errorMessage(e), { kind: "error" });
    }
    setBusy(false);
  };
  return (
    <span className="quick-log" role="group" aria-label={`כמה החניכים השתתפו ב${reminder.title}`}>
      <span className="quick-log-q">כמה השתתפו?</span>
      {QUICK_CHOICES.map((c) => (
        <button key={c.value} type="button" className="btn btn-small" disabled={busy} onClick={() => void send(c.value)}>
          {c.label}
        </button>
      ))}
    </span>
  );
}
