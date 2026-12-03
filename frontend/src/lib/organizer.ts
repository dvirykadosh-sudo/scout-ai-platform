"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

export interface Brief {
  id: number;
  title: string;
  durationMin: number;
  ageGroup: string;
  leadingValue: string;
  equipment: string;
  kind: string | null;
  energeticMode: boolean;
  gear: number;
  reasons?: string[];
  exactAge?: boolean;
  missing?: string[];
  optionalMissing?: string[];
  ready?: boolean;
}

export interface Collaborator {
  id: number;
  username: string;
  displayName: string;
  addedBy: string | null;
  addedAt: string;
}

export interface Access {
  canEdit: boolean;
  canDelete: boolean;
  isOwner: boolean;
  isCollaborator: boolean;
  collaborators: Collaborator[];
  lastEditor: { name: string; at: string } | null;
}

export interface ScheduleItem {
  id: number;
  activityId: number | null;
  title: string;
  date: string;
  time: string;
  durationMin: number | null;
  groupLabel: string;
  note: string;
  remindDays: number | null;
  dismissed: boolean;
  /** שלב 71: חדר וציוד משובצים, והתנגשויות עם מדריכים אחרים באותו שבט */
  room?: string;
  gear?: string[];
  /** שלב 77: כמה יחידות מכל קבוצת ציוד (ברירת מחדל 1, נבדק מול מלאי ארון השבט) */
  gearQty?: Record<string, number>;
  clashes?: Clash[];
  /** שלב 76: פעולה חוזרת (סדרה שבועית) */
  seriesId?: number | null;
  seriesDate?: string | null;
}

/** התנגשות חדר או ציוד בין שני שיבוצים (אותו תאריך, שעות חופפות) */
export interface Clash {
  /** null כשאין מדריך אחר: חסר ציוד בארון עצמו (kind "stock") */
  id: number | null;
  mine: boolean;
  by: string;
  date: string;
  time: string;
  until: string;
  kind: "room" | "gear" | "stock";
  what: string;
  /** שלב 77: כשיש מלאי לקבוצה, הבדיקה לפי כמות. need = מה שצריך, have = מה שיש בארון, used = מה שכבר משובץ בחפיפה */
  need?: number;
  have?: number;
  used?: number;
}
export const clashText = (c: Clash): string => {
  if (c.kind === "stock") return `בארון יש רק ${c.have} מ"${c.what}" ואתם צריכים ${c.need}`;
  if (c.kind === "gear" && c.have != null) return `הציוד "${c.what}": בארון יש ${c.have}, ${c.used} כבר משובצים ${c.mine ? "אצלכם" : `אצל ${c.by}`} ב-${c.time}–${c.until}, ואתם צריכים עוד ${c.need}`;
  return `${c.kind === "room" ? "החדר" : "הציוד"} "${c.what}" כבר משובץ ${c.mine ? "אצלכם" : `אצל ${c.by}`} ב-${c.time}–${c.until}`;
};

export interface Reservation {
  id: number;
  mine: boolean;
  by: string;
  date: string;
  time: string;
  until: string;
  room: string;
  gear: { id: string; label: string }[];
}

export interface Reminder {
  id: number;
  /** soon = "בעוד X שעות" (שלב 76, בהסכמה בהגדרות היומן) */
  type: "prep" | "log" | "soon";
  /** שלב 76: פעולה של מדריך אחר ששובצתם אליה. אין עליה "הוכן" */
  assigned?: boolean;
  activityId: number | null;
  title: string;
  date: string;
  time: string;
  daysLeft: number;
  gear: string[];
  message: string;
}

/** התאריך המקומי של המכשיר, בפורמט YYYY-MM-DD. */
export const todayLocal = (): string => new Date().toLocaleDateString("en-CA");

export const addDaysIso = (iso: string, n: number): string => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};

export const fmtDay = (iso: string): string => new Date(`${iso}T12:00:00`).toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" });

/** מה מותר למשתמש המחובר לעשות בפעולה (בעלים, שותף לעריכה, אדמין). */
export function useAccess(activityId: number, token: string | null) {
  const [access, setAccess] = useState<Access | null>(null);
  const reload = useCallback(() => {
    if (!token) {
      setAccess(null);
      return;
    }
    api<Access>(`/api/activities/${activityId}/access`, { token })
      .then(setAccess)
      .catch(() => setAccess(null));
  }, [activityId, token]);
  useEffect(reload, [reload]);
  return { access, reload };
}
