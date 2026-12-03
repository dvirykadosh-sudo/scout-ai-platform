// שלב 87: עזרים קטנים בלי תלות ב-React.

/** מצב כהה או בהיר אוטומטי: לפי המכשיר, ואם בחרו "לפי שעה" אז בהיר בין 7:00 ל-19:00 וכהה בשאר השעות. */
export const HOURS_KEY = "scout.theme.hours";
export function lightByHour(h: number): boolean {
  return h >= 7 && h < 19;
}
export function autoIsLight(): boolean {
  try {
    if (localStorage.getItem(HOURS_KEY) === "1") return lightByHour(new Date().getHours());
  } catch {
    /* ignore */
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches;
}

/** "ידעת ש..." טיפים לפי עמוד */
export const TIPS: Record<string, string[]> = {
  "/": [
    "Ctrl+K פותח חיפוש מהיר: עמודים, פעולות מהמאגר ופקודות.",
    "אפשר להגדיל טקסט עד 200%, ולהפעיל מצב דיסלקציה, באשף הנוחות.",
    "פעולה שמורה במכשיר נפתחת גם בלי קליטה, במצב שטח.",
  ],
  "/library": [
    "החיפוש מבין גם שגיאות כתיב קטנות ומילים קרובות.",
    "אפשר לייצא כמה פעולות יחד לחוברת Word אחת.",
    "לחיצה על תג גיל מסננת את המאגר לשכבה הזו.",
  ],
  "/write": [
    "מחקתם מסמך בטעות? יש \"ביטול\" בהודעה, וגם סל מחזור ל-30 יום.",
    "Alt+Shift+R מקריא את העמוד בקול.",
  ],
  "/calendar": ["אפשר לגרור פעולה מהמגירה ליום ביומן, או לבחור אותה ואז ללחוץ על היום (גם במקלדת)."],
  "/team": ["\"העתקה למחליף\" מכינה הודעת וואטסאפ מוכנה למדריך שמחליף אתכם."],
};
export function pickTip(path: string, day: number, closed: string[]): string | null {
  const key = Object.keys(TIPS).find((k) => (k === "/" ? path === "/" : path === k || path.startsWith(k + "/")));
  if (!key) return null;
  const list = TIPS[key].filter((t) => !closed.includes(t));
  return list.length ? list[day % list.length] : null;
}


/** עמוד הבית לפי השעה והיום */
export type Now = { title: string; text: string; href: string; cta: string };

export function nowFor(d: Date): Now {
  const h = d.getHours();
  const day = d.getDay(); // 0 = ראשון
  if (h < 6 || h >= 23) return { title: "לילה טוב", text: "מאוחר. אפשר לשמור רעיון לפעולה ולחזור אליו מחר.", href: "/ideas", cta: "לשמור רעיון" };
  if (day === 4 || (day === 5 && h < 14)) return { title: "הפעולה מתקרבת", text: "זה הזמן לבדוק ציוד ולהדפיס דף הכנה.", href: "/calendar", cta: "ליומן ולציוד" };
  if (day === 5 || day === 6) return { title: "יום פעולה", text: "פעולת חירום של 10 דקות, למקרה שמשהו השתבש.", href: "/quick", cta: "פעולת חירום" };
  if (day === 0 || day === 1) return { title: "שבוע חדש", text: "איך הייתה הפעולה? רישום קצר עוזר לתכנן את הבאה.", href: "/library", cta: "לרשום ולתכנן" };
  return { title: "אמצע השבוע", text: "יש זמן לכתוב פעולה בנחת, או לבחור אחת מהמאגר.", href: "/new", cta: "פעולה חדשה" };
}

