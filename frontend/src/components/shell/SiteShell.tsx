"use client";

// מעטפת האתר: הסרגל הזכוכיתי והדוק בכל העמודים, סימון html (כדי שה-CSS יפנה להם מקום),
// והחזקת חלון "הגדרות מראה".
import { Learn96Gate } from "../s96/Learn96Gate";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { GlassSidebar } from "./GlassSidebar";
import { FloatingDock } from "./FloatingDock";
import dynamic from "next/dynamic";
import { setPrefs, usePrefs } from "./shell-prefs";
import { installFocusRescue } from "@/lib/focus148";

// שלב 89: אנימציות ה-hover של הסרגל והדוק עברו ל-CSS, ו-framer-motion כבר לא נטען בכל עמוד (כ-33KB פחות).
// שלב 89: חלון ההגדרות נטען רק בפתיחה הראשונה
const SettingsSheet = dynamic(() => import("./SettingsSheet").then((m) => m.SettingsSheet), { ssr: false });

export function SiteShell() {
  const pathname = usePathname() || "/";
  const prefs = usePrefs();
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  // אחרי הפתיחה הראשונה החלון נשאר טעון, כדי שאנימציית הסגירה תעבוד
  const [sheetEver, setSheetEver] = useState(false);
  useEffect(() => {
    if (sheet) setSheetEver(true);
  }, [sheet]);
  // שלב 59: הסרגל והדוק פעילים בכל עמודי האתר (העיצוב האחיד החדש)
  const active = true;

  // סימון html: data-shell (פעיל), data-sb (פתוח/מקופל), data-dock
  useEffect(() => {
    const d = document.documentElement;
    if (active) {
      d.dataset.shell = "on";
      d.dataset.sb = prefs.collapsed ? "closed" : "open";
      d.dataset.dock = prefs.dock ? "on" : "off";
    }
    return () => {
      delete d.dataset.shell;
      delete d.dataset.sb;
      delete d.dataset.dock;
    };
  }, [active, prefs.collapsed, prefs.dock]);

  useEffect(() => setMenu(false), [pathname]);

  // שלב 148: כפתור שליחה שנחסם בזמן בקשה לא משאיר את מי שמנווט במקלדת בלי מיקוד
  useEffect(() => installFocusRescue(), []);

  useEffect(() => {
    const open = () => setSheet(true);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("scout:open-appearance", open);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("scout:open-appearance", open);
      window.removeEventListener("keydown", esc);
    };
  }, []);

  const toggle = useCallback(() => setPrefs({ collapsed: !prefs.collapsed }), [prefs.collapsed]);

  return (
    <>
      {active && <GlassSidebar collapsed={prefs.collapsed} onToggle={toggle} open={menu} onClose={() => setMenu(false)} />}
      {active && prefs.dock && <FloatingDock onMenu={() => setMenu(true)} />}
      {(sheet || sheetEver) && <SettingsSheet open={sheet} onClose={() => setSheet(false)} />}
      <Learn96Gate />
    </>
  );
}
