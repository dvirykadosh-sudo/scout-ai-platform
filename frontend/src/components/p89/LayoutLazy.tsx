"use client";

// שלב 89: רכיבים שלא צריכים להיות בטעינה הראשונה של כל עמוד.
//  • פלטת הפקודות: נטענת כשהדפדפן פנוי (או מיד בלחיצה על Ctrl+K, ואז נפתחת).
//  • סקר שביעות הרצון והטיפים: נטענים אחרי שהעמוד מוכן.
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const Palette = dynamic(() => import("./CommandPalette").then((m) => m.CommandPalette), { ssr: false });
const Nps = dynamic(() => import("../Discover54").then((m) => m.NpsPrompt), { ssr: false });
const TipLazy = dynamic(() => import("../s87/Tip").then((m) => m.Tip), { ssr: false });

const idle = (fn: () => void, ms = 2500) => {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  const t = window.setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 4000 }) : fn()), ms);
  return () => window.clearTimeout(t);
};

export function LazyPalette() {
  const [state, setState] = useState<"none" | "idle" | "open">("none");
  useEffect(() => {
    const cancel = idle(() => setState((s) => (s === "none" ? "idle" : s)));
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        // הפלטה עוד לא נטענה (או בטעינה): זוכרים שביקשו לפתוח, כדי שהלחיצה לא תלך לאיבוד
        const w = window as unknown as { __palReady?: boolean; __palWantOpen?: boolean };
        if (!w.__palReady) {
          e.preventDefault();
          w.__palWantOpen = true;
          setState("open");
        }
      }
    };
    const ev = () => {
      const w = window as unknown as { __palReady?: boolean; __palWantOpen?: boolean };
      if (!w.__palReady) w.__palWantOpen = true;
      setState("open");
    };
    window.addEventListener("keydown", k);
    window.addEventListener("scout:palette", ev);
    return () => {
      cancel();
      window.removeEventListener("keydown", k);
      window.removeEventListener("scout:palette", ev);
    };
  }, []);
  return state === "none" ? null : <Palette startOpen={state === "open"} />;
}

export function LazyExtras() {
  const [on, setOn] = useState(false);
  useEffect(() => idle(() => setOn(true), 1500), []);
  return on ? (
    <>
      <Nps />
    </>
  ) : null;
}

export function LazyTip() {
  const [on, setOn] = useState(false);
  useEffect(() => idle(() => setOn(true), 1200), []);
  return on ? <TipLazy /> : null;
}
