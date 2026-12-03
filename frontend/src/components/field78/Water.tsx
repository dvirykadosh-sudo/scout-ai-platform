"use client";

// שלב 78: מחשבון מים לפי חום, משך וגודל קבוצה. הערכה כללית בלבד, לא הנחיה רפואית.
// ללינה בשטח משתמשים בערכי הייחוס של אגף הבטיחות (קישור למסמך), ולא בנוסחה שלנו.
import { useState } from "react";
import { OFFICIAL_LINKS, waterPlan, type Effort } from "@/lib/field78";
import { Field } from "../ui";
import { useField78 } from "./Field78Provider";
import { num } from "./store";

export function Water() {
  const f = useField78();
  const [people, setPeople] = useState("20");
  const [hours, setHours] = useState("3");
  const [temp, setTemp] = useState("");
  const [effort, setEffort] = useState<Effort>("normal");
  const [overnight, setOvernight] = useState(false);
  const [heat, setHeat] = useState(false);

  const t = temp.trim() === "" ? f.tempC : Number(temp);
  const plan = waterPlan({ people: num(people, 1, 500, 20), hours: Math.min(24, Math.max(0.5, Number(hours) || 1)), tempC: Number.isFinite(t as number) ? (t as number) : null, effort, overnight, heatLoad: heat });
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

  return (
    <div className="f69-body">
      <p className="hint">הערכה כללית בלבד, לא הנחיה רפואית. מי שצמא שותה בלי הגבלה, ובמסע או בטיול פועלים לפי מסמך אגף הבטיחות.</p>
      <div className="form-grid">
        <Field label="כמה משתתפים (כולל מדריכים)" htmlFor="wt-people">
          <input id="wt-people" type="number" inputMode="numeric" min={1} max={500} value={people} onChange={(e) => setPeople(e.target.value)} />
        </Field>
        <Field label="כמה שעות בחוץ" htmlFor="wt-hours">
          <input id="wt-hours" type="number" inputMode="decimal" min={0.5} max={24} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
        <Field label="טמפרטורה בצל (°)" htmlFor="wt-temp" hint={f.tempC != null && temp === "" ? `נלקחה מהתחזית: ${f.tempC}°` : "אם לא ידוע, משאירים ריק"}>
          <input id="wt-temp" type="number" inputMode="numeric" min={-10} max={55} value={temp} onChange={(e) => setTemp(e.target.value)} placeholder={f.tempC != null ? String(f.tempC) : ""} />
        </Field>
        <Field label="מאמץ" htmlFor="wt-effort">
          <select id="wt-effort" value={effort} onChange={(e) => setEffort(e.target.value as Effort)} disabled={overnight}>
            <option value="easy">קל (ישיבה, משחקים רגועים)</option>
            <option value="normal">בינוני (משחקי תנועה)</option>
            <option value="hard">גבוה (הליכה ארוכה, ריצה)</option>
          </select>
        </Field>
      </div>
      <fieldset className="f69-fs">
        <legend>לינה בשטח</legend>
        <label className="check">
          <input type="checkbox" checked={overnight} onChange={(e) => setOvernight(e.target.checked)} />
          <span>מחנה לילה (ערכי הייחוס של אגף הבטיחות)</span>
        </label>
        {overnight && (
          <label className="check">
            <input type="checkbox" checked={heat} onChange={(e) => setHeat(e.target.checked)} />
            <span>עומס חום לפי המדד הרשמי</span>
          </label>
        )}
      </fieldset>
      <div className="f78-result" role="status" aria-live="polite">
        <p className="f69-big">
          {fmt(plan.totalL)} ליטר <small>· כ-{plan.bottles} בקבוקים של 1.5 ל׳</small>
        </p>
        <p>
          לכל משתתף {fmt(plan.perPersonL)} ל׳, ועוד {fmt(plan.backupPerPersonL)} ל׳ גיבוי לקבוצה.
        </p>
        <p className="hint">
          {plan.note}{" "}
          <a href={OFFICIAL_LINKS[1].url} target="_blank" rel="noopener noreferrer">
            מסמך אגף הבטיחות
          </a>
        </p>
      </div>
    </div>
  );
}
