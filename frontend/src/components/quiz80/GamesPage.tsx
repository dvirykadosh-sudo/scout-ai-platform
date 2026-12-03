"use client";

// שלב 80: עמוד "משחקים": מחולל פעולת משחק מלאה לפי גיל וזמן, דף חוקים להדפסה, ספריית חימומים ומשחקי היכרות לפי רמת אנרגיה, גלגל מזל וצלילים.
import { useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Field, Skeleton } from "../ui";
import { SoundControl } from "./SoundControl";
import { WheelPanel } from "./WheelPanel";

interface Stage {
  name: string;
  minutes: number;
  text: string;
}
interface Plan {
  title: string;
  game: { id: string; name: string; energy: string; energyHe: string; place: string };
  goal: string;
  summary: string;
  minutes: number;
  groupSize: number;
  teams: { count: number; sizes: number[] };
  rounds: number;
  warmup: { name: string; minutes: number } | null;
  equipment: string[];
  setup: string;
  how: string[];
  rules: string[];
  scoring: string;
  safety: string[];
  adjust: string;
  debrief: string[];
  stages: Stage[];
  note: string;
}
interface Sheet {
  title: string;
  subtitle: string;
  goal: string;
  equipment: string[];
  how: string[];
  rules: string[];
  scoring: string;
  safety: string[];
}
interface PlanOut {
  plan: Plan;
  text: string;
  sheet: Sheet;
}
interface LibItem {
  kind: "warmup" | "icebreaker";
  name: string;
  category: string;
  minutes: number;
  equipment: string;
  how: string;
  energy: "low" | "mid" | "high";
}
interface Catalog {
  energies: { id: string; label: string }[];
  bands: { id: string; label: string }[];
  library: LibItem[];
  games: { id: string; name: string; energy: string; energyHe: string; summary: string }[];
}
const ENERGY_HE: Record<string, string> = { low: "שקט", mid: "בינוני", high: "תנועתי" };
const WHEEL_DEFAULT = "משימה שקטה\nמשימה תנועתית *2\nשאלה לשיחה\nחידה";

function RulesSheet({ s }: { s: Sheet }) {
  return (
    <article className="q80-sheet" aria-label="דף חוקים להדפסה">
      <h2>{s.title}</h2>
      <p className="q80-sheet-sub">{s.subtitle}</p>
      <p>
        <strong>מטרה:</strong> {s.goal}
      </p>
      <h3>ציוד</h3>
      <ul>{s.equipment.map((e) => <li key={e}>{e}</li>)}</ul>
      <h3>איך משחקים</h3>
      <ol>{s.how.map((e) => <li key={e}>{e}</li>)}</ol>
      <h3>חוקים</h3>
      <ul>{s.rules.map((e) => <li key={e}>{e}</li>)}</ul>
      <p>
        <strong>ניקוד:</strong> {s.scoring}
      </p>
      <h3>בטיחות</h3>
      <ul>{s.safety.map((e) => <li key={e}>{e}</li>)}</ul>
    </article>
  );
}

