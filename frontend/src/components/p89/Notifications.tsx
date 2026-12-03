"use client";

// שלב 89: ההתראות (תג המספר בתפריט). הועבר מ-CareParts, שבו יושבים גם לוחות אדמין ודיווחים כבדים.
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "../Providers";

export interface Notif {
  id: number;
  kind: string;
  text: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export function useNotifications() {
  const { token } = useAuth();
  const [data, setData] = useState<{ unread: number; items: Notif[] }>({ unread: 0, items: [] });
  const load = useCallback(() => {
    if (!token) return setData({ unread: 0, items: [] });
    api<{ unread: number; items: Notif[] }>("/api/me/notifications", { token })
      .then(setData)
      .catch(() => {});
  }, [token]);
  useEffect(() => {
    load();
    if (!token) return;
    const t = window.setInterval(load, 60_000);
    window.addEventListener("scout:notif", load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener("scout:notif", load);
    };
  }, [load, token]);
  return data;
}

/** תג מספר ההתראות שלא נקראו, לתפריט הראשי */
export function NavBadge() {
  const { unread } = useNotifications();
  if (!unread) return null;
  return (
    <span className="nav-badge" role="status">
      <span aria-hidden="true">{unread}</span>
      <span className="sr-only"> {unread} התראות חדשות</span>
    </span>
  );
}

