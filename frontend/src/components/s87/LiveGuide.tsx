"use client";

// שלב 87: מדריך סגנון חי. הערכים נקראים מה-CSS של האתר עצמו ברגע הצפייה (getComputedStyle), ולכן תמיד מסונכרנים עם הקוד,
// בכל מצב תצוגה. לצד כל צבע טקסט מוצגת הניגודיות מול הרקע, ולערכת השבט מוצגת בדיקת הניגודיות האוטומטית.
import { useEffect, useState } from "react";
import { Skeleton } from "../ui";
import { paletteReport, tribeOrDefault } from "@/lib/lux/tribe";
import { useUndo } from "./useUndo";
import { Empty, ErrorBox } from "./States";

export const TOKENS = {
  colors: ["--text", "--muted", "--accent", "--danger", "--mint", "--pal-a", "--pal-wb"],
  space: ["--s87-space-1", "--s87-space-2", "--s87-space-3", "--s87-space-4", "--s87-space-5", "--s87-space-6"],
  radius: ["--s87-radius-sm", "--s87-radius-md", "--s87-radius-lg"],
  text: ["--s87-text-sm", "--s87-text-base", "--s87-text-lg", "--s87-text-xl", "--s87-text-2xl"],
} as const;

const rgb = (c: string): [number, number, number] | null => {
  const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const lum = ([r, g, b]: [number, number, number]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: [number, number, number], b: [number, number, number]) => {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

export function LiveGuide() {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [contrast, setContrast] = useState<Record<string, number>>({});
  const [pal, setPal] = useState<ReturnType<typeof paletteReport>>([]);
  const [gone, setGone] = useState(false);
  const undo = useUndo();
  useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      const v: Record<string, string> = {};
      for (const k of Object.values(TOKENS).flat()) v[k] = cs.getPropertyValue(k).trim();
      setVals(v);
      // ניגודיות: צובעים אלמנט זמני בכל צבע ומודדים מול רקע הכרטיס
      const probe = document.createElement("span");
      const host = document.querySelector("main .card") ?? document.body;
      host.appendChild(probe);
      const bg = rgb(getComputedStyle(host).backgroundColor) ?? rgb(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0];
      const c: Record<string, number> = {};
      for (const k of TOKENS.colors) {
        probe.style.color = `var(${k})`;
        const fg = rgb(getComputedStyle(probe).color);
        if (fg) c[k] = Math.round(ratio(fg, bg) * 10) / 10;
      }
      probe.remove();
      setContrast(c);
      setPal(paletteReport(tribeOrDefault()));
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-palette", "data-fs"] });
    return () => mo.disconnect();
  }, []);
  return (
    <>
      <section className="card" aria-labelledby="sg-live">
        <h2 id="sg-live" className="section-title">טוקנים חיים</h2>
        <p className="hint">הערכים נקראים עכשיו מה-CSS של האתר, במצב התצוגה הנוכחי. ניגודיות מעל 4.5 עוברת AA.</p>
        <div className="s87-table-wrap">
          <table className="i81-table s87-tokens">
            <caption>צבעי טקסט וניגודיות מול רקע הכרטיס</caption>
            <thead>
              <tr>
                <th scope="col">טוקן</th>
                <th scope="col">ערך</th>
                <th scope="col">ניגודיות</th>
              </tr>
            </thead>
            <tbody>
              {TOKENS.colors.map((k) => (
                <tr key={k}>
                  <td dir="ltr">
                    <span className="sg-swatch" style={{ background: `var(${k})` }} aria-hidden="true" /> {k}
                  </td>
                  <td dir="ltr">{vals[k] || "—"}</td>
                  <td>{contrast[k] ? `${contrast[k]}:1 ${contrast[k] >= 4.5 ? "✓" : "⚠️ לטקסט גדול בלבד"}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>רווחים, רדיוסים וטיפוגרפיה</h3>
        <ul className="s87-scale">
          {TOKENS.space.map((k) => (
            <li key={k}>
              <span className="s87-bar" style={{ inlineSize: `var(${k})` }} aria-hidden="true" />
              <code dir="ltr">{k}</code> {vals[k]}
            </li>
          ))}
          {TOKENS.radius.map((k) => (
            <li key={k}>
              <span className="s87-rad" style={{ borderRadius: `var(${k})` }} aria-hidden="true" />
              <code dir="ltr">{k}</code> {vals[k]}
            </li>
          ))}
          {TOKENS.text.map((k) => (
            <li key={k} style={{ fontSize: `var(${k})` }}>
              <code dir="ltr">{k}</code> שבט מעוז
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-labelledby="sg-pal">
        <h2 id="sg-pal" className="section-title">בדיקת ניגודיות לערכת השבט</h2>
        <ul className="plain-list">
          {pal.map((r) => (
            <li key={r.name}>
              <span>
                {r.ok ? "✓" : "✕"} {r.name}: {r.ratio}:1
              </span>
            </li>
          ))}
        </ul>
        <p className="hint">ערכה שלא עוברת לא מוחלת באתר, וחוזרים לצבעי ברירת המחדל.</p>
      </section>
      <section className="card" aria-labelledby="sg-states">
        <h2 id="sg-states" className="section-title">טעינה, ריק, שגיאה וביטול</h2>
        <Skeleton lines={2} inline label="דוגמת טעינה" />
        <Empty title="עוד אין כאן פעולות" action={{ label: "פעולה חדשה", href: "/new" }}>
          משפט אחד שאומר מה חסר, ופעולה אחת שמציעה מה עושים עכשיו.
        </Empty>
        <ErrorBox error={new Error("דוגמה")} title="דוגמת שגיאה" onRetry={() => {}} />
        <p>
          {gone ? (
            <span>הפריט נמחק (עד שיעבור זמן הביטול)</span>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => undo({ message: "פריט הדוגמה נמחק", hide: () => setGone(true), restore: () => setGone(false), commit: async () => {} })}
            >
              מחיקת פריט דוגמה (עם ביטול)
            </button>
          )}
        </p>
      </section>
    </>
  );
}
