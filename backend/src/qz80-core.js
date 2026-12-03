// שלב 80: הליבה הטהורה של החידונים (בלי מסד ובלי רשת, כדי שאפשר לבדוק כל כלל לבד).
// סוגי שאלות, אימות, ניקוד, ערבוב לכל שחקן (נגד העתקה), כינויים, CSV, מדד כיף, סיכום להורים בלי שמות, וטבלת ליגה.

export const KINDS = ["mcq", "tf", "order", "number"];
export const KIND_HE = { mcq: "רב-ברירה", tf: "נכון או לא נכון", order: "סידור", number: "ניחוש מספר" };
export const AGE_BANDS = ["all", "7-9", "10-12", "13-15", "16+"];
export const AGE_HE = { all: "כל הגילאים", "7-9": "גילאי 7–9", "10-12": "גילאי 10–12", "13-15": "גילאי 13–15", "16+": "גיל 16 ומעלה" };

export const LIMITS = {
  prompt: 220,
  option: 80,
  explain: 240,
  topic: 40,
  secsMin: 5,
  secsMax: 120,
  secsDefault: 20,
  optionsMin: 2,
  optionsMax: 4,
  orderMin: 3,
  orderMax: 5,
  setMax: 30,
  setsPerUser: 100,
  questionsPerUser: 2000,
  importRows: 300,
  imagesPerUser: 60,
  maxPhotoBytes: 150 * 1024,
  openGamesPerUser: 5,
  playersMax: 60,
  playersDefault: 40,
  teamsMax: 6,
  teamName: 24,
  nickMin: 2,
  nickMax: 16,
  idleMs: 6 * 3600_000,
  minAnswerMs: 600,
  graceMs: 1500,
  purgeDays: 30,
  funMinToShow: 3,
  titleMax: 80,
  leaguesPerUser: 20,
};

const CTRL = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
/** טקסט נקי: בלי תווי בקרה ובלי סימוני כיוון נסתרים, רווחים מקופלים, חתוך לאורך. */
export const cleanText = (v, max) => String(v ?? "").replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);

const fnv = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled(list, rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function httpsUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.length > 300) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

// ───────────── אימות שאלה ─────────────

