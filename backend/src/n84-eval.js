// שלב 84: מדד הדיוק הלא מקוון. מריץ את 200 שאלות הזהב דרך מעוז במצב מקומי (בלי AI, בלי משתמש), ומחזיר דיוק כולל ולפי קטגוריה.
import { GOLDEN } from "./n84-golden.js";
import { gradeAnswer } from "./n84-core.js";

export async function runGolden(smart, { items = GOLDEN } = {}) {
  const byCat = {};
  const misses = [];
  let ok = 0;
  for (const item of items) {
    const r = await smart.ask({ question: item.q, user: null, mode: "local" });
    const pass = gradeAnswer(item, r);
    const c = (byCat[item.category] ??= { total: 0, ok: 0 });
    c.total++;
    if (pass) {
      ok++;
      c.ok++;
    } else misses.push({ q: item.q, category: item.category, expected: [].concat(item.topic ?? []).join("|"), got: r.topic });
  }
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return { total: items.length, ok, accuracy: pct(ok, items.length), byCategory: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, { ...v, accuracy: pct(v.ok, v.total) }])), misses };
}
