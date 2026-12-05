// שלב 148: כפתור שהמיקוד היה עליו ונחסם (disabled) בזמן בקשה מאבד את המיקוד לגוף העמוד, וכשהוא חוזר לפעול המיקוד לא חוזר אליו.
// מי שמנווט במקלדת מוצא את עצמו בלי מיקוד אחרי כל שמירה. יש באתר 137 כפתורים כאלה, ולכן התיקון כללי: מחזירים את המיקוד לאותו כפתור כשהוא
// פעיל שוב, אבל רק אם המשתמש (או הקוד של העמוד) לא העביר אותו למקום אחר בינתיים, והכפתור עדיין בעמוד.
const WAIT_MS = 120_000; // מעבר לזה זו כבר לא "בקשה שמסתיימת", ולא מחכים
const POLL_MS = 150;

export function installFocusRescue(doc: Document = document, opts: { pollMs?: number; waitMs?: number } = {}): () => void {
  const pollMs = opts.pollMs ?? POLL_MS;
  const waitMs = opts.waitMs ?? WAIT_MS;
  let timer = 0;
  const stop = () => {
    if (timer) window.clearInterval(timer);
    timer = 0;
  };
  const onOut = (e: FocusEvent) => {
    const el = e.target;
    // רק כפתור שנחסם בזמן שהיה ממוקד, והמיקוד לא עבר ישר לאלמנט אחר (אז relatedTarget ריק)
    if (!(el instanceof HTMLButtonElement) || !el.disabled || e.relatedTarget) return;
    stop();
    const until = Date.now() + waitMs;
    timer = window.setInterval(() => {
      const a = doc.activeElement;
      if (!el.isConnected || Date.now() > until || (a && a !== doc.body && a !== doc.documentElement)) return stop();
      if (!el.disabled) {
        el.focus({ preventScroll: true });
        stop();
      }
    }, pollMs);
  };
  doc.addEventListener("focusout", onOut, true);
  return () => {
    doc.removeEventListener("focusout", onOut, true);
    stop();
  };
}
