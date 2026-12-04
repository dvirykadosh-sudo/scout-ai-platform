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
  /** שלב 145: מה שנצבר מיומני ההפעלות והדירוגים. null כשהפעולה עוד לא הופעלה. */
  field?: FieldSummary | null;
}

/** שלב 145: מספרים מצטברים בלבד (בלי שמות והערות). engagement ו-timing רק לפעולה שנבדקה בשטח. */
export interface FieldSummary {
  level: "tested" | "tried";
  runs: number;
  instructors: number;
  engagement?: { average: number; n: number };
  timing?: { short: number; ok: number; long: number };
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

// שלב 144: בריאות התוכן (לוח אדמין, GET /api/admin/content-health)
export interface ContentHealthWeak {
  id: number;
  title: string;
  kind: string | null;
  kindLabel: string;
  ageGroup: string;
  overall: number;
  grade: string;
  tip: { key: string; label: string; text: string } | null;
}
export interface ContentHealthByDimension {
  id: number;
  title: string;
  kind: string | null;
  ageGroup: string;
  score: number;
  tip: string;
}
export interface ContentHealthRef {
  id: number;
  title: string;
  kind: string | null;
  ageGroup: string;
}
export interface ContentHealth {
  generatedAt: string;
  total: number;
  queue: { published: number; pending: number; unlisted: number; archived: number };
  quality: {
    average: number | null;
    median: number | null;
    grades: { label: string; count: number }[];
    dimensions: { key: string; label: string; weight: number; average: number | null; low: number }[];
    weakest: ContentHealthWeak[];
    weakestBy: Record<string, ContentHealthByDimension[]>;
    focus: { key: string; label: string; average: number } | null;
  };
  coverage: {
    grades: string[];
    kinds: { id: string; label: string }[];
    grid: Record<string, Record<string, number>>;
    perGrade: Record<string, number>;
    perKind: Record<string, number>;
    thin: { kind: string; kindLabel: string; grade: string; count: number }[];
    thinMax: number;
    empty: number;
    unplaced: number;
    outdoor: number;
    durations: Record<string, number>;
  };
  duplicates: { pairs: { a: ContentHealthRef; b: ContentHealthRef; similarity: number; sameTitle: boolean }[]; total: number; scanned: number; of: number };
  privacy: { flagged: number; items: { id: number; title: string; count: number; high: number }[] };
  usage: { neverRun: number; ranShare: number; lowRated: { id: number; title: string; ratings: number; average: number }[] };
  holidays: { days: number; gaps: number; events: { name: string; date: string; inDays: number; have: number; gap: boolean; idea: { topic: string; value: string } | null }[] };
  field: ContentHealthField;
  tookMs: number;
}

export interface ContentHealthFieldItem {
  id: number;
  title: string;
  ageGroup: string;
  runs: number;
  instructors: number;
  engagement: { average: number; n: number } | null;
  rating: { average: number; count: number } | null;
  reasons: { key: string; label: string }[];
  timing?: "long" | "short";
  label?: string;
}

/** שלב 145: מה השטח אומר, לאדמין. */
export interface ContentHealthField {
  counts: { tested: number; tried: number; watch: number; none: number };
  stamped: number;
  candidates: ContentHealthFieldItem[];
  candidatesTotal: number;
  watch: ContentHealthFieldItem[];
  watchTotal: number;
  timing: ContentHealthFieldItem[];
  timingTotal: number;
  thresholds: { runs: number; instructors: number };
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

// שלב 147: מצב הנתונים ותרגיל השחזור (GET /api/admin/data-status, POST /api/admin/data-status/drill)
export type DrillLevel = "ok" | "warn" | "fail";
export type DrillSource = "github" | "local" | "snapshot" | "file";
export interface DrillCheck {
  id: string;
  label: string;
  level: DrillLevel;
  ok: boolean;
  detail: string;
}
export interface DrillResult {
  at: string;
  ok: boolean;
  level: DrillLevel;
  source: DrillSource;
  bytes: number;
  ms: number;
  checks: DrillCheck[];
  counts: Record<string, { backup: number | null; live: number | null }>;
  schema: { from: number; to: number | null; expected: number } | null;
  newestAt: string | null;
}
export interface DrillHistoryItem {
  at: string;
  ok: boolean;
  level: DrillLevel;
  source: DrillSource;
  ms: number;
  bytes: number;
  failed: string[];
  counts: Record<string, number | null>;
}
export interface DataStatusIssue {
  id: string;
  level: DrillLevel | "info";
  text: string;
  action: string;
}
export interface DataStatus {
  level: DrillLevel;
  headline: string;
  issues: DataStatusIssue[];
  storage: { mode: "github" | "disk" | "none"; encrypted: boolean | null; keySource: string | null; lastGoodAt: number | null; lastSavedAt: string | null; saves: number; failStreak: number; blocked: string | null };
  live: { dbBytes: number | null; integrity: { ok: boolean; result: string; at: string } | null; schema: { version: number; expected: number } | null };
  localBackup: { count: number; newest: { name: string; size: number; createdAt: string } | null };
  drill: { last: DrillResult | null; history: DrillHistoryItem[]; everyDays: number; nextDueAt: string | null };
}
