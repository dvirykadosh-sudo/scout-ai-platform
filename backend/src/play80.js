// שלב 80: ספריית משחקים ומחולל פעולת משחק מלאה.
//  1. תגיות רמת אנרגיה (שקט, בינוני, תנועתי) לחימומים ולמשחקי ההכרות הקיימים (content.js, tools.js). לא שינינו אותם, רק תייגנו.
//  2. שמונה משחקים מלאים שנכתבו ביד (לא בינה מלאכותית), עם חוקים, ציוד, בטיחות והתאמה לגיל, ומחולל שמרכיב מהם פעולה לפי גיל, זמן וגודל קבוצה.
//  3. עמוד חוקים אחד להדפסה.
// הכול טקסט שנכתב מראש, בלי רשת. לא נוסה עם חניכים אמיתיים.
import { WARMUPS } from "./content.js";
import { ICEBREAKERS } from "./tools.js";
import { mulberry32 } from "./qz80-core.js";

export const ENERGY = ["low", "mid", "high"];
export const ENERGY_HE = { low: "שקט", mid: "בינוני", high: "תנועתי" };

/** תיוג ביד לפי שם. מה שלא כאן יורש מהשדה energetic שכבר קיים (תנועתי אם true, שקט אם false). */
const ENERGY_BY_NAME = {
  "קצב במעגל": "mid", "ספירה בלי לדבר": "low", "מי שיש לו, מחליף": "high", "העתק אותי": "mid", "רשימה במעגל": "low", "זוגות מפתיעים": "low",
  "הליכה בשקט למקום חדש": "low", "שלוש מחיאות והחלפה": "mid", "ספירה לאחור מעשרה": "low", "חמש הדקות האחרונות": "low", "יד למעלה": "low", "קוד מחיאות": "mid",
  "שלוש נשימות": "low", "מילה אחת לסיום": "low", "אגודל": "low", "תודה במעגל": "low",
  "שם ותנועה": "mid", "אמת או שקר": "low", "קו הסכמה": "mid", "מי אני, פתק על המצח": "mid", "כדור שמות": "high", "מצא את מה שמשותף": "mid", "בחירה בין שניים": "high",
  "שרשרת סיפור": "low", "ראיון בזוגות": "low", "חפץ שמספר עליי": "low", "מעגל תנועה": "high", "מילה אחת": "low", "שלוש דקות להכיר": "high", "מלחמת אגודלים": "low",
};
export const energyOf = (g) => ENERGY_BY_NAME[g.name] ?? (g.energetic ? "high" : "low");

/** כל החימומים ומשחקי ההכרות עם תגית אנרגיה, לסינון. */
export function playLibrary({ energy, kind, maxMinutes, noEquipment, q } = {}) {
  const all = [
    ...WARMUPS.map((w) => ({ kind: "warmup", name: w.name, category: w.category, minutes: w.minutes, equipment: w.equipment, how: w.how, energy: energyOf(w) })),
    ...ICEBREAKERS.map((w) => ({ kind: "icebreaker", name: w.name, category: "משחק הכרות", minutes: w.minutes, equipment: w.equipment, how: w.how, energy: energyOf(w) })),
  ];
  const needle = String(q ?? "").trim();
  return all.filter((g) => (!energy || g.energy === energy) && (!kind || g.kind === kind) && (!maxMinutes || g.minutes <= maxMinutes) && (!noEquipment || !g.equipment) && (!needle || g.name.includes(needle) || g.how.includes(needle)));
}

// ───────────── שכבות גיל ─────────────

export const BANDS = {
  "7-9": { from: 7, to: 9, label: "גילאי 7–9", teamSize: 4 },
  "10-12": { from: 10, to: 12, label: "גילאי 10–12", teamSize: 6 },
  "13-15": { from: 13, to: 15, label: "גילאי 13–15", teamSize: 6 },
  "16+": { from: 16, to: 18, label: "גיל 16 ומעלה", teamSize: 8 },
};

const n2 = (n) => (n === 1 ? "אחד" : String(n));

