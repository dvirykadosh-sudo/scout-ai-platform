"use client";

import { useEffect, useState } from "react";
import { API_URL } from "@/lib/api";

/** 197: כשהשרת החינמי ישן, מציגים הסבר ידידותי במקום מסך תקוע. */
export function ServerWake() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let done = false;
    const timer = window.setTimeout(() => !done && setSlow(true), 2500);
    fetch(`${API_URL}/api/health`)
      .catch(() => {})
      .finally(() => {
        done = true;
        window.clearTimeout(timer);
        setSlow(false);
      });
    return () => {
      done = true;
      window.clearTimeout(timer);
    };
  }, []);
  if (!slow) return null;
  return (
    <div className="wake-banner" role="status" aria-live="polite">
      השרת מתעורר אחרי זמן ללא שימוש. זה לוקח עד דקה, ואין צורך לרענן. הכל יופיע מיד כשהוא מוכן.
    </div>
  );
}

