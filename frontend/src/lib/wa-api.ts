// לקוח ה-API של מרכז הוואטסאפ (/api/admin/wa/*, מנהל ראשי בלבד). טיפוסים לפי מה שהשרת מחזיר.
import { API_URL, ApiError, api } from "./api";

export type BridgeState = "offline" | "starting" | "qr" | "connected" | "disconnected" | "reconnecting" | "conflict";
export type Audience = "guides" | "parents" | "trainees" | "other";
export type JobStatus = "queued" | "leased" | "sent" | "failed" | "cancelled";

export interface WaSettings {
  enabled: boolean;
  minGapSec: number;
  maxGapSec: number;
  perCharMs: number;
  maxPerMinute: number;
  maxPerHour: number;
  maxPerDay: number;
  perContactCooldownSec: number;
  quietFrom: string;
  quietTo: string;
  pauseShabbat: boolean;
  warmup: boolean;
  breakerFails: number;
  breakerPauseMin: number;
  botEnabled: boolean;
  botGroups: boolean;
  maxQueue: number;
  urgentPerDay: number; // שלב 79
  weeklyDraft: boolean;
  weeklyDraftDay: number;
  weeklyDraftHour: number;
}

export interface WaBridge {
  id: number;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  lastState: string | null;
  phoneHint: string | null;
  version: string | null;
  revokedAt: string | null;
}

export interface WaStatus {
  bridge: { state: BridgeState; account: { hint: string; name: string } | null; version: string | null; localBook?: number | null; lastSeenMs: number | null; qrSvg: string | null; qrImage: string | null };
  queue: { counts: Record<string, number>; queued: number; sent: { minute: number; hour: number; day: number }; nextAllowedInMs: number; breakerUntil: string | null; reason: string; retryInMs: number };
  settings: WaSettings;
  bridges: WaBridge[];
  publicUrl: string | null;
  alert?: { down: boolean; sinceMs: number | null; state: string; queued: number }; // שלב 79: הגשר מנותק
}

export interface WaContact {
  id: number;
  kind: "person" | "group";
  name: string;
  waId: string;
  battalion: string;
  role: string;
  audience: Audience;
  userId: number | null;
  optedOut: boolean;
  botAllowed: boolean;
  note: string;
}
export interface ContactInput {
  kind: "person" | "group";
  name: string;
  phone?: string;
  waId?: string;
  localId?: string; // שלב 79: כינוי מקומי (המספר האמיתי נשאר בספר הטלפונים של הגשר)
  battalion?: string;
  role?: string;
  audience: Audience;
  botAllowed?: boolean;
  optedOut?: boolean;
  note?: string;
}

export interface WaJob {
  id: number;
  contactId: number | null;
  contactName: string | null;
  body: string;
  status: JobStatus;
  runAt: string;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  source: string;
  expectsRsvp: boolean;
  createdAt: string;
  sentAt: string | null;
}

export interface WaTemplate { id: number; name: string; category: string; body: string; updatedAt: string }
export interface WaVariable { name: string; key: string; help: string; sample: string }
export interface WaRule { id: number; name: string; kind: "weekly" | "before_activity"; enabled: boolean; config: Record<string, unknown>; lastRunAt: string | null; summary: string }
export interface WaLogRow { id: number; at: string; jobId: number | null; contactName: string | null; hint: string | null; status: string; detail: string | null; source: string | null }
export interface WaInboxItem { id: number; at: string; contactId: number | null; contactName: string; isGroup: boolean; text: string; handled: string }
export interface WaGroup { id: string; name: string; size: number }
export interface RsvpSummary { yes: number; no: number; maybe: number; none: number; people: { id: number; name: string; battalion: string; answer: string | null; at: string | null; via?: string | null }[] }
export interface BroadcastInput { contactIds: number[]; template: string; whenIso?: string; rsvp?: boolean; eventTitle?: string; confirmTrainees?: boolean; urgent?: boolean; idemKey?: string; shorten?: boolean; kind?: "rsvp" | "approval"; extra?: Record<string, string> }
export interface SendResult { jobId?: number; created?: unknown[]; skipped?: { name: string; reason: string }[]; eventKey?: string }


