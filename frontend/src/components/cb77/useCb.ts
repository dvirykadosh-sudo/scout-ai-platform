"use client";

// שלב 77: טעינה משותפת של ארון הציוד (מי אני, ורשימת הפריטים) לכל הטאבים, כדי שלא יטענו אותה כל אחד לחוד.
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import type { CbItem, CbSummary, Role } from "@/lib/cb77";
import { useAuth } from "../Providers";

export interface Me {
  role: Role;
  today: string;
  can: { editTribe: boolean; borrow: boolean; manageRoles: boolean };
  groups: { id: string; label: string }[];
}

export interface Cupboard {
  token: string | null;
  me: Me | null;
  items: CbItem[];
  summary: CbSummary | null;
  error: string;
  loaded: boolean;
  reload: () => Promise<void>;
}

export function useCupboard(): Cupboard {
  const { token } = useAuth();
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<CbItem[]>([]);
  const [summary, setSummary] = useState<CbSummary | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!token) return;
    try {
      const [m, l] = await Promise.all([api<Me>("/api/cupboard/me", { token }), api<{ items: CbItem[]; summary: CbSummary }>("/api/cupboard/items?scope=all", { token })]);
      setMe(m);
      setItems(l.items);
      setSummary(l.summary);
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
    setLoaded(true);
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { token, me, items, summary, error, loaded, reload };
}

/** מספר שלם מתוך שדה טקסט (שדה ריק או לא תקין הופך ל-fallback). */
export const toInt = (v: string, fallback = 0): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

/** תאריך ISO בשעון ישראל, פלוס n ימים. */
export function inDays(today: string, n: number): string {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
