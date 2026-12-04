export type ActivityResearch = {
  topic: string;
  summary: { title: string; extract: string; url: string; source: string } | null;
  videos: { title: string; channel: string; url: string }[];
  searchUrl: string;
};

export interface Stage {
  name: string;
  minutes: number;
  layer: string;
  content: string;
}

export interface Activity {
  /** שלב 88: ברשימה קלה (fields=summary) אין stages, ויש רק מספר השלבים */
  stageCount?: number;
  id: number;
  title: string;
  durationMin: number;
  author: string | null;
  instructor: string | null;
  instructorRole: string | null;
  tribe: string;
  battalion: string;
  ageGroup: string;
  groupSize: number;
  leadingValue: string;
  equipment: string;
  safetyNotes: string;
  conclusionNote: string | null;
  research?: ActivityResearch | null;
  activeScouting: boolean;
  energeticMode: boolean;
  isSeed: boolean;
  ownerId: number | null;
  status: string;
  kind?: string | null;
  tags: string[];
  methods: { name: string; minutes: number }[];
  stages: Stage[];
  snippet?: string;
  /** שלב 143: דרך ההתאמה כשהחיפוש מצא את הפעולה בנרדפת ולא במילה עצמה, למשל ["אש"] בחיפוש "מדורה" */
  matchedVia?: string[];
  runCount?: number;
  createdAt: string;
  updatedAt: string;
  source?: "ai" | "fallback" | "external";
  rating?: RatingSummary;
  verified?: { at: string; note: string } | null;
}

export interface RatingSummary {
  count: number;
  average: number;
}

export interface RatingItem {
  id: number;
  stars: number;
  comment: string | null;
  author: string | null;
  ageUsed: string | null;
  createdAt: string;
}

export interface RatingsResponse extends RatingSummary {
  items: RatingItem[];
}

/** שלב 143: מה החיפוש הבין מהמשפט, ומה עשה כשלא נמצאו כל המילים. מופיע רק כשיש חיפוש חופשי. */
export interface SearchInfo {
  terms: string[];
  ignored: string[];
  dropped: string[];
  partial: boolean;
  hidden: number;
  intent: { grade: string | null; minutes: number | null };
  didYouMean: { q: string; total: number } | null;
  suggest: { q: string; total: number }[];
  sort: string;
}

export interface ListResponse {
  items: Activity[];
  total: number;
  page: number;
  pageSize: number;
  search?: SearchInfo;
}

export interface SessionRow {
  ip: string;
  userAgent: string | null;
  firstSeen: string;
  lastSeen: string;
  username: string | null;
}

export interface LogRow {
  id: number;
  at: string;
  actor: string;
  action: string;
  details: Record<string, unknown> | null;
}

export interface Stats {
  total: number;
  byAgeGroup: Record<string, number>;
  byValue: Record<string, number>;
  byMethod: Record<string, number>;
  generatedLast7Days: number;
  emailQueue: { status: string; c: number }[];
}

export interface Run {
  id: number;
  activityId: number;
  ranOn: string;
  groupLabel: string;
  worked: string;
  changeNext: string;
  notes: string;
  engagement?: number | null;
  timing?: string | null;
  createdAt: string;
  title?: string;
}

export interface QualityIssue {
  label: string;
  phrase: string;
  why: string;
  fix: string | null;
  index: number;
  context: string;
}
export interface QualityResult {
  score: number;
  issues: QualityIssue[];
}

export interface ActivitySnapshot {
  title: string;
  ageGroup: string;
  groupSize: number;
  leadingValue: string;
  equipment: string;
  safetyNotes: string;
  conclusionNote: string | null;
  tags: string[];
  stages: Stage[];
  durationMin: number;
}
export interface VersionItem {
  id: number;
  editor: string | null;
  note: string | null;
  savedAt: string;
  snapshot: ActivitySnapshot;
}

export interface PlanSlot {
  week: number;
  date: string | null;
  wantedValue: string | null;
  note: string;
  activity: { id: number; title: string; durationMin: number; ageGroup: string; leadingValue: string } | null;
}
export interface PlanResponse {
  slots: PlanSlot[];
  coverage: { value: string; count: number; planned: number }[];
  missing: string[];
}