function PlanMaker({ cat }: { cat: Catalog | null }) {
  const { token } = useAuth();
  const toast = useToast();
  const [band, setBand] = useState("10-12");
  const [minutes, setMinutes] = useState(45);
  const [size, setSize] = useState(20);
  const [place, setPlace] = useState("any");
  const [energy, setEnergy] = useState("any");
  const [gameId, setGameId] = useState("");
  const [out, setOut] = useState<PlanOut | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const make = useCallback(
    async (again = false) => {
      setBusy(true);
      setErr("");
      try {
        const body: Record<string, unknown> = { band, minutes, groupSize: size, place, energy };
        if (gameId) body.gameId = gameId;
        if (again && out) body.seed = Math.floor(Math.random() * 2_000_000_000);
        setOut(await api<PlanOut>("/api/qz80/plan", { method: "POST", token, body }));
      } catch (e) {
        setErr(errorMessage(e));
        setOut(null);
      } finally {
        setBusy(false);
      }
    },
    [band, minutes, size, place, energy, gameId, out, token],
  );

  const copy = async () => {
    if (!out) return;
    try {
      await navigator.clipboard.writeText(out.text);
      toast("התוכנית הועתקה");
    } catch {
      toast("לא הצלחנו להעתיק");
    }
  };
  const printSheet = () => {
    const done = () => {
      document.body.classList.remove("q80-sheet-only");
      window.removeEventListener("afterprint", done);
    };
    document.body.classList.add("q80-sheet-only");
    window.addEventListener("afterprint", done);
    window.print();
  };
  const p = out?.plan;

  return (
    <section className="card q80-plan" aria-label="מחולל פעולת משחק">
      <h2>מחולל פעולת משחק</h2>
      <p className="q80-note">בוחרים גיל, זמן וגודל קבוצה, ומקבלים פעולה שלמה: פתיחה, חימום, המשחק עם חוקים, סיכום ושאלות לשיחה. הזמנים מסתכמים בדיוק בזמן שבחרתם.</p>
      <div className="q80-row q80-wrap">
        <Field label="גיל" htmlFor="pm-band">
          <select id="pm-band" value={band} onChange={(e) => setBand(e.target.value)}>
            {(cat?.bands ?? [{ id: "10-12", label: "גילאי 10–12" }]).map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="דקות (20 עד 120)" htmlFor="pm-min">
          <input id="pm-min" type="number" min={20} max={120} step={5} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </Field>
        <Field label="כמה חניכים (4 עד 80)" htmlFor="pm-size">
          <input id="pm-size" type="number" min={4} max={80} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </Field>
        <Field label="מקום" htmlFor="pm-place">
          <select id="pm-place" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="any">לא משנה</option>
            <option value="indoor">בחדר</option>
            <option value="outdoor">בחוץ</option>
          </select>
        </Field>
        <Field label="רמת אנרגיה" htmlFor="pm-energy">
          <select id="pm-energy" value={energy} onChange={(e) => setEnergy(e.target.value)}>
            <option value="any">לא משנה</option>
            <option value="low">שקט</option>
            <option value="mid">בינוני</option>
            <option value="high">תנועתי</option>
          </select>
        </Field>
        <Field label="משחק מסוים (לא חובה)" htmlFor="pm-game">
          <select id="pm-game" value={gameId} onChange={(e) => setGameId(e.target.value)}>
            <option value="">שיבחר בשבילי</option>
            {(cat?.games ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.energyHe})
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="q80-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void make(false)}>
          {busy ? "מרכיבים..." : "הרכבת פעולה"}
        </button>
        {out && !gameId && (
          <button type="button" className="btn" disabled={busy} onClick={() => void make(true)}>
            משחק אחר
          </button>
        )}
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}

      {out && p && (
        <div className="q80-plan-out" aria-live="polite">
          <h3>{p.title}</h3>
          <p>
            <strong>מטרה:</strong> {p.goal}
          </p>
          <p className="q80-note">
            {p.teams.count} קבוצות ({p.teams.sizes.join(", ")}) · {p.rounds === 1 ? "סיבוב אחד" : `${p.rounds} סיבובים`} · אנרגיה: {p.game.energyHe} · סך הכול {p.minutes} דקות
          </p>
          <h4>מבנה הפעולה</h4>
          <ol className="q80-stages">
            {p.stages.map((s) => (
              <li key={s.name}>
                <strong>
                  {s.name} ({s.minutes} דק׳)
                </strong>
                <br />
                {s.text}
              </li>
            ))}
          </ol>
          <div className="q80-two">
            <div>
              <h4>ציוד</h4>
              <ul>{p.equipment.map((e) => <li key={e}>{e}</li>)}</ul>
              <h4>הכנה</h4>
              <p>{p.setup}</p>
            </div>
            <div>
              <h4>בטיחות</h4>
              <ul>{p.safety.map((e) => <li key={e}>{e}</li>)}</ul>
              <h4>התאמה לגיל</h4>
              <p>{p.adjust}</p>
            </div>
          </div>
          <details className="q80-details">
            <summary>איך משחקים, חוקים וניקוד</summary>
            <ol>{p.how.map((e) => <li key={e}>{e}</li>)}</ol>
            <ul>{p.rules.map((e) => <li key={e}>{e}</li>)}</ul>
            <p>
              <strong>ניקוד:</strong> {p.scoring}
            </p>
          </details>
          <p className="q80-note">{p.note}</p>
          <div className="q80-row q80-wrap no-print">
            <button type="button" className="btn" onClick={() => void copy()}>
              העתקת התוכנית
            </button>
            <button type="button" className="btn" onClick={printSheet}>
              הדפסת דף חוקים (עמוד אחד)
            </button>
          </div>
          <RulesSheet s={out.sheet} />
        </div>
      )}
    </section>
  );
}

