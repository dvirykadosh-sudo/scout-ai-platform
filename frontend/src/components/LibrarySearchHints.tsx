"use client";

// שלב 143: הסבר קצר מתחת לתוצאות החיפוש: מה הובן מהמשפט, מה נזרק ולמה, הצעת תיקון, וכפתור להצגת התאמות חלשות שהוסתרו.
import type { SearchInfo } from "@/lib/types";

interface Props {
  info: SearchInfo;
  total: number;
  wide: boolean;
  onQuery: (q: string) => void;
  onWide: (on: boolean) => void;
}

const list = (words: string[]) => words.map((w) => `"${w}"`).join(", ");

/** משפט על כיתה ומשך שזוהו בחיפוש. null כשלא זוהה דבר. */
export function intentText(info: SearchInfo): string | null {
  const { grade, minutes } = info.intent;
  if (grade && minutes !== null) return `זיהינו כיתה ${grade} וכ-${minutes} דקות. פעולות כאלה מופיעות קודם.`;
  if (grade) return `זיהינו כיתה ${grade}. הפעולות של הכיתה הזו מופיעות קודם, ואפשר לראות גם את השאר.`;
  if (minutes !== null) return `זיהינו כ-${minutes} דקות. הפעולות הקרובות למשך הזה מופיעות קודם.`;
  return null;
}

export function LibrarySearchHints({ info, total, wide, onQuery, onWide }: Props) {
  const intent = intentText(info);
  const empty = total === 0;
  const fix = info.didYouMean;
  const hasAny = !!(fix || intent || (info.partial && info.dropped.length) || info.hidden > 0 || wide || (empty && info.suggest.length));
  if (!hasAny) return null;
  return (
    <div className="search-hints" aria-live="polite">
      {fix && (
        <p>
          האם התכוונתם{" "}
          <button type="button" className="link-btn" onClick={() => onQuery(fix.q)}>
            {fix.q}
          </button>
          ? ({fix.total === 1 ? "פעולה אחת" : `${fix.total} פעולות`})
        </p>
      )}
      {info.partial && info.dropped.length > 0 && (
        <p className="hint">לא נמצאה פעולה שמכילה את כל המילים, ולכן מוצגות התאמות גם בלי: {list(info.dropped)}.</p>
      )}
      {intent && <p className="hint">{intent}</p>}
      {empty && info.suggest.length > 0 && (
        <p>
          אפשר לנסות חיפוש קצר יותר:{" "}
          {info.suggest.map((s) => (
            <button key={s.q} type="button" className="chip search-suggest" onClick={() => onQuery(s.q)}>
              {s.q} ({s.total})
            </button>
          ))}
        </p>
      )}
      {!wide && info.hidden > 0 && (
        <p>
          <button type="button" className="btn btn-small" onClick={() => onWide(true)}>
            הצגת גם {info.hidden} פעולות שהמילה מופיעה בהן רק בתוכן
          </button>
        </p>
      )}
      {wide && (
        <p>
          <button type="button" className="btn btn-small" onClick={() => onWide(false)}>
            חזרה להתאמות הטובות בלבד
          </button>
        </p>
      )}
    </div>
  );
}
