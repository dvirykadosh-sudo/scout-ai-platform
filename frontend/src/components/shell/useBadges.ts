"use client";

// מונים לסרגל: התראות שלא נקראו, ופריטים שממתינים בתור הוואטסאפ (למנהל בלבד). רענון כל דקה, ורק כשהלשונית גלויה.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isAdminUser, useAuth } from "../Providers";

export interface Badges {
  notifications: number;
  whatsapp: number;
  /** שלב 79: הגשר של הוואטסאפ מנותק (מציג נקודה אדומה ליד הפריט בסרגל) */
  waDown: boolean;
}

export function useBadges(): Badges {
  const { token, user, ready } = useAuth();
  const [b, setB] = useState<Badges>({ notifications: 0, whatsapp: 0, waDown: false });
  const admin = isAdminUser(user);

  useEffect(() => {
    if (!ready || !token) {
      setB({ notifications: 0, whatsapp: 0, waDown: false });
      return;
    }
    let live = true;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      const [n, w] = await Promise.all([
        api<{ unread: number }>("/api/me/notifications", { token }).then((r) => r.unread, () => 0),
        admin ? api<{ queue: { queued: number }; alert?: { down: boolean } }>("/api/admin/wa/status", { token }).then((r) => ({ queued: r.queue.queued, down: !!r.alert?.down }), () => ({ queued: 0, down: false })) : Promise.resolve({ queued: 0, down: false }),
      ]);
      if (live) setB({ notifications: n, whatsapp: w.queued, waDown: w.down });
    };
    void load();
    const t = window.setInterval(load, 60_000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [ready, token, admin]);

  return b;
}
