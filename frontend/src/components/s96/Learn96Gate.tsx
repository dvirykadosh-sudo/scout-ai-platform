"use client";
// שלב 96: שער קטן שנטען בכל עמוד. הרכיב הגדול (עזרה בהקשר וסיור) נטען רק כשצריך: לחיצה על "?", או הצעת סיור לחשבון חדש.
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api, storageGet, storageSet } from "@/lib/api";
import { TOUR_KEY } from "@/lib/help96";
import { useAuth } from "../Providers";

const Learn96 = dynamic(() => import("./Learn96").then((m) => m.Learn96), { ssr: false });
export const openHelp = () => window.dispatchEvent(new CustomEvent("maoz:help"));
export const openTour = () => window.dispatchEvent(new CustomEvent("maoz:tour"));

export function Learn96Gate() {
  const [mode, setMode] = useState<"" | "help" | "tour">("");
  const { token, user } = useAuth();
  const pathname = usePathname() || "/";
  useEffect(() => {
    const h = () => setMode("help");
    const t = () => setMode("tour");
    window.addEventListener("maoz:help", h);
    window.addEventListener("maoz:tour", t);
    return () => {
      window.removeEventListener("maoz:help", h);
      window.removeEventListener("maoz:tour", t);
    };
  }, []);
  // הצעת סיור אוטומטית: רק למחובר שלא סיים או דחה, בדף הבית או בלוח. לא בדפדפן אוטומטי (בדיקות), ואפשר לכבות עם ?notour
  useEffect(() => {
    if (!token || !user || mode || !["/", "/dashboard"].includes(pathname)) return;
    if (storageGet(TOUR_KEY) || navigator.webdriver) return;
    if (new URLSearchParams(location.search).has("notour")) return;
    let live = true;
    const id = window.setTimeout(() => {
      // מכשיר חדש של מי שכבר סיים: המצב נשמר בשרת
      api<Record<string, string>>("/api/learn96/state", { token })
        .then((s) => {
          if (!live) return;
          if (s.tour) storageSet(TOUR_KEY, s.tour);
          else setMode("tour");
        })
        .catch(() => {});
    }, 2500);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [token, user, pathname, mode]);
  return mode ? <Learn96 mode={mode} onClose={() => setMode("")} onSwitch={setMode} /> : null;
}
