"use client";

// שלב 80: פתיחת משחק חי. בחירת שאלות או סט, כל אחד לעצמו או קבוצות, ומחולל קבוצות מאוזנות (בדפדפן בלבד, בלי לשלוח שמות לשרת).
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { HostView } from "@/lib/quiz80";
import { TEAM_NAME_POOL, balanceTeams, parsePeople, teamsToText, type Balanced } from "@/lib/teams80";
import { useAuth, useToast } from "../Providers";
import { Field } from "../ui";
import type { SetOut } from "./Bank";

interface LeagueRow {
  id: number;
  name: string;
  seasonStart: string;
  seasonEnd: string;
}

const PEOPLE_HINT = "דנה 4 2 #ו\nאורי 3 5 #ז\nנועה 5 3 #ו";

/** מחולל הקבוצות. הרשימה לא יוצאת מהמכשיר: לשרת מגיעים רק שמות הקבוצות והסיסמאות, ורק כשפותחים משחק. */
export function TeamBuilder({ onUse }: { onUse?: (names: string[], pass: string[]) => void }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [k, setK] = useState(3);
  const [seed, setSeed] = useState(1);
  const [out, setOut] = useState<Balanced | null>(null);
  const [err, setErr] = useState("");

  const run = (nextSeed: number) => {
    const { people, cut } = parsePeople(text);
    const r = balanceTeams(people, k, nextSeed);
    if ("error" in r) {
      setErr(r.error);
      setOut(null);
      return;
    }
    setErr(cut ? `${cut} שורות נחתכו (המגבלה היא 80 אנשים)` : "");
    setOut(r);
    setSeed(nextSeed);
  };
  const copy = async () => {
    if (!out) return;
    try {
      await navigator.clipboard.writeText(teamsToText(out.teams));
      toast("החלוקה הועתקה");
    } catch {
      toast("לא הצלחנו להעתיק");
    }
  };

  return (
    <section className="card q80-builder" aria-label="מחולל קבוצות מאוזנות">
      <h3>מחולל קבוצות מאוזנות</h3>
      <p className="q80-note">
        כותבים שורה לכל חניך: שם, ואחריו עד שלושה מספרים מ-1 עד 5 (למשל ידע, אנרגיה, ניסיון), ואפשר #תגית כדי שאנשים מאותה שכבה יתפזרו. החלוקה נעשית כאן במכשיר ולא נשמרת בשרת.
      </p>
      <Field label="רשימת האנשים" htmlFor="tb-text">
        <textarea id="tb-text" rows={7} value={text} placeholder={PEOPLE_HINT} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="q80-row q80-wrap">
        <Field label="כמה קבוצות" htmlFor="tb-k">
          <input id="tb-k" type="number" min={2} max={6} value={k} onChange={(e) => setK(Number(e.target.value))} />
        </Field>
        <button type="button" className="btn btn-primary" onClick={() => run(seed)}>
          חלוקה
        </button>
        {out && (
          <button type="button" className="btn" onClick={() => run(seed + 1)}>
            חלוקה אחרת
          </button>
        )}
      </div>
      {err && (
        <p className="error-box" role="alert">
          {err}
        </p>
      )}
      {out && (
        <div className="q80-builder-out" role="status">
          <p className="q80-note">
            גדלים: {out.sizes.join(", ")}.{" "}
            {out.traitGaps.length > 0 ? `פער ממוצע בין הקבוצות בתכונות: ${out.traitGaps.map((g, i) => `תכונה ${i + 1}: ${g}`).join(", ")}.` : "לא הוזנו תכונות, ולכן החלוקה לפי גודל בלבד."}{" "}
            {out.groupClumps ? `יש ${out.groupClumps} מקרים של אנשים מאותה תגית באותה קבוצה.` : ""}
          </p>
          <div className="q80-teamgrid">
            {out.teams.map((t) => (
              <div key={t.name} className="card q80-teamcard">
                <h4>
                  {t.name} <span className="q80-note">סיסמה: <strong dir="ltr">{t.pass}</strong></span>
                </h4>
                <ul>
                  {t.members.map((m) => (
                    <li key={m.name}>{m.name}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="q80-row q80-wrap no-print">
            <button type="button" className="btn" onClick={() => void copy()}>
              העתקת החלוקה
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              הדפסה
            </button>
            {onUse && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onUse(
                    out.teams.map((t) => t.name),
                    out.teams.map((t) => t.pass),
                  );
                  toast("שמות הקבוצות והסיסמאות הועברו לטופס פתיחת המשחק");
                }}
              >
                שימוש בקבוצות האלה במשחק
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function Launch({ selected, onGoBank }: { selected: number[]; onGoBank: () => void }) {
  const { token } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [sets, setSets] = useState<SetOut[]>([]);
  const [leagues, setLeagues] = useState<LeagueRow[]>([]);
  const [title, setTitle] = useState("חידון");
  const [source, setSource] = useState<"selected" | "set">("selected");
  const [setId, setSetId] = useState("");
  const [shuffle, setShuffle] = useState(true);
  const [mode, setMode] = useState<"solo" | "teams">("solo");
  const [teamNames, setTeamNames] = useState<string[]>(["", ""]);
  const [givenPass, setGivenPass] = useState<string[] | null>(null);
  const [passwords, setPasswords] = useState(true);
  const [scoring, setScoring] = useState<"sum" | "avg">("sum");
  const [maxPlayers, setMaxPlayers] = useState(40);
  const [leagueId, setLeagueId] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!token) return;
    void Promise.all([api<{ sets: SetOut[] }>("/api/qz80/sets", { token, cache: "no-store" }), api<{ leagues: LeagueRow[] }>("/api/qz80/leagues", { token, cache: "no-store" })])
      .then(([s, l]) => {
        setSets(s.sets);
        setLeagues(l.leagues);
        if (!selected.length && s.sets.length) setSource("set");
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const count = source === "set" ? (sets.find((s) => String(s.id) === setId)?.count ?? 0) : selected.length;
  const filledTeams = useMemo(() => teamNames.map((n) => n.trim()), [teamNames]);

  const setTeamCount = (n: number) => {
    const c = Math.max(2, Math.min(6, n));
    setGivenPass(null);
    setTeamNames((cur) => Array.from({ length: c }, (_, i) => cur[i] ?? ""));
  };
  const fillNames = () => {
    const pool = [...TEAM_NAME_POOL].sort(() => Math.random() - 0.5);
    setGivenPass(null);
    setTeamNames((cur) => cur.map((n, i) => n.trim() || pool[i]));
  };

  const open = async () => {
    setErr("");
    if (count < 1) {
      setErr(source === "set" ? "בחרו סט" : "לא נבחרו שאלות. בחרו בבנק או עברו לסט שמור");
      return;
    }
    if (mode === "teams" && filledTeams.some((n) => !n)) {
      setErr("כתבו שם לכל קבוצה, או לחצו על \"הצעת שמות\"");
      return;
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = { title: title.trim() || "חידון", shuffle, mode, maxPlayers };
      if (source === "set") body.setId = Number(setId);
      else body.questionIds = selected;
      if (mode === "teams") {
        body.teams = filledTeams;
        body.teamScoring = scoring;
        if (givenPass && givenPass.length === filledTeams.length) body.teamPass = givenPass;
        else if (passwords) body.teamPasswords = true;
        if (leagueId) body.leagueId = Number(leagueId);
      }
      const g = await api<HostView>("/api/qz80/games", { method: "POST", token, body });
      toast("החדר נפתח");
      router.push(`/quiz/host/${g.id}`);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="q80-launch">
      <section className="card" aria-label="פתיחת חדר משחק">
        <h3>פתיחת חדר משחק</h3>
        <p className="q80-note">החניכים נכנסים מהטלפון עם קוד בן 6 תווים, בלי הרשמה ובלי שם אמיתי: רק כינוי. המסך שלכם נשאר שלכם.</p>
        <Field label="שם המשחק" htmlFor="ln-title">
          <input id="ln-title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <fieldset className="q80-fieldset">
          <legend>מאיפה השאלות</legend>
          <label className="q80-check">
            <input type="radio" name="ln-src" checked={source === "selected"} onChange={() => setSource("selected")} /> השאלות שסימנתי בבנק ({selected.length})
          </label>
          <label className="q80-check">
            <input type="radio" name="ln-src" checked={source === "set"} onChange={() => setSource("set")} disabled={!sets.length} /> סט שמור
          </label>
          {source === "set" && (
            <Field label="הסט" htmlFor="ln-set">
              <select id="ln-set" value={setId} onChange={(e) => setSetId(e.target.value)}>
                <option value="">בחרו סט...</option>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.count})
                  </option>
                ))}
              </select>
            </Field>
          )}
          {source === "selected" && selected.length === 0 && (
            <p className="hint">
              עוד לא סימנתם שאלות.{" "}
              <button type="button" className="q80-link" onClick={onGoBank}>
                לבנק השאלות
              </button>
            </p>
          )}
          <label className="q80-check">
            <input type="checkbox" checked={shuffle} onChange={(e) => setShuffle(e.target.checked)} /> לערבב את סדר השאלות
          </label>
        </fieldset>

        <fieldset className="q80-fieldset">
          <legend>צורת משחק</legend>
          <label className="q80-check">
            <input type="radio" name="ln-mode" checked={mode === "solo"} onChange={() => setMode("solo")} /> כל אחד לעצמו
          </label>
          <label className="q80-check">
            <input type="radio" name="ln-mode" checked={mode === "teams"} onChange={() => setMode("teams")} /> קבוצות מול קבוצות
          </label>
        </fieldset>

        {mode === "teams" && (
          <div className="q80-teams-form">
            <div className="q80-row q80-wrap">
              <Field label="כמה קבוצות" htmlFor="ln-k">
                <input id="ln-k" type="number" min={2} max={6} value={teamNames.length} onChange={(e) => setTeamCount(Number(e.target.value))} />
              </Field>
              <button type="button" className="btn btn-small" onClick={fillNames}>
                הצעת שמות
              </button>
            </div>
            {teamNames.map((n, i) => (
              <div key={i} className="q80-opt-row">
                <label htmlFor={`ln-team-${i}`} className="sr-only">
                  שם קבוצה {i + 1}
                </label>
                <input
                  id={`ln-team-${i}`}
                  maxLength={24}
                  placeholder={`קבוצה ${i + 1}`}
                  value={n}
                  onChange={(e) => {
                    setGivenPass(null);
                    setTeamNames((cur) => cur.map((x, j) => (j === i ? e.target.value : x)));
                  }}
                />
                {givenPass?.[i] && (
                  <span className="q80-note">
                    סיסמה <strong dir="ltr">{givenPass[i]}</strong>
                  </span>
                )}
              </div>
            ))}
            <label className="q80-check">
              <input type="checkbox" checked={passwords || !!givenPass} disabled={!!givenPass} onChange={(e) => setPasswords(e.target.checked)} /> סיסמה קצרה לכל קבוצה (כדי שחניך לא יצטרף לקבוצה הלא נכונה)
            </label>
            <fieldset className="q80-fieldset">
              <legend>איך סופרים נקודות לקבוצה</legend>
              <label className="q80-check">
                <input type="radio" name="ln-sc" checked={scoring === "sum"} onChange={() => setScoring("sum")} /> סכום הנקודות של כולם
              </label>
              <label className="q80-check">
                <input type="radio" name="ln-sc" checked={scoring === "avg"} onChange={() => setScoring("avg")} /> ממוצע לשחקן (הוגן כשהקבוצות לא באותו גודל)
              </label>
            </fieldset>
            <Field label="ליגה (לא חובה)" htmlFor="ln-league" hint="תוצאת הקבוצות תיכנס לטבלת העונה">
              <select id="ln-league" value={leagueId} onChange={(e) => setLeagueId(e.target.value)}>
                <option value="">בלי ליגה</option>
                {leagues.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        <Field label="מקסימום שחקנים בחדר" htmlFor="ln-max" hint="עד 60. אפשר להתחיל ב-40, ולהגדיל כשיש צורך">
          <input id="ln-max" type="number" min={2} max={60} value={maxPlayers} onChange={(e) => setMaxPlayers(Math.max(2, Math.min(60, Number(e.target.value) || 2)))} />
        </Field>
        {err && (
          <p className="error-box" role="alert">
            {err}
          </p>
        )}
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void open()}>
          {busy ? "פותחים..." : `פתיחת חדר עם ${count} שאלות`}
        </button>
      </section>

      <TeamBuilder
        onUse={(names, pass) => {
          setMode("teams");
          setTeamNames(names);
          setGivenPass(pass);
        }}
      />
    </div>
  );
}