/**
 * שמונה משחקים. כל אחד:  ages [מ, עד], group [מינימום, מקסימום], place, roundMin (דקות לסיבוב), ושדות טקסט.
 * equipment(ctx) מחזיר רשימת ציוד לפי מספר הקבוצות.
 */
export const GAMES = [
  {
    id: "relay-tasks", name: "שליחים עם משימות", energy: "high", place: "both", ages: [7, 18], group: [8, 60], roundMin: 8, value: "עבודת צוות ושיתוף פעולה",
    summary: "הקבוצות עומדות בשורות. כל חניך רץ (או הולך מהר) לתחנה, פותר משימה קצרה וחוזר לשורה.",
    equipment: ({ teams }) => [`${teams} סטים של כרטיסי משימה (כרטיס לכל חניך)`, `${teams} קונוסים או חפצים לסימון תחנה`, "שעון עצר או טלפון", "דף ועט לספירת נקודות"],
    setup: "מסמנים קו התחלה ותחנה במרחק של 8 עד 15 מטרים לכל קבוצה (פחות בחדר). כל כרטיס כולל משימה של פחות מדקה: שאלה קצרה, חידה, קשר פשוט או תנועה.",
    how: ["כל קבוצה עומדת בשורה מאחורי קו ההתחלה.", "על האות, החניך הראשון רץ לתחנה, מושך כרטיס, ופותר אותו (לבד או בעזרת שופט).", "אחרי שהמשימה הושלמה חוזרים לשורה וטופחים ליד של הבא בתור.", "הסיבוב נגמר כשכל חברי הקבוצה סיימו. הקבוצה הראשונה מקבלת 3 נקודות, השנייה 2, האחרונות 1."],
    rules: ["רצים בתוך האזור המסומן בלבד.", "אסור לדחוף או לתפוס חבר.", "משימה שלא נפתרה מדלגים עליה אחרי חצי דקה, בלי נקודות עליה.", "השופט מחליט, ובמקרה של ספק הסיבוב חוזר על עצמו."],
    scoring: "נקודות על סדר ההגעה, ונקודת בונוס לקבוצה שפתרה את כל המשימות נכון.",
    safety: ["לבדוק שהרצפה יבשה ושאין מכשולים בדרך.", "בחדר סגור הולכים מהר במקום לרוץ.", "לא משחקים עם נעליים פתוחות או בלי נעליים."],
    younger: "משימות של תנועה בלבד (קפיצות, שיר קצר) ושורות של ארבעה.", older: "משימות של חשיבה וקשרים, ואפשר להוסיף משימה שדורשת שיתוף של שניים מהקבוצה.",
    debrief: ["מה עזר לקבוצה שלכם לסיים מהר?", "מתי היה צריך לחכות לחבר, ואיך זה הרגיש?", "מה הייתם משנים בסיבוב הבא?"],
  },
  {
    id: "ribbon-tag", name: "תופסת סרטים", energy: "high", place: "outdoor", ages: [7, 15], group: [8, 50], roundMin: 5, value: "אסטרטגיה והוגנות",
    summary: "במקום לגעת בחבר, תופסים סרט שתלוי מהמותן. בלי מגע גוף.",
    equipment: ({ groupSize }) => [`${groupSize + 2} סרטי בד או סרטי תלייה למותן (אורך כ-40 ס״מ)`, "חבלים או קונוסים לסימון הגבולות", "שריקה או שעון"],
    setup: "מסמנים מגרש מרובע ברור. כל חניך תוחב סרט בצד המותן כך שחצי ממנו נראה.",
    how: ["שתיים עד ארבע תופסים מקבלים חולצה בצבע אחר (או שרוול שונה).", "התופסים מנסים למשוך סרט של חבר. מי שהסרט שלו נמשך עובר לצד התופסים.", "הסיבוב נגמר כשנשארו שני חניכים עם סרט, או אחרי חמש דקות.", "מחליפים תופסים ומשחקים שוב."],
    rules: ["אסור לאחוז בבגד או בגוף. רק הסרט.", "אסור להחזיק את הסרט בידיים כדי להגן עליו.", "יוצאים מהגבול = נחשב כנתפס.", "מי שנפל, כולם מאטים עד שהוא קם."],
    scoring: "בלי ניקוד. אפשר לספור את מי ששרד הכי הרבה סיבובים.",
    safety: ["מגרש בלי בורות, אבנים וקצוות חדים.", "מתאימים את גודל המגרש למספר המשתתפים.", "מי שרוצה לצאת לשתות יוצא בלי לשאול."],
    younger: "מגרש קטן יותר, והתופסים הם המדריכים בסיבוב הראשון.", older: "מוסיפים משימה: צריך להציל חברים בכך שמחזירים להם סרט אחרי שהם עושים חמש קפיצות.",
    debrief: ["איזו אסטרטגיה עבדה לכם?", "איך הרגשתם כשהפכתם לתופסים?"],
  },
  {
    id: "word-bridge", name: "גשר המילים", energy: "low", place: "indoor", ages: [9, 18], group: [6, 40], roundMin: 7, value: "חשיבה משותפת והקשבה",
    summary: "הקבוצה בונה שרשרת של מילים: כל מילה מתחילה באות שבה נגמרה המילה הקודמת, בנושא שנבחר.",
    equipment: ({ teams }) => [`${teams} דפי נייר גדולים ועט לכל קבוצה`, "שעון עצר", "רשימת נושאים (למשל: בעלי חיים, מקומות בארץ, ציוד טיולים)"],
    setup: "מכריזים נושא. כל קבוצה יושבת במעגל קטן סביב דף.",
    how: ["חבר ראשון כותב מילה בנושא.", "החבר הבא כותב מילה בנושא שמתחילה באות האחרונה של המילה הקודמת.", "ממשיכים במעגל עד שנגמרות 90 שניות.", "קבוצה מקבלת נקודה על כל מילה תקינה. מילה שחוזרת, נפסלת."],
    rules: ["אי אפשר לדלג, אבל אפשר לבקש עזרה מהקבוצה.", "המדריך שופט מילים שיש עליהן ויכוח.", "מילה בשפה זרה אינה נספרת, אלא אם הוסכם אחרת."],
    scoring: "נקודה לכל מילה, בונוס של 3 נקודות למילה שלא כתבה אף קבוצה אחרת.",
    safety: ["אין צורך בציוד מסוכן. כדאי לדאוג שכל חניך מקבל תור, גם השקטים."],
    younger: "בלי הגבלת אות: רק מילים בנושא.", older: "אות פותחת ואות סוגרת בנושא, ומוסיפים נושא שמצריך ידע מהפעולה.",
    debrief: ["איך תיאמתם מי כותב מה?", "מה קרה כשנתקעתם?"],
  },
  {
    id: "paper-tower", name: "מגדל עיתונים", energy: "low", place: "indoor", ages: [8, 18], group: [6, 48], roundMin: 15, value: "תכנון, יצירתיות וחלוקת תפקידים",
    summary: "כל קבוצה בונה את המגדל הגבוה והיציב ביותר מעיתונים וסרט הדבקה.",
    equipment: ({ teams }) => [`${teams * 10} דפי עיתון`, `${teams} גלילי סרט הדבקה`, `${teams} מדי אורך או סרט מדידה`, "שעון עצר"],
    setup: "כל קבוצה מקבלת אותו סט ציוד על שולחן או על הרצפה. מסמנים אזור בנייה לכל קבוצה.",
    how: ["שלוש דקות תכנון בלי לגעת בציוד.", "תשע דקות בנייה.", "מודדים כל מגדל. המגדל צריך לעמוד לבד חצי דקה.", "בסיום, כל קבוצה מספרת מה שינתה במהלך הבנייה."],
    rules: ["המגדל עומד על הרצפה בלבד.", "אסור להחזיק את המגדל בזמן המדידה.", "ציוד נוסף לא מתקבל."],
    scoring: "נקודה לכל 10 ס״מ של גובה, ובונוס על מגדל שעמד בלי סיוע.",
    safety: ["לא לטפס על כיסאות כדי להגיע גבוה.", "משתמשים במספריים רק אם יש ציוד מתאים לגיל."],
    younger: "מגדל שמותר להשעין על קיר או על שולחן, ובלי תכנון מראש.", older: "מוסיפים אילוץ: המגדל צריך לשאת חפץ קל בראשו, למשל כדור טניס.",
    debrief: ["איך חילקתם תפקידים?", "מה היה הרגע שבו הבנתם שהתכנית לא עובדת?"],
  },
  {
    id: "mime-chain", name: "פנטומימה בשרשרת", energy: "mid", place: "both", ages: [7, 18], group: [8, 40], roundMin: 8, value: "תקשורת בלי מילים",
    summary: "הודעה עוברת בקבוצה בלי מילים, מחבר לחבר, ואחרון השורה צריך לנחש מה הייתה.",
    equipment: ({ teams }) => [`${teams} כרטיסי מילים בכל סיבוב (מילה או ביטוי פשוט)`, "שעון עצר"],
    setup: "הקבוצות עומדות בשורה, כולם עם הפנים לאחור חוץ מהראשון.",
    how: ["המדריך מראה לחבר הראשון בכל קבוצה כרטיס עם מילה.", "הוא טופח על כתף של השני ומציג לו את המילה בתנועות בלבד.", "ההודעה עוברת לאחור עד לאחרון, שמנחש בקול.", "בסיבוב הבא האחרון עובר לראש השורה."],
    rules: ["בלי קולות ובלי מילים.", "לא מצביעים על חפצים בחדר.", "ניחוש אחד לכל סיבוב."],
    scoring: "3 נקודות על ניחוש נכון, נקודה על מילה שהתקרבה למשמעות.",
    safety: ["שומרים מרחק בין השורות.", "טפיחה על הכתף עדינה בלבד, ומי שלא רוצה, מצביע בקול נמוך."],
    younger: "מילים של בעלי חיים ופעולות מוכרות.", older: "ביטויים וסיפורים קצרים מתוך הפעולה.",
    debrief: ["מה אבד בדרך?", "מה עשיתם כדי להבין אחד את השני?"],
  },
  {
    id: "treasure-hunt", name: "מצוד רמזים", energy: "high", place: "outdoor", ages: [8, 18], group: [8, 60], roundMin: 20, value: "התמצאות, עבודת צוות ואחריות",
    summary: "כל קבוצה מקבלת רמז ראשון ופותרת רמזים שמובילים זה לזה עד למטמון.",
    equipment: ({ teams }) => [`${teams} סטים של 5 רמזים כתובים (בצבע שונה לכל קבוצה)`, "מעטפות או מכסים לרמזים", `${teams} מטמונים קטנים (למשל סוכריות או מדבקות)`, "מפה או סימון של גבולות האזור", "שריקה"],
    setup: "מסתירים את הרמזים באזור מוגדר ובטוח לפני שהחניכים מגיעים, בסדר שונה לכל קבוצה כדי שלא ייפגשו בנקודה אחת.",
    how: ["כל קבוצה מקבלת רמז ראשון ופותרת אותו יחד.", "בכל נקודה לוקחים רק את הרמז בצבע שלהם.", "הקבוצה צריכה להישאר ביחד, ואחד מהם מוביל והשאר ממשיכים לפי תורות.", "בסוף כולם חוזרים לנקודת האיסוף, גם אם המטמון לא נמצא."],
    rules: ["לא יוצאים מהאזור המסומן.", "הקבוצה נשארת יחד כל הזמן.", "לא מזיזים רמזים של קבוצות אחרות.", "שריקה ארוכה אומרת לחזור מיד."],
    scoring: "נקודות לפי סדר ההגעה למטמון, ובונוס לקבוצה שהחזירה את כל הרמזים למקומם.",
    safety: ["מדריך בכל אזור, או אזור שמדריכים רואים מכל נקודה בו.", "לא מסתירים רמזים גבוה או בקרבת מים, כבישים ובורות.", "בחום: מים לכולם לפני שמתחילים."],
    younger: "שלושה רמזים, ומדריך מלווה כל קבוצה.", older: "רמזים שדורשים ידע מהפעולה, והתנהלות עצמאית בתוך אזור גדול יותר.",
    debrief: ["איך החלטתם מי מוביל?", "איזה רמז היה הכי קשה, ומה עזר לפתור אותו?"],
  },
  {
    id: "trust-walk", name: "הליכה בעיניים עצומות", energy: "low", place: "both", ages: [11, 18], group: [8, 40], roundMin: 12, value: "אמון ואחריות",
    summary: "בזוגות, אחד עוצם עיניים והשני מוביל אותו בקול בלבד בין מכשולים רכים.",
    equipment: ({ groupSize }) => [`${Math.ceil(groupSize / 2)} כיסויי עיניים (או חולצות)`, "חפצים רכים לסימון מכשולים (תיקים, בקבוקים קלים, קונוסים)", "חבל או סרט לסימון גבולות"],
    setup: "מסמנים אזור שטוח, נקי ומוגדר. מפזרים מכשולים נמוכים ורכים בלבד.",
    how: ["זוגות: אחד עוצם עיניים והשני מוביל בהוראות בקול (שמאלה, ישר, עצור).", "הולכים לאט בין המכשולים עד לקו הסיום.", "מחליפים תפקידים ומשחקים שוב.", "משחקים בשקט, כדי שכל זוג ישמע את עצמו."],
    rules: ["הולכים בקצב הליכה איטי בלבד.", "המוביל לא נוגע בחבר אלא אם הוא מבקש.", "מי שמרגיש לא נעים, פותח עיניים וזה בסדר גמור.", "אף אחד לא מחייב אחר להשתתף."],
    scoring: "בלי ניקוד.",
    safety: ["אזור שטוח, בלי מדרגות, אבנים או מכשולים גבוהים.", "מדריך משגיח על הזוגות, בעיקר על מי שנראה מתוח.", "המשחק אינו מתאים לילד שיש לו חרדה מהחשכה, ואפשר להציע לו להיות מוביל."],
    younger: "בגיל 11–12 משחקים בזוגות סמוכים באותו אזור קטן, ומדריך משגיח על כל שלושה זוגות.", older: "מוסיפים נושא לשיחה על אמון בקבוצה אחרי המשחק, ומאפשרים לבחור מי מוביל.",
    debrief: ["איך הרגשתם כשהובילו אתכם?", "מה עזר לכם לסמוך על המוביל?", "איך אפשר להוביל כך שיהיה נעים?"],
  },
  {
    id: "balloon-keep", name: "הבלון לא נופל", energy: "mid", place: "indoor", ages: [7, 12], group: [6, 36], roundMin: 6, value: "שיתוף פעולה וספירה משותפת",
    summary: "כל הקבוצה מחזיקה בלון באוויר ומנסה לשבור את השיא של עצמה.",
    equipment: ({ teams }) => [`${teams * 2} בלונים מנופחים (ועוד כמה רזרביים)`, "שעון עצר", "לוח או דף לרישום שיאים"],
    setup: "כל קבוצה עומדת במעגל רופף עם בלון אחד. אין צורך בציוד נוסף.",
    how: ["על האות, מנפנפים בלון באוויר ומונים בקול כל נגיעה.", "הבלון נפל? מתחילים לספור מחדש.", "כל קבוצה מנסה לשבור את השיא שלה בסיבוב הבא.", "בסיבוב האחרון כל קבוצה מוסיפה בלון שני."],
    rules: ["כל חניך נוגע בבלון בתורו ולא פעמיים ברצף.", "נוגעים בבלון בכפות הידיים בלבד.", "בלון שהתפוצץ מוחלף בשקט, בלי שמחה לאיד."],
    scoring: "מספר הנגיעות הגבוה ביותר ברצף. מתחרים בשיא של עצמכם ולא בקבוצה אחרת.",
    safety: ["לבדוק שאין בקבוצה ילד עם אלרגיה ללטקס, ובמקרה כזה משתמשים בכדור קל מנייר.", "מנקים בלונים שהתפוצצו מיד כדי שלא יינשכו או ייבלעו."],
    younger: "קבוצות של ארבעה וספירה קולנית בעזרת המדריך.", older: "בגיל 12 מוסיפים בלון שני ואוסרים נגיעה פעמיים ברצף של אותו חניך.",
    debrief: ["מה עזר לכם להחזיק את הבלון?", "איך עזרתם לחבר שהפסיד נקודה?"],
  },
];

