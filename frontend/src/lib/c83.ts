// שלב 83: טיפוסים וטקסטים של קהילת המדריכים.
export interface PostCard {
  id: number;
  title: string;
  ageGroup: string;
  durationMin: number;
  leadingValue: string;
  methods: string[];
  nick: string | null;
  publishedAt?: string;
  sensitive: string[];
  why?: string;
  manual?: boolean;
  note?: string;
}
export interface CommunityMe {
  profile: { nick: string; bio: string } | null;
  stats: { posts: number; comments: number; forks: number; saves: number; requestsDone: number };
  contribution: { points: number; level: string; next: { at: number; label: string } | null };
  follows: { kind: "guide" | "topic"; target: string }[];
  requireApproval: boolean;
}
export interface Comment {
  id: number;
  text: string | null;
  hidden: boolean;
  nick: string;
  mine: boolean;
  at: string;
}
export const POST_STATUS_HE: Record<string, string> = { published: "משותפת בקהילה", pending: "ממתינה לאישור", rejected: "לא אושרה" };
export const SHARE_STATUS_HE: Record<string, string> = { pending: "ממתין לאישור אדמין", approved: "אושר", rejected: "לא אושר", revoked: "בוטל" };
export const ago = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "short" }) : "");
