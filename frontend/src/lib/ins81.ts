// שלב 81: טיפוסים ועזרים לעמוד התובנות.
import { API_URL, ApiError } from "./api";

export type Preset = "week" | "month" | "quarter" | "year" | "scout" | "custom";
export interface Period {
  from: string;
  to: string;
  preset: Preset;
  days: number;
  label: string;
}
export interface Count {
  label: string;
  n: number;
  minutes: number;
}
export interface Summary {
  count: number;
  minutes: number;
  activeDays: number;
  distinctValues: number;
  distinctMethods: number;
  avgScore: number | null;
  rated: number;
  authored: number;
  values: Count[];
  methods: Count[];
}
export interface Bucket {
  key: string;
  label: string;
  n: number;
  minutes: number;
}
export interface Heat {
  weeks: { week: string; days: number[] }[];
  byWeekday: { day: string; n: number }[];
  max: number;
}
export interface Load {
  runMinutes: number;
  prepMinutes: number;
  perWeekMinutes: number;
  level: "low" | "mid" | "high";
  ratio: number;
}
export interface Engagement {
  sessions: number;
  rate: number | null;
  series: { month: string; label: string; sessions: number; rate: number }[];
  lowData: boolean;
}
export interface Dashboard {
  period: Period;
  summary: Summary;
  lowData: boolean;
  trend: { unit: "week" | "month"; buckets: Bucket[] };
  heat: Heat;
  load: Load;
  engagement: Engagement;
  explain: Record<string, string>;
}
export interface Insight {
  id: string;
  tone: "good" | "tip" | "warn";
  text: string;
  why: string;
}
export interface Scored {
  label: string;
  n: number;
  avg: number;
}
export interface Works {
  rated: number;
  lowData: boolean;
  bases: { rating: number; engagement: number; kids: number };
  methods: Scored[];
  values: Scored[];
  weekdays: Scored[];
  slots: Scored[];
  explain: string;
}
export interface TribeRow {
  key: string;
  label: string;
  mine: number | null;
  tribe: number | null;
  pos: "above" | "below" | "same" | "na";
}
export interface Metric {
  key: string;
  label: string;
  a: number | null;
  b: number | null;
  diff: number | null;
}
export interface CompareRes {
  mode: "periods" | "groups";
  labels: [string, string];
  metrics: Metric[];
  onlyA: string[];
  onlyB: string[];
}
export interface Goal {
  id: number;
  title: string;
  value: string;
  target: number;
  manualDone: number;
  due: string | null;
  archived: boolean;
  done: number;
  pct: number;
  met: boolean;
}
export interface CoverageRow {
  key: string;
  target: number;
  done: number;
  planned: number;
  missing: number;
  pct: number;
}
export interface Report {
  id: number;
  scope: "personal" | "tribe";
  month: string;
  label: string;
  body: string;
  status: "draft" | "approved";
  approvedAt: string | null;
  updatedAt: string;
  issues?: string[];
}

export const PRESET_LABELS: { id: Preset; label: string }[] = [
  { id: "week", label: "שבוע" },
  { id: "month", label: "חודש" },
  { id: "quarter", label: "3 חודשים" },
  { id: "year", label: "שנה" },
  { id: "scout", label: "שנת צופים" },
  { id: "custom", label: "טווח חופשי" },
];

export const periodQuery = (p: { preset: Preset; from?: string; to?: string }) =>
  p.preset === "custom" ? `from=${encodeURIComponent(p.from ?? "")}&to=${encodeURIComponent(p.to ?? "")}` : `preset=${p.preset}`;

export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} ש׳ ${m % 60 ? `${m % 60} ד׳` : ""}`.trim() : `${m} ד׳`);
export const he = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("he-IL", { day: "numeric", month: "short", timeZone: "UTC" });

/** הורדת CSV עם האסימון (בלי לחשוף אותו בכתובת) */
export async function downloadCsv(path: string, token: string, name: string) {
  let res: Response;
  try {
    res = await fetch(API_URL + path, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new ApiError(0, "NETWORK", "אין חיבור לשרת");
  }
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, d?.error?.code ?? "ERROR", d?.error?.message ?? "ההורדה נכשלה");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