const balanceTeams = (groupSize, size) => {
  const count = Math.max(2, Math.min(6, Math.round(groupSize / size)));
  const base = Math.floor(groupSize / count);
  const extra = groupSize % count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
};

/** האם משחק מתאים לבקשה. מחזיר רשימת סיבות לדחייה (ריקה = מתאים). */
export function whyNot(g, { band, groupSize, place, energy }) {
  const b = BANDS[band];
  const why = [];
  if (g.ages[0] > b.to || g.ages[1] < b.from) why.push("לא מתאים לגיל");
  if (groupSize < g.group[0]) why.push("קבוצה קטנה מדי");
  if (groupSize > g.group[1]) why.push("קבוצה גדולה מדי");
  if (place && place !== "any" && g.place !== "both" && g.place !== place) why.push(place === "indoor" ? "המשחק בחוץ" : "המשחק בפנים");
  if (energy && energy !== "any" && g.energy !== energy) why.push("רמת אנרגיה אחרת");
  return why;
}

/**
 * מחולל פעולת משחק מלאה. מחזיר מבנה (שלבים עם דקות שמסתכמות בדיוק לזמן שביקשתם), חוקים, ציוד, בטיחות והתאמה לגיל.
 * אם אף משחק לא מתאים, מחזיר { error, reasons } עם הסבר לכל משחק.
 */
