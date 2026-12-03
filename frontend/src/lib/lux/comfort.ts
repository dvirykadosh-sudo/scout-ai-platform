"use client";

// שלב 61 (רעיון 20): העדפות נוחות. נשמרות בדפדפן מיד, ובבקשה גם בחשבון (כדי שיעברו בין מכשירים).
// הכול משתמש באותם מפתחות אחסון ומחלקות של הפקדים הקיימים באתר, כך שחלון "הגדרות מראה" ממשיך להיות מסונכרן.
import { storageGet, storageSet } from "@/lib/api";
import { getSoundPrefs, setSoundPrefs } from "./sound";

export interface Comfort {
  fs: "100" | "115" | "130" | "150" | "175" | "200";
  motion: "full" | "calm" | "off";
  contrast: boolean;
  cvd: boolean;
  readAloud: boolean;
  rate: number;
  sound: boolean;
  haptics: boolean;
  mascot: boolean;
  /** שלב 86: מצב דיסלקציה (גופן ברור, ריווח שורות ומילים, בלי נטוי) */
  dyslexia: boolean;
  /** שלב 86: עברית פשוטה בהודעות המערכת */
  plain: boolean;
  /** שלב 86: הודעות נשארות עד שסוגרים אותן (בלי היעלמות אחרי כמה שניות) */
  toastHold: boolean;
}
export const COMFORT_DEFAULT: Comfort = { fs: "100", motion: "full", contrast: false, cvd: false, readAloud: false, rate: 1, sound: false, haptics: true, mascot: true, dyslexia: false, plain: false, toastHold: false };
export const COMFORT_KEY = "scout.comfort"; // JSON של Comfort (fs, motion, cvd, readAloud, rate). שאר השדות במפתחות הקיימים שלהם.
export const COMFORT_AT = "scout.comfort.at"; // מתי נשמר בחשבון לאחרונה (ISO), להשוואה בין מכשירים

/** הערכים החיים: מהאחסון ומהמצב של האתר */
export function readComfort(): Comfort {
  let j: Partial<Comfort> = {};
  try {
    j = JSON.parse(storageGet(COMFORT_KEY) ?? "{}") ?? {};
  } catch {
    j = {};
  }
  const sp = getSoundPrefs();
  return {
    fs: j.fs === "115" || j.fs === "130" || j.fs === "150" || j.fs === "175" || j.fs === "200" ? j.fs : "100",
    motion: j.motion === "calm" || j.motion === "off" ? j.motion : "full",
    contrast: document.documentElement.classList.contains("hc"),
    cvd: !!j.cvd,
    readAloud: !!j.readAloud,
    rate: typeof j.rate === "number" ? Math.min(1.6, Math.max(0.6, j.rate)) : 1,
    sound: sp.on,
    haptics: sp.haptics,
    mascot: storageGet("scout.mascot") !== "off",
    dyslexia: !!j.dyslexia,
    plain: !!j.plain,
    toastHold: !!j.toastHold,
  };
}

/** מחיל על האתר ושומר בדפדפן */
export function applyComfort(c: Comfort): void {
  const d = document.documentElement;
  if (c.fs === "100") delete d.dataset.fs;
  else d.dataset.fs = c.fs;
  if (c.motion === "full") delete d.dataset.motion;
  else d.dataset.motion = c.motion;
  if (c.cvd) d.dataset.cvd = "1";
  else delete d.dataset.cvd;
  for (const [k, on] of [["dys", c.dyslexia], ["plain", c.plain], ["toasthold", c.toastHold]] as const) {
    if (on) d.dataset[k] = "1";
    else delete d.dataset[k];
  }
  if (d.classList.contains("hc") !== c.contrast) {
    d.classList.toggle("hc", c.contrast);
    storageSet("scout.hc", c.contrast ? "1" : "0");
  }
  storageSet(COMFORT_KEY, JSON.stringify({ fs: c.fs, motion: c.motion, cvd: c.cvd, readAloud: c.readAloud, rate: c.rate, dyslexia: c.dyslexia, plain: c.plain, toastHold: c.toastHold }));
  setSoundPrefs({ on: c.sound, haptics: c.haptics });
  storageSet("scout.mascot", c.mascot ? "on" : "off");
  window.dispatchEvent(new Event("scout:mascot"));
  window.dispatchEvent(new Event("scout:comfort"));
  window.dispatchEvent(new Event("scout:appearance"));
}
