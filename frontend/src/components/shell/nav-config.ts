// פריטי הסרגל והדוק. הפריט הראשון תמיד מוביל ללוח הבקרה.
import { Accessibility, Activity, BookOpen, Bot, CalendarDays, CalendarRange, Gamepad2, Gift, Layers, LayoutDashboard, LifeBuoy, MessageCircle, MessagesSquare, PenLine, Route, Shapes, ShieldCheck, Sparkles, UserRound, Users, Wrench, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  group: string;
  /** מוצג רק למנהל מחובר */
  adminOnly?: boolean;
  /** איזה מונה להציג על הפריט */
  badge?: "notifications" | "whatsapp";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "הלוח שלי", icon: LayoutDashboard, group: "ראשי" },
  { href: "/", label: "יצירת פעולה חכמה", icon: Sparkles, group: "ראשי" },
  { href: "/write", label: "פעולה חדשה משלי", icon: PenLine, group: "יצירה" },
  { href: "/assistant", label: "עוזר כתיבה", icon: Bot, group: "יצירה" },
  { href: "/library", label: "מאגר פעולות קיים", icon: BookOpen, group: "מאגר" },
  { href: "/kits", label: "ערכות מוכנות", icon: Layers, group: "מאגר" },
  { href: "/community", label: "קהילת המדריכים", icon: MessageCircle, group: "מאגר" },
  { href: "/types", label: "סוגי פעולות", icon: Shapes, group: "מאגר" },
  { href: "/tools", label: "כלים ורעיונות", icon: Wrench, group: "מאגר" },
  { href: "/methods", label: "ספריית המתודות", icon: BookOpen, group: "מאגר" },
  { href: "/quiz", label: "חידונים ומשחק חי", icon: Gamepad2, group: "מאגר" },
  { href: "/games", label: "משחקים לפעולה", icon: Shapes, group: "מאגר" },
  { href: "/plan", label: "תכנון תקופתי", icon: CalendarRange, group: "תכנון" },
  { href: "/calendar", label: "יומן הפעולות", icon: CalendarDays, group: "תכנון" },
  { href: "/trail", label: "מפת שביל השנה", icon: Route, group: "תכנון" },
  { href: "/insights", label: "תובנות ומגמות", icon: Activity, group: "תכנון" },
  { href: "/chat", label: "עוזר שיחות", icon: MessagesSquare, group: "תכנון" },
  { href: "/team", label: "צוות השבט", icon: Users, group: "תכנון" },
  { href: "/teams", label: "צוותי עבודה", icon: Users, group: "תכנון" },
  { href: "/whatsapp", label: "מרכז וואטסאפ", icon: MessageCircle, group: "ניהול", adminOnly: true, badge: "whatsapp" },
  { href: "/tribe", label: "ניהול שבט והרשאות", icon: Users, group: "ניהול" },
  { href: "/admin", label: "לוח בקרה לאדמין", icon: ShieldCheck, group: "ניהול", adminOnly: true },
  { href: "/wrapped", label: "סיכום השנה שלי", icon: Gift, group: "חשבון" },
  { href: "/comfort", label: "אשף נוחות", icon: Accessibility, group: "חשבון" },
  { href: "/account", label: "האזור האישי", icon: UserRound, group: "חשבון", badge: "notifications" },
  { href: "/help", label: "עזרה ותמיכה", icon: LifeBuoy, group: "חשבון" },
];

/** נתיבים שבהם הסרגל מוצג תמיד, גם בלי לבחור "בכל האתר" */
export const APP_PATHS = ["/dashboard", "/whatsapp"];

export const isActivePath = (pathname: string, href: string): boolean => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