export function buildGamePlan({ band = "10-12", minutes = 45, groupSize = 20, place = "any", energy = "any", gameId, seed = 1 } = {}) {
  if (!BANDS[band]) return { error: "שכבת גיל לא מוכרת" };
  const total = Math.round(Number(minutes));
  if (!Number.isFinite(total) || total < 20 || total > 120) return { error: "הזמן צריך להיות בין 20 ל-120 דקות" };
  const size = Math.round(Number(groupSize));
  if (!Number.isFinite(size) || size < 4 || size > 80) return { error: "גודל הקבוצה צריך להיות בין 4 ל-80" };
  const req = { band, groupSize: size, place, energy };
  const eligible = GAMES.filter((g) => !whyNot(g, req).length && (g.roundMin <= total - 12));
  const pick = gameId ? GAMES.find((g) => g.id === gameId) : undefined;
  if (gameId && !pick) return { error: "המשחק לא נמצא" };
  const reasons = GAMES.map((g) => ({ id: g.id, name: g.name, why: whyNot(g, req).concat(g.roundMin > total - 12 ? ["צריך יותר זמן"] : []) })).filter((r) => r.why.length);
  const game = pick ?? (eligible.length ? eligible[Math.floor(mulberry32(seed >>> 0 || 1)() * eligible.length)] : null);
  if (!game) return { error: "אין משחק שמתאים לשילוב הזה. נסו לשנות מקום או רמת אנרגיה", reasons };
  if (pick && (whyNot(pick, req).length || pick.roundMin > total - 12)) return { error: `המשחק "${pick.name}" לא מתאים: ${whyNot(pick, req).concat(pick.roundMin > total - 12 ? ["צריך יותר זמן"] : []).join(", ")}`, reasons };

  const b = BANDS[band];
  const sizes = balanceTeams(size, b.teamSize);
  const ctx = { teams: sizes.length, groupSize: size };
  // חימום קצר לפני המשחק כשיש זמן, ברמת אנרגיה שמתאימה (שקט למשחק שקט, תנועתי למשחק תנועתי)
  const wantWarm = total >= 40;
  const warmPool = playLibrary({ kind: "warmup", maxMinutes: 4, noEquipment: true }).filter((w) => w.category === "חימום" && (game.energy === "high" ? w.energy !== "high" : w.energy !== "low" || game.energy === "low"));
  const warm = wantWarm && warmPool.length ? warmPool[Math.floor(mulberry32((seed >>> 0 || 1) + 7)() * warmPool.length)] : null;
  const opening = 5;
  const closing = total >= 60 ? 8 : 6;
  const warmMin = warm ? warm.minutes : 0;
  const play = total - opening - closing - warmMin;
  const rounds = Math.max(1, Math.min(6, Math.floor(play / game.roundMin)));
  const stages = [{ name: "פתיחה והסבר", minutes: opening, text: `מכנסים את הקבוצה, מציגים את המטרה (${game.value}), ומחלקים ל-${sizes.length} קבוצות: ${sizes.map(n2).join(", ")} חניכים בכל קבוצה. מסבירים את החוקים ומראים סיבוב דוגמה אחד.` }];
  if (warm) stages.push({ name: `חימום: ${warm.name}`, minutes: warmMin, text: warm.how });
  const roundsText = rounds === 1 ? `סיבוב אחד של בערך ${play} דקות.` : `${rounds} סיבובים, בערך ${Math.round(play / rounds)} דקות כל אחד, עם החלפת תפקידים בין הסיבובים.`;
  stages.push({ name: `המשחק: ${game.name}`, minutes: play, text: `${roundsText} ${game.summary}` });
  stages.push({ name: "סיכום ושיחה", minutes: closing, text: `מתכנסים במעגל. שאלות לשיחה: ${game.debrief.map((q, i) => `${i + 1}) ${q}`).join(" ")}` });
  const sum = stages.reduce((s, x) => s + x.minutes, 0);
  const adjust = band === "7-9" ? game.younger : band === "10-12" ? `לצעירים בקבוצה: ${game.younger} לבוגרים בקבוצה: ${game.older}` : game.older;
  return {
    title: `${game.name} (${b.label}, ${total} דקות)`,
    game: { id: game.id, name: game.name, energy: game.energy, energyHe: ENERGY_HE[game.energy], place: game.place },
    goal: game.value,
    summary: game.summary,
    band,
    minutes: sum,
    groupSize: size,
    teams: { count: sizes.length, sizes },
    rounds,
    warmup: warm ? { name: warm.name, minutes: warm.minutes } : null,
    equipment: game.equipment(ctx),
    setup: game.setup,
    how: game.how,
    rules: game.rules,
    scoring: game.scoring,
    safety: game.safety,
    adjust,
    debrief: game.debrief,
    stages,
    note: "המשחק נכתב כמתכון כללי ולא נוסה עם הקבוצה שלכם. עברו עליו לפני הפעולה והתאימו למקום ולחניכים.",
  };
}