// ───────────── שלב 79: וואטסאפ והורים ─────────────
export type WaLang = "he" | "ar" | "ru" | "en";
export interface LibraryKind { id: string; he: string; rsvp: "approval" | null }
export interface LibraryItem { id: string; kind: string; lang: WaLang; dir: "rtl" | "ltr"; name: string; body: string; rsvp: "approval" | null; fields: { name: string; key: string; optional: boolean }[]; installed: boolean }
export interface Library { langs: Record<WaLang, string>; kinds: LibraryKind[]; items: LibraryItem[]; note: string }
export interface Draft { id: number; kind: string; weekStart: string; title: string; body: string; status: "draft" | "approved" | "sent"; auto: boolean; createdBy: string | null; createdAt: string; updatedAt: string; approvedAt: string | null; sentAt: string | null }
export interface EventDetail { key: string; title: string; kind: "rsvp" | "approval"; summary: RsvpSummary }
export interface RemindResult { queued: number; skipped: { name: string; reason: string }[]; text?: string; note?: string }
export interface EventStat { key: string; title: string; kind: "rsvp" | "approval"; sent: number; failed: number; urgent: number; yes: number; no: number; maybe: number; answered: number; rate: number | null; manual: number; medianMinutes: number | null }
export interface SourceStat { source: string; total: number; sent: number; failed: number; urgent: number; asked: number }
export interface AnswerStats { days: number; since: string; byEvent: EventStat[]; bySource: SourceStat[]; overall: { sent: number; answered: number; rate: number | null; medianMinutes: number | null } }
export interface Quota { used: number; cap: number }
export interface AntiBanBoard {
  now: string; enabled: boolean; state: { reason: string; text: string; allowed: boolean };
  quota: { day: Quota & { base: number }; hour: Quota; minute: Quota };
  warmup: { on: boolean; day: number | null };
  delays: { minGapSec: number; maxGapSec: number; perCharMs: number; perContactCooldownSec: number; nextAllowedInMs: number };
  quiet: { from: string; to: string; active: boolean }; shabbat: { pause: boolean; active: boolean };
  breaker: { until: string | null; limit: number; pauseMin: number };
  urgent: Quota; queued: number; tips: string[];
}
export interface DryRun { count: number; scheduled: number; incomplete: number; firstAt: string | null; finishAt: string | null; durationMs: number; perDay: { date: string; count: number }[]; waitedText: Record<string, number>; warnings: string[]; risk: "low" | "medium" | "high"; note: string; skippedOptOut: number }
export interface StuckItem { id: number; contactName: string | null; status: string; attempts: number; maxAttempts: number; error: string | null; runAt: string; leaseUntil: string | null; source: string; urgent: boolean; createdAt: string; kind: "overdue" | "retry" | "lease" | "failed"; waitedMin: number; nextInMin?: number; why: string }
export interface Stuck { reason: string; reasonText: string; counts: { overdue: number; retry: number; lease: number; failed: number }; items: StuckItem[] }
export interface ShortLink { code: string; url: string; createdAt: string }
export interface ParentEmail { id: number; email: string; name: string; optedOut: boolean; createdAt: string }
export interface NewsletterItem { title: string; summary?: string; date?: string }
export interface Candidate { date: string; title: string; group: string; summary: string; hasSummary: boolean }

const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const AUDIENCE_LABEL: Record<Audience, string> = { guides: "מדריכים", parents: "הורים", trainees: "חניכים", other: "אחר" };

