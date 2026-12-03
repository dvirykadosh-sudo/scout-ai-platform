"use client";

// דוק צף בתחתית המסך (במרכז): קיצורים מהירים עם קפיצה במעבר עכבר. במובייל כולל כפתור לפתיחת התפריט.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, CircleHelp, LayoutDashboard, Library, Menu, Palette, Sparkles } from "lucide-react";
import { isActivePath } from "./nav-config";
import { openAppearance } from "./shell-prefs";
import { openHelp } from "../s96/Learn96Gate";

const LINKS = [
  { href: "/dashboard", label: "הלוח שלי", icon: LayoutDashboard },
  { href: "/", label: "פעולה חכמה", icon: Sparkles },
  { href: "/library", label: "מאגר פעולות", icon: Library },
  { href: "/calendar", label: "יומן", icon: CalendarDays },
];
// שלב 89: הקפיצה במעבר עכבר ב-CSS (s89-pop), בלי framer-motion בטעינה של כל עמוד

export function FloatingDock({ onMenu }: { onMenu: () => void }) {
  const pathname = usePathname() || "/";
  return (
    <nav className="sh-dock no-print" aria-label="קיצורי דרך">
      {LINKS.map((l) => {
        const Icon = l.icon;
        return (
          <div key={l.href} className="s89-pop">
            <Link href={l.href} prefetch={false} className="sh-dock-btn" data-tip={l.label} aria-label={l.label} aria-current={isActivePath(pathname, l.href) ? "page" : undefined}>
              <Icon size={22} aria-hidden="true" />
            </Link>
          </div>
        );
      })}
      <span className="sh-dock-sep" aria-hidden="true" />
      <div className="s89-pop">
        <button type="button" className="sh-dock-btn" data-tip="הגדרות מראה" aria-label="הגדרות מראה" onClick={openAppearance}>
          <Palette size={22} aria-hidden="true" />
        </button>
      </div>
      <div className="s89-pop">
        <button type="button" className="sh-dock-btn" data-tip="עזרה בעמוד הזה" aria-label="עזרה בעמוד הזה" onClick={openHelp}>
          <CircleHelp size={22} aria-hidden="true" />
        </button>
      </div>
      <div className="sh-dock-menu s89-pop">
        <button type="button" className="sh-dock-btn" data-tip="תפריט" aria-label="פתיחת התפריט" onClick={onMenu}>
          <Menu size={22} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