const isFiniteNum = (n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= 1e9;

/**
 * מקבל שאלה כפי שהמדריך כתב ומחזיר את הצורה השמורה: { kind, topic, ageBand, prompt, options, answer, secs, explain, imageUrl }.
 *  mcq: options 2–4, answer = אינדקס התשובה הנכונה.   tf: answer 0 (נכון) או 1 (לא נכון).
 *  order: options 3–5 לפי הסדר הנכון.   number: answer = { value, range, tol } (range: עד איזה מרחק יש ניקוד חלקי, tol: טעות מותרת).
 */
export function cleanQuestion(input) {
  const kind = String(input?.kind ?? "mcq");
  if (!KINDS.includes(kind)) return { error: "סוג שאלה לא מוכר" };
  const prompt = cleanText(input?.prompt, LIMITS.prompt);
  if (prompt.length < 3) return { error: "השאלה קצרה מדי" };
  const topic = cleanText(input?.topic, LIMITS.topic);
  const ageBand = AGE_BANDS.includes(input?.ageBand) ? input.ageBand : "all";
  const secsRaw = Number(input?.secs ?? LIMITS.secsDefault);
  const secs = Number.isFinite(secsRaw) ? Math.max(LIMITS.secsMin, Math.min(LIMITS.secsMax, Math.round(secsRaw))) : LIMITS.secsDefault;
  const explain = cleanText(input?.explain, LIMITS.explain);
  const imageUrl = httpsUrl(input?.imageUrl);
  if (imageUrl === null) return { error: "כתובת התמונה חייבת להתחיל ב-https:// ולהיות קצרה מ-300 תווים" };
  const base = { kind, topic, ageBand, prompt, secs, explain, imageUrl };

  if (kind === "tf") {
    const a = Number(input?.answer);
    if (a !== 0 && a !== 1) return { error: "צריך לבחור אם המשפט נכון או לא נכון" };
    return { q: { ...base, options: ["נכון", "לא נכון"], answer: a } };
  }
  if (kind === "number") {
    const raw = input?.answer;
    const value = Number(typeof raw === "object" && raw ? raw.value : raw);
    if (!isFiniteNum(value)) return { error: "התשובה חייבת להיות מספר" };
    const range = Number(typeof raw === "object" && raw && raw.range != null && raw.range !== "" ? raw.range : Math.max(1, Math.abs(value)));
    const tol = Number(typeof raw === "object" && raw && raw.tol != null && raw.tol !== "" ? raw.tol : 0);
    if (!isFiniteNum(range) || range <= 0) return { error: "הטווח לניקוד חלקי חייב להיות מספר חיובי" };
    if (!isFiniteNum(tol) || tol < 0 || tol > range) return { error: "הטעות המותרת צריכה להיות מספר בין 0 לטווח" };
    return { q: { ...base, options: [], answer: { value, range, tol } } };
  }
  const options = (Array.isArray(input?.options) ? input.options : []).map((o) => cleanText(o, LIMITS.option)).filter(Boolean);
  const dupe = new Set(options.map((o) => o.toLowerCase())).size !== options.length;
  if (dupe) return { error: "יש שתי תשובות זהות" };
  if (kind === "order") {
    if (options.length < LIMITS.orderMin || options.length > LIMITS.orderMax) return { error: `בשאלת סידור צריך בין ${LIMITS.orderMin} ל-${LIMITS.orderMax} פריטים, לפי הסדר הנכון` };
    return { q: { ...base, options, answer: options.map((_, i) => i) } };
  }
  if (options.length < LIMITS.optionsMin || options.length > LIMITS.optionsMax) return { error: `צריך בין ${LIMITS.optionsMin} ל-${LIMITS.optionsMax} תשובות` };
  const a = Number(input?.answer);
  if (!Number.isInteger(a) || a < 0 || a >= options.length) return { error: "צריך לסמן איזו תשובה נכונה" };
  return { q: { ...base, options, answer: a } };
}

// ───────────── ניקוד ─────────────

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** האם התשובה של השחקן (במרחב של התשובות המקוריות) תקינה בצורה, לפי סוג השאלה. מחזיר את הערך המנורמל או null. */
export function normalizeAnswer(q, raw) {
  if (q.kind === "mcq" || q.kind === "tf") {
    const n = typeof raw === "number" ? raw : NaN; // רק מספר: מחרוזת ריקה, מערך או null לא הופכים בשקט ל-0
    return Number.isInteger(n) && n >= 0 && n < q.options.length ? n : null;
  }
  if (q.kind === "order") {
    if (!Array.isArray(raw) || raw.length !== q.options.length) return null;
    const a = raw.map(Number);
    return a.every((x) => Number.isInteger(x) && x >= 0 && x < q.options.length) && new Set(a).size === a.length ? a : null;
  }
  if (q.kind === "number") {
    const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
    return isFiniteNum(n) ? n : null;
  }
  return null;
}

export const speedFactor = (ms, secs) => clamp(1 - ms / (secs * 1000) / 2, 0.5, 1);

/** accuracy 0..1 ללא מהירות. */
export function accuracyOf(q, a) {
  if (q.kind === "mcq" || q.kind === "tf") return a === q.answer ? 1 : 0;
  if (q.kind === "order") return a.filter((x, i) => x === i).length / a.length;
  const d = Math.abs(a - q.answer.value);
  if (d <= q.answer.tol) return 1;
  return Math.min(0.95, Math.max(0, 1 - d / q.answer.range));
}

/** נקודות: עד 1,000 לתשובה מושלמת מיידית, ופחות כמה שמאחרים (בסוף הזמן: חצי). תשובה שגויה: 0. */
export function scoreAnswer(q, rawAnswer, ms) {
  const a = normalizeAnswer(q, rawAnswer);
  if (a === null) return { error: "התשובה לא תקינה" };
  const acc = accuracyOf(q, a);
  const correct = q.kind === "number" ? Math.abs(a - q.answer.value) <= q.answer.tol : acc === 1;
  const points = acc > 0 ? Math.round(1000 * acc * speedFactor(ms, q.secs)) : 0;
  return { answer: a, correct, accuracy: acc, points };
}

// ───────────── הגנה מרמאות: סדר תשובות שונה לכל שחקן ─────────────

/** תמורה מ"מקום בתצוגה" ל"אינדקס מקורי". לשאלת נכון/לא נכון הסדר קבוע. בשאלת סידור הסדר לעולם לא יוצא כבר פתור. */
export function viewOrder(q, seed) {
  const n = q.options.length;
  const id = Array.from({ length: n }, (_, i) => i);
  if (q.kind === "tf" || q.kind === "number" || n < 2) return id;
  let s = fnv(seed);
  for (let t = 0; t < 8; t++) {
    const p = shuffled(id, mulberry32(s + t));
    if (q.kind !== "order" || p.some((x, i) => x !== i)) return p;
  }
  return id.slice().reverse();
}

// ───────────── כינויים ─────────────

const NICK_OK = /^[\p{L}\p{N}][\p{L}\p{N} _\-'.]*$/u;
export function cleanNick(raw) {
  const nick = cleanText(raw, 60);
  if (nick.length < LIMITS.nickMin) return { error: "הכינוי קצר מדי" };
  if (nick.length > LIMITS.nickMax) return { error: `הכינוי ארוך מדי (עד ${LIMITS.nickMax} תווים)` };
  if (!NICK_OK.test(nick)) return { error: "בכינוי אפשר רק אותיות, ספרות ורווחים" };
  if ((nick.match(/\d/g) ?? []).length >= 5 || /https?|www|\.(com|co|il|org|net)\b/i.test(nick)) return { error: "אל תכתבו בכינוי מספר טלפון או כתובת. כינוי בלבד" };
  return { nick };
}
export const NICK_NOUNS = ["נשר", "שועל", "ינשוף", "דולפין", "נמר", "זאב", "איל", "ברווז", "דוב", "קוף", "דרקון", "כוכב"];
export const NICK_ADJS = ["זריז", "שקט", "אמיץ", "סקרן", "צוחק", "חזק", "מהיר", "נחמד", "שמח", "חכם", "קופצני", "מבריק"];
export const suggestNick = (rnd = Math.random) => `${NICK_NOUNS[Math.floor(rnd() * NICK_NOUNS.length)]} ${NICK_ADJS[Math.floor(rnd() * NICK_ADJS.length)]}`;

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;
export function makeCode(rnd = Math.random) {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(rnd() * CODE_CHARS.length)];
  return s;
}
export const normalizeCode = (raw) => String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

// ───────────── CSV ─────────────

/** פרסור CSV (RFC 4180): מרכאות, שורות בתוך שדה, מפריד פסיק, נקודה-פסיק או טאב (לפי שורת הכותרת). */
export function parseCsv(text) {
  const src = String(text ?? "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const head = src.split("\n", 1)[0] ?? "";
  const counts = { ",": (head.match(/,/g) ?? []).length, ";": (head.match(/;/g) ?? []).length, "\t": (head.match(/\t/g) ?? []).length };
  const delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ",";
  const rows = [];
  let row = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"' && cell === "") q = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

const KIND_ALIASES = {
  mcq: "mcq", "רב-ברירה": "mcq", "רב ברירה": "mcq", "אמריקאית": "mcq", "בחירה": "mcq", "": "mcq",
  tf: "tf", "נכון או לא נכון": "tf", "נכון/לא נכון": "tf", "נכון לא נכון": "tf", "נכון/לא": "tf",
  order: "order", "סידור": "order", "סדר": "order",
  number: "number", "מספר": "number", "ניחוש מספר": "number", "ניחוש": "number",
};
const AGE_ALIASES = { "": "all", all: "all", "כל הגילאים": "all", "הכול": "all", "7-9": "7-9", "10-12": "10-12", "13-15": "13-15", "16+": "16+", "16": "16+", "7–9": "7-9", "10–12": "10-12", "13–15": "13-15" };
const TRUE_WORDS = new Set(["נכון", "כן", "true", "t", "1", "אמת"]);
const FALSE_WORDS = new Set(["לא נכון", "לא", "false", "f", "0", "שקר", "שגוי"]);
const FORMULA = /^[=+@\-]/;
const unguard = (s) => (/^'[=+@-]/.test(s) ? s.slice(1) : s);

export const CSV_HEADER = ["סוג", "נושא", "גיל", "שאלה", "תשובה נכונה", "שגויה 1", "שגויה 2", "שגויה 3", "שניות", "הסבר", "תמונה"];
const H = { kind: ["סוג", "kind", "type"], topic: ["נושא", "topic"], age: ["גיל", "age"], prompt: ["שאלה", "prompt", "question"], right: ["תשובה נכונה", "נכונה", "תשובה", "answer"], w1: ["שגויה 1", "שגויה1", "wrong1"], w2: ["שגויה 2", "שגויה2", "wrong2"], w3: ["שגויה 3", "שגויה3", "wrong3"], secs: ["שניות", "זמן", "secs"], explain: ["הסבר", "explain"], image: ["תמונה", "image"] };

/** שורות CSV לשאלות. כל שורה שלא הובנה מחזירה הסבר עם מספר השורה, והשאר נקלטות. */
export function parseQuizCsv(text, { topic = "", ageBand = "all", seed = 1 } = {}) {
  const rows = parseCsv(text);
  const errors = [];
  const out = [];
  if (!rows.length) return { questions: out, errors: [{ line: 0, message: "הקובץ ריק" }], total: 0 };
  const first = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = first.some((c) => H.prompt.includes(c)) || first.some((c) => H.right.includes(c));
  const idx = {};
  if (hasHeader) for (const [k, names] of Object.entries(H)) idx[k] = first.findIndex((c) => names.includes(c));
  else CSV_HEADER.forEach((_, i) => (idx[Object.keys(H)[i]] = i));
  const body = hasHeader ? rows.slice(1) : rows;
  const startLine = hasHeader ? 2 : 1;
  const get = (r, k) => (idx[k] >= 0 && idx[k] != null ? unguard(String(r[idx[k]] ?? "").trim()) : "");
  body.forEach((r, n) => {
    const line = startLine + n;
    if (out.length + errors.length >= LIMITS.importRows) return;
    const kind = KIND_ALIASES[get(r, "kind").toLowerCase()];
    if (!kind) return void errors.push({ line, message: `סוג לא מוכר: "${get(r, "kind")}"` });
    const age = AGE_ALIASES[get(r, "age")] ?? null;
    if (age === null) return void errors.push({ line, message: `גיל לא מוכר: "${get(r, "age")}"` });
    const right = get(r, "right");
    const wrongs = [get(r, "w1"), get(r, "w2"), get(r, "w3")].filter(Boolean);
    const base = { kind, topic: get(r, "topic") || topic, ageBand: age === "all" ? ageBand : age, prompt: get(r, "prompt"), secs: get(r, "secs") ? Number(get(r, "secs")) : undefined, explain: get(r, "explain"), imageUrl: get(r, "image") };
    let input;
    if (kind === "tf") {
      const w = right.toLowerCase();
      const a = TRUE_WORDS.has(w) ? 0 : FALSE_WORDS.has(w) ? 1 : null;
      if (a === null) return void errors.push({ line, message: 'בשאלת נכון או לא נכון התשובה צריכה להיות "נכון" או "לא נכון"' });
      input = { ...base, answer: a };
    } else if (kind === "order") {
      const items = right.split(/\s*[;|]\s*/).filter(Boolean);
      input = { ...base, options: items };
    } else if (kind === "number") {
      input = { ...base, answer: { value: Number(right), range: get(r, "w1") === "" ? undefined : Number(get(r, "w1")), tol: get(r, "w2") === "" ? undefined : Number(get(r, "w2")) } };
    } else {
      if (!right || wrongs.length < 1) return void errors.push({ line, message: "בשאלת רב-ברירה צריך תשובה נכונה ולפחות שגויה אחת" });
      // הנכונה נכתבת ראשונה בקובץ, ולכן מערבבים (בזרע קבוע) כדי שבמקרן היא לא תהיה תמיד ראשונה
      const all = [right, ...wrongs].slice(0, LIMITS.optionsMax);
      const p = shuffled(all.map((_, i) => i), mulberry32(fnv(`${seed}|${base.prompt}`)));
      input = { ...base, options: p.map((i) => all[i]), answer: p.indexOf(0) };
    }
    const v = cleanQuestion(input);
    if (v.error) return void errors.push({ line, message: v.error });
    out.push({ ...v.q, source: "csv" });
  });
  return { questions: out, errors, total: body.length };
}

const guard = (s) => (FORMULA.test(s) ? `'${s}` : s);
const csvCell = (s) => (/[",\n;\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** ייצוא בפורמט שהייבוא מבין (עם BOM כדי שאקסל יקרא עברית). תאים שמתחילים בסימן נוסחה נשמרים עם גרש מוביל. */
export function questionsToCsv(list) {
  const lines = [CSV_HEADER.join(",")];
  for (const q of list) {
    let right = "";
    let wrongs = ["", "", ""];
    if (q.kind === "tf") right = q.answer === 0 ? "נכון" : "לא נכון";
    else if (q.kind === "order") right = q.options.join("; ");
    else if (q.kind === "number") {
      right = String(q.answer.value);
      wrongs = [String(q.answer.range), String(q.answer.tol), ""];
    } else {
      right = q.options[q.answer];
      const w = q.options.filter((_, i) => i !== q.answer);
      wrongs = [w[0] ?? "", w[1] ?? "", w[2] ?? ""];
    }
    const g = (s) => guard(String(s ?? ""));
    const cells = [KIND_HE[q.kind], g(q.topic), q.ageBand === "all" ? "" : q.ageBand, g(q.prompt), q.kind === "number" ? right : g(right), ...wrongs.map((w, i) => (q.kind === "number" && i < 2 ? w : g(w))), String(q.secs), g(q.explain), g(q.imageUrl)];
    lines.push(cells.map(csvCell).join(","));
  }
  return `\ufeff${lines.join("\r\n")}\r\n`;
}

// ───────────── מדד כיף וסיכומים ─────────────

export function funSummary(ratings) {
  const dist = [0, 0, 0, 0, 0];
  for (const r of ratings) if (r >= 1 && r <= 5) dist[r - 1]++;
  const n = dist.reduce((a, b) => a + b, 0);
  if (n < LIMITS.funMinToShow) return { n, visible: false, avg: null, dist: null };
  const avg = Math.round((dist.reduce((s, c, i) => s + c * (i + 1), 0) / n) * 10) / 10;
  return { n, visible: true, avg, dist };
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

/** סיכום להורים: רק מספרים כלליים ושמות קבוצות. אין בו כינויים ואין ניקוד של ילד או ילדה. */
export function parentSummary({ title, mode, questions, teams, players, fun }) {
  const lines = [];
  lines.push("שלום להורים,");
  lines.push(`היום שיחקנו חידון בנושא "${title}" (${questions.length} שאלות).`);
  lines.push(mode === "teams" && teams.length ? `השתתפו ${players} חניכים, ב-${teams.length} קבוצות.` : `השתתפו ${players} חניכים.`);
  const answered = questions.reduce((s, q) => s + q.answered, 0);
  const right = questions.reduce((s, q) => s + q.correct, 0);
  if (answered > 0) lines.push(`אחוז התשובות הנכונות בכל החידון: ${pct(right, answered)}%.`);
  const byTopic = new Map();
  for (const q of questions) {
    const t = q.topic || "";
    if (!t) continue;
    const e = byTopic.get(t) ?? { answered: 0, correct: 0 };
    e.answered += q.answered;
    e.correct += q.correct;
    byTopic.set(t, e);
  }
  const topics = [...byTopic.entries()].filter(([, e]) => e.answered >= 3).map(([t, e]) => ({ t, p: pct(e.correct, e.answered) })).sort((a, b) => b.p - a.p);
  if (topics.length >= 2) {
    lines.push(`הנושא שהכי הצליח: ${topics[0].t} (${topics[0].p}%).`);
    lines.push(`הנושא שכדאי לחזור עליו: ${topics[topics.length - 1].t} (${topics[topics.length - 1].p}%).`);
  }
  if (mode === "teams" && teams.length) {
    const top = teams.slice().sort((a, b) => b.points - a.points)[0];
    if (top && top.points > 0) lines.push(`הקבוצה המובילה: ${top.name}.`);
  }
  if (fun?.visible) lines.push(`מדד הכיף: ${fun.avg} מתוך 5 (${fun.n} הצבעות).`);
  lines.push("המשחק התנהל בכינויים בלבד, ולא נשמרו שמות של חניכים.");
  return lines.join("\n");
}

// ───────────── טבלת ליגה ─────────────

/** שורות qz_results של משחקים שהסתיימו בתוך העונה, מקובצות לפי שם קבוצה (בלי הבדל אותיות). */
export function leagueStandings(rows, { start, end }) {
  const by = new Map();
  for (const r of rows) {
    if (r.ended_day < start || r.ended_day > end) continue;
    const key = r.team_name.trim().toLowerCase();
    const e = by.get(key) ?? { name: r.team_name.trim(), points: 0, games: 0, best: 0, bestGameId: null, players: 0, correct: 0, answered: 0 };
    e.points += r.points;
    e.games += 1;
    e.players += r.players;
    e.correct += r.correct;
    e.answered += r.answered;
    if (r.points > e.best) {
      e.best = r.points;
      e.bestGameId = r.game_id;
    }
    by.set(key, e);
  }
  const list = [...by.values()].map((e) => ({ ...e, avgPerGame: e.games ? Math.round(e.points / e.games) : 0, accuracy: pct(e.correct, e.answered) }));
  list.sort((a, b) => b.points - a.points || b.best - a.best || a.name.localeCompare(b.name, "he"));
  let place = 0;
  return list.map((e, i) => {
    if (i === 0 || e.points !== list[i - 1].points) place = i + 1;
    return { ...e, place };
  });
}

/** צבעי קבוצות ללוח: לא תלוי בצבע בלבד, ולכן יש גם צורה. */
export const TEAM_COLORS = ["#7c3aed", "#0ea5e9", "#f59e0b", "#10b981", "#ef4444", "#ec4899"];
export const TEAM_SHAPES = ["▲", "◆", "●", "■", "★", "✚"];

export function cleanTeams(raw) {
  const list = (Array.isArray(raw) ? raw : []).map((t) => cleanText(t, LIMITS.teamName)).filter(Boolean);
  if (new Set(list.map((t) => t.toLowerCase())).size !== list.length) return { error: "יש שתי קבוצות עם אותו שם" };
  if (list.length < 2 || list.length > LIMITS.teamsMax) return { error: `צריך בין 2 ל-${LIMITS.teamsMax} קבוצות` };
  return { teams: list };
}

// ───────────── סיסמאות קבוצה ─────────────
// סיסמה קצרה לכל קבוצה (מודפסת על פתק הקבוצה), כדי שחניך לא יצטרף בטעות לקבוצה אחרת. לא מגינה על כלום מעבר לזה, ולכן מותר שתהיה קצרה.
const PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const makePass = (rnd = Math.random) => Array.from({ length: 4 }, () => PASS_ALPHABET[Math.floor(rnd() * PASS_ALPHABET.length)]).join("");
export const normPass = (raw) => cleanText(raw, 12).toUpperCase().replace(/\s+/g, "");
/** סיסמאות לקבוצות: או כולן ריקות (בלי סיסמאות), או לכל קבוצה סיסמה שונה. */
export function cleanTeamPass(raw, count, rnd = Math.random) {
  if (raw === true) {
    const seen = new Set();
    while (seen.size < count) seen.add(makePass(rnd));
    return { pass: [...seen] };
  }
  const list = (Array.isArray(raw) ? raw : []).map(normPass);
  if (!list.length || list.every((p) => !p)) return { pass: [] };
  if (list.length !== count || list.some((p) => p.length < 3)) return { error: "לכל קבוצה צריכה להיות סיסמה של 3 עד 12 תווים" };
  if (new Set(list).size !== list.length) return { error: "יש שתי קבוצות עם אותה סיסמה" };
  return { pass: list };
}
