// שלב 80: חידון "בלי אינטרנט". רץ כולו על המכשיר של המדריך, בלי שרת ובלי טלפונים של חניכים.
// המדריך מציג שאלה, הקבוצות עונות בקול או על דף, והוא מסמן אילו קבוצות צדקו. הניקוד נשמר במכשיר (localStorage) וחוזר אחרי רענון.
// הלוגיקה כאן טהורה. תחביר "מחיק" וללא ייבוא מקבצים אחרים.

export interface LocalQ {
  prompt: string;
  options: string[];
  /** אינדקס התשובה הנכונה בתוך options, או -1 כשאין (שאלת מספר או סידור: התשובה בטקסט) */
  right: number;
  /** טקסט התשובה להצגה בחשיפה */
  answerText: string;
  explain: string;
  secs: number;
  topic: string;
}
export interface LocalTeam {
  name: string;
  points: number;
}
export interface LocalGame {
  v: 1;
  title: string;
  questions: LocalQ[];
  teams: LocalTeam[];
  qi: number;
  phase: "ready" | "question" | "reveal" | "end";
  /** מי צדק בשאלה הנוכחית (כדי שאפשר לבטל סימון) */
  marked: number[];
  /** כמה נקודות שווה תשובה נכונה */
  worth: number;
  /** היסטוריה לביטול הפעולה האחרונה: צילומי ניקוד */
  undo: { qi: number; points: number[]; marked: number[] }[];
}

export const CACHE_KEY = "maoz.qz80.cache";
export const GAME_KEY = "maoz.qz80.local";
export const CACHE_MAX = 80;

/** שאלה מהבנק (כפי שהשרת מחזיר) → שאלה מקומית. מקבל אובייקט רחב כדי שלא נצטרך לייבא טיפוסים. */
export function toLocal(q: { kind: string; prompt: string; options: string[]; answer: unknown; secs: number; explain: string; topic: string }): LocalQ {
  let right = -1;
  let answerText = "";
  if (q.kind === "mcq" || q.kind === "tf") {
    right = Number(q.answer);
    answerText = q.options[right] ?? "";
  } else if (q.kind === "order") {
    answerText = q.options.join(" ← ");
  } else if (q.kind === "number") {
    const a = q.answer as { value?: number; tol?: number };
    answerText = `${a?.value ?? ""}${a?.tol ? ` (עד ${a.tol} הפרש)` : ""}`;
  }
  return { prompt: q.prompt, options: q.kind === "order" || q.kind === "number" ? [] : q.options.slice(), right, answerText, explain: q.explain, secs: q.secs, topic: q.topic };
}

export function newLocalGame(title: string, questions: LocalQ[], teamNames: string[], worth = 100): LocalGame | { error: string } {
  const names = teamNames.map((n) => n.trim().slice(0, 24)).filter(Boolean);
  if (questions.length < 1) return { error: "בחרו לפחות שאלה אחת" };
  if (names.length < 2 || names.length > 6) return { error: "צריך בין 2 ל-6 קבוצות" };
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return { error: "יש שתי קבוצות עם אותו שם" };
  return {
    v: 1,
    title: title.trim().slice(0, 80) || "חידון",
    questions: questions.slice(0, 40),
    teams: names.map((name) => ({ name, points: 0 })),
    qi: 0,
    phase: "ready",
    marked: [],
    worth: Math.max(10, Math.min(1000, Math.round(worth))),
    undo: [],
  };
}

export const startLocal = (g: LocalGame): LocalGame => (g.phase === "ready" ? { ...g, phase: "question", qi: 0, marked: [] } : g);
export const revealLocal = (g: LocalGame): LocalGame => (g.phase === "question" ? { ...g, phase: "reveal" } : g);
export function nextLocal(g: LocalGame): LocalGame {
  if (g.phase === "question") return revealLocal(g);
  if (g.phase !== "reveal") return g;
  return g.qi + 1 >= g.questions.length ? { ...g, phase: "end", marked: [] } : { ...g, qi: g.qi + 1, phase: "question", marked: [], undo: [] };
}

/** מסמן או מבטל סימון שקבוצה צדקה. מותר רק בחשיפה. כל סימון מוסיף או מוריד את שווי השאלה. */
export function toggleMark(g: LocalGame, team: number): LocalGame {
  if (g.phase !== "reveal" || team < 0 || team >= g.teams.length) return g;
  const on = g.marked.includes(team);
  const teams = g.teams.map((t, i) => (i === team ? { ...t, points: t.points + (on ? -g.worth : g.worth) } : t));
  return { ...g, teams, marked: on ? g.marked.filter((x) => x !== team) : [...g.marked, team].sort((a, b) => a - b), undo: [...g.undo.slice(-19), { qi: g.qi, points: g.teams.map((t) => t.points), marked: g.marked }] };
}

/** ביטול הסימון האחרון באותה שאלה. */
export function undoMark(g: LocalGame): LocalGame {
  const last = g.undo[g.undo.length - 1];
  if (!last || last.qi !== g.qi) return g;
  return { ...g, teams: g.teams.map((t, i) => ({ ...t, points: last.points[i] ?? t.points })), marked: last.marked, undo: g.undo.slice(0, -1) };
}

/** דירוג עם תיקו (אותה נקודות, אותו מקום). */
export function standings(g: LocalGame): { name: string; points: number; place: number }[] {
  const sorted = g.teams.map((t) => ({ name: t.name, points: t.points })).sort((a, b) => b.points - a.points);
  let place = 0;
  return sorted.map((t, i) => {
    if (i === 0 || t.points !== sorted[i - 1].points) place = i + 1;
    return { ...t, place };
  });
}

// ───────────── אחסון במכשיר ─────────────

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const safe = <T>(fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};

export function saveCache(store: Store, questions: LocalQ[]): number {
  const list = questions.slice(0, CACHE_MAX);
  safe(() => store.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), questions: list })), undefined);
  return list.length;
}
export function loadCache(store: Store): { at: number; questions: LocalQ[] } | null {
  const raw = safe(() => store.getItem(CACHE_KEY), null);
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as { at?: number; questions?: LocalQ[] };
    const qs = Array.isArray(j.questions) ? j.questions.filter((q) => q && typeof q.prompt === "string" && Array.isArray(q.options)) : [];
    return qs.length ? { at: Number(j.at) || 0, questions: qs } : null;
  } catch {
    return null;
  }
}
export const saveLocalGame = (store: Store, g: LocalGame | null): void => safe(() => (g ? store.setItem(GAME_KEY, JSON.stringify(g)) : store.removeItem(GAME_KEY)), undefined);
export function loadLocalGame(store: Store): LocalGame | null {
  const raw = safe(() => store.getItem(GAME_KEY), null);
  if (!raw) return null;
  try {
    const g = JSON.parse(raw) as LocalGame;
    return g && g.v === 1 && Array.isArray(g.questions) && Array.isArray(g.teams) && g.teams.length >= 2 ? g : null;
  } catch {
    return null;
  }
}