/** עמוד חוקים אחד להדפסה (בלי אלמנטים של אתר). */
export function rulesSheet(plan) {
  return {
    title: plan.game.name,
    subtitle: `${BANDS[plan.band].label} · ${plan.teams.count} קבוצות · בערך ${plan.minutes} דקות`,
    goal: plan.goal,
    equipment: plan.equipment,
    how: plan.how,
    rules: plan.rules,
    scoring: plan.scoring,
    safety: plan.safety,
  };
}

/** טקסט להעתקה (וואטסאפ, מייל, מסמך). */
export function planToText(plan) {
  const L = [];
  L.push(plan.title, "");
  L.push(`מטרה: ${plan.goal}`);
  L.push(`${plan.teams.count} קבוצות (${plan.teams.sizes.join(", ")}) · ${plan.rounds === 1 ? "סיבוב אחד" : `${plan.rounds} סיבובים`} · רמת אנרגיה: ${plan.game.energyHe}`, "");
  L.push("מבנה:");
  for (const s of plan.stages) L.push(`• ${s.name} (${s.minutes} דק׳): ${s.text}`);
  L.push("", "ציוד:", ...plan.equipment.map((e) => `• ${e}`));
  L.push("", "הכנה:", plan.setup);
  L.push("", "איך משחקים:", ...plan.how.map((e, i) => `${i + 1}. ${e}`));
  L.push("", "חוקים:", ...plan.rules.map((e) => `• ${e}`));
  L.push("", `ניקוד: ${plan.scoring}`);
  L.push("", "בטיחות:", ...plan.safety.map((e) => `• ${e}`));
  L.push("", `התאמה לגיל: ${plan.adjust}`);
  return L.join("\n");
}
