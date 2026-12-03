"use client";

// שלב 80: "המשחקים שלי" וליגות עונה (תוצאות קבוצות בלבד, בלי שמות חניכים).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useAuth, useToast } from "../Providers";
import { Confirm, type ConfirmState } from "../cal76/Confirm";
import { Field, Skeleton } from "../ui";

interface GameRow {
  id: number;
  code: string;
  title: string;
  state: "lobby" | "question" | "reveal" | "end";
  mode: "solo" | "teams";
  players: number;
  questions: number;
  leagueId: number | null;
  createdAt: string;
  endedAt: string | null;
}
const STATE_HE: Record<string, string> = { lobby: "ממתין לשחקנים", question: "בשאלה", reveal: "התשובה נחשפה", end: "הסתיים" };
const heDate = (iso: string): string => new Date(iso).toLocaleDateString("he-IL");

export function MyGames() {
  const { token } = useAuth();
  const [rows, setRows] = useState<GameRow[] | null>(null);
  const [openMax, setOpenMax] = useState(5);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!token) return;
    api<{ games: GameRow[]; openMax: number }>("/api/qz80/games", { token, cache: "no-store" })
      .then((r) => {
        setRows(r.games);
        setOpenMax(r.openMax);
      })
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);
  if (err)
    return (
      <p className="error-box" role="alert">
        {err}
      </p>
    );
  if (!rows) return <Skeleton lines={3} inline />;
  const open = rows.filter((g) => g.state !== "end").length;
  return (
    <section aria-label="המשחקים שלי">
      <p className="q80-note">
        {open} חדרים פתוחים (עד {openMax}). הכינויים והתשובות של החניכים נמחקים אוטומטית 30 יום אחרי סיום המשחק.
      </p>
      {rows.length === 0 ? (
        <p className="card">עוד לא פתחתם משחק. בלשונית "פתיחת משחק" אפשר להתחיל.</p>
      ) : (
        <ul className="q80-qlist">
          {rows.map((g) => (
            <li key={g.id} className="card q80-qrow">
              <div className="q80-qbody">
                <p className="q80-qprompt">
                  <Link href={`/quiz/host/${g.id}`}>{g.title}</Link>
                </p>
                <p className="q80-note">
                  {STATE_HE[g.state]} · קוד <span dir="ltr">{g.code}</span> · {g.players} שחקנים · {g.questions} שאלות · {g.mode === "teams" ? "קבוצות" : "אישי"} · {heDate(g.createdAt)}
                </p>
              </div>
              <Link className="btn btn-small" href={`/quiz/host/${g.id}`}>
                {g.state === "end" ? "סיכום" : "כניסה למסוף"}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface Standing {
  name: string;
  place: number;
  points: number;
  games: number;
  best: number;
  avgPerGame: number;
  accuracy: number;
}
interface League {
  id: number;
  name: string;
  seasonStart: string;
  seasonEnd: string;
  games: number;
  standings: Standing[];
}

export function Leagues() {
  const { token } = useAuth();
  const toast = useToast();
  const [rows, setRows] = useState<League[] | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [end, setEnd] = useState(() => new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setRows((await api<{ leagues: League[] }>("/api/qz80/leagues", { token, cache: "no-store" })).leagues);
    } catch (e) {
      setErr(errorMessage(e));
    }
  }, [token]);
  useEffect(() => {
    void load();
  }, [load]);
  const create = async () => {
    setErr("");
    try {
      await api("/api/qz80/leagues", { method: "POST", token, body: { name, seasonStart: start, seasonEnd: end } });
      setName("");
      toast("הליגה נוצרה");
      void load();
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  if (!rows) return err ? <p className="error-box" role="alert">{err}</p> : <Skeleton lines={3} inline />;
  return (
    <section aria-label="ליגות עונה">
      <div className="card">
        <h3>ליגה חדשה</h3>
        <p className="q80-note">ליגה סוכמת תוצאות של קבוצות לאורך עונה. פותחים משחק קבוצות וממקמים אותו בליגה, וכל משחק שמסתיים מוסיף נקודות לטבלה. שמות חניכים לא נשמרים בליגה.</p>
        <div className="q80-row q80-wrap">
          <Field label="שם הליגה" htmlFor="lg-name">
            <input id="lg-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="תחילת העונה" htmlFor="lg-start">
            <input id="lg-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="סוף העונה" htmlFor="lg-end">
            <input id="lg-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        {err && (
          <p className="error-box" role="alert">
            {err}
          </p>
        )}
        <button type="button" className="btn btn-primary" disabled={name.trim().length < 2} onClick={() => void create()}>
          יצירת ליגה
        </button>
      </div>
      {rows.length === 0 && <p className="card">אין עדיין ליגות.</p>}
      {rows.map((lg) => (
        <article key={lg.id} className="card">
          <div className="q80-row q80-wrap q80-between">
            <h3>{lg.name}</h3>
            <button
              type="button"
              className="btn btn-small btn-danger"
              aria-label={`מחיקת הליגה ${lg.name}`}
              onClick={() =>
                setConfirm({
                  title: "למחוק את הליגה?",
                  message: "טבלת העונה תימחק. המשחקים עצמם נשארים.",
                  confirmLabel: "מחיקה",
                  danger: true,
                  run: async () => {
                    try {
                      await api(`/api/qz80/leagues/${lg.id}`, { method: "DELETE", token });
                      void load();
                    } catch (e) {
                      toast(errorMessage(e));
                    }
                  },
                })
              }
            >
              מחיקה
            </button>
          </div>
          <p className="q80-note">
            {heDate(lg.seasonStart)} עד {heDate(lg.seasonEnd)} · {lg.games} משחקים שהסתיימו
          </p>
          {lg.standings.length === 0 ? (
            <p>עוד אין תוצאות. כשמשחק קבוצות שמקושר לליגה יסתיים, הקבוצות יופיעו כאן.</p>
          ) : (
            <div tabIndex={0} role="region" aria-label={`טבלת הליגה ${lg.name}`} className="q80-scroll">
              <table className="q80-table">
                <thead>
                  <tr>
                    <th scope="col">מקום</th>
                    <th scope="col">קבוצה</th>
                    <th scope="col">נקודות</th>
                    <th scope="col">משחקים</th>
                    <th scope="col">ממוצע למשחק</th>
                    <th scope="col">שיא</th>
                    <th scope="col">דיוק</th>
                  </tr>
                </thead>
                <tbody>
                  {lg.standings.map((s) => (
                    <tr key={s.name}>
                      <td>{s.place}</td>
                      <td>{s.name}</td>
                      <td dir="ltr">{s.points}</td>
                      <td>{s.games}</td>
                      <td dir="ltr">{s.avgPerGame}</td>
                      <td dir="ltr">{s.best}</td>
                      <td>{s.accuracy}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      ))}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}
