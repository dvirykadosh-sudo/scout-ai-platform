/** שלב 119: פירוק תוכן שלב ל"חלקים" ממוספרים (חלק N: שם (X דק') - תיאור. ציוד: ...). */
export interface StagePart {
  n: number;
  title: string;
  minutes: number | null;
  body: string;
  equipment: string;
}

export interface ParsedParts {
  intro: string;
  parts: StagePart[];
}

const PART_START = /(?=(?:^|\s)חלק\s*\d+\s*[:\-–])/;
const PART_HEAD = /^\s*חלק\s*(\d+)\s*[:\-–]\s*([^(\n]+?)\s*(?:\(\s*(\d+)\s*דק[^)]*\)\s*[-–:]?\s*|\s[-–]\s+)([\s\S]*)$/;

/** מחזיר null כשאין לפחות חלק אחד מזוהה, כדי שהתצוגה הרגילה תישאר. */
export function parseParts(content: string): ParsedParts | null {
  const text = String(content || "").trim();
  if (!/חלק\s*\d+\s*[:\-–]/.test(text)) return null;
  const chunks = text.split(PART_START).map((c) => c.trim()).filter(Boolean);
  const parts: StagePart[] = [];
  const intro: string[] = [];
  for (const chunk of chunks) {
    const m = PART_HEAD.exec(chunk);
    if (!m) {
      if (!parts.length) intro.push(chunk);
      else parts[parts.length - 1].body += ` ${chunk}`;
      continue;
    }
    const rest = m[4].trim();
    const eq = /(?:^|[\s.])ציוד\s*:\s*([\s\S]*)$/.exec(rest);
    const body = (eq ? rest.slice(0, eq.index) : rest).trim();
    parts.push({ n: Number(m[1]), title: m[2].trim() || `חלק ${m[1]}`, minutes: m[3] ? Number(m[3]) : null, body, equipment: eq ? eq[1].trim().replace(/[.\s]+$/, "") : "" });
  }
  return parts.length ? { intro: intro.join(" "), parts } : null;
}
