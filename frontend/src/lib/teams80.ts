// שלב 80: מחולל קבוצות מאוזנות לפי תכונות, עם שם וסיסמה לכל קבוצה. לוגיקה טהורה, תחביר "מחיק" וללא ייבוא מקבצים אחרים.
// הכול קורה בדפדפן של המדריך: השמות והתכונות לא נשלחים לשרת. לשרת נשלחים רק שמות הקבוצות והסיסמאות (כשפותחים משחק).
// פורמט שורה: שם, ואחריו עד שלושה מספרים מ-1 עד 5 (למשל ידע, אנרגיה, ניסיון), ואחריהם אפשר לכתוב #תגית (למשל #שכבה-ו),
// כדי שאנשים עם אותה תגית יתפזרו בין הקבוצות. "דנה 4 2 #ו".

export interface Person {
  name: string;
  traits: number[];
  group: string;
}
export interface TeamOut {
  name: string;
  pass: string;
  members: Person[];
}
export interface Balanced {
  teams: TeamOut[];
  /** פער בין הקבוצה הכי חזקה להכי חלשה, לכל תכונה (בממוצע לחבר) */
  traitGaps: number[];
  /** כמה פעמים אותה תגית נמצאת בקבוצה אחת יותר מדי (0 = פיזור מלא) */
  groupClumps: number;
  sizes: number[];
}

export const MAX_PEOPLE = 80;
export const MAX_TRAITS = 3;
export const TEAM_NAME_POOL = [
  "נמרים", "זאבים", "נשרים", "דולפינים", "שועלים", "ינשופים", "דובים", "פומות", "לווייתנים", "ברקים", "סערות", "להבות",
  "כוכבים", "גלים", "הרים", "רוחות", "אריות", "ברבורים", "חתולי בר", "צבים", "עיטים", "סלעים", "שיאים", "פנדות",
];
const PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: T[], rnd: () => number): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** שורות הטקסט שהמדריך הדביק. מתעלם משורות ריקות, ומדווח כמה שורות נחתכו. */
export function parsePeople(text: string): { people: Person[]; cut: number } {
  const people: Person[] = [];
  let cut = 0;
  for (const line of String(text ?? "").split(/\r?\n+/)) {
    const tokens = line.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    let group = "";
    const traits: number[] = [];
    while (tokens.length > 1) {
      const last = tokens[tokens.length - 1];
      if (last.startsWith("#") && last.length > 1 && !group) {
        group = last.slice(1, 20);
        tokens.pop();
      } else if (/^[1-5]$/.test(last) && traits.length < MAX_TRAITS) {
        traits.unshift(Number(last));
        tokens.pop();
      } else break;
    }
    const name = tokens.join(" ").slice(0, 30);
    if (!name) continue;
    if (people.length >= MAX_PEOPLE) {
      cut++;
      continue;
    }
    people.push({ name, traits, group });
  }
  return { people, cut };
}

const sizesFor = (n: number, k: number, rnd: () => number): number[] => {
  const base = Math.floor(n / k);
  const extra = n % k;
  const order = shuffled(Array.from({ length: k }, (_, i) => i), rnd);
  const s = Array.from({ length: k }, () => base);
  for (let i = 0; i < extra; i++) s[order[i]]++;
  return s;
};

function metrics(teams: Person[][], traitCount: number): { gaps: number[]; clumps: number } {
  const gaps: number[] = [];
  for (let t = 0; t < traitCount; t++) {
    const means = teams.map((m) => (m.length ? m.reduce((s, p) => s + (p.traits[t] ?? 0), 0) / m.length : 0));
    gaps.push(Math.max(...means) - Math.min(...means));
  }
  const groups = new Set(teams.flat().map((p) => p.group).filter(Boolean));
  let clumps = 0;
  for (const g of groups) {
    const counts = teams.map((m) => m.filter((p) => p.group === g).length);
    const total = counts.reduce((a, b) => a + b, 0);
    const ideal = Math.ceil(total / teams.length);
    for (const c of counts) if (c > ideal) clumps += c - ideal;
  }
  return { gaps, clumps };
}

