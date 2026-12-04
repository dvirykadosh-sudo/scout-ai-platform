// שלב 123: מאגר של 100 פעולות מוכנות מכל הסוגים. מתווסף למאגר החי בלי לגעת בקיים (לפי שם, רק פעולות זרע).
import { insertActivity } from "../activities.js";
import { MIDOT } from "../shared/constants.js";
import { PEAK } from "./peak.js";
import { CONTENT } from "./content.js";
import { VALUE } from "./value.js";
import { INTRO, SUMMARY } from "./intro.js";
import { SOCIAL } from "./social.js";
import { FIELD } from "./field.js";
import { EXTRA as WINTER } from "./extra.js";
import { MORE } from "./extra2.js";
import { QUICK } from "./quick.js";
import { HOLIDAYS } from "./holidays.js";
import { JOURNEYS } from "./journeys.js";
import { LAYERS } from "./layers.js";
import { applyTextFixes } from "./fixes.js";

export const LIBRARY = [...PEAK, ...CONTENT, ...VALUE, ...INTRO, ...SUMMARY, ...SOCIAL, ...FIELD];
// שלב 131: תוספת עונתית (חנוכה וחורף). שלב 133: עוד 27 פעולות (חגי תשרי, שכבות צעירות ובוגרות, נושאים).
// שלב 138: 31 פעולות לשכבות שהיו דלילות (ג', יא', יב'). שלב 137: 12 מסעות ארוכים. שלב 136: 28 פעולות למועדי השנה (כל חג מרכזי מגיע ל-3 פעולות לפחות). שלב 135: 20 פעולות רבע שעה (15 עד 30 דקות). נשמרות בנפרד כדי שה-100 המקוריים יישארו כמות.
export const EXTRA = [...WINTER, ...MORE, ...QUICK, ...HOLIDAYS, ...JOURNEYS, ...LAYERS];

const conclusion = (value) => `הסיכום מחבר בין "${value}" לבין ${MIDOT.d.label} (${MIDOT.d.text}) ו${MIDOT.h.label} (${MIDOT.h.text}).`;

/**
 * מוסיף למאגר כל פעולה מהספרייה שעוד לא קיימת (לפי שם). מחזיר כמה נוספו. כבוי עם LIBRARY_SEED=0.
 * שלב 139: אחרי ההוספה מחיל תיקוני איות מדויקים על פעולות זרע שכבר היו במאגר (library/fixes.js).
 */
export function ensureLibrary(db, env = process.env) {
  if (env.LIBRARY_SEED === "0") return 0;
  const has = db.prepare("SELECT 1 FROM activities WHERE title = ? AND is_seed = 1");
  let added = 0;
  for (const a of [...LIBRARY, ...EXTRA]) {
    if (has.get(a.title)) continue;
    const stages = a.stages.map((s) => ({ ...s }));
    stages[4].content = `${stages[4].content} ${conclusion(a.leadingValue)}`;
    insertActivity(db, { ...a, stages, tribe: "שבט מעוז", battalion: "", groupSize: 20, conclusionNote: conclusion(a.leadingValue), isSeed: true });
    added += 1;
  }
  applyTextFixes(db);
  return added;
}