/** קריאות ה-API עם האסימון של המנהל */
export function waApi(token: string) {
  const A = "/api/admin/wa";
  const call = <T>(path: string, method = "GET", body?: unknown) => api<T>(`${A}${path}`, { method, body, token });
  return {
    status: () => call<WaStatus>("/status"),
    saveSettings: (s: Partial<WaSettings>) => call<WaSettings>("/settings", "PUT", s),
    clearBreaker: () => call<{ ok: boolean }>("/breaker/clear", "POST", {}),
    createBridge: (name: string) => call<{ id: number; token: string; note: string }>("/bridges", "POST", { name }),
    revokeBridge: (id: number) => call<{ ok: boolean }>(`/bridges/${id}`, "DELETE"),

    contacts: (p: { q?: string; audience?: string; kind?: string } = {}) => call<WaContact[]>(`/contacts${qs(p)}`),
    addContact: (c: ContactInput) => call<WaContact>("/contacts", "POST", c),
    updateContact: (id: number, c: Partial<ContactInput>) => call<WaContact>(`/contacts/${id}`, "PUT", c),
    deleteContact: (id: number) => call<{ ok: boolean }>(`/contacts/${id}`, "DELETE"),
    groups: () => call<{ at: number; items: WaGroup[] }>("/groups"),
    importGroups: (ids: string[], audience: Audience) => call<{ added: number }>("/groups/import", "POST", { ids, audience }),

    templates: () => call<{ templates: WaTemplate[]; variables: WaVariable[] }>("/templates"),
    saveTemplate: (id: number | null, t: { name: string; category: string; body: string }) => call<WaTemplate>(id ? `/templates/${id}` : "/templates", id ? "PUT" : "POST", t),
    deleteTemplate: (id: number) => call<{ ok: boolean }>(`/templates/${id}`, "DELETE"),
    preview: (body: string, contactId?: number) => call<{ text: string; missing: string[]; validation: { ok: boolean; unknown: string[] } }>("/templates/preview", "POST", { body, contactId }),

    jobs: (p: { status?: string; contactId?: number; limit?: number } = {}) => call<WaJob[]>(`/jobs${qs(p)}`),
    send: (b: { contactId: number; text: string; whenIso?: string; confirmTrainees?: boolean; urgent?: boolean; idemKey?: string; shorten?: boolean }) => call<SendResult>("/jobs/send", "POST", b),
    broadcast: (b: BroadcastInput) => call<SendResult>("/jobs/broadcast", "POST", b),
    cancelJob: (id: number) => call<{ ok: boolean }>(`/jobs/${id}/cancel`, "POST", {}),
    retryJob: (id: number) => call<{ ok: boolean }>(`/jobs/${id}/retry`, "POST", {}),

    log: (p: { status?: string; q?: string; limit?: number; offset?: number } = {}) => call<{ total: number; rows: WaLogRow[] }>(`/log${qs(p)}`),
    stats: () => call<{ days: { day: string; status: string; c: number }[]; counts: Record<string, number> }>("/stats"),

    rules: () => call<WaRule[]>("/rules"),
    saveRule: (id: number | null, r: { name: string; kind: string; enabled: boolean; config: Record<string, unknown> }) => call<WaRule>(id ? `/rules/${id}` : "/rules", id ? "PUT" : "POST", r),
    deleteRule: (id: number) => call<{ ok: boolean }>(`/rules/${id}`, "DELETE"),
    runRules: () => call<{ created: number }>("/rules/run", "POST", {}),

    rsvpEvents: () => call<{ key: string; title: string; lastSent: string; sent: number; kind?: "rsvp" | "approval" }[]>("/rsvp"),
    createRsvpEvent: (title: string) => call<{ key: string; title: string }>("/rsvp-events", "POST", { title }),
    rsvp: (key: string) => call<RsvpSummary>(`/rsvp/${encodeURIComponent(key)}`),

    // ───── שלב 79 ─────
    library: () => call<Library>("/library79"),
    installLibrary: (b: { ids?: string[]; lang?: WaLang }) => call<{ added: number; skipped: number }>("/library79/install", "POST", b),
    drafts: () => call<{ drafts: Draft[]; nextWeekStart: string; today: string }>("/drafts79"),
    createWeekly: (b: { weekStart?: string; rebuild?: boolean }) => call<{ draft: Draft; created: boolean; empty: boolean }>("/drafts79/weekly", "POST", b),
    saveDraft: (id: number, b: { title: string; body: string }) => call<Draft>(`/drafts79/${id}`, "PUT", b),
    approveDraft: (id: number) => call<Draft>(`/drafts79/${id}/approve`, "POST", {}),
    sendDraft: (id: number, b: { contactIds: number[]; confirmTrainees?: boolean; urgent?: boolean }) => call<{ created: number[]; skipped: { name: string; reason: string }[]; draft: Draft }>(`/drafts79/${id}/send`, "POST", b),
    deleteDraft: (id: number) => call<{ ok: boolean }>(`/drafts79/${id}`, "DELETE"),
    event: (key: string) => call<EventDetail>(`/rsvp79/${encodeURIComponent(key)}`),
    remind: (key: string, b: { lang: WaLang; text?: string; urgent?: boolean }) => call<RemindResult>(`/rsvp79/${encodeURIComponent(key)}/remind`, "POST", b),
    markAnswer: (key: string, contactId: number, answer: "yes" | "no" | "maybe" | null) => call<{ ok: boolean; summary: RsvpSummary }>(`/rsvp79/${encodeURIComponent(key)}/contacts/${contactId}`, "PUT", { answer }),
    answerStats: (days = 60) => call<AnswerStats>(`/stats79${qs({ days })}`),
    antiban: () => call<AntiBanBoard>("/antiban79"),
    dryRun: (b: { count?: number; contactIds?: number[]; text?: string; sameText?: boolean; urgent?: boolean }) => call<DryRun>("/dryrun79", "POST", b),
    stuck: () => call<Stuck>("/stuck79"),
    retryFailed: () => call<{ retried: number }>("/stuck79/retry-failed", "POST", {}),
    links: () => call<{ links: ShortLink[]; base: string | null }>("/links79"),
    addLink: (url: string) => call<{ code: string; url: string; short: string; reused: boolean }>("/links79", "POST", { url }),
    deleteLink: (code: string) => call<{ ok: boolean }>(`/links79/${code}`, "DELETE"),
    emails: () => call<{ emails: ParentEmail[]; newsletters: { id: number; subject: string; recipients: number; createdAt: string }[]; mailReady: boolean }>("/emails79"),
    addEmails: (raw: string) => call<{ added: number; existing: number; invalid: string[]; limit: boolean }>("/emails79", "POST", { raw }),
    setEmailOptOut: (id: number, optedOut: boolean) => call<{ ok: boolean }>(`/emails79/${id}`, "PUT", { optedOut }),
    deleteEmail: (id: number) => call<{ ok: boolean }>(`/emails79/${id}`, "DELETE"),
    candidates: (from?: string, to?: string) => call<{ from: string; to: string; items: Candidate[] }>(`/newsletter79/candidates${qs({ from, to })}`),
    previewNewsletter: (b: { subject: string; intro?: string; items: NewsletterItem[] }) => call<{ html: string; text: string }>("/newsletter79/preview", "POST", b),
    sendNewsletter: (b: { subject: string; intro?: string; items: NewsletterItem[] }) => call<{ queued: number }>("/newsletter79/send", "POST", b),

    inbox: (contactId?: number) => call<WaInboxItem[]>(`/inbox${qs({ contactId })}`),
    reply: (contactId: number, text: string) => call<{ jobId: number }>(`/inbox/${contactId}/reply`, "POST", { text }),
  };
}

/** הורדת יומן השליחות כ-CSV (צריך כותרת הרשאה, ולכן לא קישור רגיל) */
export async function downloadLogCsv(token: string): Promise<void> {
  const res = await fetch(`${API_URL}/api/admin/wa/log.csv`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new ApiError(res.status, "EXPORT", "הורדת היומן נכשלה");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = "wa-log.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