function cost(teams: Person[][], traitCount: number, scale: number[]): number {
  const { gaps, clumps } = metrics(teams, traitCount);
  let c = clumps * 3;
  for (let t = 0; t < traitCount; t++) c += (gaps[t] * gaps[t]) / (scale[t] || 1);
  // שונות בין כל הקבוצות, לא רק בין הקצוות
  for (let t = 0; t < traitCount; t++) {
    const means = teams.map((m) => (m.length ? m.reduce((s, p) => s + (p.traits[t] ?? 0), 0) / m.length : 0));
    const avg = means.reduce((a, b) => a + b, 0) / means.length;
    c += means.reduce((s, x) => s + (x - avg) ** 2, 0) / (scale[t] || 1);
  }
  return c;
}

/**
 * מחלק את האנשים ל-k קבוצות באותו גודל (הפרש של עד אחד), כך שממוצע כל תכונה דומה בין הקבוצות, ואנשים עם אותה תגית מתפזרים.
 * אותו זרע, אותה חלוקה. מחזיר שם וסיסמה ייחודיים לכל קבוצה.
 */
export function balanceTeams(people: Person[], k: number, seed = 1): Balanced | { error: string } {
  const n = people.length;
  const count = Math.round(k);
  if (!Number.isFinite(count) || count < 2 || count > 6) return { error: "מספר הקבוצות חייב להיות בין 2 ל-6" };
  if (n < count * 2) return { error: `צריך לפחות ${count * 2} אנשים לחלוקה ל-${count} קבוצות` };
  if (n > MAX_PEOPLE) return { error: `אפשר לחלק עד ${MAX_PEOPLE} אנשים בבת אחת` };
  const rnd = rng(seed);
  const traitCount = Math.min(MAX_TRAITS, Math.max(0, ...people.map((p) => p.traits.length)));
  const sizes = sizesFor(n, count, rnd);
  // טיוטה ראשונה: סדר יורד לפי סכום התכונות (עם ערבוב לשוויון) וחלוקה "נחש" בין הקבוצות
  const ranked = shuffled(people, rnd).sort((a, b) => b.traits.reduce((s, x) => s + x, 0) - a.traits.reduce((s, x) => s + x, 0));
  const teams: Person[][] = Array.from({ length: count }, () => []);
  let dir = 1;
  let t = 0;
  for (const p of ranked) {
    let guard = 0;
    while (teams[t].length >= sizes[t] && guard++ < count * 2) {
      t += dir;
      if (t >= count || t < 0) {
        dir = -dir;
        t = Math.max(0, Math.min(count - 1, t));
      }
    }
    teams[t].push(p);
    t += dir;
    if (t >= count || t < 0) {
      dir = -dir;
      t = Math.max(0, Math.min(count - 1, t));
    }
  }
  // שיפור מקומי: החלפות אקראיות בין שתי קבוצות, ושומרים רק אם העלות יורדת
  const scale = Array.from({ length: traitCount }, (_, i) => {
    const vals = people.map((p) => p.traits[i] ?? 0);
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    return Math.max(0.25, vals.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  });
  let best = cost(teams, traitCount, scale);
  for (let it = 0; it < 3000 && best > 0.0001; it++) {
    const a = Math.floor(rnd() * count);
    let b = Math.floor(rnd() * (count - 1));
    if (b >= a) b++;
    const i = Math.floor(rnd() * teams[a].length);
    const j = Math.floor(rnd() * teams[b].length);
    [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]];
    const c = cost(teams, traitCount, scale);
    if (c < best) best = c;
    else [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]];
  }
  const names = shuffled(TEAM_NAME_POOL, rnd).slice(0, count);
  const passes = new Set<string>();
  while (passes.size < count) passes.add(Array.from({ length: 4 }, () => PASS_ALPHABET[Math.floor(rnd() * PASS_ALPHABET.length)]).join(""));
  const passList = [...passes];
  const m = metrics(teams, traitCount);
  return {
    teams: teams.map((members, i) => ({ name: names[i], pass: passList[i], members: members.slice().sort((x, y) => x.name.localeCompare(y.name, "he")) })),
    traitGaps: m.gaps.map((g) => Math.round(g * 100) / 100),
    groupClumps: m.clumps,
    sizes: teams.map((x) => x.length),
  };
}

/** טקסט להעתקה: קבוצה לכל פסקה, עם השם והסיסמה. */
export function teamsToText(teams: TeamOut[], withPass = true): string {
  return teams.map((t) => `${t.name}${withPass ? ` (סיסמה: ${t.pass})` : ""}\n${t.members.map((m) => `• ${m.name}`).join("\n")}`).join("\n\n");
}
