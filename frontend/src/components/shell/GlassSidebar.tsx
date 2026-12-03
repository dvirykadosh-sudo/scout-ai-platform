"use client";

// סרגל צד מזכוכית (בימין): פרופיל, ניווט עם קפסולות זוהרות ומוני התראות, וכפתור קיפול 80 ↔ 280 פיקסל.
// במובייל הוא מגירה שנפתחת מהדוק.
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { m } from "framer-motion";
import { ChevronLeft, LogOut, Palette } from "lucide-react";
import { isAdminUser, useAuth } from "../Providers";
import { SidebarProfile } from "./SidebarProfile";
import { NAV_ITEMS, isActivePath } from "./nav-config";
import { openAppearance } from "./shell-prefs";
import { useBadges } from "./useBadges";

interface Props {
  collapsed: boolean;
  onToggle: () => void;
  open: boolean;
  onClose: () => void;
}

export function GlassSidebar({ collapsed, onToggle, open, onClose }: Props) {
  const pathname = usePathname() || "/";
  const { user, clear } = useAuth();
  const badges = useBadges();
  const admin = isAdminUser(user);
  const items = NAV_ITEMS.filter((i) => !i.adminOnly || admin);
  const groups = [...new Set(items.map((i) => i.group))];
  const navRef = useRef<HTMLElement>(null);
  // הפריט הפעיל תמיד נראה: ברשימה ארוכה על מסך נמוך הוא היה נחתך בגלילה
  useEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && navRef.current) {
      const box = navRef.current;
      const top = el.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - box.clientHeight / 2 + el.offsetHeight / 2);
    }
  }, [pathname, collapsed, open]);

  return (
    <>
      <button type="button" className={`sh-scrim ${open ? "is-open" : ""}`} aria-label="סגירת התפריט" tabIndex={open ? 0 : -1} onClick={onClose} />
      <aside className={`sh-sidebar tw:backdrop-blur-2xl no-print ${open ? "is-open" : ""}`} data-collapsed={collapsed} aria-label="סרגל צד">
        <div className="sh-top">
          <span className="sh-brand">שבט מעוז</span>
          <button type="button" className="sh-collapse" aria-expanded={!collapsed} aria-label={collapsed ? "הרחבת הסרגל" : "קיפול הסרגל"} onClick={onToggle}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
        </div>

        <SidebarProfile />

        <nav ref={navRef} className="sh-nav" aria-label="ניווט צד">
          {groups.map((g) => (
            <div key={g}>
              <p className="sh-group">{g}</p>
              <ul>
                {items.filter((i) => i.group === g).map((i) => {
                  const Icon = i.icon;
                  const count = i.badge ? badges[i.badge] : 0;
                  return (
                    <m.li key={i.href} whileHover={{ x: -4 }} transition={{ type: "spring", stiffness: 380, damping: 24 }}>
                      <Link href={i.href} prefetch={false} className="sh-item" aria-current={isActivePath(pathname, i.href) ? "page" : undefined} title={collapsed ? i.label : undefined} onClick={onClose}>
                        <Icon size={20} aria-hidden="true" />
                        <span className="sh-label">{i.label}</span>
                        {i.badge === "whatsapp" && badges.waDown && (
                          <>
                            <span className="sh-dot-down" aria-hidden="true" />
                            <span className="sh-only-sr"> (הגשר מנותק)</span>
                          </>
                        )}
                        {count > 0 && (
                          <>
                            <span className="sh-badge" aria-hidden="true">{count > 99 ? "99+" : count}</span>
                            <span className="sh-only-sr"> ({count} חדשים)</span>
                          </>
                        )}
                      </Link>
                    </m.li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="sh-foot">
          <button type="button" className="sh-item" onClick={() => { onClose(); openAppearance(); }}>
            <Palette size={20} aria-hidden="true" />
            <span className="sh-label">הגדרות מראה</span>
          </button>
          {user && (
            <button type="button" className="sh-item" onClick={clear}>
              <LogOut size={20} aria-hidden="true" />
              <span className="sh-label">התנתקות</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
