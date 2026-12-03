// שלב 90: אירועים לאינטגרציות. מודול קטן בלי תלויות, כדי שכל מקום בקוד (יצירת פעולה, אישור הגעה) יוכל לדווח
// בלי לייבא את מנגנון ה-Webhooks (ובלי מעגל ייבוא). routes-x90 רושם כאן את השולח האמיתי.
let sender = null;
let transport = null; // לבדיקות: לוכד אירועים במקום לשלוח

export const setX90Sender = (fn) => (sender = fn);
export const setX90Transport = (fn) => (transport = fn);

/** מדווח על אירוע. לעולם לא זורק ולא מעכב את הבקשה. */
export function x90Emit(db, userId, event, data) {
  try {
    if (transport) return void transport(userId, event, data);
    if (sender && userId) sender(db, userId, event, data);
  } catch {
    /* אינטגרציה לא שוברת את הפעולה העיקרית */
  }
}
