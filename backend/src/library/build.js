// שלב 123: בונה פעולות מאגר ממבנה קומפקטי. כל פעולה היא 5 שלבים קבועים, ובכל שלב חלק אחד או יותר.
// חלק: P(שם, דקות, מה אומרים ועושים, ציוד). המספור רציף לאורך כל הפעולה, בפורמט שהתצוגה מפרקת לכרטיסים.
import { KINDS } from "../kinds.js";
import { STAGE_LAYERS, STAGE_NAMES } from "../shared/constants.js";

export const P = (title, min, body, eq = "") => ({ title, min, body, eq });

/** A(סוג, שם, שכבה, ערך, בטיחות, תגיות, אפשרויות, [5 שלבים של חלקים]) */
export function A(kind, title, ageGroup, value, safety, tags, opts, stageParts) {
  if (stageParts.length !== 5) throw new Error(`${title}: חייבים 5 שלבים`);
  let n = 0;
  const equipment = [];
  const stages = stageParts.map((parts, i) => {
    const content = parts
      .map((p) => {
        n += 1;
        if (p.eq) for (const e of p.eq.split(/[,،]\s*/)) if (e && !equipment.includes(e)) equipment.push(e);
        return `חלק ${n}: ${p.title} (${p.min} דק') - ${p.body}${/[.!?]$/.test(p.body) ? "" : "."}${p.eq ? ` ציוד: ${p.eq}.` : ""}`;
      })
      .join("\n");
    return { name: STAGE_NAMES[i], minutes: parts.reduce((s, p) => s + p.min, 0), layer: STAGE_LAYERS[i], content };
  });
  const total = stages.reduce((s, x) => s + x.minutes, 0);
  const base = KINDS[kind].methods;
  const baseTotal = base.reduce((s, m) => s + m.minutes, 0);
  const methods = (opts.methods || base).map((m) => ({ name: m.name, minutes: Math.max(1, Math.round((m.minutes * total) / (opts.methods ? total : baseTotal))) }));
  return {
    kind,
    title,
    author: "צוות הדרכה",
    ageGroup,
    leadingValue: value,
    equipment: equipment.join(", ") || "דפים ועטים",
    safetyNotes: safety,
    tags: [...new Set([...(tags || []), KINDS[kind].label])],
    energeticMode: !!opts.en,
    activeScouting: !!opts.sc,
    methods,
    stages,
    durationMin: total,
  };
}
