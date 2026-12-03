// שלב 86: נגישות ושפה. עזרים קטנים בלי תלות ב-React: הכרזות לקורא מסך, עברית פשוטה, הודעות שגיאה לשדות, משך הודעות והקראת עמוד.

/** הכרזה לקורא מסך דרך אזורי live שתמיד קיימים בעמוד (נוצרים פעם אחת). assertive רק לשגיאות. */
export function announce(text: string, assertive = false) {
  if (typeof document === "undefined" || !text) return;
  const id = assertive ? "a86-live-a" : "a86-live-p";
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement("div");
    el.id = id;
    el.className = "sr-only";
    el.setAttribute("aria-live", assertive ? "assertive" : "polite");
    el.setAttribute("aria-atomic", "true");
    document.body.appendChild(el);
  }
  // ריקון ואז כתיבה, כדי שאותה הודעה פעמיים תוכרז שוב
  el.textContent = "";
  const node = el;
  window.setTimeout(() => {
    node.textContent = text;
  }, 60);
}

/** עברית פשוטה: ניסוח קצר יותר להודעות נפוצות. רק כשהמשתמש בחר "עברית פשוטה". */
const PLAIN: [RegExp, string][] = [
  [/^ההתחברות פגה\. התחברו שוב\.?$/, "צריך להתחבר שוב."],
  [/^אין חיבור לאינטרנט.*/, "אין אינטרנט כרגע."],
  [/לא הצלחנו|לא הצלחתי|נכשל(ה)?/, "משהו לא עבד. נסו שוב."],
  [/^(הפעולה|הטיוטה|ההגדרות|ההערה|השינויים|הפרופיל) נשמר(ה|ו)?.*/, "נשמר."],
  [/^נשמר.*/, "נשמר."],
  [/^הועתק.*/, "הועתק."],
  [/^נמחק(ה|ו)?.*/, "נמחק."],
  [/^יותר מדי (בקשות|ניסיונות).*/, "נסו שוב בעוד כמה דקות."],
  [/^אין הרשאה.*|^אין לך הרשאה.*/, "אין לך גישה לזה."],
  [/^לא נמצא(ה)?.*/, "לא מצאנו את זה."],
];
export function plainHe(text: string): string {
  if (typeof document === "undefined" || document.documentElement.dataset.plain !== "1") return text;
  for (const [rx, to] of PLAIN) if (rx.test(text)) return to;
  // ניסוח ארוך: רק המשפט הראשון
  const first = text.split(/(?<=[.!?])\s/)[0];
  return first.length < text.length ? first : text;
}

/** כמה זמן הודעה נשארת: לפחות 6 שניות, ועוד זמן לפי האורך (קריאה איטית). null = עד שסוגרים. */
export function toastMs(text: string, hasAction = false): number | null {
  if (typeof document !== "undefined" && document.documentElement.dataset.toasthold === "1") return null;
  return Math.max(hasAction ? 10_000 : 6000, Math.min(20_000, 2500 + text.length * 70));
}

/** הודעת שגיאה בעברית לשדה טופס לפי מה שחסר בו, בניסוח של "מה לתקן" */
export function fieldError(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const v = el.validity;
  const min = el.getAttribute("minlength") ?? el.getAttribute("min");
  const max = el.getAttribute("maxlength") ?? el.getAttribute("max");
  if (v.valueMissing) return el instanceof HTMLSelectElement ? "צריך לבחור אפשרות." : (el as HTMLInputElement).type === "checkbox" ? "צריך לסמן כדי להמשיך." : "צריך למלא את השדה הזה.";
  if (v.tooShort) return `צריך לפחות ${min} תווים (כרגע ${el.value.length}).`;
  if (v.tooLong) return `אפשר עד ${max} תווים.`;
  if (v.typeMismatch) return (el as HTMLInputElement).type === "email" ? "כתובת המייל לא תקינה. בדקו שיש @ ונקודה, למשל name@example.com." : "הערך לא בפורמט הנכון.";
  if (v.rangeUnderflow) return `המספר צריך להיות ${min} לפחות.`;
  if (v.rangeOverflow) return `המספר צריך להיות ${max} לכל היותר.`;
  if (v.patternMismatch) return el.getAttribute("title") || "הערך לא בפורמט הנכון.";
  if (v.badInput) return "צריך לכתוב מספר.";
  if (v.stepMismatch) return "הערך לא תואם לקפיצות המותרות.";
  return el.validationMessage || "יש לתקן את השדה הזה.";
}
export const fieldLabel = (el: HTMLElement) => ((el as HTMLInputElement).labels?.[0]?.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "שדה").trim().slice(0, 60);

/** הקראת התוכן הראשי של העמוד בקול (TTS של הדפדפן, בעברית אם יש קול עברי) */
export function readPage(rate = 1): "started" | "stopped" | "unsupported" {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return "unsupported";
  const s = window.speechSynthesis;
  if (s.speaking) {
    s.cancel();
    return "stopped";
  }
  const main = document.getElementById("main") ?? document.querySelector("main") ?? document.body;
  const text = (main as HTMLElement).innerText.replace(/\s+/g, " ").trim().slice(0, 12_000);
  const voice = s.getVoices().find((v) => v.lang?.toLowerCase().startsWith("he"));
  // מחלקים למשפטים: מנועי הקראה נעצרים בטקסט ארוך מאוד
  for (const part of text.match(/[^.!?\n]{1,220}[.!?]?/g) ?? []) {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = "he-IL";
    u.rate = rate;
    if (voice) u.voice = voice;
    s.speak(u);
  }
  return "started";
}

/** זמן פקיעה מתוך JWT (ms) או null */
export function tokenExp(token: string | null | undefined): number | null {
  try {
    const p = JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof p.exp === "number" ? p.exp * 1000 : null;
  } catch {
    return null;
  }
}