function Library({ cat }: { cat: Catalog | null }) {
  const { token } = useAuth();
  const [energy, setEnergy] = useState("");
  const [kind, setKind] = useState("");
  const [max, setMax] = useState("");
  const [noEq, setNoEq] = useState(false);
  const [q, setQ] = useState("");
  const [list, setList] = useState<LibItem[] | null>(cat?.library ?? null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!token) return;
    const qs = new URLSearchParams();
    if (energy) qs.set("energy", energy);
    if (kind) qs.set("kind", kind);
    if (max) qs.set("maxMinutes", max);
    if (noEq) qs.set("noEquipment", "1");
    if (q.trim()) qs.set("q", q.trim());
    const t = window.setTimeout(
      () =>
        api<Catalog>(`/api/qz80/catalog?${qs}`, { token })
          .then((r) => {
            setList(r.library);
            setErr("");
          })
          .catch((e) => setErr(errorMessage(e))),
      q ? 250 : 0,
    );
    return () => window.clearTimeout(t);
  }, [token, energy, kind, max, noEq, q]);

  return (
    <section className="card" aria-label="ספריית חימומים ומשחקי היכרות">
      <h2>חימומים ומשחקי היכרות לפי אנרגיה</h2>
      <div className="q80-row q80-wrap" role="search">
        <Field label="חיפוש" htmlFor="lb-q">
          <input id="lb-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Field label="רמת אנרגיה" htmlFor="lb-e">
          <select id="lb-e" value={energy} onChange={(e) => setEnergy(e.target.value)}>
            <option value="">הכול</option>
            <option value="low">שקט (מרגיעים)</option>
            <option value="mid">בינוני</option>
            <option value="high">תנועתי (מעירים)</option>
          </select>
        </Field>
        <Field label="סוג" htmlFor="lb-k">
          <select id="lb-k" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">הכול</option>
            <option value="warmup">חימום ומעבר</option>
            <option value="icebreaker">היכרות</option>
          </select>
        </Field>
        <Field label="עד כמה דקות" htmlFor="lb-m">
          <select id="lb-m" value={max} onChange={(e) => setMax(e.target.value)}>
            <option value="">לא משנה</option>
            <option value="3">3</option>
            <option value="5">5</option>
            <option value="10">10</option>
          </select>
        </Field>
      </div>
      <label className="q80-check">
        <input type="checkbox" checked={noEq} onChange={(e) => setNoEq(e.target.checked)} /> בלי ציוד
      </label>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {!list ? (
        <Skeleton lines={3} inline />
      ) : (
        <>
          <p className="q80-note" role="status">
            {list.length} רעיונות
          </p>
          <ul className="q80-lib">
            {list.map((g) => (
              <li key={`${g.kind}-${g.name}`} className="card">
                <h3>
                  {g.name} <span className="chip">{ENERGY_HE[g.energy]}</span>
                </h3>
                <p className="q80-note">
                  {g.kind === "icebreaker" ? "היכרות" : g.category} · {g.minutes} דק׳ · {g.equipment ? `ציוד: ${g.equipment}` : "בלי ציוד"}
                </p>
                <p>{g.how}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function GamesPage() {
  const { token, ready } = useAuth();
  const reduced = !!useReducedMotion();
  const [cat, setCat] = useState<Catalog | null>(null);
  const [err, setErr] = useState("");
  const [wheel, setWheel] = useState(WHEEL_DEFAULT);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem("maoz.q80.wheel");
      if (v) setWheel(v);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem("maoz.q80.wheel", wheel);
    } catch {
      /* ignore */
    }
  }, [wheel]);
  useEffect(() => {
    if (!token) return;
    api<Catalog>("/api/qz80/catalog", { token })
      .then(setCat)
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);

  if (!ready)
    return (
      <>
        <h1>משחקים לפעולה</h1>
        <Skeleton lines={3} inline />
      </>
    );
  return (
    <>
      <div className="q80-nosheet">
        <h1>משחקים לפעולה</h1>
        <p className="lead">מחולל פעולת משחק, חימומים ומשחקי היכרות לפי רמת אנרגיה, וגלגל מזל. כל המשחקים כאן הם מתכונים כלליים שלא נוסו עם הקבוצה שלכם, ולכן כדאי לעבור עליהם לפני הפעולה.</p>
      </div>
      {!token ? (
        <p className="card q80-nosheet">
          צריך להתחבר כדי להשתמש במחולל. <a href="/login?next=/games">כניסה</a>
        </p>
      ) : (
        <>
          {err && (
            <p className="error-box q80-nosheet" role="alert">
              {err}
            </p>
          )}
          <PlanMaker cat={cat} />
          <div className="q80-nosheet">
            <Library cat={cat} />
            <section className="card" aria-label="גלגל מזל">
              <h2>גלגל מזל</h2>
              <WheelPanel
                text={wheel}
                onText={setWheel}
                reduced={reduced}
                presets={[
                  { label: "משימות קצרות", text: "קפיצה אחת בשקט\nמחיאת כף ותנועה\nשיר בשלושה משפטים\nמחיאה בקצב\nחיוך ענק" },
                  { label: "מי מתחיל", text: "הצד הימני\nהצד השמאלי\nמי שלבוש בכחול *2\nמי שנולד בחורף" },
                ]}
              />
            </section>
            <section className="card" aria-label="צלילים">
              <h2>צלילים</h2>
              <SoundControl />
            </section>
          </div>
        </>
      )}
    </>
  );
}
